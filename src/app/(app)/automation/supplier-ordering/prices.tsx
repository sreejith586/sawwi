"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useMemo, useRef, useState, useTransition } from "react";
import { LocalTime } from "@/components/local-time";
import { buttonClass } from "@/components/ui";
import {
  addSupplierToRoundAction,
  emailRfqsAction,
  loadSampleRepliesAction,
  markRfqSentAction,
  removeRfqAction,
  removeSupplierAction,
  saveQuotesAction,
  saveSupplierAction,
  undoRfqSentAction,
} from "@/app/actions/supplier-ordering";
import { fileName } from "@/lib/automation/supplier-ordering/files";
import type { PricingView } from "@/lib/automation/supplier-ordering/pricing";
import { lineRef, type Quote, type RfqLine } from "@/lib/automation/supplier-ordering/rfq";
import type { Round, Supplier } from "@/lib/automation/supplier-ordering/store";

// Supplier ordering, step 2 "Ask for prices" (D-109, D-112): one row per supplier with its
// price-request file, how it went out, its reply and how many lines it priced; each row opens
// into its lines to check or type prices in. Returned sheets come in through the drop zone or a
// row's Upload reply. Excel: each supplier's sheet, and every price in one workbook. "Compare
// prices" goes on to step 3 (D-113).

type Vendor = { number: string; name: string; currency: string };
type RfqView = PricingView["rfqs"][number];

const qty = (n: number) => (Math.round(n * 1000) / 1000).toLocaleString("en-US");
const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const input = "h-8 rounded-lg border border-border bg-surface px-2 text-sm text-foreground outline-none focus:border-foreground/40";

function rfqStatus(r: RfqView, lines: number): { label: string; className: string } {
  if (r.status === "replied") return r.quotes.length >= lines ? { label: "All priced", className: "bg-success-soft text-success" } : { label: "Part priced", className: "bg-warn-soft text-warn" };
  if (r.status === "sent") return { label: "Waiting", className: "bg-info-soft text-info" };
  return { label: "Not sent", className: "bg-surface-muted text-muted" };
}

