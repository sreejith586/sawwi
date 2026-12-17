"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useMemo, useRef, useState, useTransition } from "react";
import { LocalTime } from "@/components/local-time";
import { PullOpenPos, type OpenPoSourceOption } from "@/components/connectors/pull-open-pos";
import { buttonClass } from "@/components/ui";
import { askForPricesAction, loadSampleDemandAction, pullSalesOrdersAction, recomputeRoundAction, updateOrderingSettingsAction } from "@/app/actions/supplier-ordering";
import { fileName } from "@/lib/automation/supplier-ordering/files";
import { totals, type NeedLine, type NettingSettings } from "@/lib/automation/supplier-ordering/netting";
import type { MailView } from "@/lib/automation/supplier-ordering/mail";
import type { AllocationView } from "@/lib/automation/supplier-ordering/orders";
import type { PricingView } from "@/lib/automation/supplier-ordering/pricing";
import type { Round, RoundSummary, Supplier } from "@/lib/automation/supplier-ordering/store";
import { MailPanel } from "./mail";
import { OrdersStep, PickStep } from "./orders";
import { PricesStep, SuppliersPanel } from "./prices";

// Supplier ordering, step 1 "What to order" (D-109, D-110): sources, settings and the item
// dashboard; step 2 "Ask for prices" (D-112) is in prices.tsx. Main numbers bold, the breakdown in quieter text, every line's open POs and invoices
// one click away, and an Excel download of the result (D-109 "Excel at every step").

type Pull = { id: string; connectionId: string; source: string; finishedAt: string; lines: number } | null;
type Filter = "all" | "order" | "covered" | "unmatched";

function steps(round: Round | null, pricing: PricingView | undefined) {
  const replied = pricing?.rfqs.filter((r) => r.status === "replied").length ?? 0;
  return [
    { label: "What to order", sub: "Needs after stock, invoices and open POs", href: round ? `/automation/supplier-ordering?round=${round.id}` : null },
    {
      label: "Ask for prices",
      sub: round?.rfq ? `${pricing?.rfqs.length ?? 0} suppliers · ${replied} replied` : "After step 1",
      href: round?.rfq ? `/automation/supplier-ordering?round=${round.id}&step=prices` : null,
    },
    { label: "Pick suppliers", sub: round?.rfq ? "Lowest price per line" : "After step 2", href: round?.rfq ? `/automation/supplier-ordering?round=${round.id}&step=pick` : null },
    { label: "Send orders", sub: round?.rfq ? "Confirm, send, Business Central" : "After step 3", href: round?.rfq ? `/automation/supplier-ordering?round=${round.id}&step=orders` : null },
  ];
}

const qty = (n: number) => (Math.round(n * 1000) / 1000).toLocaleString("en-US");
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const input = "h-9 rounded-lg border border-border bg-surface px-2 text-sm text-foreground outline-none focus:border-foreground/40";

function status(l: NeedLine): { label: string; className: string } {
  if (l.matchedBy === "none") return { label: "Not in ERP", className: "bg-danger-soft text-danger" };
  if (l.toOrder <= 0) return { label: "Covered", className: "bg-success-soft text-success" };
  if (l.inStock + l.invoiced + l.openPo > 0) return { label: "Part covered", className: "bg-warn-soft text-warn" };
  return { label: "To order", className: "bg-info-soft text-info" };
}

function Bar({ l }: { l: NeedLine }) {
  const w = (n: number) => `${Math.max(0, Math.min(100, (100 * n) / (l.needed || 1)))}%`;
  const label = `${qty(l.needed)} needed: ${qty(l.inStock)} in stock, ${qty(l.invoiced)} invoiced, ${qty(l.openPo)} on open PO, ${qty(l.toOrder)} to order`;
  return (
    <div className="flex h-2.5 w-full min-w-24 overflow-hidden rounded bg-surface-muted" role="img" aria-label={label}>
      <i className="block bg-muted/60" style={{ width: w(l.inStock) }} />
      <i className="block bg-info" style={{ width: w(l.invoiced) }} />
      <i className="block bg-info/40" style={{ width: w(l.openPo) }} />
      <i className="block border border-dashed border-warn bg-warn-soft" style={{ width: w(l.toOrder) }} />
    </div>
  );
}

