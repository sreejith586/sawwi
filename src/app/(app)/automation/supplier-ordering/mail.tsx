"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { LocalTime } from "@/components/local-time";
import { buttonClass } from "@/components/ui";
import { approveDraftAction, discardDraftAction, draftMailAction, draftReplyAction, editDraftAction, rewriteDraftAction, syncMailAction, applyEmailPricesAction, restoreTemplateAction } from "@/app/actions/supplier-ordering";
import type { MailView, ThreadView } from "@/lib/automation/supplier-ordering/mail";
import { lineRef } from "@/lib/automation/supplier-ordering/rfq";
import type { Draft, Round } from "@/lib/automation/supplier-ordering/store";

// Supplier email (D-114), on steps 2 and 4: the connected mailbox's threads with each supplier,
// the drafts Sawwi wrote waiting in "Approve and send", and what Sawwi read from the replies
// (returned sheets straight in; prices written in the email, by AI, for a person to check and
// use). Nothing is sent until someone clicks Approve and send on that draft.

const qty = (n: number) => (Math.round(n * 1000) / 1000).toLocaleString("en-US");
const input = "rounded-lg border border-border bg-surface px-2 text-sm text-foreground outline-none focus:border-foreground/40";

const KIND: Record<Draft["kind"], string> = { rfq: "Price request", follow_up: "Follow-up", order: "Order", reply: "Reply" };