export function PricesStep(props: { round: Round; view: PricingView; suppliers: Supplier[]; vendors: Vendor[]; currency: string; canEdit: boolean; demo: boolean; onError: (e?: string) => void }) {
  const router = useRouter();
  const { round, view } = props;
  const lines = round.rfq!.lines;
  const [busy, start] = useTransition();
  const [open, setOpen] = useState<string | null>(null);
  const [info, setInfo] = useState<string>();
  const [uploading, setUploading] = useState<string | null>(null);
  const dropRef = useRef<HTMLInputElement>(null);
  const units = lines.reduce((n, l) => n + l.qty, 0);
  const replied = view.rfqs.filter((r) => r.status === "replied").length;
  const unsent = view.rfqs.filter((r) => r.status === "draft");
  const pricedLines = new Set(view.rfqs.flatMap((r) => r.quotes.map((q) => q.lineNo))).size;
  const notInRound = props.suppliers.filter((s) => !view.rfqs.some((r) => r.supplierId === s.id));
  const pricesName = fileName("Prices", { date: round.roundDate, seq: round.seq });

  const act = (fn: () => Promise<{ error?: string }>, done?: string) =>
    start(async () => {
      props.onError(undefined);
      setInfo(undefined);
      const r = await fn();
      props.onError(r.error);
      if (!r.error && done) setInfo(done);
    });

  const email = (ids?: string[]) =>
    start(async () => {
      props.onError(undefined);
      setInfo(undefined);
      const r = await emailRfqsAction(round.id, ids);
      if (r.error) return props.onError(r.error);
      setInfo(
        [r.sent?.length ? `Emailed ${r.sent.join(", ")}.` : "Nothing emailed.", r.noEmail?.length ? `No email address for ${r.noEmail.join(", ")}: add one under Suppliers, or download the sheet and send it yourself.` : ""]
          .filter(Boolean)
          .join(" "),
      );
    });

  async function upload(file: File | undefined, rfqId?: string) {
    if (!file) return;
    props.onError(undefined);
    setInfo(undefined);
    setUploading(rfqId ?? "drop");
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("round", round.id);
      if (rfqId) form.append("rfq", rfqId);
      const res = await fetch("/api/automation/supplier-ordering/reply", { method: "POST", body: form });
      const json = (await res.json().catch(() => ({}))) as { supplier?: string; priced?: number; lines?: number; unmatched?: number; noPrice?: number; replaced?: boolean; error?: string };
      if (!res.ok) props.onError(json.error ?? "The upload didn't go through. Try again.");
      else
        setInfo(
          `${json.supplier}: ${json.priced} of ${json.lines} lines priced${json.noPrice ? `, ${json.noPrice} left blank` : ""}${json.unmatched ? `, ${json.unmatched} rows matched no line` : ""}.${json.replaced ? " This replaces their earlier reply." : ""}`,
        );
      router.refresh();
    } finally {
      setUploading(null);
    }
  }

  return (
    <section aria-label="Ask for prices" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">
          Ask for prices · {round.roundDate}
          {round.seq > 1 ? ` (round ${round.seq})` : ""}
        </h2>
        <p className="text-xs text-muted">
          Lines frozen <LocalTime iso={round.rfq!.createdAt} />. A new demand file or pull today starts round {round.seq + 1}.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ["Lines asked", lines.length, `${qty(units)} units`],
          ["Suppliers", view.rfqs.length, `${view.rfqs.length - unsent.length} sent`],
          ["Replied", replied, `of ${view.rfqs.length}`],
          ["Lines with a price", pricedLines, `${lines.length - pricedLines} with none yet`],
        ].map(([label, value, sub]) => (
          <div key={String(label)} className="rounded-xl border border-border bg-surface px-3 py-2.5 shadow-sm">
            <p className="text-xs text-muted">{label}</p>
            <p className="text-xl font-semibold tabular-nums">{qty(Number(value))}</p>
            <p className="text-[11px] text-muted">{sub}</p>
          </div>
        ))}
      </div>

      {info && (
        <p role="status" className="rounded-lg border border-success/40 bg-success-soft px-3 py-2 text-sm text-foreground">
          {info}
        </p>
      )}

      {round.rfq!.leftOut.length > 0 && (
        <p className="text-xs text-muted">
          Not asked: {round.rfq!.leftOut.map((l) => `${l.code} (${l.location || "no location"}, ${qty(l.qty)})`).join(", ")}. These codes aren&apos;t items in Business Central, so they can&apos;t go on a purchase order.
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {props.canEdit && !props.demo && unsent.length > 0 && (
            <button type="button" className={buttonClass("primary")} disabled={busy} onClick={() => email()}>
              Email {unsent.length} supplier{unsent.length === 1 ? "" : "s"}
            </button>
          )}
          {props.canEdit &&
            (props.demo ? (
              <button type="button" className={buttonClass("secondary")} disabled={busy} onClick={() => act(() => loadSampleRepliesAction(round.id), "Sample replies loaded: one sheet per supplier, read like an upload.")}>
                {replied ? "Load the sample replies again" : "Load sample replies"}
              </button>
            ) : (
              <>
                <input ref={dropRef} id="reply-drop" type="file" accept=".xlsx,.csv,.tsv,.txt" className="sr-only" disabled={uploading !== null} onChange={(e) => void upload(e.target.files?.[0]).finally(() => dropRef.current && (dropRef.current.value = ""))} />
                <label htmlFor="reply-drop" className={`${buttonClass("secondary")} cursor-pointer`}>
                  {uploading === "drop" ? "Reading…" : "Upload a returned sheet"}
                </label>
              </>
            ))}
          <span className="text-xs text-muted">{props.demo ? "The demo takes no uploads: send the requests through the demo mailbox below, or load sample replies." : "Sawwi tells whose sheet it is from its line refs."}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden font-mono text-[11px] text-muted sm:inline">{pricesName}</span>
          <a href={`/api/automation/supplier-ordering/export?round=${round.id}&step=prices`} className={buttonClass("secondary")} download>
            Download prices (Excel)
          </a>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
        <table className="w-full min-w-[960px] text-sm">
          <thead className="bg-surface-muted text-left text-xs text-muted">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">Supplier</th>
              <th scope="col" className="px-3 py-2 font-normal">Price request</th>
              <th scope="col" className="px-3 py-2 font-normal">Sent</th>
              <th scope="col" className="px-3 py-2 font-normal">Reply</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Priced</th>
              <th scope="col" className="px-3 py-2 font-medium">
                <span className="sr-only">Status</span>
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {view.rfqs.map((r) => {
              const s = rfqStatus(r, lines.length);
              const isOpen = open === r.id;
              return (
                <Fragment key={r.id}>
                  <tr className="border-t border-border align-top">
                    <th scope="row" className="px-3 py-2 text-left font-normal">
                      <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r.id)} className="text-left">
                        <span className="block font-medium hover:underline">{r.name}</span>
                        <span className="block text-xs text-muted">
                          {r.vendorNo} · {r.emails.join(", ") || "no email"}
                          {r.currency ? ` · ${r.currency}` : ""}
                        </span>
                      </button>
                    </th>
                    <td className="px-3 py-2">
                      <a href={`/api/automation/supplier-ordering/export?rfq=${r.id}&step=rfq`} className="font-mono text-xs text-brand underline underline-offset-2" download>
                        {r.fileName}
                      </a>
                      <span className="block text-[11px] text-muted">Line refs {lineRef(r.code, 1)} …</span>
                    </td>
                    <td className="px-3 py-2 text-xs text-muted">
                      {r.sentAt ? (
                        <>
                          {r.sentVia === "email" ? "Emailed" : "Sent by you"} <LocalTime iso={r.sentAt} />
                          {props.canEdit && r.undoable && (
                            <>
                              {" · "}
                              <button
                                type="button"
                                className="text-brand underline underline-offset-2 disabled:opacity-50"
                                disabled={busy}
                                title="Marked by mistake? Put it back to not sent."
                                onClick={() => act(() => undoRfqSentAction(r.id), `${r.name}: back to not sent.`)}
                              >
                                Undo
                              </button>
                            </>
                          )}
                        </>
                      ) : (
                        "Not yet"
                      )}
                    </td>
                    <td className="px-3 py-2 text-xs text-muted">
                      {r.repliedAt ? (
                        <>
                          <span className="block max-w-56 truncate text-foreground" title={r.replyFile ?? undefined}>
                            {r.replyFile ?? "Typed in"}
                          </span>
                          {r.replySource === "sheet" ? "Read from the sheet's columns" : "Typed in"}
                          {r.quotes.some((q) => q.source === "manual") && r.replySource === "sheet" ? ", some typed in" : ""}
                        </>
                      ) : (
                        "None yet"
                      )}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">
                      {r.quotes.length} <span className="font-normal text-muted">/ {lines.length}</span>
                    </td>
                    <td className="px-3 py-2">
                      <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${s.className}`}>{s.label}</span>
                    </td>
                    <td className="px-3 py-2">
                      {props.canEdit && (
                        <div className="flex flex-wrap justify-end gap-x-3 gap-y-1 text-xs">
                          {!props.demo && r.emails.length > 0 && (
                            <button type="button" className="text-brand underline underline-offset-2 disabled:opacity-50" disabled={busy} onClick={() => email([r.id])}>
                              {r.sentVia === "email" ? "Email again" : "Email"}
                            </button>
                          )}
                          {!r.sentAt && r.status !== "replied" && (
                            <button type="button" className="text-brand underline underline-offset-2 disabled:opacity-50" disabled={busy} onClick={() => act(() => markRfqSentAction(r.id))}>
                              Sent it myself
                            </button>
                          )}
                          {!props.demo && (
                            <label className="cursor-pointer text-brand underline underline-offset-2">
                              {uploading === r.id ? "Reading…" : "Upload reply"}
                              <input type="file" accept=".xlsx,.csv,.tsv,.txt" className="sr-only" disabled={uploading !== null} onChange={(e) => void upload(e.target.files?.[0], r.id).finally(() => (e.target.value = ""))} />
                            </label>
                          )}
                          <button type="button" className="text-brand underline underline-offset-2" onClick={() => setOpen(isOpen ? null : r.id)}>
                            {isOpen ? "Close" : "Type prices"}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="bg-surface-muted/50">
                      <td colSpan={7} className="px-4 py-3">
                        <QuoteEditor
                          rfq={r}
                          lines={lines}
                          currency={r.currency || props.currency}
                          canEdit={props.canEdit}
                          onError={props.onError}
                          onRemove={!r.sentAt && r.quotes.length === 0 ? () => act(() => removeRfqAction(r.id)) : undefined}
                        />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {props.canEdit && notInRound.some((s) => s.active) && (
        <AddToRound suppliers={notInRound.filter((s) => s.active)} onAdd={(id) => act(() => addSupplierToRoundAction(round.id, id))} busy={busy} />
      )}

      {view.notes.length > 0 && (
        <div className="rounded-xl border border-warn/40 bg-warn-soft px-4 py-2.5 text-xs text-foreground">
          <p className="font-medium">Worth knowing before you compare</p>
          <ul className="mt-1 space-y-0.5">
            {view.notes.slice(0, 12).map((n, i) => (
              <li key={`${n.kind}-${i}`}>• {n.text}</li>
            ))}
            {view.notes.length > 12 && <li>• and {view.notes.length - 12} more in the prices Excel.</li>}
          </ul>
        </div>
      )}

      <SuppliersPanel suppliers={props.suppliers} vendors={props.vendors} canEdit={props.canEdit} onError={props.onError} />

      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-4">
        <span className="text-xs text-muted">{replied ? "Late replies can still come in: the comparison follows them." : "Compare once the replies are in."}</span>
        <Link href={`/automation/supplier-ordering?round=${round.id}&step=pick`} className={buttonClass("primary")}>
          Compare prices
        </Link>
      </div>
    </section>
  );
}

function AddToRound({ suppliers, onAdd, busy }: { suppliers: Supplier[]; onAdd: (id: string) => void; busy: boolean }) {
  const [id, setId] = useState(suppliers[0]?.id ?? "");
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="text-muted">Also ask</span>
      <select aria-label="Supplier to add" className={input} value={id} onChange={(e) => setId(e.target.value)}>
        {suppliers.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name} ({s.vendorNo})
          </option>
        ))}
      </select>
      <button type="button" className={buttonClass("secondary")} disabled={busy || !id} onClick={() => onAdd(id)}>
        Add to this round
      </button>
    </div>
  );
}

type Row = { unitPrice: string; currency: string; qty: string; moq: string; validUntil: string; remarks: string };
const toRow = (q: Quote | undefined, currency: string): Row => ({
  unitPrice: q ? String(q.unitPrice) : "",
  currency: q?.currency ?? currency,
  qty: q?.qty !== null && q?.qty !== undefined ? String(q.qty) : "",
  moq: q?.moq ? String(q.moq) : "",
  validUntil: q?.validUntil ?? "",
  remarks: q?.remarks ?? "",
});

function QuoteEditor(props: { rfq: RfqView; lines: RfqLine[]; currency: string; canEdit: boolean; onError: (e?: string) => void; onRemove?: () => void }) {
  const initial = useMemo(() => new Map(props.lines.map((l) => [l.no, toRow(props.rfq.quotes.find((q) => q.lineNo === l.no), props.currency)])), [props.lines, props.rfq.quotes, props.currency]);
  const [rows, setRows] = useState(initial);
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState(false);
  const changed = props.lines.filter((l) => JSON.stringify(rows.get(l.no)) !== JSON.stringify(initial.get(l.no)));
  const set = (no: number, patch: Partial<Row>) => {
    setSaved(false);
    setRows((cur) => new Map(cur).set(no, { ...cur.get(no)!, ...patch }));
  };
  const save = () =>
    start(async () => {
      const r = await saveQuotesAction(
        props.rfq.id,
        changed.map((l) => ({ lineNo: l.no, ...rows.get(l.no)! })),
      );
      props.onError(r.error);
      setSaved(!r.error);
    });
  const cell = "h-8 w-full rounded border border-border bg-surface px-1.5 text-sm tabular-nums outline-none focus:border-foreground/40 disabled:bg-transparent disabled:border-transparent";

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-xs">
          <thead className="text-left text-muted">
            <tr>
              <th className="py-1 pr-2 font-medium">Line</th>
              <th className="py-1 pr-2 font-medium">Item</th>
              <th className="py-1 pr-2 text-right font-medium">Qty asked</th>
              <th className="w-24 py-1 pr-2 font-medium">Unit price</th>
              <th className="w-16 py-1 pr-2 font-medium">Currency</th>
              <th className="w-20 py-1 pr-2 font-medium">Can supply</th>
              <th className="w-20 py-1 pr-2 font-medium">MOQ</th>
              <th className="w-32 py-1 pr-2 font-medium">Valid until</th>
              <th className="py-1 pr-2 font-medium">Remarks</th>
              <th className="py-1 font-medium">From</th>
            </tr>
          </thead>
          <tbody>
            {props.lines.map((l) => {
              const r = rows.get(l.no)!;
              const q = props.rfq.quotes.find((x) => x.lineNo === l.no);
              return (
                <tr key={l.no} className="border-t border-border/60">
                  <td className="py-1 pr-2 font-mono text-[11px] text-muted">{lineRef(props.rfq.code, l.no)}</td>
                  <td className="py-1 pr-2">
                    <span className="block text-sm text-foreground">{l.description || l.itemNo}</span>
                    <span className="text-muted">
                      {l.location || "No location"} · {l.itemNo}
                      {l.gtin ? ` · ${l.gtin}` : ""}
                    </span>
                  </td>
                  <td className="py-1 pr-2 text-right text-sm font-semibold tabular-nums">{qty(l.qty)}</td>
                  <td className="py-1 pr-2">
                    <input aria-label={`Unit price, line ${l.no}`} inputMode="decimal" className={cell} disabled={!props.canEdit} value={r.unitPrice} placeholder="—" onChange={(e) => set(l.no, { unitPrice: e.target.value })} />
                  </td>
                  <td className="py-1 pr-2">
                    <input aria-label={`Currency, line ${l.no}`} maxLength={3} className={`${cell} uppercase`} disabled={!props.canEdit} value={r.currency} onChange={(e) => set(l.no, { currency: e.target.value.toUpperCase() })} />
                  </td>
                  <td className="py-1 pr-2">
                    <input aria-label={`Quantity they can supply, line ${l.no}`} inputMode="decimal" className={cell} disabled={!props.canEdit} value={r.qty} placeholder="all" onChange={(e) => set(l.no, { qty: e.target.value })} />
                  </td>
                  <td className="py-1 pr-2">
                    <input aria-label={`Minimum order, line ${l.no}`} inputMode="decimal" className={cell} disabled={!props.canEdit} value={r.moq} onChange={(e) => set(l.no, { moq: e.target.value })} />
                  </td>
                  <td className="py-1 pr-2">
                    <input aria-label={`Valid until, line ${l.no}`} type="date" className={cell} disabled={!props.canEdit} value={r.validUntil} onChange={(e) => set(l.no, { validUntil: e.target.value })} />
                  </td>
                  <td className="py-1 pr-2">
                    <input aria-label={`Remarks, line ${l.no}`} className={cell} disabled={!props.canEdit} value={r.remarks} onChange={(e) => set(l.no, { remarks: e.target.value })} />
                  </td>
                  <td className="py-1 text-muted">{q ? (q.source === "sheet" ? "Sheet" : q.source === "ai" ? "Email" : "Typed") : ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-muted">
        Prices in the supplier&apos;s currency, per unit as asked. A blank price means the line isn&apos;t priced; &quot;can supply&quot; left blank means all of it.
        {props.rfq.quotes.length > 0 && ` Total at these prices: ${money(props.rfq.quotes.reduce((n, q) => n + q.unitPrice * Math.min(q.qty ?? Infinity, props.lines.find((l) => l.no === q.lineNo)?.qty ?? 0), 0))} (mixed currencies are added as they are).`}
      </p>
      {props.canEdit && (
        <div className="flex items-center gap-3">
          <button type="button" className={buttonClass("secondary")} disabled={pending || changed.length === 0} onClick={save}>
            {pending ? "Saving…" : changed.length ? `Save ${changed.length} line${changed.length === 1 ? "" : "s"}` : "Save"}
          </button>
          {saved && !pending && <span className="text-xs text-success">Saved.</span>}
          {props.onRemove && (
            <button type="button" className="ml-auto text-xs text-danger underline underline-offset-2" onClick={props.onRemove}>
              Leave this supplier out of the round
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function SuppliersPanel(props: { suppliers: Supplier[]; vendors: Vendor[]; canEdit: boolean; onError: (e?: string) => void; defaultOpen?: boolean }) {
  const [pending, start] = useTransition();
  const [pick, setPick] = useState("");
  const [draft, setDraft] = useState({ vendorNo: "", name: "", emails: "", currency: "" });
  const listed = new Set(props.suppliers.map((s) => s.vendorNo.toUpperCase()));
  const options = props.vendors.filter((v) => !listed.has(v.number.toUpperCase()));
  const active = props.suppliers.filter((s) => s.active).length;

  const save = (input: Parameters<typeof saveSupplierAction>[0], after?: () => void) =>
    start(async () => {
      const r = await saveSupplierAction(input);
      props.onError(r.error);
      if (!r.error) after?.();
    });

  const choose = (number: string) => {
    setPick(number);
    const v = props.vendors.find((x) => x.number === number);
    if (v) setDraft({ vendorNo: v.number, name: v.name, emails: "", currency: v.currency });
  };

  return (
    <details className="rounded-xl border border-border bg-surface shadow-sm" open={props.defaultOpen}>
      <summary className="cursor-pointer px-4 py-2.5 text-sm font-medium">
        Suppliers <span className="font-normal text-muted">· {active} asked for prices{props.suppliers.length > active ? `, ${props.suppliers.length - active} paused` : ""}</span>
      </summary>
      <div className="space-y-3 border-t border-border px-4 py-3 text-sm">
        {props.suppliers.length === 0 && <p className="text-xs text-muted">No suppliers yet. Add the ones you ask for prices every day: each gets the same price-request sheet, named for it.</p>}
        {props.suppliers.map((s) => (
          <SupplierRow key={s.id} s={s} canEdit={props.canEdit} pending={pending} onSave={(input) => save(input)} onRemove={() => start(async () => props.onError((await removeSupplierAction(s.id)).error))} />
        ))}
        {props.canEdit && (
          <div className="rounded-lg border border-dashed border-border p-3">
            <p className="text-xs font-medium">Add a supplier</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {options.length > 0 && (
                <select aria-label="Vendor from Business Central" className={`${input} max-w-72`} value={pick} onChange={(e) => choose(e.target.value)}>
                  <option value="">From Business Central…</option>
                  {options.map((v) => (
                    <option key={v.number} value={v.number}>
                      {v.number} · {v.name}
                    </option>
                  ))}
                </select>
              )}
              <input aria-label="Vendor no." placeholder="Vendor no." className={`${input} w-28`} value={draft.vendorNo} onChange={(e) => setDraft({ ...draft, vendorNo: e.target.value })} />
              <input aria-label="Name" placeholder="Name" className={`${input} w-56`} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              <input aria-label="Emails" placeholder="Emails, comma-separated" className={`${input} w-64`} value={draft.emails} onChange={(e) => setDraft({ ...draft, emails: e.target.value })} />
              <input aria-label="Currency" placeholder="SAR" maxLength={3} className={`${input} w-16 uppercase`} value={draft.currency} onChange={(e) => setDraft({ ...draft, currency: e.target.value.toUpperCase() })} />
              <button
                type="button"
                className={buttonClass("secondary")}
                disabled={pending || !draft.vendorNo || !draft.name}
                onClick={() =>
                  save({ ...draft, active: true }, () => {
                    setDraft({ vendorNo: "", name: "", emails: "", currency: "" });
                    setPick("");
                  })
                }
              >
                Add
              </button>
            </div>
          </div>
        )}
      </div>
    </details>
  );
}

function SupplierRow({ s, canEdit, pending, onSave, onRemove }: { s: Supplier; canEdit: boolean; pending: boolean; onSave: (input: Parameters<typeof saveSupplierAction>[0]) => void; onRemove: () => void }) {
  const [emails, setEmails] = useState(s.emails.join(", "));
  const [short, setShort] = useState(s.shortName);
  const [currency, setCurrency] = useState(s.currency);
  const dirty = emails !== s.emails.join(", ") || short !== s.shortName || currency !== s.currency;
  const base = { vendorNo: s.vendorNo, name: s.name, shortName: short, emails, currency, active: s.active };
  return (
    <div className={`flex flex-wrap items-center gap-2 ${s.active ? "" : "opacity-60"}`}>
      <label className="flex w-64 items-center gap-2">
        <input type="checkbox" checked={s.active} disabled={!canEdit || pending} onChange={(e) => onSave({ ...base, active: e.target.checked })} aria-label={`Ask ${s.name} for prices`} />
        <span className="min-w-0">
          <span className="block truncate font-medium">{s.name}</span>
          <span className="block font-mono text-[11px] text-muted">
            {s.vendorNo}-{short || s.shortName}
          </span>
        </span>
      </label>
      <input aria-label={`${s.name} emails`} placeholder="Emails, comma-separated" className={`${input} w-64`} disabled={!canEdit} value={emails} onChange={(e) => setEmails(e.target.value)} />
      <input aria-label={`${s.name} short name for file names`} title="Short name in file names" className={`${input} w-32`} disabled={!canEdit} value={short} onChange={(e) => setShort(e.target.value)} />
      <input aria-label={`${s.name} currency`} maxLength={3} placeholder="SAR" className={`${input} w-16 uppercase`} disabled={!canEdit} value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} />
      {canEdit && (
        <>
          <button type="button" className={buttonClass("secondary")} disabled={pending || !dirty} onClick={() => onSave(base)}>
            Save
          </button>
          <button type="button" className="text-xs text-muted underline underline-offset-2 hover:text-danger" disabled={pending} onClick={onRemove}>
            Remove
          </button>
        </>
      )}
    </div>
  );
}
