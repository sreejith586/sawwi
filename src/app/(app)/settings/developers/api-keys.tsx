"use client";

import { useActionState, useState } from "react";
import { makeApiKey, removeApiKey, type KeyState } from "@/app/actions/api-keys";
import { CopyButton } from "@/components/developers/copy";
import { LocalTime } from "@/components/local-time";
import { buttonClass, cardClass, SectionHeader } from "@/components/ui";
import { AREA_KEYS, AREAS } from "@/lib/api/catalog";
import type { ApiKey } from "@/lib/api/keys";

const input = "mt-1.5 block h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40";

export function ApiKeys({ keys, canCreate, now }: { keys: ApiKey[]; canCreate: boolean; now: string }) {
  return (
    <>
      <section>
        <SectionHeader title="Your keys" count={keys.length} />
        {keys.length ? (
          <ul className={`${cardClass} divide-y divide-border`}>
            {keys.map((k) => (
              <KeyRow key={k.id} k={k} expired={k.expiresAt !== null && k.expiresAt <= now} />
            ))}
          </ul>
        ) : (
          <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted">No keys yet.</p>
        )}
      </section>
      {canCreate && <CreateKey />}
    </>
  );
}

function KeyRow({ k, expired }: { k: ApiKey; expired: boolean }) {
  const [asking, setAsking] = useState(false);
  const [state, remove, pending] = useActionState<KeyState, FormData>(removeApiKey, {});
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 p-4 text-sm">
      <div className="min-w-0">
        <p className="font-medium break-words">
          {k.name} <span className="font-mono text-xs font-normal text-muted">sawwi_…{k.lastFour}</span>
        </p>
        <p className="mt-1 text-muted">Reads {k.areas.map((a) => AREAS[a].label).join(", ")}</p>
        <p className="mt-1 text-xs text-muted">
          Made <LocalTime iso={k.createdAt} style="date" />
          {k.createdBy && ` by ${k.createdBy}`}
          {" · "}
          {k.lastUsedAt ? <>Last used <LocalTime iso={k.lastUsedAt} /></> : "Never used"}
          {" · "}
          {k.expiresAt ? <span className={expired ? "font-medium text-danger" : ""}>{expired ? "Expired" : "Expires"} <LocalTime iso={k.expiresAt} style="date" /></span> : "Doesn't expire"}
        </p>
        {state.error && <p role="alert" className="mt-2 text-danger">{state.error}</p>}
      </div>
      {asking ? (
        <form action={remove} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="id" value={k.id} />
          <span className="text-muted">Systems that use it stop working.</span>
          <button type="submit" disabled={pending} className={buttonClass("danger", "sm")}>
            {pending ? "Deleting…" : "Delete key"}
          </button>
          <button type="button" onClick={() => setAsking(false)} className={buttonClass("ghost", "sm")}>
            Keep it
          </button>
        </form>
      ) : (
        <button type="button" onClick={() => setAsking(true)} aria-label={`Delete ${k.name}`} className={buttonClass("secondary", "sm")}>
          Delete
        </button>
      )}
    </li>
  );
}

function CreateKey() {
  // React clears a form after its action. A refused form gets what was typed back.
  const [typed, setTyped] = useState<{ name: string; areas: string[]; expires: string }>({ name: "", areas: [], expires: "" });
  const [state, create, pending] = useActionState<KeyState, FormData>(async (prev, form) => {
    const next = await makeApiKey(prev, form);
    if (next.key) setTyped({ name: "", areas: [], expires: "" });
    return next;
  }, {});
  const toggle = (a: string, on: boolean) => setTyped((t) => ({ ...t, areas: on ? [...t.areas, a] : t.areas.filter((x) => x !== a) }));
  return (
    <section>
      <SectionHeader title="Create a key" />
      {state.key && (
        <div role="status" className="mb-4 rounded-xl border border-brand/30 bg-brand-soft p-4 text-sm">
          <p className="font-medium">Copy the key for {state.name} now. We can&apos;t show it again.</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 py-2 font-mono text-[13px] break-all">{state.key}</code>
            <CopyButton key={state.key} text={state.key} className="border border-border bg-surface" />
          </div>
        </div>
      )}
      <form action={create} className={`${cardClass} space-y-5 p-5`}>
        <label className="block text-sm font-medium">
          Name
          <input name="name" required maxLength={60} value={typed.name} onChange={(e) => setTyped((t) => ({ ...t, name: e.target.value }))} placeholder="Finance dashboard" autoComplete="off" className={`${input} max-w-md`} />
        </label>
        <fieldset>
          <legend className="text-sm font-medium">What it can read</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {AREA_KEYS.map((a) => (
              <label key={a} className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3">
                <input type="checkbox" name="areas" value={a} checked={typed.areas.includes(a)} onChange={(e) => toggle(a, e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-current" />
                <span className="text-sm">
                  <span className="block font-medium">{AREAS[a].label}</span>
                  <span className="mt-0.5 block text-muted">{AREAS[a].about}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="block text-sm font-medium">
          Stops working
          <select name="expires" value={typed.expires} onChange={(e) => setTyped((t) => ({ ...t, expires: e.target.value }))} className={`${input} max-w-60`}>
            <option value="">Never</option>
            <option value="30">After 30 days</option>
            <option value="90">After 90 days</option>
            <option value="365">After a year</option>
          </select>
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={pending} className={buttonClass()}>
            {pending ? "Creating…" : "Create key"}
          </button>
          {state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
        </div>
      </form>
    </section>
  );
}