export function MailPanel(props: { round: Round; view: MailView; step: "prices" | "orders"; canEdit: boolean; onError: (e?: string) => void }) {
  const { round, view } = props;
  const [busy, start] = useTransition();
  const [info, setInfo] = useState<string>();
  const open = view.drafts.filter((d) => d.status === "draft" || d.status === "failed" || d.status === "sending");
  const sent = view.drafts.filter((d) => d.status === "sent").slice(-5).reverse();

  const act = (fn: () => Promise<{ error?: string } & Record<string, unknown>>, done?: (r: Record<string, unknown>) => string | undefined) =>
    start(async () => {
      props.onError(undefined);
      setInfo(undefined);
      const r = await fn();
      if (r.error) return props.onError(r.error);
      setInfo(done?.(r));
    });

  const draft = (kind: "rfq" | "follow_up" | "order") =>
    act(
      () => draftMailAction(round.id, kind),
      (r) => {
        const d = Number(r.drafted ?? 0);
        const none = (r.noEmail as string[] | undefined) ?? [];
        return `${d ? `${d} draft${d === 1 ? "" : "s"} ready below to check and approve.` : "Nothing new to draft."}${none.length ? ` No email address for ${none.join(", ")}.` : ""}`;
      },
    );

  const noMailbox = !view.source;
  // Without your own Gmail (D-115) there's nothing of yours to read; teammates' drafts still show.
  if (noMailbox && open.length === 0 && sent.length === 0)
    return (
      <section aria-label="Supplier email" className="rounded-xl border border-dashed border-border px-4 py-3 text-sm">
        <p className="font-medium">Supplier email</p>
        <p className="mt-1 text-xs text-muted">
          <Link href="/settings/connections" className="underline underline-offset-2 hover:text-foreground">
            Connect your own Gmail
          </Link>{" "}
          to see your threads with suppliers here (their sheets go straight in) and send price requests and orders from your address, each only after you approve it.
        </p>
      </section>
    );

  return (
    <section aria-label="Supplier email" className="space-y-3 rounded-xl border border-border bg-surface p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-medium">Supplier email</p>
          <p className="text-xs text-muted">
            {view.source ? (
              <>
                Your mailbox: {view.source.address}
                {view.source.demo ? " · the demo's suppliers answer what you send them" : ""}
              </>
            ) : (
              <>
                You haven&apos;t connected your Gmail, so you can&apos;t send these drafts from it.{" "}
                <Link href="/settings/connections" className="underline underline-offset-2 hover:text-foreground">
                  Connect your Gmail
                </Link>
                , or use Email N suppliers or Sent it myself above.
              </>
            )}
          </p>
        </div>
        {props.canEdit && (
          <div className="flex flex-wrap gap-2">
            {props.step === "prices" ? (
              <>
                <button type="button" className={buttonClass("secondary")} disabled={busy} onClick={() => draft("rfq")}>
                  Draft price requests
                </button>
                <button type="button" className={buttonClass("secondary")} disabled={busy} onClick={() => draft("follow_up")}>
                  Draft follow-ups
                </button>
              </>
            ) : (
              <button type="button" className={buttonClass("secondary")} disabled={busy} onClick={() => draft("order")}>
                Draft order emails
              </button>
            )}
            <button
              type="button"
              className={buttonClass("secondary")}
              disabled={busy || noMailbox}
              title={noMailbox ? "Connect your Gmail first" : undefined}
              onClick={() =>
                act(
                  () => syncMailAction(round.id),
                  (r) => {
                    const x = r.result as { newMessages: number; sheets: number; aiRead: number; notes: string[] };
                    return [`${x.newMessages} new message${x.newMessages === 1 ? "" : "s"}.`, x.sheets ? `${x.sheets} returned sheet${x.sheets === 1 ? "" : "s"} read in.` : "", x.aiRead ? `${x.aiRead} email${x.aiRead === 1 ? "" : "s"} with prices in the text, read for you to check.` : "", ...x.notes].filter(Boolean).join(" ");
                  },
                )
              }
            >
              {busy ? "Working…" : "Check mail"}
            </button>
          </div>
        )}
      </div>

      {info && (
        <p role="status" className="rounded-lg border border-success/40 bg-success-soft px-3 py-2 text-sm">
          {info}
        </p>
      )}

      <div>
        <p className="text-sm font-medium">
          Approve and send <span className="font-normal text-muted">· {open.length ? `${open.length} waiting` : "nothing waiting"} · nothing goes out until you approve it</span>
        </p>
        <div className="mt-2 space-y-2">
          {open.map((d) => (
            <DraftCard key={`${d.id}-${d.updatedAt}`} d={d} aiDrafts={view.aiDrafts} canEdit={props.canEdit} canSend={!noMailbox} busy={busy} onApprove={() => act(() => approveDraftAction(d.id), () => `Sent to ${d.supplier}.`)} onDiscard={() => act(() => discardDraftAction(d.id))} onError={props.onError} />
          ))}
          {sent.length > 0 && (
            <ul className="space-y-0.5 text-xs text-muted">
              {sent.map((d) => (
                <li key={d.id}>
                  ✓ {KIND[d.kind]} to {d.supplier} sent <LocalTime iso={d.sentAt!} /> by {d.sentBy || "a teammate"}
                  {d.sentFrom ? ` from ${d.sentFrom}` : ""}
                  {d.attachment ? ` with ${d.attachment.name}` : ""}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="space-y-2">
        {view.suppliers.map((s) => (
          <details key={s.supplierId} className="rounded-lg border border-border" open={s.threads.some((t) => t.inRound)}>
            <summary className="cursor-pointer px-3 py-2 text-sm">
              <span className="font-medium">{s.name}</span>{" "}
              <span className="text-xs text-muted">
                · {s.vendorNo} · {s.emails.join(", ") || "no email"} · {s.threads.length ? `${s.threads.length} thread${s.threads.length === 1 ? "" : "s"}` : "no mail yet"}
              </span>
            </summary>
            <div className="space-y-3 border-t border-border px-3 py-2">
              {s.threads.length === 0 && <p className="text-xs text-muted">Nothing in the last 30 days. Check mail after sending.</p>}
              {s.threads.map((t) => (
                <Thread key={t.threadId} t={t} codes={view.codes} lines={view.lines} rfqId={s.rfqId} inboxLink canEdit={props.canEdit} busy={busy} onUse={(id) => act(() => applyEmailPricesAction(id), () => "Prices added to the supplier's quotes.")} onReply={(id) => act(() => draftReplyAction(id), () => "Reply drafted above, ready to write and approve.")} />
              ))}
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}

export function DraftCard(props: { d: MailView["drafts"][number]; aiDrafts: MailView["aiDrafts"]; canEdit: boolean; canSend: boolean; busy: boolean; onApprove: () => void; onDiscard: () => void; onError: (e?: string) => void }) {
  const { d } = props;
  const [asking, setAsking] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [working, work] = useTransition();
  const rewrite = () =>
    work(async () => {
      const r = await rewriteDraftAction(d.id, instruction);
      props.onError(r.error);
      if (!r.error) setAsking(false);
    });
  const backToTemplate = () => work(async () => props.onError((await restoreTemplateAction(d.id)).error));
  const [editing, setEditing] = useState(false);
  const [to, setTo] = useState(d.to.join(", "));
  const [subject, setSubject] = useState(d.subject);
  const [body, setBody] = useState(d.body);
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      const r = await editDraftAction(d.id, { to, subject, body });
      props.onError(r.error);
      if (!r.error) setEditing(false);
    });
  return (
    <div className={`rounded-lg border px-3 py-2 text-sm ${d.status === "failed" ? "border-danger/50 bg-danger-soft" : "border-border"}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p>
            <span className="mr-1.5 rounded-full bg-surface-muted px-1.5 py-0.5 text-[11px] font-medium">{KIND[d.kind]}</span>
            <span className="font-medium">{d.supplier}</span> <span className="text-xs text-muted">· to {d.to.join(", ")}</span>
          </p>
          <p className="mt-0.5 truncate text-xs">{d.subject}</p>
          <p className="text-[11px] text-muted">
            {d.attachment ? <span className="font-mono">📎 {d.attachment.name}</span> : "No attachment"}
            {d.threadId ? " · in the supplier's thread" : " · new thread"}
          </p>
          {d.status === "failed" && <p className="text-xs text-danger">Not sent: {d.error}</p>}
          <p className="mt-0.5 text-[11px]">
            {d.author === "ai" ? (
              <span className="rounded-full bg-info-soft px-1.5 py-0.5 font-medium text-info">Written by AI: check it against the sheet</span>
            ) : d.author === "demo" ? (
              <span className="rounded-full bg-info-soft px-1.5 py-0.5 font-medium text-info">Written by the demo&apos;s sample writer</span>
            ) : (
              <span className="text-muted">Template</span>
            )}
            {d.aiNote && <span className="ml-1.5 text-muted">{d.aiNote}</span>}
          </p>
        </div>
        {props.canEdit && d.status !== "sending" && (
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <button type="button" className="text-brand underline underline-offset-2" onClick={() => setEditing(!editing)}>
              {editing ? "Close" : "Read and edit"}
            </button>
            <button type="button" className="text-muted underline underline-offset-2 hover:text-danger" disabled={props.busy} onClick={props.onDiscard}>
              Discard
            </button>
            <button
              type="button"
              className={buttonClass("primary")}
              disabled={props.busy || editing || !props.canSend}
              title={!props.canSend ? "Connect your Gmail to send from it" : editing ? "Save your changes first" : undefined}
              onClick={props.onApprove}
            >
              Approve and send
            </button>
          </div>
        )}
        {d.status === "sending" && <span className="text-xs text-muted">Sending…</span>}
      </div>
      {props.canEdit && (d.status === "draft" || d.status === "failed") && (d.author !== "template" || props.aiDrafts !== "off") && (
        <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs">
          {d.author !== "template" && d.templateBody && (
            <button type="button" className="text-muted underline underline-offset-2 hover:text-foreground" disabled={working || props.busy} onClick={backToTemplate}>
              Use the template instead
            </button>
          )}
          {props.aiDrafts !== "off" && d.facts && !asking && (
            <button type="button" className="text-brand underline underline-offset-2" disabled={working || props.busy} onClick={() => setAsking(true)}>
              Rewrite…
            </button>
          )}
          {asking && (
            <span className="flex flex-wrap items-center gap-2">
              <input
                aria-label="How to rewrite it"
                className={`${input} h-8 w-72`}
                placeholder="e.g. more formal, ask for delivery by Thursday"
                value={instruction}
                maxLength={300}
                onChange={(e) => setInstruction(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && instruction.trim() && rewrite()}
              />
              <button type="button" className={buttonClass("secondary")} disabled={working || !instruction.trim()} onClick={rewrite}>
                {working ? "Rewriting…" : "Rewrite"}
              </button>
              <button type="button" className="text-muted underline underline-offset-2" disabled={working} onClick={() => setAsking(false)}>
                Cancel
              </button>
            </span>
          )}
        </div>
      )}
      {editing && (
        <div className="mt-2 space-y-2">
          <input aria-label="To" className={`${input} h-8 w-full`} value={to} onChange={(e) => setTo(e.target.value)} />
          <input aria-label="Subject" className={`${input} h-8 w-full`} value={subject} onChange={(e) => setSubject(e.target.value)} />
          <textarea aria-label="Message" className={`${input} min-h-48 w-full py-1.5 font-mono text-xs`} value={body} onChange={(e) => setBody(e.target.value)} />
          <button type="button" className={buttonClass("secondary")} disabled={pending} onClick={save}>
            {pending ? "Saving…" : "Save draft"}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * One thread's messages, sheets read in, and AI-read prices: the one renderer, used by the round's
 * mail panel and the Inbox (D-121).
 */
export function Thread({ t, codes, lines, rfqId, canEdit, busy, onUse, onReply, inboxLink }: { t: Pick<ThreadView, "threadId" | "subject" | "inRound" | "messages">; codes: Record<string, string>; lines: MailView["lines"]; rfqId: string | null; canEdit: boolean; busy: boolean; onUse: (id: string) => void; onReply: (id: string) => void; inboxLink?: boolean }) {
  const code = rfqId ? codes[rfqId] : undefined;
  const line = (no: number) => lines.find((l) => l.no === no);
  return (
    <div>
      <p className="text-sm font-medium">
        {t.subject || "(no subject)"} {t.inRound && <span className="ml-1 rounded-full bg-info-soft px-1.5 py-0.5 text-[11px] font-medium text-info">This round</span>}
        {inboxLink && (
          <Link href={`/inbox?thread=${encodeURIComponent(t.threadId)}`} className="ml-2 text-xs font-normal text-brand underline underline-offset-2">
            Open in Inbox
          </Link>
        )}
      </p>
      <ol className="mt-1 space-y-2 border-l-2 border-border pl-3">
        {t.messages.map((m) => (
          <li key={m.messageId} className="text-xs">
            <p className="text-muted">
              <span className="font-medium text-foreground">{m.outgoing ? "You" : m.fromName || m.from}</span> · <LocalTime iso={m.sentAt} />
              {canEdit && !m.outgoing && (
                <>
                  {" · "}
                  <button type="button" className="text-brand underline underline-offset-2" disabled={busy} onClick={() => onReply(m.messageId)}>
                    Reply
                  </button>
                </>
              )}
            </p>
            <Body text={m.body} />
            {m.attachments.length > 0 && (
              <ul className="mt-1 flex flex-wrap gap-1.5">
                {m.attachments.map((a) => {
                  const r = m.results?.find((x) => x.file === a.name);
                  return (
                    <li key={a.id} className={`rounded border px-1.5 py-0.5 font-mono text-[11px] ${r?.error ? "border-danger/40 text-danger" : r ? "border-success/40" : "border-border text-muted"}`} title={r?.error}>
                      📎 {a.name}
                      {r && !r.error ? ` · read: ${r.priced} of ${r.lines} lines priced` : r?.error ? " · not read" : ""}
                    </li>
                  );
                })}
              </ul>
            )}
            {m.ai && (
              <div className={`mt-1.5 rounded-lg border px-2.5 py-2 ${m.ai.status === "read" ? "border-warn/40 bg-warn-soft" : "border-border bg-surface-muted"}`}>
                {m.ai.status === "read" ? (
                  <>
                    <p className="font-medium">
                      Prices read from this email {m.ai.model === "demo" ? "(demo reader)" : "by AI"}: check them against the email before using them.
                    </p>
                    <table className="mt-1 w-full">
                      <tbody>
                        {m.ai.quotes.map((q) => {
                          const l = line(q.lineNo);
                          return (
                            <tr key={q.lineNo}>
                              <td className="pr-2 font-mono text-[11px] text-muted">{code ? lineRef(code, q.lineNo) : q.lineNo}</td>
                              <td className="pr-2">
                                {l?.description || l?.itemNo} <span className="text-muted">({l?.location || "no location"})</span>
                              </td>
                              <td className="pr-2 text-right tabular-nums">
                                {q.unitPrice} {q.currency}
                              </td>
                              <td className="text-muted">
                                {[q.qty !== null ? `has ${qty(q.qty)}` : "", q.moq ? `min ${qty(q.moq)}` : "", q.validUntil ? `to ${q.validUntil}` : ""].filter(Boolean).join(" · ")}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    {m.ai.notes && <p className="mt-1 text-muted">{m.ai.notes}</p>}
                    {m.ai.appliedAt ? (
                      <p className="mt-1 text-success">✓ Used as this supplier&apos;s prices.</p>
                    ) : (
                      canEdit && (
                        <button type="button" className={`${buttonClass("secondary")} mt-1.5`} disabled={busy} onClick={() => onUse(m.messageId)}>
                          Use these {m.ai.quotes.length} prices
                        </button>
                      )
                    )}
                  </>
                ) : (
                  <p className="text-muted">{m.ai.status === "not_prices" ? "No prices found in this email." : m.ai.notes}</p>
                )}
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

function Body({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  const long = text.length > 600;
  return (
    <div className="mt-0.5">
      <p className="whitespace-pre-wrap break-words text-foreground">{all || !long ? text : `${text.slice(0, 600)}…`}</p>
      {long && (
        <button type="button" className="text-brand underline underline-offset-2" onClick={() => setAll(!all)}>
          {all ? "Less" : "More"}
        </button>
      )}
    </div>
  );
}
