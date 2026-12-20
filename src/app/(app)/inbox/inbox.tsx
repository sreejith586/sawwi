"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { LocalTime } from "@/components/local-time";
import { buttonClass } from "@/components/ui";
import {
  addSenderToRulesAction,
  addSenderToSupplierAction,
  dismissThreadAction,
  findEmailsAction,
  keepThreadAction,
  newEmailAction,
  pullInboxAction,
  pullThisInAction,
  retryAllMissesAction,
  retryMissAction,
  saveInboxRulesAction,
  sendToAction,
} from "@/app/actions/inbox";
import { applyEmailPricesAction, approveDraftAction, discardDraftAction, draftReplyAction } from "@/app/actions/supplier-ordering";
import type { FoundEmail, InboxFilter, InboxView, PullInAs } from "@/lib/inbox/inbox";
import { DraftCard, Thread } from "../automation/supplier-ordering/mail";

// The Inbox (D-121). Threads (with supplier ordering's thread renderer and draft card) and, for
// each email and file, where it goes; what didn't come in with Try again; Find an email with Pull
// this in; the pull log; the rules. Everything is the signed-in user's own mailbox (D-115).

type Tab = "threads" | "missed" | "find" | "log" | "rules";

const input = "h-8 rounded-lg border border-border bg-surface px-2 text-sm text-foreground outline-none focus:border-foreground/40";
const REASON: Record<string, string> = {
  counterparty: "Known sender",
  thread: "A thread Sawwi sent in",
  ref: "Names one of Sawwi's refs",
  rule: "Matches your rules",
  candidate: "Possibly relevant",
  manual: "Pulled in by hand",
};
const KIND: Record<string, string> = { supplier: "Supplier", courier: "Courier", marketplace: "Marketplace or payments", contact: "Contact" };
type Who = "" | `s:${string}` | "courier" | "marketplace" | "contact";
const asOf = (w: Who): PullInAs => (w.startsWith("s:") ? { supplierId: w.slice(2) } : w ? { kind: w as "courier" | "marketplace" | "contact" } : null);

function WhoSelect({ view, value, onChange, label, none = "Nobody in particular" }: { view: InboxView; value: Who; onChange: (w: Who) => void; label: string; none?: string }) {
  return (
    <select aria-label={label} className={input} value={value} onChange={(e) => onChange(e.target.value as Who)}>
      <option value="">{none}</option>
      <optgroup label="Suppliers">
        {view.suppliers.map((s) => (
          <option key={s.id} value={`s:${s.id}`}>
            {s.name}
          </option>
        ))}
      </optgroup>
      <optgroup label="Other">
        <option value="courier">A courier</option>
        <option value="marketplace">A marketplace or payment provider</option>
        <option value="contact">A contact</option>
      </optgroup>
    </select>
  );
}