export function OrderingWorkspace(props: {
  round: Round | null;
  rounds: RoundSummary[];
  settings: NettingSettings;
  cutoffChoices: number[];
  pull: Pull;
  sources: OpenPoSourceOption[];
  salesSources: OpenPoSourceOption[];
  defaultConnectionId?: string;
  invoices: { invoices: number; lines: number };
  canEdit: boolean;
  demo: boolean;
  step: "needs" | "prices" | "pick" | "orders";
  allocation?: AllocationView;
  mail?: MailView;
  suppliers: Supplier[];
  vendors: { number: string; name: string; currency: string }[];
  pricing?: PricingView;
}) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState<string>();
  const [uploading, setUploading] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [salesConnection, setSalesConnection] = useState(props.salesSources.find((s) => s.connectionId === props.defaultConnectionId)?.connectionId ?? props.salesSources[0]?.connectionId ?? "");
  const [pulling, setPulling] = useState(false);
  const round = props.round;
  const lines = useMemo(() => round?.result.lines ?? [], [round]);
  const t = totals(lines);

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return lines.filter((l) => {
      if (filter === "order" && !(l.toOrder > 0)) return false;
      if (filter === "covered" && !(l.toOrder <= 0 && l.matchedBy !== "none")) return false;
      if (filter === "unmatched" && l.matchedBy !== "none") return false;
      return !term || `${l.itemNo} ${l.code} ${l.description} ${l.location}`.toLowerCase().includes(term);
    });
  }, [lines, filter, q]);

  const recompute = () =>
    startTransition(async () => {
      if (!round) return;
      const r = await recomputeRoundAction(round.id);
      setError(r.error);
    });

  async function upload(file: File | undefined) {
    if (!file) return;
    setError(undefined);
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("date", today());
      const res = await fetch("/api/automation/supplier-ordering/demand", { method: "POST", body: form });
      const json = (await res.json().catch(() => ({}))) as { roundId?: string; error?: string };
      if (!res.ok || !json.roundId) setError(json.error ?? "The upload didn't go through. Try again.");
      else router.push(`/automation/supplier-ordering?round=${json.roundId}`);
      router.refresh();
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function pullSales() {
    setError(undefined);
    setPulling(true);
    try {
      const r = await pullSalesOrdersAction(salesConnection, today());
      if (r.error) setError(r.error);
      else if (r.roundId) router.push(`/automation/supplier-ordering?round=${r.roundId}`);
    } finally {
      setPulling(false);
    }
  }

  const loadSample = () =>
    startTransition(async () => {
      setError(undefined);
      const r = await loadSampleDemandAction(today());
      if (r.error) setError(r.error);
      else if (r.roundId) router.push(`/automation/supplier-ordering?round=${r.roundId}`);
    });

  const exportName = round ? fileName("Needs", { date: round.roundDate, seq: round.seq }) : "";
  const res = round?.result;
  const current = { needs: 0, prices: 1, pick: 2, orders: 3 }[props.step];
  const activeSuppliers = props.suppliers.filter((s) => s.active).length;

  const askForPrices = () =>
    startTransition(async () => {
      if (!round) return;
      setError(undefined);
      const r = await askForPricesAction(round.id);
      if (r.error) setError(r.error);
      else router.push(`/automation/supplier-ordering?round=${round.id}&step=prices`);
    });

  return (
    <div className="mt-6 space-y-5">
      <ol className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {steps(round, props.pricing).map((s, i) => {
          const body = (
            <>
              <span className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold ${i === current ? "bg-brand text-on-brand" : "bg-surface-muted text-muted"}`}>{i + 1}</span>
              <span className="min-w-0">
                <span className="block text-sm font-medium">{s.label}</span>
                <span className="block truncate text-xs text-muted">{s.sub}</span>
              </span>
            </>
          );
          const cls = `flex items-center gap-3 rounded-xl border px-3 py-2.5 ${i === current ? "border-brand bg-surface" : s.href ? "border-border bg-surface hover:border-foreground/30" : "border-border opacity-60"}`;
          return (
            <li key={s.label} aria-current={i === current ? "step" : undefined}>
              {s.href && i !== current ? (
                <Link href={s.href} className={cls}>
                  {body}
                </Link>
              ) : (
                <div className={cls}>{body}</div>
              )}
            </li>
          );
        })}
      </ol>

      {error && (
        <p role="alert" className="rounded-lg border border-danger bg-danger-soft px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}

      {props.step === "pick" && round?.rfq && props.allocation ? (
        <PickStep round={round} view={props.allocation} canEdit={props.canEdit} onError={setError} />
      ) : props.step === "orders" && round?.rfq && props.allocation ? (
        <>
          <OrdersStep round={round} view={props.allocation} canEdit={props.canEdit} demo={props.demo} onError={setError} />
          {props.mail && <MailPanel round={round} view={props.mail} step="orders" canEdit={props.canEdit} onError={setError} />}
        </>
      ) : props.step === "prices" && round?.rfq && props.pricing ? (
        <>
          <PricesStep round={round} view={props.pricing} suppliers={props.suppliers} vendors={props.vendors} currency={props.settings.currency} canEdit={props.canEdit} demo={props.demo} onError={setError} />
          {props.mail && <MailPanel round={round} view={props.mail} step="prices" canEdit={props.canEdit} onError={setError} />}
        </>
      ) : (
      <>
      <section className="grid gap-3 lg:grid-cols-3" aria-label="Sources">
        <div className="rounded-xl border border-border bg-surface p-4 shadow-sm">
          <p className="text-xs font-medium text-muted">Sleeping orders</p>
          {round?.demand.source ? (
            <>
              <p className="mt-1 truncate text-sm font-medium" title={round.demandFile}>
                Open sales orders in Business Central
              </p>
              <p className="text-xs text-muted">
                {round.demand.source.orders.toLocaleString("en-US")} orders, {round.demand.source.lines.toLocaleString("en-US")} lines to ship → {round.demand.lines.length.toLocaleString("en-US")} item × location lines
                {round.demand.source.tooNew ? ` · ${round.demand.source.tooNew} lines newer than ${round.demand.source.minAgeDays} days left out` : ""}
              </p>
              <p className="mt-1 text-xs text-muted">
                {round.demand.source.label} · pulled <LocalTime iso={round.demand.source.pulledAt} />
              </p>
            </>
          ) : round ? (
            <>
              <p className="mt-1 truncate text-sm font-medium" title={round.demandFile}>
                {round.demandFile}
              </p>
              <p className="text-xs text-muted">
                {round.demand.rows.toLocaleString("en-US")} rows → {round.demand.lines.length.toLocaleString("en-US")} item × location lines
                {round.demand.skipped ? ` · ${round.demand.skipped} rows skipped (no item or quantity)` : ""}
              </p>
              <p className="mt-1 text-xs text-muted">
                Columns read: {round.demand.columns.item}, {round.demand.columns.qty}
                {round.demand.columns.location ? `, ${round.demand.columns.location}` : ""}
                {round.demand.columns.onHand ? `, ${round.demand.columns.onHand}` : ""}
              </p>
            </>
          ) : (
            <p className="mt-1 text-sm text-muted">No file yet today.</p>
          )}
          {props.canEdit && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {props.salesSources.length > 0 && (
                <>
                  {props.salesSources.length > 1 && (
                    <select aria-label="Business Central connection" className={`${input} max-w-full`} value={salesConnection} onChange={(e) => setSalesConnection(e.target.value)}>
                      {props.salesSources.map((s) => (
                        <option key={s.connectionId} value={s.connectionId}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  )}
                  <button type="button" className={buttonClass("primary")} disabled={pulling || !salesConnection} onClick={() => void pullSales()}>
                    {pulling ? "Reading sales orders…" : round?.demand.source ? "Pull sales orders again" : "Pull open sales orders"}
                  </button>
                </>
              )}
              {props.demo ? (
                <button type="button" className={buttonClass("secondary")} disabled={busy} onClick={loadSample}>
                  {round && !round.demand.source ? "Load the sample file again" : "Or load the sample file"}
                </button>
              ) : (
                <>
                  <input ref={fileRef} id="demand-file" type="file" accept=".xlsx,.csv,.tsv,.txt" className="sr-only" disabled={uploading} onChange={(e) => void upload(e.target.files?.[0])} />
                  <label htmlFor="demand-file" className={`${buttonClass(props.salesSources.length ? "secondary" : "primary")} cursor-pointer`}>
                    {uploading ? "Reading…" : props.salesSources.length ? "Or upload a file" : round ? "Upload a new file" : "Upload sleeping orders"}
                  </label>
                </>
              )}
              <span className="text-xs text-muted">
                {props.salesSources.length ? "Sales orders not yet shipped, or an Excel/CSV export (Aramex, Infor). " : "Excel or CSV. "}A new pull or file today replaces this one.
              </span>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-border bg-surface p-4 shadow-sm">
          <p className="text-xs font-medium text-muted">Open purchase orders</p>
          {props.pull ? (
            <>
              <p className="mt-1 text-sm font-medium">{props.pull.lines.toLocaleString("en-US")} open lines</p>
              <p className="text-xs text-muted">
                {props.pull.source} · pulled <LocalTime iso={props.pull.finishedAt} />
              </p>
            </>
          ) : (
            <p className="mt-1 text-sm text-muted">{props.sources.length ? "Not pulled yet." : "Connect Business Central to count open purchase orders."}</p>
          )}
          {props.canEdit && props.sources.length > 0 && (
            <div className="mt-3">
              <PullOpenPos
                sources={props.sources}
                defaultConnectionId={props.defaultConnectionId}
                location="supplier_ordering"
                label={props.pull ? "Pull again" : "Pull open POs"}
                onDone={async () => {
                  if (round) await recomputeRoundAction(round.id);
                  router.refresh();
                }}
                onError={setError}
              />
            </div>
          )}
        </div>

        <div className="rounded-xl border border-border bg-surface p-4 shadow-sm">
          <p className="text-xs font-medium text-muted">Supplier invoices</p>
          <p className="mt-1 text-sm font-medium">
            {props.invoices.lines.toLocaleString("en-US")} lines not received yet
          </p>
          <p className="text-xs text-muted">
            from {props.invoices.invoices} invoice{props.invoices.invoices === 1 ? "" : "s"} read in Sawwi, with no goods receipt.{" "}
            <Link href="/automation/purchase-invoices" className="underline underline-offset-2 hover:text-foreground">
              Purchase invoices
            </Link>
          </p>
        </div>
      </section>

      <Settings settings={props.settings} cutoffChoices={props.cutoffChoices} round={round} canEdit={props.canEdit} onError={setError} />

      {round && res && (
        <section aria-label="What to order" className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold">
              What to order · {round.roundDate}
              {round.seq > 1 ? ` (round ${round.seq})` : ""}
            </h2>
            <p className="text-xs text-muted">
              Worked out <LocalTime iso={res.sources.computedAt} />
              {props.canEdit && (
                <>
                  {" · "}
                  <button type="button" className="text-brand underline underline-offset-2 disabled:opacity-50" disabled={busy} onClick={recompute}>
                    {busy ? "Working it out…" : "Work it out again"}
                  </button>
                </>
              )}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {[
              ["Needed", t.needed, `${t.lines} item × location lines`],
              ["Already covered", t.covered, "in stock + invoiced + open PO"],
              ["To order", t.toOrder, `${t.linesToOrder} lines`],
              ["Invoiced, on the way", t.invoiced, "from supplier invoices"],
              ["On open POs", t.openPo, "not invoiced yet"],
            ].map(([label, value, sub]) => (
              <div key={String(label)} className="rounded-xl border border-border bg-surface px-3 py-2.5 shadow-sm">
                <p className="text-xs text-muted">{label}</p>
                <p className="text-xl font-semibold tabular-nums">{qty(Number(value))}</p>
                <p className="text-[11px] text-muted">{sub}</p>
              </div>
            ))}
          </div>

          <Notices round={round} />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["all", `All (${lines.length})`],
                  ["order", `To order (${t.linesToOrder})`],
                  ["covered", "Covered"],
                  ["unmatched", `Not in ERP (${t.notMatched})`],
                ] as [Filter, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={filter === id}
                  onClick={() => setFilter(id)}
                  className={`h-8 rounded-full border px-3 text-xs font-medium ${filter === id ? "border-foreground bg-foreground text-background" : "border-border bg-surface text-foreground hover:bg-surface-muted"}`}
                >
                  {label}
                </button>
              ))}
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search item or location" aria-label="Search item or location" className={`${input} ml-1 w-52`} />
            </div>
            <div className="flex items-center gap-2">
              <span className="hidden font-mono text-[11px] text-muted sm:inline">{exportName}</span>
              <a href={`/api/automation/supplier-ordering/export?round=${round.id}&step=needs`} className={buttonClass("secondary")} download>
                Download Excel
              </a>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
            <table className="w-full min-w-[960px] text-sm">
              <thead className="bg-surface-muted text-left text-xs text-muted">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">Item</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Needed</th>
                  <th scope="col" className="px-3 py-2 text-right font-normal">In stock</th>
                  <th scope="col" className="px-3 py-2 text-right font-normal">Invoiced, on the way</th>
                  <th scope="col" className="px-3 py-2 text-right font-normal">Open PO</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">To order</th>
                  <th scope="col" className="w-40 px-3 py-2 font-medium">Coverage</th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    <span className="sr-only">Status</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((l) => {
                  const s = status(l);
                  const isOpen = open === l.key;
                  return (
                    <Fragment key={l.key}>
                      <tr className="border-t border-border align-middle">
                        <th scope="row" className="px-3 py-2 text-left font-normal">
                          <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : l.key)} className="text-left">
                            <span className="block font-medium hover:underline">{l.description || l.itemNo}</span>
                            <span className="block text-xs text-muted">
                              {l.location || "No location"} · {l.itemNo}
                              {l.code.toUpperCase() !== l.itemNo.toUpperCase() ? ` (file: ${l.code})` : ""}
                            </span>
                          </button>
                        </th>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums">{qty(l.needed)}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-muted">{qty(l.inStock)}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-muted">{qty(l.invoiced)}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-muted">{qty(l.openPo)}</td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums">{qty(l.toOrder)}</td>
                        <td className="px-3 py-2">
                          <Bar l={l} />
                        </td>
                        <td className="px-3 py-2">
                          <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${s.className}`}>{s.label}</span>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-surface-muted/50">
                          <td colSpan={8} className="px-4 py-3 text-xs">
                            <Breakdown l={l} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
                {shown.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-3 py-6 text-center text-sm text-muted">
                      No lines match.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted">
            To order = needed − in stock − invoiced, on the way − open PO (not yet invoiced). An invoice for goods on an open PO counts once, as invoiced. Open
            POs and invoices older than {res.sources.settings.cutoffDays} days aren&apos;t counted. Click an item to see the orders and invoices behind it.
          </p>

          {round.status === "draft" && <SuppliersPanel suppliers={props.suppliers} vendors={props.vendors} canEdit={props.canEdit} onError={setError} defaultOpen={props.suppliers.length === 0} />}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <RoundList rounds={props.rounds} current={round.id} />
            {round.rfq ? (
              <span className="flex items-center gap-3">
                <span className="text-xs text-muted">Prices asked for {round.rfq.lines.length} lines. A new file or pull today starts round {round.seq + 1}.</span>
                <Link href={`/automation/supplier-ordering?round=${round.id}&step=prices`} className={buttonClass("primary")}>
                  Go to prices
                </Link>
              </span>
            ) : (
              props.canEdit && (
                <span className="flex items-center gap-3">
                  <span className="text-xs text-muted">
                    {activeSuppliers
                      ? `${lines.filter((l) => l.toOrder > 0 && l.matchedBy !== "none").length} lines go to ${activeSuppliers} supplier${activeSuppliers === 1 ? "" : "s"}; the lines are fixed from then on.`
                      : "Add suppliers above first."}
                  </span>
                  <button type="button" className={buttonClass("primary")} disabled={busy || activeSuppliers === 0} onClick={askForPrices}>
                    Ask suppliers for prices
                  </button>
                </span>
              )
            )}
          </div>
        </section>
      )}
      </>
      )}
    </div>
  );
}

