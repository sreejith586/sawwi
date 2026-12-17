"use client";

import { useEffect, useRef, useState } from "react";
import { buttonClass } from "@/components/ui";
import { track } from "@/lib/analytics/track";

// "Pull open POs" (D-103): starts a pull and steps it until it's done. Each step reads for ~20
// seconds on the server, so any number of open PO lines comes in over several requests, with the
// count so far shown. Stop leaves the last finished pull in place.

export type OpenPoSourceOption = { connectionId: string; label: string };
export type PullDone = { pullId: string; lines: number; connectionId: string };

type Pull = { id: string; status: "running" | "done" | "failed"; lines: number; error?: string | null };

const input = "h-9 rounded-lg border border-border bg-surface px-2 text-sm text-foreground outline-none focus:border-foreground/40";

async function post(url: string, body?: unknown): Promise<{ pull?: Pull; error?: string }> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return ((await res.json().catch(() => ({}))) as { pull?: Pull; error?: string }) ?? {};
}

export function PullOpenPos(props: {
  sources: OpenPoSourceOption[];
  defaultConnectionId?: string;
  location: "run" | "three_way_match" | "supplier_ordering";
  /** Called once the pull has finished; may do more work (e.g. fill a slot) before the button frees up. */
  onDone: (done: PullDone) => Promise<void> | void;
  onError: (message: string | undefined) => void;
  label?: string;
}) {
  const [connectionId, setConnectionId] = useState(props.defaultConnectionId && props.sources.some((s) => s.connectionId === props.defaultConnectionId) ? props.defaultConnectionId : (props.sources[0]?.connectionId ?? ""));
  const [busy, setBusy] = useState(false);
  const [lines, setLines] = useState(0);
  const [phase, setPhase] = useState<"reading" | "saving">("reading");
  const stopped = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stopped.current = true;
    };
  }, []);

  if (props.sources.length === 0) return null;

  const run = async () => {
    stopped.current = false;
    setBusy(true);
    setLines(0);
    setPhase("reading");
    props.onError(undefined);
    let outcome: "ok" | "failed" = "failed";
    let count = 0;
    try {
      const start = await post("/api/open-pos", { connectionId });
      let pull = start.pull;
      if (!pull) throw new Error(start.error ?? "The pull didn't start. Try again.");
      while (pull.status === "running") {
        if (stopped.current) return;
        const step = await post(`/api/open-pos/${pull.id}`);
        if (!step.pull) throw new Error(step.error ?? "The pull stopped. Try again.");
        pull = step.pull;
        if (mounted.current) setLines(pull.lines);
      }
      if (pull.status === "failed") throw new Error(pull.error ?? "The pull failed. Try again.");
      count = pull.lines;
      if (mounted.current) setPhase("saving");
      await props.onDone({ pullId: pull.id, lines: pull.lines, connectionId });
      outcome = "ok";
    } catch (error) {
      props.onError(error instanceof Error && error.message !== "Failed to fetch" ? error.message : "The pull didn't finish. Check your connection and try again.");
    } finally {
      track("connector_import", { outcome, kind: "open_pos", location: props.location, lines: count });
      if (mounted.current) setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {props.sources.length > 1 && (
        <select aria-label="Connection" value={connectionId} onChange={(e) => setConnectionId(e.target.value)} disabled={busy} className={`${input} w-full min-w-0 max-w-72`}>
          {props.sources.map((s) => (
            <option key={s.connectionId} value={s.connectionId}>
              {s.label}
            </option>
          ))}
        </select>
      )}
      <button type="button" className={buttonClass("secondary")} onClick={() => void run()} disabled={busy || !connectionId}>
        {busy ? (phase === "saving" ? "Saving…" : "Pulling…") : (props.label ?? "Pull open POs")}
      </button>
      {busy && (
        <>
          <span role="status" className="text-sm tabular-nums text-muted">
            {phase === "saving" ? `${lines.toLocaleString("en-US")} lines read` : lines ? `${lines.toLocaleString("en-US")} lines read so far…` : "Reading open purchase orders…"}
          </span>
          {phase === "reading" && (
            <button
              type="button"
              className="text-sm text-muted underline hover:text-foreground"
              onClick={() => {
                stopped.current = true;
                setBusy(false);
              }}
            >
              Stop
            </button>
          )}
        </>
      )}
      {props.sources.length === 1 && !busy && <span className="text-xs text-muted">from {props.sources[0].label}</span>}
    </div>
  );
}