export function InboxWorkspace(props: { view: InboxView; filter: InboxFilter; tab: Tab; aiDrafts: "on" | "demo" | "off"; canEdit: boolean }) {
  const { view } = props;
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string>();
  const [info, setInfo] = useState<string>();
  const href = (q: Record<string, string | undefined>) => `/inbox?${new URLSearchParams(Object.entries({ tab: props.tab === "threads" ? undefined : props.tab, filter: props.filter === "all" ? undefined : props.filter, ...q }).filter(([, v]) => v) as [string, string][])}`;

  const act = <T,>(fn: () => Promise<{ result?: T; error?: string }>, done?: (r: T) => string | undefined) =>
    start(async () => {
      setError(undefined);
      setInfo(undefined);
      const r = await fn();
      if (r.error) return setError(r.error);
      setInfo(done?.(r.result as T));
    });

  if (!view.source)
    return (
      <p className="mt-6 rounded-xl border border-dashed border-border p-5 text-sm text-muted">
        <Link href="/settings/connections" className="text-brand underline underline-offset-2">
          Connect your own Gmail
        </Link>{" "}
        to see your work email here. Sawwi only fetches email from your suppliers, couriers, marketplaces and payment providers, in threads it sent, naming its refs, or matching your rules, and sends only what you approve.
      </p>
    );

  const last = view.lastPull;
  return (
    <div className="mt-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-3 shadow-sm">
        <div className="text-sm">
          <p className="font-medium">{view.source.address}</p>
          <p className="text-xs text-muted">
            {last ? (
              <>
                Last pulled <LocalTime iso={last.finishedAt ?? last.startedAt} /> ({last.trigger === "auto" ? "automatically" : "by hand"}) · {last.status === "failed" ? <span className="text-danger">failed: {last.error}</span> : `${last.imported} new, ${last.failed} didn't come in`}
              </>
            ) : (
              "Not pulled yet."
            )}{" "}
            · pulls itself every 15 minutes
          </p>
        </div>
        {props.canEdit && (
          <button
            type="button"
            className={buttonClass("primary")}
            disabled={busy}
            onClick={() =>
              act(
                () => pullInboxAction(),
                (r) => (r ? `${r.imported} new message${r.imported === 1 ? "" : "s"} from ${r.threads} thread${r.threads === 1 ? "" : "s"}.${r.routed ? ` ${r.routed} sent on to an automation.` : ""}${r.failed ? ` ${r.failed} didn't come in.` : ""}` : undefined),
              )
            }
          >
            {busy ? "Working…" : "Check mail now"}
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className="rounded-lg border border-danger bg-danger-soft px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      {info && (
        <p role="status" className="rounded-lg border border-success/40 bg-success-soft px-3 py-2 text-sm">
          {info}
        </p>
      )}

      <nav className="flex flex-wrap gap-1.5 border-b border-border pb-2" aria-label="Inbox sections">
        {(
          [
            ["threads", "Threads"],
            ["missed", `Didn't come in${view.misses.length ? ` (${view.misses.length})` : ""}`],
            ["find", "Find an email"],
            ["log", "Pull log"],
            ["rules", "Rules"],
          ] as [Tab, string][]
        ).map(([t, label]) => (
          <Link key={t} href={`/inbox${t === "threads" ? "" : `?tab=${t}`}`} aria-current={props.tab === t ? "page" : undefined} className={`rounded-full px-3 py-1 text-sm ${props.tab === t ? "bg-foreground text-background" : "text-muted hover:bg-surface-muted hover:text-foreground"}`}>
            {label}
          </Link>
        ))}
      </nav>

      {props.tab === "threads" && <Threads {...props} busy={busy} act={act} href={href} router={router} onError={setError} />}
      {props.tab === "missed" && <Missed view={view} canEdit={props.canEdit} busy={busy} act={act} />}
      {props.tab === "find" && <Find view={view} canEdit={props.canEdit} busy={busy} act={act} />}
      {props.tab === "log" && <Log view={view} />}
      {props.tab === "rules" && <Rules view={view} canEdit={props.canEdit} busy={busy} act={act} />}
    </div>
  );
}

type Act = <T>(fn: () => Promise<{ result?: T; error?: string }>, done?: (r: T) => string | undefined) => void;
const wrap = (p: Promise<{ error?: string }>) => p.then((r) => ({ error: r.error, result: undefined }));

function Threads(props: { view: InboxView; filter: InboxFilter; aiDrafts: "on" | "demo" | "off"; canEdit: boolean; busy: boolean; act: Act; href: (q: Record<string, string | undefined>) => string; router: ReturnType<typeof useRouter>; onError: (e?: string) => void }) {
  const { view, act } = props;
  const t = view.thread;
  const [composing, setComposing] = useState(false);
  const [toSupplier, setToSupplier] = useState("");
  const [toAddress, setToAddress] = useState("");
  const [subject, setSubject] = useState("");
  const [keepAs, setKeepAs] = useState<Who>("");
  const drafts = t ? t.drafts : view.newDrafts;
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ["all", "All"],
              ["unread", "Unread"],
              ["to_send", "To send on"],
              ["possible", "Possibly relevant"],
            ] as [InboxFilter, string][]
          ).map(([f, label]) => (
            <Link key={f} href={`/inbox${f === "all" ? "" : `?filter=${f}`}`} aria-pressed={props.filter === f} className={`h-7 rounded-full border px-2.5 text-xs leading-7 ${props.filter === f ? "border-foreground bg-foreground text-background" : "border-border bg-surface hover:bg-surface-muted"}`}>
              {label}
            </Link>
          ))}
          {props.canEdit && (
            <button type="button" className="ml-auto text-xs text-brand underline underline-offset-2" onClick={() => setComposing(!composing)}>
              New email
            </button>
          )}
        </div>
        {composing && (
          <div className="space-y-2 rounded-lg border border-border bg-surface p-3 text-sm">
            <select aria-label="To a supplier" className={`${input} w-full`} value={toSupplier} onChange={(e) => setToSupplier(e.target.value)}>
              <option value="">To an address…</option>
              {view.suppliers.map((s) => (
                <option key={s.id} value={s.id} disabled={!s.emails.length}>
                  {s.name} ({s.vendorNo}){s.emails.length ? "" : ": no email"}
                </option>
              ))}
            </select>
            {!toSupplier && <input aria-label="To" type="email" placeholder="name@company.com" className={`${input} w-full`} value={toAddress} onChange={(e) => setToAddress(e.target.value)} />}
            <input aria-label="Subject" placeholder="Subject" className={`${input} w-full`} value={subject} onChange={(e) => setSubject(e.target.value)} />
            <button
              type="button"
              className={buttonClass("secondary")}
              disabled={props.busy || (!toSupplier && !toAddress.trim()) || !subject.trim()}
              onClick={() =>
                act(
                  () => newEmailAction(toSupplier ? { supplierId: toSupplier } : { address: toAddress }, subject),
                  () => {
                    setComposing(false);
                    setSubject("");
                    return "Draft started: write it (or Rewrite… it), then approve and send.";
                  },
                )
              }
            >
              Start the draft
            </button>
          </div>
        )}
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
          {view.threads.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted">Nothing here yet.</li>}
          {view.threads.map((x) => (
            <li key={x.threadId}>
              <Link href={props.href({ thread: x.threadId })} aria-current={t?.threadId === x.threadId ? "true" : undefined} className={`block px-3 py-2 hover:bg-surface-muted ${t?.threadId === x.threadId ? "bg-surface-muted" : ""}`}>
                <p className="flex items-center gap-2 text-sm">
                  <span className={`min-w-0 flex-1 truncate ${x.unread ? "font-semibold" : "font-medium"}`}>{x.counterparty?.name || x.latestFrom}</span>
                  <span className="shrink-0 text-[11px] text-muted">
                    <LocalTime iso={x.latestAt} />
                  </span>
                </p>
                <p className={`truncate text-xs ${x.unread ? "text-foreground" : "text-muted"}`}>{x.subject || "(no subject)"}</p>
                <p className="truncate text-[11px] text-muted">{x.snippet}</p>
                <p className="mt-0.5 flex flex-wrap gap-1 text-[10px]">
                  {x.counterparty && <span className="rounded-full bg-surface-muted px-1.5">{KIND[x.counterparty.kind]}</span>}
                  {x.unread > 0 && <span className="rounded-full bg-info-soft px-1.5 text-info">{x.unread} unread</span>}
                  {x.toSend > 0 && <span className="rounded-full bg-warn-soft px-1.5 text-warn">{x.toSend} to send on</span>}
                  {x.pricesWaiting > 0 && <span className="rounded-full bg-warn-soft px-1.5 text-warn">prices to check</span>}
                  {x.reason === "candidate" && <span className="rounded-full bg-surface-muted px-1.5">possibly relevant</span>}
                  {x.attachments > 0 && <span className="rounded-full bg-surface-muted px-1.5">📎 {x.attachments}</span>}
                  {x.sentTo.slice(0, 2).map((s) => (
                    <span key={`${s.destination}-${s.label}`} className="rounded-full bg-success-soft px-1.5 text-success">
                      → {s.label}
                    </span>
                  ))}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      </div>

      <div className="min-w-0 space-y-3">
        {drafts.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium">
              Approve and send <span className="font-normal text-muted">· nothing goes out until you approve it</span>
            </p>
            {drafts
              .filter((d) => d.status !== "sent")
              .map((d) => (
                <DraftCard
                  key={`${d.id}-${d.updatedAt}`}
                  d={d}
                  aiDrafts={props.aiDrafts}
                  canEdit={props.canEdit}
                  canSend={Boolean(view.source)}
                  busy={props.busy}
                  onApprove={() => act(() => wrap(approveDraftAction(d.id)), () => `Sent to ${d.supplier || d.to.join(", ")}.`)}
                  onDiscard={() => act(() => wrap(discardDraftAction(d.id)))}
                  onError={props.onError}
                />
              ))}
          </div>
        )}
        {!t ? (
          <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted">Pick a thread to read it, reply, and send its files where they belong.</p>
        ) : (
          <div className="space-y-3 rounded-xl border border-border bg-surface p-4 shadow-sm">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-medium">{t.counterparty?.name || "Unknown sender"}</span>
              {t.counterparty && <span className="rounded-full bg-surface-muted px-1.5 py-0.5">{KIND[t.counterparty.kind]}</span>}
              {t.reason && <span className="rounded-full bg-surface-muted px-1.5 py-0.5">{REASON[t.reason] ?? t.reason}</span>}
              {t.roundId && (
                <Link href={`/automation/supplier-ordering?round=${t.roundId}&step=prices`} className="text-brand underline underline-offset-2">
                  Open its round
                </Link>
              )}
              {props.canEdit && (
                <span className="ml-auto flex flex-wrap items-center gap-2">
                  {t.reason === "candidate" && (
                    <>
                      <WhoSelect view={view} value={keepAs} onChange={setKeepAs} label="Who this thread is with" none="Keep as…" />
                      <button type="button" className={buttonClass("secondary")} disabled={props.busy || !keepAs} onClick={() => act(() => keepThreadAction(t.threadId, asOf(keepAs)), () => "Kept.")}>
                        Keep
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="text-muted underline underline-offset-2 hover:text-danger"
                    disabled={props.busy}
                    onClick={() =>
                      act(
                        () => dismissThreadAction(t.threadId),
                        () => {
                          props.router.push("/inbox");
                          return "Taken out of the Inbox.";
                        },
                      )
                    }
                  >
                    Not relevant
                  </button>
                </span>
              )}
            </div>
            <SendOn view={view} canEdit={props.canEdit} busy={props.busy} act={act} />
            <Thread
              t={{ threadId: t.threadId, subject: t.messages[0]?.subject ?? "", inRound: Boolean(t.roundId), messages: t.messages }}
              codes={t.codes}
              lines={t.lines}
              rfqId={t.rfqId}
              canEdit={props.canEdit}
              busy={props.busy}
              onUse={(id) => act(() => wrap(applyEmailPricesAction(id)), () => "Prices added to the supplier's quotes.")}
              onReply={(id) => act(() => wrap(draftReplyAction(id)), () => "Reply drafted above: check it, then approve and send.")}
            />
          </div>
        )}
      </div>
    </div>
  );
}

/** Each email's and file's destination: what Sawwi sent where (and whether on its own), and "Send to …" for the rest. */
function SendOn({ view, canEdit, busy, act }: { view: InboxView; canEdit: boolean; busy: boolean; act: Act }) {
  const t = view.thread!;
  const [pick, setPick] = useState<Record<string, string>>({});
  const rows = t.messages
    .filter((m) => !m.outgoing)
    .flatMap((m) => {
      const r = t.routing[m.messageId];
      const items = [...(r?.suggestions ?? []).map((s) => s.attachment), ...m.attachments.map((a) => a.name)];
      return [...new Set(items)].map((file) => ({ m, file, s: r?.suggestions.find((x) => x.attachment === file), routes: (r?.routes ?? []).filter((x) => x.attachment === file) }));
    });
  const linked = Object.values(t.routing).flatMap((r) => r.routes.filter((x) => x.status === "linked"));
  if (rows.length === 0 && linked.length === 0) return null;
  const nameOf = (id: string) => view.destinations.find((d) => d.id === id)?.label ?? id;
  return (
    <div className="rounded-lg border border-border bg-surface-muted/40 p-3 text-xs">
      <p className="mb-1.5 text-sm font-medium">Where it goes</p>
      <ul className="space-y-1.5">
        {linked.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-2">
            <span className="text-muted">This thread is about</span>
            {r.records.map((x) => (
              <Link key={x.id} href={x.href} className="text-brand underline underline-offset-2">
                {x.label}
              </Link>
            ))}
          </li>
        ))}
        {rows.map(({ m, file, s, routes }) => {
          const key = `${m.messageId}|${file}`;
          const done = routes.filter((x) => x.status === "done");
          const failed = routes.find((x) => x.status === "failed");
          const options = view.destinations.filter((d) => (d.takes === "file") === Boolean(file));
          const chosen = pick[key] ?? s?.destination ?? "";
          return (
            <li key={key} className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 max-w-[16rem] truncate font-medium">{file ? `📎 ${file}` : `✉ ${m.subject || "the email"}`}</span>
              {done.map((x) => (
                <span key={x.id} className="flex flex-wrap items-center gap-1">
                  <span className="text-success">→ {nameOf(x.destination)}</span>
                  {x.records.map((rec) => (
                    <Link key={rec.id} href={rec.href} className="text-brand underline underline-offset-2">
                      {rec.label}
                    </Link>
                  ))}
                  <span className="text-muted">({x.auto ? "sent on its own: a known sender and the right kind of file" : "sent by hand"})</span>
                </span>
              ))}
              {done.length === 0 && s && <span className="text-muted">Suggested: {s.label}. {s.why}</span>}
              {failed && done.length === 0 && <span className="text-danger">Couldn&apos;t: {failed.error}</span>}
              {canEdit && done.length === 0 && options.length > 0 && (
                <span className="ml-auto flex items-center gap-1.5">
                  <select aria-label={`Destination for ${file || m.subject}`} className={`${input} h-7 text-xs`} value={chosen} onChange={(e) => setPick({ ...pick, [key]: e.target.value })}>
                    <option value="">Send to…</option>
                    {options.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                  <button type="button" className={buttonClass("secondary")} disabled={busy || !chosen} onClick={() => act(() => sendToAction(m.messageId, chosen, file), (recs) => `Sent to ${nameOf(chosen)}: ${recs?.map((x) => x.label).join(", ") || "done"}. It waits there for review.`)}>
                    Send
                  </button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[11px] text-muted">Sending makes a draft or an item to review there; nothing is approved or pushed from here.</p>
    </div>
  );
}

function Missed({ view, canEdit, busy, act }: { view: InboxView; canEdit: boolean; busy: boolean; act: Act }) {
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">Email that matched but couldn&apos;t be read in, and files that couldn&apos;t be sent on, with the reason. Try again once the cause is fixed (often a passing Gmail error).</p>
      {view.misses.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted">Everything that matched came in.</p>
      ) : (
        <>
          {canEdit && (
            <button type="button" className={buttonClass("secondary")} disabled={busy} onClick={() => act(() => retryAllMissesAction(), (r) => (r ? `${r.ok} came in, ${r.failed} still didn't.` : undefined))}>
              Try all again
            </button>
          )}
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
            {view.misses.map((m) => (
              <li key={m.item} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{m.kind === "thread" ? m.label || `A thread (${m.threadId})` : m.label}</p>
                  <p className="text-xs text-danger">{m.reason}</p>
                  <p className="text-[11px] text-muted">
                    {m.attempts} attempt{m.attempts === 1 ? "" : "s"} · last <LocalTime iso={m.lastAt} />
                    {m.kind !== "thread" && (
                      <>
                        {" · "}
                        <Link href={`/inbox?thread=${encodeURIComponent(m.threadId)}`} className="underline underline-offset-2">
                          open the thread
                        </Link>
                      </>
                    )}
                  </p>
                </div>
                {canEdit && (
                  <button type="button" className={buttonClass("secondary")} disabled={busy} onClick={() => act(() => retryMissAction(m.item), (r) => (r?.ok ? "It came in." : `Still didn't come in: ${r?.reason}`))}>
                    Try again
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

type Offer = { sender: string; supplier?: { id: string; name: string }; kind?: "courier" | "marketplace" | "contact" };

function Find({ view, canEdit, busy, act }: { view: InboxView; canEdit: boolean; busy: boolean; act: Act }) {
  const [q, setQ] = useState({ from: "", subject: "", text: "", after: "", before: "" });
  const [found, setFound] = useState<{ query: string; results: FoundEmail[] } | null>(null);
  const [whoFor, setWhoFor] = useState<Record<string, Who>>({});
  const [offer, setOffer] = useState<Offer | null>(null);
  const [whole, setWhole] = useState(false);
  const defaultWho = (r: FoundEmail): Who => (r.counterparty?.supplierId ? `s:${r.counterparty.supplierId}` : r.counterparty && r.counterparty.kind !== "supplier" ? r.counterparty.kind : "");
  const domain = (e: string) => e.split("@")[1] ?? e;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">If an email didn&apos;t come in, look for it in your mailbox and pull it in. This searches your mailbox live (read only) for what you type, and nothing is imported until you choose.</p>
      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-surface p-3">
        {(
          [
            ["from", "From (address or domain)", "w-56"],
            ["subject", "Subject words", "w-48"],
            ["text", "Words in the email", "w-48"],
          ] as const
        ).map(([k, label, w]) => (
          <label key={k} className="text-xs">
            <span className="block text-muted">{label}</span>
            <input className={`${input} ${w}`} value={q[k]} onChange={(e) => setQ({ ...q, [k]: e.target.value })} />
          </label>
        ))}
        <label className="text-xs">
          <span className="block text-muted">After</span>
          <input type="date" className={input} value={q.after} onChange={(e) => setQ({ ...q, after: e.target.value })} />
        </label>
        <label className="text-xs">
          <span className="block text-muted">Before</span>
          <input type="date" className={input} value={q.before} onChange={(e) => setQ({ ...q, before: e.target.value })} />
        </label>
        <button type="button" className={buttonClass("primary")} disabled={busy} onClick={() => act(() => findEmailsAction(q), (r) => (setFound(r ?? null), r ? `${r.results.length} found.` : undefined))}>
          Find
        </button>
      </div>
      {offer && canEdit && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-info/40 bg-info-soft px-3 py-2 text-sm">
          {offer.supplier ? (
            <>
              {offer.sender} isn&apos;t on {/s$/i.test(offer.supplier.name) ? `${offer.supplier.name}'` : `${offer.supplier.name}'s`} list. Add it, so future pulls bring its email in?
              <button type="button" className={buttonClass("secondary")} disabled={busy} onClick={() => act(() => addSenderToSupplierAction(offer.supplier!.id, offer.sender), () => (setOffer(null), `${offer.sender} added to ${offer.supplier!.name}.`))}>
                Add {offer.sender}
              </button>
            </>
          ) : (
            <>
              The rules don&apos;t know {offer.sender}. Add it to the Inbox rules as {offer.kind === "courier" ? "a courier" : offer.kind === "marketplace" ? "a marketplace or payment provider" : "a contact"}, so future pulls bring its email in?
              <label className="flex items-center gap-1 text-xs">
                <input type="checkbox" checked={whole} onChange={(e) => setWhole(e.target.checked)} /> all of {domain(offer.sender)}
              </label>
              <button type="button" className={buttonClass("secondary")} disabled={busy} onClick={() => act(() => addSenderToRulesAction(offer.kind ?? "contact", whole ? domain(offer.sender) : offer.sender), () => (setOffer(null), "Added to the Inbox rules."))}>
                Add to the rules
              </button>
            </>
          )}
          <button type="button" className="text-xs text-muted underline underline-offset-2" onClick={() => setOffer(null)}>
            Not now
          </button>
        </div>
      )}
      {found && (
        <div>
          <p className="font-mono text-[11px] text-muted">Searched: {found.query}</p>
          <ul className="mt-1 divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
            {found.results.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted">Nothing matches.</li>}
            {found.results.map((r) => (
              <li key={r.threadId} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {r.fromName || r.from} <span className="text-xs font-normal text-muted">· {r.from}</span>
                  </p>
                  <p className="truncate text-xs">{r.subject}</p>
                  <p className="truncate text-[11px] text-muted">
                    <LocalTime iso={r.date} /> · {r.snippet}
                    {r.attachments.length ? ` · 📎 ${r.attachments.join(", ")}` : ""}
                  </p>
                </div>
                {r.imported ? (
                  <Link href={`/inbox?thread=${encodeURIComponent(r.threadId)}`} className="text-xs text-success underline underline-offset-2">
                    In your Inbox
                  </Link>
                ) : (
                  canEdit && (
                    <span className="flex items-center gap-2">
                      <WhoSelect view={view} value={whoFor[r.threadId] ?? defaultWho(r)} onChange={(w) => setWhoFor({ ...whoFor, [r.threadId]: w })} label={`Who ${r.subject} is from`} />
                      <button
                        type="button"
                        className={buttonClass("secondary")}
                        disabled={busy}
                        onClick={() => {
                          const who = whoFor[r.threadId] ?? defaultWho(r);
                          act(
                            () => pullThisInAction(r.threadId, asOf(who)),
                            (out) => {
                              setFound({ ...found, results: found.results.map((x) => (x.threadId === r.threadId ? { ...x, imported: true } : x)) });
                              if (out && out.sender && !out.senderKnown) {
                                const c = out.counterparty;
                                setWhole(false);
                                setOffer(c?.kind === "supplier" && c.supplierId ? { sender: out.sender, supplier: { id: c.supplierId, name: c.name } } : { sender: out.sender, kind: c && c.kind !== "supplier" ? c.kind : "contact" });
                              }
                              return out ? `Pulled in ${out.imported} message${out.imported === 1 ? "" : "s"}.${out.routed ? ` ${out.routed} sent on to an automation.` : ""}` : undefined;
                            },
                          );
                        }}
                      >
                        Pull this in
                      </button>
                    </span>
                  )
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Log({ view }: { view: InboxView }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
      <table className="w-full min-w-[760px] text-xs">
        <thead className="bg-surface-muted text-left text-muted">
          <tr>
            {["When", "How", "Window from", "Threads", "Fetched", "New", "Already in", "Didn't come in", "Searches"].map((h) => (
              <th key={h} className="px-3 py-1.5 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {view.syncs.map((s) => (
            <tr key={s.id} className="border-t border-border align-top">
              <td className="px-3 py-1.5">
                <LocalTime iso={s.startedAt} />
                {s.status === "failed" && <span className="block text-danger">{s.error}</span>}
              </td>
              <td className="px-3 py-1.5">{s.trigger === "auto" ? "Automatic" : s.trigger === "retry" ? "Try again" : s.trigger === "pull_in" ? "Pulled in by hand" : "Check mail"}</td>
              <td className="px-3 py-1.5">{s.windowFrom.slice(0, 10)}</td>
              <td className="px-3 py-1.5 tabular-nums">{s.threads}</td>
              <td className="px-3 py-1.5 tabular-nums">{s.fetched}</td>
              <td className="px-3 py-1.5 tabular-nums">{s.imported}</td>
              <td className="px-3 py-1.5 tabular-nums">{s.skipped}</td>
              <td className={`px-3 py-1.5 tabular-nums ${s.failed ? "text-danger" : ""}`}>{s.failed}</td>
              <td className="max-w-md px-3 py-1.5 font-mono text-[10px] text-muted">{s.queries.join(" | ")}</td>
            </tr>
          ))}
          {view.syncs.length === 0 && (
            <tr>
              <td colSpan={9} className="px-3 py-6 text-center text-muted">
                No pulls yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function Rules({ view, canEdit, busy, act }: { view: InboxView; canEdit: boolean; busy: boolean; act: Act }) {
  const j = (xs: string[]) => xs.join(", ");
  const [r, setR] = useState({ couriers: j(view.rules.couriers), marketplaces: j(view.rules.marketplaces), domains: j(view.rules.domains), addresses: j(view.rules.addresses), terms: j(view.rules.terms), labels: j(view.rules.labels) });
  const [wellKnown, setWellKnown] = useState(view.rules.wellKnown);
  return (
    <div className="space-y-3 text-sm">
      <div className="rounded-xl border border-border bg-surface p-4 text-xs text-muted">
        <p className="font-medium text-foreground">What comes in</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-4">
          <li>Email from or to your suppliers&apos; addresses, and their own domains (never free-mail ones like gmail.com). Suppliers are on Supplier ordering → Suppliers.</li>
          <li>Email from the couriers, marketplaces, payment providers and contacts below.</li>
          <li>Remittance and settlement email from well-known couriers, marketplaces and payment providers (Aramex, SMSA, Amazon, Noon, Stripe, Tabby and others), only when it has a file or names a remittance, settlement or payout, so their marketing never comes in.</li>
          <li>Threads Sawwi sent in, and email naming one of Sawwi&apos;s refs of the last 60 days: price request codes, PO refs, COD batch numbers, settlement ids, invoice numbers.</li>
          <li>Possibly relevant: anyone else&apos;s email with a PDF or spreadsheet and a word like invoice, remittance, settlement or quotation. It comes in marked so, for you to keep or take out.</li>
        </ul>
        <p className="mt-2">These run as Gmail searches, so nothing else in your mailbox is ever fetched. Every pull overlaps the last by two days, so a late email isn&apos;t skipped.</p>
      </div>
      {(
        [
          ["couriers", "Couriers (COD remittances)", "addresses or domains, e.g. cod@fastbox.ae, fastbox.ae"],
          ["marketplaces", "Marketplaces and payment providers (settlements)", "e.g. payouts@shop.com, paymob.com"],
          ["domains", "Other domains", "e.g. our-agent.com"],
          ["addresses", "Other addresses", "e.g. ahmed@agent.com"],
          ["terms", "Words or phrases", "e.g. tender, statement of account"],
          ["labels", "Gmail labels", "e.g. Finance, Suppliers"],
        ] as const
      ).map(([k, label, ph]) => (
        <label key={k} className="block">
          <span className="block text-xs font-medium">{label}</span>
          <input className={`${input} mt-1 w-full max-w-xl`} placeholder={ph} disabled={!canEdit} value={r[k]} onChange={(e) => setR({ ...r, [k]: e.target.value })} />
        </label>
      ))}
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" disabled={!canEdit} checked={wellKnown} onChange={(e) => setWellKnown(e.target.checked)} />
        Also look for remittance and settlement files from well-known couriers, marketplaces and payment providers
      </label>
      <p className="text-xs text-muted">The rules are the workspace&apos;s: everyone&apos;s Inbox uses them, each on their own mailbox.</p>
      {canEdit && (
        <button type="button" className={buttonClass("secondary")} disabled={busy} onClick={() => act(() => saveInboxRulesAction({ ...r, wellKnown }), () => "Rules saved; the next pull uses them.")}>
          Save rules
        </button>
      )}
    </div>
  );
}