function Notices({ round }: { round: Round }) {
  const r = round.result;
  const notes: string[] = [];
  if (!r.sources.pull) notes.push("No open purchase orders pulled yet, so nothing on order is taken off.");
  if (!r.sources.items) notes.push("Business Central's item list couldn't be read, so codes in the file are matched to open PO item numbers as they are.");
  if (r.unlocated.openPo || r.unlocated.invoiced)
    notes.push(`${qty(r.unlocated.openPo + r.unlocated.invoiced)} units on orders or invoices have no location and aren't counted. Choose a default location in Settings.`);
  if (r.tooOld.poLines || r.tooOld.invoiceLines) notes.push(`Older than the cut-off, not counted: ${r.tooOld.poLines} open PO lines, ${r.tooOld.invoiceLines} invoice lines.`);
  if (round.demand.source) notes.push("Stock on hand isn't taken off for sales orders from Business Central: its API gives stock per item, not per location.");
  else if (r.sources.settings.countStock && !round.demand.columns.onHand) notes.push("The file has no stock column, so stock isn't taken off.");
  if (notes.length === 0) return null;
  return (
    <ul className="space-y-1 rounded-xl border border-warn/40 bg-warn-soft px-4 py-2.5 text-xs text-foreground">
      {notes.map((n) => (
        <li key={n}>• {n}</li>
      ))}
    </ul>
  );
}

