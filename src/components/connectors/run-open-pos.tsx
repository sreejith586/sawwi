"use client";

import { useState } from "react";
import { slotFit } from "@/lib/connectors/slot-fit";
import type { ImportSource } from "@/lib/connectors/sources";
import type { RunView } from "@/lib/runs/view";
import { PullOpenPos } from "./pull-open-pos";

// "Pull open POs" on a run's purchase order slot (D-103): every open PO line in the ERP,
// whatever its date, becomes the slot's file, like an upload.

/** Slots that take purchase order lines: the ones the ERPs' PO report is made for. */
const PO_SLOT_HINTS = ["po"];

export function RunOpenPos(props: { runId: string; templateId: string; slotKey: string; sources: ImportSource[]; onView: (v: RunView) => void; onError: (e?: string) => void }) {
  const [done, setDone] = useState<string>();
  const sources = props.sources.filter((s) => s.openPos).map((s) => ({ connectionId: s.connectionId, label: s.label }));
  if (sources.length === 0 || slotFit(PO_SLOT_HINTS, props.templateId, props.slotKey) === 0) return null;

  const fill = async ({ pullId, lines }: { pullId: string; lines: number }) => {
    setDone(undefined);
    const res = await fetch(`/api/runs/${props.runId}/open-pos`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slot: props.slotKey, pullId }) });
    const json = (await res.json().catch(() => ({}))) as { view?: RunView; error?: string };
    if (json.view) props.onView(json.view);
    if (json.error || !res.ok) throw new Error(json.error ?? "The open purchase orders couldn't be added to this slot. Try again.");
    setDone(`${lines.toLocaleString("en-US")} open PO lines imported`);
  };

  return (
    <div className="mt-3 rounded-lg border border-border px-3 py-2.5 text-sm">
      <p className="font-medium">Open purchase orders</p>
      <p className="mt-0.5 text-xs text-muted">Every PO line not yet fully invoiced, whatever its date. Replaces this slot&apos;s file, like uploading a new one.</p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <PullOpenPos sources={sources} location="run" onDone={fill} onError={(e) => { if (e) setDone(undefined); props.onError(e); }} />
        {done && <span className="text-success">{done}</span>}
      </div>
    </div>
  );
}