function Breakdown({ l }: { l: NeedLine }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div>
        <p className="font-medium">Open purchase orders</p>
        {l.pos.length === 0 ? (
          <p className="text-muted">None for this item and location.</p>
        ) : (
          <ul className="mt-1 space-y-0.5 text-muted">
            {l.pos.map((p) => (
              <li key={p.orderNumber}>
                <span className="text-foreground">{p.orderNumber}</span> · {p.vendorName} · {p.orderDate} · {qty(p.toReceive)} to receive
                {p.invoiced ? ` (${qty(p.invoiced)} invoiced)` : ""}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <p className="font-medium">Supplier invoices, not received</p>
        {l.invoices.length === 0 ? (
          <p className="text-muted">None.</p>
        ) : (
          <ul className="mt-1 space-y-0.5 text-muted">
            {l.invoices.map((i, n) => (
              <li key={`${i.invoiceNumber}-${n}`}>
                <span className="text-foreground">{i.invoiceNumber || "No number"}</span> · {i.supplierName} · {i.invoiceDate || "no date"} · {qty(i.qty)}
                {i.against ? ` against ${i.against}` : " (on no open PO)"}
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="text-muted md:col-span-2">
        {qty(l.needed)} needed from {l.demandRows} order line{l.demandRows === 1 ? "" : "s"}
        {l.matchedBy === "gtin" ? `; code ${l.code} matched by barcode` : l.matchedBy === "none" ? `; ${l.code} isn't an item in Business Central` : ""}.
      </p>
    </div>
  );
}

function RoundList({ rounds, current }: { rounds: RoundSummary[]; current: string }) {
  const others = rounds.filter((r) => r.id !== current);
  if (others.length === 0) return <span />;
  return (
    <p className="text-xs text-muted">
      Earlier:{" "}
      {others.slice(0, 7).map((r, i) => (
        <span key={r.id}>
          {i > 0 && " · "}
          <Link href={`/automation/supplier-ordering?round=${r.id}`} className="underline underline-offset-2 hover:text-foreground">
            {r.roundDate}
            {r.seq > 1 ? ` (${r.seq})` : ""}
          </Link>
        </span>
      ))}
    </p>
  );
}

function Settings(props: { settings: NettingSettings; cutoffChoices: number[]; round: Round | null; canEdit: boolean; onError: (e?: string) => void }) {
  const [s, setS] = useState(props.settings);
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState(false);
  const codes = useMemo(() => {
    const set = new Set(s.locations.map((l) => l.code));
    for (const l of props.round?.result.lines ?? []) if (l.location) set.add(l.location);
    return [...set].sort();
  }, [s.locations, props.round]);
  const names = (code: string) => s.locations.find((l) => l.code === code)?.names.join(", ") ?? "";
  const setNames = (code: string, value: string) =>
    setS((cur) => ({ ...cur, locations: [...cur.locations.filter((l) => l.code !== code), { code, names: value.split(",").map((n) => n.trim()).filter(Boolean) }] }));
  const choices = props.cutoffChoices.includes(s.cutoffDays) ? props.cutoffChoices : [...props.cutoffChoices, s.cutoffDays].sort((a, b) => a - b);

  const save = () =>
    start(async () => {
      const r = await updateOrderingSettingsAction(
        { ...s, locations: s.locations.map((l) => ({ code: l.code, names: l.names })) },
        props.round?.id,
      );
      props.onError(r.error);
      setSaved(!r.error);
    });

  return (
    <details className="rounded-xl border border-border bg-surface shadow-sm">
      <summary className="cursor-pointer px-4 py-2.5 text-sm font-medium">
        Settings <span className="font-normal text-muted">· open POs and invoices from the last {props.settings.cutoffDays} days · stock {props.settings.countStock ? "taken off" : "not taken off"}{props.settings.defaultLocation ? ` · default location ${props.settings.defaultLocation}` : ""}</span>
      </summary>
      <div className="grid gap-4 border-t border-border px-4 py-3 text-sm md:grid-cols-3">
        <label className="block">
          <span className="block text-xs font-medium">Count open POs and invoices from the last</span>
          <select className={`${input} mt-1`} value={s.cutoffDays} disabled={!props.canEdit} onChange={(e) => setS({ ...s, cutoffDays: Number(e.target.value) })}>
            {choices.map((d) => (
              <option key={d} value={d}>
                {d} days
              </option>
            ))}
          </select>
          <span className="mt-1 block text-xs text-muted">Older open lines are taken as never coming.</span>
        </label>
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-1" checked={s.countStock} disabled={!props.canEdit} onChange={(e) => setS({ ...s, countStock: e.target.checked })} />
          <span>
            <span className="block text-xs font-medium">Take stock on hand off</span>
            <span className="block text-xs text-muted">From the file&apos;s stock column (On hand, Stock, Available), when it has one.</span>
          </span>
        </label>
        <label className="block">
          <span className="block text-xs font-medium">Default location</span>
          <select className={`${input} mt-1`} value={s.defaultLocation} disabled={!props.canEdit} onChange={(e) => setS({ ...s, defaultLocation: e.target.value })}>
            <option value="">None</option>
            {codes.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-xs text-muted">Where orders and invoices with no location count.</span>
        </label>
        <label className="block">
          <span className="block text-xs font-medium">Sales orders count as sleeping after</span>
          <select className={`${input} mt-1`} value={s.salesMinAgeDays} disabled={!props.canEdit} onChange={(e) => setS({ ...s, salesMinAgeDays: Number(e.target.value) })}>
            {[0, 1, 2, 3, 7].map((d) => (
              <option key={d} value={d}>
                {d === 0 ? "Straight away" : `${d} day${d === 1 ? "" : "s"}`}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-xs text-muted">Newer open orders are left out when pulling from Business Central.</span>
        </label>
        {codes.length > 0 && (
          <div className="md:col-span-3">
            <p className="text-xs font-medium">Location names in the file</p>
            <p className="text-xs text-muted">Business Central location code, and the names the sleeping orders file uses for it, separated by commas.</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {codes.map((c) => (
                <label key={c} className="flex items-center gap-2">
                  <span className="w-14 shrink-0 font-mono text-xs">{c}</span>
                  <input className={`${input} w-full`} value={names(c)} disabled={!props.canEdit} placeholder="e.g. Riyadh, Riyadh WH" onChange={(e) => setNames(c, e.target.value)} />
                </label>
              ))}
            </div>
          </div>
        )}
        {props.canEdit && (
          <div className="flex items-center gap-3 md:col-span-3">
            <button type="button" className={buttonClass("secondary")} disabled={pending} onClick={save}>
              {pending ? "Saving…" : props.round ? "Save and work it out again" : "Save"}
            </button>
            {saved && !pending && <span className="text-xs text-success">Saved.</span>}
          </div>
        )}
      </div>
    </details>
  );
}
