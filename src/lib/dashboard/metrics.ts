import { bucketLabel as bucketName } from "@/lib/automation/settlements/buckets";
import type { Bucket } from "@/lib/automation/settlements/buckets";
import { bucketLabel, bucketOf, buckets, grainFor, type DateRange, type Grain } from "./range";
import type { CodRec, InvoiceRec, ParcelRec, Records, RfqRec, RoundRec, RunRec, SettlementRec } from "./records";

// Every figure the Dashboard shows (D-125), from the records in load.ts. Pure: no DB, no React, so
// tests cover the numbers. Each chart item carries its drill-down: a breakdown by a second dimension
// and the underlying records with links, so a click goes figure → breakdown → record.

export type Unit = "count" | "money" | "percent";
/** A categorical slot (1–8, fixed order) or a status colour. */
export type Tone = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | "ok" | "warn" | "danger" | "muted";

export type DrillRec = { label: string; sub?: string; date?: string; amount?: number; status?: string; group: string; href?: string };
export type Drill = {
  title: string;
  unit: Unit;
  currency?: string;
  /** What the breakdown groups by, e.g. "By supplier". */
  by: string;
  breakdown: { label: string; value: number }[];
  records: DrillRec[];
  /** Records in all; `records` holds the first few. */
  total: number;
  /** "Open all" link for the whole list, when the automation's page can show it. */
  href?: string;
};
export type Item = { key: string; label: string; value: number; tone?: Tone; sub?: string; drill?: Drill };
export type StackRow = { key: string; label: string; values: number[]; drill?: Drill };
export type TableRow = { cells: (string | number | null)[]; href?: string };

type ChartBase = { id: string; title: string; description?: string; unit: Unit; currency?: string; note?: string; wide?: boolean };
export type Chart =
  | (ChartBase & { kind: "bars"; items: Item[] })
  | (ChartBase & { kind: "donut"; items: Item[] })
  | (ChartBase & { kind: "funnel"; items: Item[] })
  | (ChartBase & { kind: "columns"; items: Item[] })
  | (ChartBase & { kind: "line"; points: Item[] })
  | (ChartBase & { kind: "area"; points: Item[] })
  | (ChartBase & { kind: "stacked"; series: { key: string; label: string; tone: Tone }[]; rows: StackRow[] })
  | (ChartBase & { kind: "table"; columns: { label: string; numeric?: boolean; unit?: Unit }[]; rows: TableRow[] });

export type Kpi = { id: string; label: string; value: number | null; unit: Unit; currency?: string; spark?: number[]; hint?: string; tone?: Tone; drill?: Drill };
export type Section = { id: string; title: string; description: string; href: string; hrefLabel: string; kpis: Kpi[]; charts: Chart[]; empty?: { title: string; description: string; href: string; action: string } };
export type Dashboard = { range: DateRange; grain: Grain; glance: (Kpi & { section: string })[]; sections: Section[] };

const RECORDS_SHOWN = 25;
const BREAKDOWN_SHOWN = 8;
const r2 = (n: number) => Math.round(n * 100) / 100;
const sum = <T>(xs: T[], f: (x: T) => number) => r2(xs.reduce((n, x) => n + (f(x) || 0), 0));
const pct = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 1000) / 10 : null);

/** Groups and sums: the top few, then everything else as "Other". */
export function groupSum<T>(rows: T[], key: (t: T) => string, measure: (t: T) => number, top = BREAKDOWN_SHOWN): { label: string; value: number }[] {
  const m = new Map<string, number>();
  for (const r of rows) m.set(key(r) || "Unknown", (m.get(key(r) || "Unknown") ?? 0) + (measure(r) || 0));
  const all = [...m].map(([label, value]) => ({ label, value: r2(value) })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
  if (all.length <= top) return all;
  return [...all.slice(0, top - 1), { label: "Other", value: r2(all.slice(top - 1).reduce((n, x) => n + x.value, 0)) }];
}

export function drill<T>(
  title: string,
  rows: T[],
  o: { unit: Unit; currency?: string; by: string; group: (t: T) => string; measure: (t: T) => number; rec: (t: T) => Omit<DrillRec, "group">; href?: string; sortBy?: "amount" | "date" },
): Drill {
  const breakdown = groupSum(rows, o.group, o.measure);
  const top = new Set(breakdown.map((b) => b.label));
  const recs = rows.map((t) => {
    const g = o.group(t) || "Unknown";
    return { ...o.rec(t), group: top.has(g) ? g : "Other" };
  });
  if (o.sortBy === "amount") recs.sort((a, b) => Math.abs(b.amount ?? 0) - Math.abs(a.amount ?? 0));
  else recs.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  return { title, unit: o.unit, currency: o.currency, by: o.by, breakdown, records: recs.slice(0, RECORDS_SHOWN), total: rows.length, href: o.href };
}

/** The currency most records are in, and the records in it; money figures only add up one currency. */
export function mainCurrency<T>(rows: T[], ccy: (t: T) => string): { currency: string; inIt: T[]; others: number } {
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(ccy(r), (counts.get(ccy(r)) ?? 0) + 1);
  const currency = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? "";
  const inIt = rows.filter((r) => ccy(r) === currency);
  return { currency, inIt, others: rows.length - inIt.length };
}

const otherCcyNote = (others: number, ccy: string, what: string) => (others ? `${others} ${what} in other currencies aren't in the ${ccy || "money"} figures.` : undefined);

type Clock = { range: DateRange; grain: Grain; slots: string[] };

/** One value per period, for sparklines and time charts. */
function series<T>(c: Clock, rows: T[], date: (t: T) => string, measure: (t: T) => number): number[] {
  const m = new Map<string, number>();
  for (const r of rows) {
    const d = date(r);
    if (!d) continue;
    const b = bucketOf(d, c.grain);
    m.set(b, (m.get(b) ?? 0) + (measure(r) || 0));
  }
  return c.slots.map((s) => r2(m.get(s) ?? 0));
}

function timePoints<T>(c: Clock, rows: T[], date: (t: T) => string, measure: (t: T) => number, drillFor: (inSlot: T[], label: string) => Drill): Item[] {
  return c.slots.map((s) => {
    const inSlot = rows.filter((r) => date(r) && bucketOf(date(r), c.grain) === s);
    const label = bucketLabel(s, c.grain);
    return { key: s, label, value: sum(inSlot, measure), drill: inSlot.length ? drillFor(inSlot, label) : undefined };
  });
}

const day = (iso: string) => iso.slice(0, 10);

// ─── Reconciliations ────────────────────────────────────────────────────────

const SEVERITY: { key: "high" | "medium" | "info"; label: string; tone: Tone }[] = [
  { key: "high", label: "Money missing or wrong", tone: "danger" },
  { key: "medium", label: "Timing and ageing", tone: "warn" },
  { key: "info", label: "For planning", tone: "muted" },
];

export function reconSection(c: Clock, runs: RunRec[]): Section {
  const base = { id: "reconciliations", title: "Reconciliations", description: "Runs, how much matched, and what's left to look at.", href: "/runs", hrefLabel: "All reconciliations" };
  if (!runs.length) return { ...base, kpis: [], charts: [], empty: { title: "No reconciliations in this period", description: "Run a reconciliation and its match rate, exceptions and value at risk show here.", href: "/templates", action: "Start a reconciliation" } };
  const done = runs.filter((r) => r.ranAt);
  const { currency, inIt: money, others } = mainCurrency(done, (r) => r.currency);
  const runHref = (r: RunRec) => `/runs/${r.id}`;
  const runRow = (r: RunRec) => ({ label: r.template, sub: r.ranAt ? `${r.exceptions} exceptions · ${matchText(r)}` : "Not run yet", date: day(r.createdAt), href: runHref(r) });
  const matchText = (r: RunRec) => (r.leftRows ? `${pct(r.matchedLeft, r.leftRows)}% matched` : "nothing to match");
  const left = sum(done, (r) => r.leftRows);
  const matched = sum(done, (r) => r.matchedLeft);
  const byTemplate = (rows: RunRec[], title: string, measure: (r: RunRec) => number, unit: Unit) =>
    drill(title, rows, { unit, currency: unit === "money" ? currency : undefined, by: "By reconciliation", group: (r) => r.template, measure, rec: (r) => ({ ...runRow(r), amount: measure(r) }), href: "/runs" });

  const kpis: Kpi[] = [
    { id: "runs", label: "Runs", value: runs.length, unit: "count", spark: series(c, runs, (r) => r.createdAt, () => 1), hint: `${done.length} with a result`, drill: byTemplate(runs, "Runs", () => 1, "count") },
    {
      id: "match",
      label: "Match rate",
      value: pct(matched, left),
      unit: "percent",
      spark: c.slots.map((s) => {
        const inSlot = done.filter((r) => bucketOf(r.createdAt, c.grain) === s);
        return pct(sum(inSlot, (r) => r.matchedLeft), sum(inSlot, (r) => r.leftRows)) ?? 0;
      }),
      hint: `${matched.toLocaleString("en-US")} of ${left.toLocaleString("en-US")} records`,
      tone: "ok",
      drill: drill("Match rate by run", done, { unit: "percent", by: "Records matched, by reconciliation", group: (r) => r.template, measure: (r) => r.matchedLeft, rec: (r) => ({ ...runRow(r), amount: pct(r.matchedLeft, r.leftRows) ?? 0 }), href: "/runs" }),
    },
    { id: "exceptions", label: "Exceptions", value: sum(done, (r) => r.exceptions), unit: "count", spark: series(c, done, (r) => r.createdAt, (r) => r.exceptions), tone: "warn", drill: byTemplate(done, "Exceptions", (r) => r.exceptions, "count") },
    { id: "risk", label: "Value at risk", value: sum(money, (r) => r.value), unit: "money", currency, spark: series(c, money, (r) => r.createdAt, (r) => r.value), tone: "danger", hint: otherCcyNote(others, currency, "runs"), drill: byTemplate(money, "Value at risk", (r) => r.value, "money") },
  ];

  // Exceptions by check, across runs: one row per (run, check).
  const checkRows = done.flatMap((r) => r.checks.map((k) => ({ run: r, ...k })));
  const checkTotals = groupSum(checkRows, (k) => k.label, (k) => k.count, 10);
  const checkBars: Chart = {
    id: "recon-checks",
    kind: "bars",
    title: "Exceptions by check",
    description: "Which checks find the most. Click one for the runs it came from.",
    unit: "count",
    items: checkTotals.map((t) => {
      const rows = t.label === "Other" ? checkRows.filter((k) => !checkTotals.some((x) => x.label === k.label)) : checkRows.filter((k) => k.label === t.label);
      const sev = SEVERITY.find((s) => s.key === (rows[0]?.severity ?? "high"));
      return {
        key: t.label,
        label: t.label,
        value: t.value,
        sub: t.label === "Other" ? undefined : sev?.label,
        tone: t.label === "Other" ? "muted" : 1,
        drill: drill(t.label, rows, { unit: "count", by: "By reconciliation", group: (k) => k.run.template, measure: (k) => k.count, rec: (k) => ({ label: k.run.template, sub: `${k.count} found · ${k.label}`, date: day(k.run.createdAt), amount: k.count, href: runHref(k.run) }), sortBy: "amount" }),
      };
    }),
  };
  const sevRows = checkRows.filter((k) => k.run.currency === currency);
  const severityDonut: Chart = {
    id: "recon-severity",
    kind: "donut",
    title: "Value at risk by kind",
    description: "Money missing or wrong, timing, and planning items.",
    unit: "money",
    currency,
    items: SEVERITY.map((s) => {
      const rows = sevRows.filter((k) => k.severity === s.key);
      return { key: s.key, label: s.label, value: sum(rows, (k) => k.value), tone: s.tone, drill: drill(s.label, rows, { unit: "money", currency, by: "By check", group: (k) => k.label, measure: (k) => k.value, rec: (k) => ({ label: k.run.template, sub: k.label, date: day(k.run.createdAt), amount: k.value, href: runHref(k.run) }), sortBy: "amount" }) };
    }).filter((i) => i.value > 0),
  };
  const trend: Chart = {
    id: "recon-trend",
    kind: "line",
    title: "Exceptions over time",
    unit: "count",
    points: timePoints(c, done, (r) => r.createdAt, (r) => r.exceptions, (rows, label) => byTemplate(rows, `Exceptions, ${label}`, (r) => r.exceptions, "count")),
  };
  const templates = [...new Set(runs.map((r) => r.template))];
  const table: Chart = {
    id: "recon-table",
    kind: "table",
    title: "By reconciliation",
    unit: "count",
    columns: [{ label: "Reconciliation" }, { label: "Runs", numeric: true }, { label: "Match rate", numeric: true, unit: "percent" }, { label: "Exceptions", numeric: true }, { label: `Value at risk${currency ? ` (${currency})` : ""}`, numeric: true, unit: "money" }],
    rows: templates
      .map((t) => {
        const rs = runs.filter((r) => r.template === t);
        const ds = rs.filter((r) => r.ranAt);
        return { cells: [t, rs.length, pct(sum(ds, (r) => r.matchedLeft), sum(ds, (r) => r.leftRows)), sum(ds, (r) => r.exceptions), sum(ds.filter((r) => r.currency === currency), (r) => r.value)], href: `/runs/${rs[0].id}` };
      })
      .sort((a, b) => Number(b.cells[4]) - Number(a.cells[4])),
  };
  return { ...base, kpis, charts: [checkBars, severityDonut, trend, table].filter((x) => x.kind !== "donut" || (x as { items: Item[] }).items.length) };
}

// ─── Purchase invoices ──────────────────────────────────────────────────────

const INVOICE_STATUS: { key: string; label: string; tone: Tone; has: (i: InvoiceRec) => boolean }[] = [
  { key: "failed", label: "Couldn't read", tone: "danger", has: (i) => i.status === "failed" },
  { key: "needs_review", label: "Needs review", tone: "warn", has: (i) => i.status === "needs_review" },
  { key: "ready", label: "Ready to approve", tone: 1, has: (i) => i.status === "ready" },
  { key: "approved", label: "Approved", tone: 3, has: (i) => i.status === "approved" || i.status === "pushing" },
  { key: "pushed", label: "In the ERP", tone: "ok", has: (i) => i.status === "pushed" },
];

export function invoiceSection(c: Clock, invoices: InvoiceRec[]): Section {
  const base = { id: "purchase-invoices", title: "Purchase invoices", description: "Captured, reviewed, approved and sent to the ERP.", href: "/automation/purchase-invoices", hrefLabel: "Invoice queue" };
  if (!invoices.length) return { ...base, kpis: [], charts: [], empty: { title: "No purchase invoices in this period", description: "Drop supplier invoice PDFs in and they're read, checked and queued for review.", href: "/automation/purchase-invoices", action: "Capture invoices" } };
  const { currency, inIt: money, others } = mainCurrency(invoices, (i) => i.currency);
  const href = (i: InvoiceRec) => `/automation/purchase-invoices/${i.id}`;
  const statusLabel = (i: InvoiceRec) => INVOICE_STATUS.find((s) => s.has(i))?.label ?? i.status;
  const rec = (i: InvoiceRec) => ({ label: `${i.supplier} · ${i.number}`, sub: `${statusLabel(i)} · read by ${i.readBy}`, date: day(i.createdAt), amount: i.total ?? 0, status: statusLabel(i), href: href(i) });
  const bySupplier = (rows: InvoiceRec[], title: string) => drill(title, rows, { unit: "count", by: "By supplier", group: (i) => i.supplier, measure: () => 1, rec, href: "/automation/purchase-invoices" });
  const byStatus = (rows: InvoiceRec[], title: string) => drill(title, rows, { unit: "money", currency, by: "By status", group: statusLabel, measure: (i) => i.total ?? 0, rec, sortBy: "amount" });

  const toReview = invoices.filter((i) => i.status === "needs_review" || i.status === "ready");
  const inErp = invoices.filter((i) => i.status === "pushed");
  const approved = invoices.filter((i) => i.status === "approved" || i.status === "pushing" || i.status === "pushed");
  const read = invoices.filter((i) => i.status !== "failed");
  const ai = invoices.filter((i) => i.ai);
  const kpis: Kpi[] = [
    { id: "captured", label: "Captured", value: invoices.length, unit: "count", spark: series(c, invoices, (i) => i.createdAt, () => 1), hint: `${ai.length} read by AI`, drill: bySupplier(invoices, "Captured") },
    { id: "value", label: "Invoice value", value: sum(money, (i) => i.total ?? 0), unit: "money", currency, spark: series(c, money, (i) => i.createdAt, (i) => i.total ?? 0), hint: otherCcyNote(others, currency, "invoices") ?? "incl. VAT", drill: byStatus(money, "Invoice value") },
    { id: "review", label: "To review", value: toReview.length, unit: "count", tone: "warn", hint: `${invoices.filter((i) => i.status === "failed").length} couldn't be read`, drill: bySupplier(toReview, "To review") },
    { id: "erp", label: "In the ERP", value: inErp.length, unit: "count", tone: "ok", spark: series(c, inErp, (i) => i.pushedAt ?? i.createdAt, () => 1), hint: `${pct(inErp.length, invoices.length) ?? 0}% of captured`, drill: bySupplier(inErp, "In the ERP") },
  ];
  const funnel: Chart = {
    id: "invoice-funnel",
    kind: "funnel",
    title: "From PDF to ERP",
    description: "How many invoices got through each step.",
    unit: "count",
    items: [
      { key: "captured", label: "Captured", value: invoices.length, tone: 1, drill: bySupplier(invoices, "Captured") },
      { key: "read", label: "Read", value: read.length, tone: 1, drill: bySupplier(read, "Read") },
      { key: "approved", label: "Approved", value: approved.length, tone: 3, drill: bySupplier(approved, "Approved") },
      { key: "erp", label: "In the ERP", value: inErp.length, tone: "ok", drill: bySupplier(inErp, "In the ERP") },
    ],
  };
  const statusDonut: Chart = {
    id: "invoice-status",
    kind: "donut",
    title: "Where invoices are now",
    unit: "count",
    items: INVOICE_STATUS.map((s) => {
      const rows = invoices.filter(s.has);
      return { key: s.key, label: s.label, value: rows.length, tone: s.tone, drill: bySupplier(rows, s.label) };
    }).filter((i) => i.value > 0),
  };
  const supplierTotals = groupSum(money, (i) => i.supplier, (i) => i.total ?? 0);
  const supplierBars: Chart = {
    id: "invoice-suppliers",
    kind: "bars",
    title: "Invoice value by supplier",
    description: "Accounts payable captured, incl. VAT.",
    unit: "money",
    currency,
    note: otherCcyNote(others, currency, "invoices"),
    items: supplierTotals.map((t) => {
      const rows = t.label === "Other" ? money.filter((i) => !supplierTotals.some((x) => x.label === i.supplier)) : money.filter((i) => i.supplier === t.label);
      return { key: t.label, label: t.label, value: t.value, tone: t.label === "Other" ? "muted" : 1, sub: `${rows.length} invoice${rows.length === 1 ? "" : "s"}`, drill: byStatus(rows, t.label) };
    }),
  };
  const readGroups = groupSum(invoices, (i) => i.readBy, () => 1);
  const readDonut: Chart = {
    id: "invoice-read",
    kind: "donut",
    title: "How invoices were read",
    description: "AI is only asked when the rules can't read or check a PDF.",
    unit: "count",
    items: readGroups.map((g, k) => {
      const rows = invoices.filter((i) => i.readBy === g.label || (g.label === "Other" && !readGroups.some((x) => x.label === i.readBy)));
      return { key: g.label, label: g.label, value: g.value, tone: g.label === "Not read" ? "danger" : g.label === "AI" ? 7 : (([1, 3, 4, 5] as Tone[])[k % 4]), drill: bySupplier(rows, `Read by ${g.label}`) };
    }),
  };
  const perPeriod: Chart = {
    id: "invoice-trend",
    kind: "columns",
    title: "Captured per period",
    unit: "count",
    items: timePoints(c, invoices, (i) => i.createdAt, () => 1, (rows, label) => bySupplier(rows, `Captured, ${label}`)),
  };
  return { ...base, kpis, charts: [funnel, statusDonut, supplierBars, readDonut, perPeriod] };
}

// ─── Supplier ordering ──────────────────────────────────────────────────────

type RfqRow = RfqRec & { round: RoundRec };
type OrderRow = RoundRec["orders"][number] & { round: RoundRec };

export function orderingSection(c: Clock, rounds: RoundRec[], currency: string): Section {
  const base = { id: "supplier-ordering", title: "Supplier ordering", description: "Price requests, replies, and the orders placed.", href: "/automation/supplier-ordering", hrefLabel: "Supplier ordering" };
  if (!rounds.length) return { ...base, kpis: [], charts: [], empty: { title: "No ordering rounds in this period", description: "Upload what to order and Sawwi asks suppliers for prices, picks the best and makes the orders.", href: "/automation/supplier-ordering", action: "Start a round" } };
  const rfqs: RfqRow[] = rounds.flatMap((r) => r.rfqs.map((q) => ({ ...q, round: r })));
  const orders: OrderRow[] = rounds.flatMap((r) => r.orders.map((o) => ({ ...o, round: r })));
  const sent = rfqs.filter((q) => q.sentAt);
  const replied = rfqs.filter((q) => q.status === "replied" || q.repliedAt);
  const created = orders.filter((o) => o.erpStatus === "created");
  const roundHref = (r: RoundRec, step: string) => `/automation/supplier-ordering?round=${r.id}&step=${step}`;
  const rfqRec = (q: RfqRow) => ({ label: q.supplier, sub: `Round of ${q.round.roundDate} · ${q.status === "replied" ? `replied, ${q.quotes.length} prices` : q.sentAt ? "sent, no reply yet" : "not sent"}`, date: q.round.roundDate, status: q.status, href: roundHref(q.round, "prices") });
  const orderRec = (o: OrderRow) => ({ label: `${o.poRef} · ${o.supplier}`, sub: `${o.location} · ${o.lines} lines${o.erpPoNumber ? ` · BC ${o.erpPoNumber}` : ""}`, date: o.round.roundDate, amount: o.valueLocal, href: roundHref(o.round, "orders") });
  const rfqDrill = (rows: RfqRow[], title: string) => drill(title, rows, { unit: "count", by: "By supplier", group: (q) => q.supplier, measure: () => 1, rec: rfqRec });
  const orderDrill = (rows: OrderRow[], title: string, by: "supplier" | "location" = "supplier") =>
    drill(title, rows, { unit: "money", currency, by: by === "supplier" ? "By supplier" : "By location", group: (o) => (by === "supplier" ? o.supplier : o.location), measure: (o) => o.valueLocal, rec: orderRec, sortBy: "amount" });
  const spend = sum(orders, (o) => o.valueLocal);

  const kpis: Kpi[] = [
    { id: "rounds", label: "Rounds", value: rounds.length, unit: "count", spark: series(c, rounds, (r) => r.roundDate, () => 1), hint: `${sum(rounds, (r) => r.lines.length)} lines priced` },
    { id: "requests", label: "Price requests sent", value: sent.length, unit: "count", spark: series(c, sent, (q) => q.round.roundDate, () => 1), drill: rfqDrill(sent, "Price requests sent") },
    { id: "reply", label: "Reply rate", value: pct(replied.length, sent.length), unit: "percent", tone: "ok", hint: `${replied.length} of ${sent.length} replied`, drill: rfqDrill(replied, "Replies") },
    { id: "spend", label: "Ordered", value: spend, unit: "money", currency, spark: series(c, orders, (o) => o.round.roundDate, (o) => o.valueLocal), hint: `${orders.length} orders · ${created.length} created in Business Central`, drill: orderDrill(orders, "Orders") },
  ];
  const funnel: Chart = {
    id: "ordering-funnel",
    kind: "funnel",
    title: "From price request to purchase order",
    unit: "count",
    items: [
      { key: "asked", label: "Price requests", value: rfqs.length, tone: 1, drill: rfqDrill(rfqs, "Price requests") },
      { key: "sent", label: "Sent", value: sent.length, tone: 1, drill: rfqDrill(sent, "Sent") },
      { key: "replied", label: "Replied", value: replied.length, tone: 3, drill: rfqDrill(replied, "Replied") },
      { key: "confirmed", label: "Orders confirmed", value: orders.length, tone: 3, drill: orderDrill(orders, "Orders confirmed") },
      { key: "created", label: "Created in BC", value: created.length, tone: "ok", drill: orderDrill(created, "Created in Business Central") },
    ],
  };
  const supplierTotals = groupSum(orders, (o) => o.supplier, (o) => o.valueLocal);
  const spendBars: Chart = {
    id: "ordering-spend",
    kind: "bars",
    title: "Spend by supplier",
    description: "Confirmed orders, at the chosen prices.",
    unit: "money",
    currency,
    items: supplierTotals.map((t) => {
      const rows = t.label === "Other" ? orders.filter((o) => !supplierTotals.some((x) => x.label === o.supplier)) : orders.filter((o) => o.supplier === t.label);
      return { key: t.label, label: t.label, value: t.value, tone: t.label === "Other" ? "muted" : 3, sub: `${rows.length} order${rows.length === 1 ? "" : "s"}`, drill: orderDrill(rows, t.label, "location") };
    }),
  };
  const suppliers = [...new Set(sent.map((q) => q.supplier))];
  const replyBars: Chart = {
    id: "ordering-replies",
    kind: "bars",
    title: "Reply rate by supplier",
    description: "Share of price requests each supplier answered.",
    unit: "percent",
    items: suppliers
      .map((s) => {
        const mine = sent.filter((q) => q.supplier === s);
        const yes = mine.filter((q) => q.status === "replied" || q.repliedAt);
        return { key: s, label: s, value: pct(yes.length, mine.length) ?? 0, sub: `${yes.length} of ${mine.length}`, tone: 1 as Tone, drill: drill(s, mine, { unit: "count", by: "Replied or not", group: (q) => (q.status === "replied" || q.repliedAt ? "Replied" : "No reply"), measure: () => 1, rec: rfqRec }) };
      })
      .sort((a, b) => b.value - a.value)
      .slice(0, 10),
  };
  const trend: Chart = {
    id: "ordering-trend",
    kind: "area",
    title: "Spend over time",
    unit: "money",
    currency,
    points: timePoints(c, orders, (o) => o.round.roundDate, (o) => o.valueLocal, (rows, label) => orderDrill(rows, `Orders, ${label}`)),
  };
  return { ...base, kpis, charts: [funnel, spendBars, replyBars, trend] };
}

// ─── COD remittances ────────────────────────────────────────────────────────

const ISSUES: { key: ParcelRec["issue"] & string; tone: Tone }[] = [
  { key: "Short", tone: "danger" },
  { key: "No invoice", tone: "danger" },
  { key: "Invoice already paid", tone: "warn" },
  { key: "Already remitted", tone: "warn" },
  { key: "Needs a decision", tone: "warn" },
  { key: "Over", tone: 4 },
  { key: "Left out", tone: "muted" },
];

export function codSection(c: Clock, batches: CodRec[]): Section {
  const base = { id: "cod", title: "COD remittances", description: "Cash couriers collected, their fees, and parcels that don't line up.", href: "/automation/cod", hrefLabel: "Remittances" };
  if (!batches.length) return { ...base, kpis: [], charts: [], empty: { title: "No COD remittances in this period", description: "Drop a courier's remittance report in and each parcel is matched to its invoice.", href: "/automation/cod", action: "Add a remittance" } };
  const { currency, inIt: money, others } = mainCurrency(batches, (b) => b.currency);
  const href = (b: CodRec) => `/automation/cod/${b.id}`;
  const batchRec = (b: CodRec) => ({ label: `${b.courier} · ${b.batchId}`, sub: `${b.parcels.length} parcels · net ${b.net.toLocaleString("en-US", { minimumFractionDigits: 2 })}`, date: b.postingDate || day(b.createdAt), amount: b.collected, status: b.status, href: href(b) });
  const batchDrill = (rows: CodRec[], title: string, by: "courier" | "status" = "courier") =>
    drill(title, rows, { unit: "money", currency, by: by === "courier" ? "By courier" : "By status", group: (b) => (by === "courier" ? b.courier : b.status.replace("_", " ")), measure: (b) => b.collected, rec: batchRec, sortBy: "date" });
  const parcels = money.flatMap((b) => b.parcels.map((p) => ({ ...p, batch: b })));
  const problems = parcels.filter((p) => p.issue && p.issue !== "Over");
  const parcelRec = (p: (typeof parcels)[number]) => ({
    label: `${p.awb || p.orderRef} · ${p.issue}`,
    sub: `Order ${p.orderRef || "?"} · ${p.batch.courier} ${p.batch.batchId}${p.gap !== null && p.gap !== 0 ? ` · ${p.gap > 0 ? "short" : "over"} ${Math.abs(p.gap).toFixed(2)}` : ""}`,
    date: p.batch.postingDate || day(p.batch.createdAt),
    amount: p.issue === "Short" || p.issue === "Over" ? Math.abs(p.gap ?? 0) : p.collected,
    href: href(p.batch),
  });

  const kpis: Kpi[] = [
    { id: "collected", label: "Cash collected", value: sum(money, (b) => b.collected), unit: "money", currency, spark: series(c, money, (b) => b.postingDate || b.createdAt, (b) => b.collected), hint: otherCcyNote(others, currency, "batches") ?? `${parcels.length} parcels in ${money.length} batches`, drill: batchDrill(money, "Cash collected") },
    { id: "net", label: "Net remitted", value: sum(money, (b) => b.net), unit: "money", currency, spark: series(c, money, (b) => b.postingDate || b.createdAt, (b) => b.net), tone: "ok", drill: batchDrill(money, "Net remitted", "status") },
    { id: "fees", label: "Courier fees + VAT", value: sum(money, (b) => b.fees + b.vat), unit: "money", currency, hint: `${pct(sum(money, (b) => b.fees + b.vat), sum(money, (b) => b.collected)) ?? 0}% of cash collected` },
    { id: "problems", label: "Short or unmatched parcels", value: problems.length, unit: "count", tone: "danger", hint: `${sum(problems.filter((p) => p.issue === "Short"), (p) => p.gap ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2 })} short in all`, drill: drill("Short or unmatched parcels", problems, { unit: "count", by: "By issue", group: (p) => p.issue ?? "", measure: () => 1, rec: parcelRec }) },
  ];
  const couriers = [...new Set(money.map((b) => b.courier))];
  const stacked: Chart = {
    id: "cod-couriers",
    kind: "stacked",
    title: "Where the cash went, by courier",
    description: "Cash collected = net paid to you + fee + VAT on the fee.",
    unit: "money",
    currency,
    series: [
      { key: "net", label: "Net remitted", tone: 3 },
      { key: "fees", label: "Courier fee", tone: 2 },
      { key: "vat", label: "VAT on fee", tone: 4 },
    ],
    rows: couriers
      .map((k) => {
        const rows = money.filter((b) => b.courier === k);
        return { key: k, label: k, values: [sum(rows, (b) => b.net), sum(rows, (b) => b.fees), sum(rows, (b) => b.vat)], drill: batchDrill(rows, k, "status") };
      })
      .sort((a, b) => b.values[0] + b.values[1] + b.values[2] - (a.values[0] + a.values[1] + a.values[2])),
  };
  const issueBars: Chart = {
    id: "cod-issues",
    kind: "bars",
    title: "Parcels that need a look",
    description: "Click an issue for the parcels and their batches.",
    unit: "count",
    items: ISSUES.map((i) => {
      const rows = parcels.filter((p) => p.issue === i.key);
      return { key: i.key, label: i.key, value: rows.length, tone: i.tone, drill: drill(i.key, rows, { unit: "count", by: "By courier", group: (p) => p.batch.courier, measure: () => 1, rec: parcelRec }) };
    }).filter((x) => x.value > 0),
  };
  const feeDonut: Chart = {
    id: "cod-fees",
    kind: "donut",
    title: "Fees by courier",
    unit: "money",
    currency,
    items: couriers
      .map((k, n) => {
        const rows = money.filter((b) => b.courier === k);
        return { key: k, label: k, value: sum(rows, (b) => b.fees + b.vat), tone: ((n % 8) + 1) as Tone, drill: drill(`${k} fees`, rows, { unit: "money", currency, by: "By batch", group: (b) => b.batchId, measure: (b) => b.fees + b.vat, rec: (b) => ({ ...batchRec(b), amount: r2(b.fees + b.vat) }), sortBy: "amount" }) };
      })
      .sort((a, b) => b.value - a.value),
  };
  const trend: Chart = {
    id: "cod-trend",
    kind: "line",
    title: "Cash collected over time",
    unit: "money",
    currency,
    points: timePoints(c, money, (b) => b.postingDate || b.createdAt, (b) => b.collected, (rows, label) => batchDrill(rows, `Cash collected, ${label}`)),
  };
  if (!issueBars.items.length) issueBars.note = "Every parcel matched its invoice.";
  return { ...base, kpis, charts: [stacked, issueBars, feeDonut, trend] };
}

// ─── Marketplace settlements ────────────────────────────────────────────────

const FEE_BUCKETS: Bucket[] = ["commission", "fulfilment", "storage", "advertising", "other_fees", "fee_vat"];
const feeLabel = (b: string) => (b === "unclassified" ? "Not sorted yet" : bucketName(b as Bucket));
/** Sales (item prices and shipping charged), as a positive number. */
export const salesOf = (s: SettlementRec) => r2((s.buckets.sales ?? 0) + (s.buckets.shipping ?? 0));
export const refundsOf = (s: SettlementRec) => r2(-((s.buckets.refunds ?? 0) + (s.buckets.promotions ?? 0)));
export const feesOf = (s: SettlementRec) => r2(-FEE_BUCKETS.reduce((n, b) => n + (s.buckets[b] ?? 0), 0));
export const vatOf = (s: SettlementRec) => r2(Math.abs(s.buckets.sales_vat ?? 0));

export function settlementSection(c: Clock, all: SettlementRec[]): Section {
  const base = { id: "settlements", title: "Marketplace settlements", description: "Sales, fees, refunds and payouts, by marketplace.", href: "/automation/settlements", hrefLabel: "Settlements" };
  if (!all.length) return { ...base, kpis: [], charts: [], empty: { title: "No settlements in this period", description: "Drop an Amazon or noon settlement report in and it becomes a balanced journal.", href: "/automation/settlements", action: "Add a settlement" } };
  const { currency, inIt: rows, others } = mainCurrency(all, (s) => s.currency);
  const href = (s: SettlementRec) => `/automation/settlements/${s.id}`;
  const rec = (s: SettlementRec, amount: number) => ({ label: `${s.marketplace} · ${s.settlementId}`, sub: `${s.periodStart} to ${s.periodEnd} · ${s.orders} orders`, date: s.periodEnd || day(s.createdAt), amount, status: s.status, href: href(s) });
  const byMarketplace = (xs: SettlementRec[], title: string, measure: (s: SettlementRec) => number) => drill(title, xs, { unit: "money", currency, by: "By marketplace", group: (s) => s.marketplace, measure, rec: (s) => rec(s, measure(s)), href: "/automation/settlements" });
  const when = (s: SettlementRec) => s.periodEnd || s.createdAt;

  const kpis: Kpi[] = [
    { id: "sales", label: "Sales", value: sum(rows, salesOf), unit: "money", currency, spark: series(c, rows, when, salesOf), hint: otherCcyNote(others, currency, "settlements") ?? "items and shipping charged", drill: byMarketplace(rows, "Sales", salesOf) },
    { id: "fees", label: "Marketplace fees", value: sum(rows, feesOf), unit: "money", currency, spark: series(c, rows, when, feesOf), tone: "warn", hint: `${pct(sum(rows, feesOf), sum(rows, salesOf)) ?? 0}% of sales, incl. VAT on fees`, drill: byMarketplace(rows, "Fees", feesOf) },
    { id: "refunds", label: "Refunds and promotions", value: sum(rows, refundsOf), unit: "money", currency, spark: series(c, rows, when, refundsOf), tone: "danger", drill: byMarketplace(rows, "Refunds and promotions", refundsOf) },
    { id: "payout", label: "Payouts", value: sum(rows, (s) => s.payout), unit: "money", currency, spark: series(c, rows, when, (s) => s.payout), tone: "ok", hint: `${rows.length} settlements`, drill: byMarketplace(rows, "Payouts", (s) => s.payout) },
  ];
  const markets = [...new Set(rows.map((s) => s.marketplace))];
  const feeKeys = [...FEE_BUCKETS, "unclassified"].filter((b) => rows.some((s) => (s.buckets[b] ?? 0) !== 0));
  const stacked: Chart = {
    id: "settlement-fees",
    kind: "stacked",
    title: "Fees by marketplace",
    description: "What each marketplace charged, by kind of fee.",
    unit: "money",
    currency,
    series: feeKeys.map((b, n) => ({ key: b, label: feeLabel(b), tone: b === "unclassified" ? ("muted" as Tone) : (((n % 8) + 1) as Tone) })),
    rows: markets.map((m) => {
      const xs = rows.filter((s) => s.marketplace === m);
      return { key: m, label: m, values: feeKeys.map((b) => r2(-sum(xs, (s) => s.buckets[b] ?? 0))), drill: drill(`${m} fees`, xs, { unit: "money", currency, by: "By settlement", group: (s) => s.settlementId, measure: feesOf, rec: (s) => rec(s, feesOf(s)), sortBy: "date" }) };
    }),
  };
  const payoutBars: Chart = {
    id: "settlement-payouts",
    kind: "bars",
    title: "Payout by marketplace",
    unit: "money",
    currency,
    items: markets
      .map((m, n) => {
        const xs = rows.filter((s) => s.marketplace === m);
        return { key: m, label: m, value: sum(xs, (s) => s.payout), sub: `${xs.length} settlements`, tone: ((n % 8) + 1) as Tone, drill: drill(m, xs, { unit: "money", currency, by: "By status", group: (s) => s.status.replace("_", " "), measure: (s) => s.payout, rec: (s) => rec(s, s.payout) }) };
      })
      .sort((a, b) => b.value - a.value),
  };
  const feeDonut: Chart = {
    id: "settlement-fee-kinds",
    kind: "donut",
    title: "Fees by kind",
    unit: "money",
    currency,
    items: feeKeys
      .map((b, n) => {
        const xs = rows.filter((s) => (s.buckets[b] ?? 0) !== 0);
        const m = (s: SettlementRec) => r2(-(s.buckets[b] ?? 0));
        return { key: b, label: feeLabel(b), value: sum(xs, m), tone: b === "unclassified" ? ("muted" as Tone) : (((n % 8) + 1) as Tone), drill: byMarketplace(xs, feeLabel(b), m) };
      })
      .filter((i) => i.value > 0),
  };
  const trend: Chart = {
    id: "settlement-trend",
    kind: "area",
    title: "Payouts over time",
    unit: "money",
    currency,
    points: timePoints(c, rows, when, (s) => s.payout, (xs, label) => byMarketplace(xs, `Payouts, ${label}`, (s) => s.payout)),
  };
  const table: Chart = {
    id: "settlement-table",
    kind: "table",
    title: "Summary by marketplace",
    unit: "money",
    currency,
    wide: true,
    columns: [{ label: "Marketplace" }, { label: "Settlements", numeric: true }, { label: "Sales", numeric: true, unit: "money" }, { label: "Refunds", numeric: true, unit: "money" }, { label: "Fees", numeric: true, unit: "money" }, { label: "Output VAT", numeric: true, unit: "money" }, { label: "Payout", numeric: true, unit: "money" }],
    rows: markets.map((m) => {
      const xs = rows.filter((s) => s.marketplace === m);
      return { cells: [m, xs.length, sum(xs, salesOf), sum(xs, refundsOf), sum(xs, feesOf), sum(xs, vatOf), sum(xs, (s) => s.payout)], href: "/automation/settlements" };
    }),
  };
  return { ...base, kpis, charts: [stacked, feeDonut, payoutBars, trend, table] };
}

// ─── Inbox ──────────────────────────────────────────────────────────────────

const KIND_LABEL: Record<string, string> = { supplier: "Suppliers", courier: "Couriers", marketplace: "Marketplaces and payment providers", contact: "Contacts", other: "Possibly relevant" };
export const DESTINATION_LABEL: Record<string, string> = { purchase_invoices: "Purchase invoices", cod: "COD remittances", settlements: "Settlements", supplier_ordering: "Supplier ordering" };

export function inboxSection(c: Clock, inbox: Records["inbox"]): Section {
  const base = { id: "inbox", title: "Your Inbox", description: "Work email pulled from your own mailbox, and where it went.", href: "/inbox", hrefLabel: "Open your Inbox" };
  if (!inbox.connected) return { ...base, kpis: [], charts: [], empty: { title: "Your Gmail isn't connected", description: "Connect it and suppliers' invoices, couriers' remittances and marketplaces' settlements come in and go on to their automations.", href: "/settings/connections", action: "Connect Gmail" } };
  if (!inbox.mail.length && !inbox.routes.length && !inbox.misses.length) return { ...base, kpis: [], charts: [], empty: { title: "No email pulled in this period", description: `Nothing came into ${inbox.address} for the workspace in this period.`, href: "/inbox", action: "Check mail" } };
  const thread = (id: string) => `/inbox?thread=${encodeURIComponent(id)}`;
  const mailRec = (m: Records["inbox"]["mail"][number]) => ({ label: m.subject || "(no subject)", sub: `${m.counterparty}${m.attachments ? ` · ${m.attachments} file${m.attachments === 1 ? "" : "s"}` : ""}`, date: day(m.sentAt), href: thread(m.threadId) });
  const routeRec = (r: Records["inbox"]["routes"][number]) => ({ label: r.record || DESTINATION_LABEL[r.destination] || r.destination, sub: `${DESTINATION_LABEL[r.destination] ?? r.destination} · ${r.status === "failed" ? `failed: ${r.error ?? ""}` : r.auto ? "sent on its own" : "sent by hand"}`, date: day(r.createdAt), status: r.status, href: thread(r.threadId) });
  const done = inbox.routes.filter((r) => r.status !== "failed");
  const failed = inbox.routes.filter((r) => r.status === "failed");
  const mailDrill = (xs: Records["inbox"]["mail"], title: string) => drill(title, xs, { unit: "count", by: "By sender", group: (m) => m.counterparty, measure: () => 1, rec: mailRec, href: "/inbox" });
  const kpis: Kpi[] = [
    { id: "pulled", label: "Emails pulled", value: inbox.mail.length, unit: "count", spark: series(c, inbox.mail, (m) => m.sentAt, () => 1), hint: `${inbox.mail.filter((m) => m.attachments).length} with files`, drill: mailDrill(inbox.mail, "Emails pulled") },
    { id: "sent-on", label: "Sent on to automations", value: done.length, unit: "count", tone: "ok", spark: series(c, done, (r) => r.createdAt, () => 1), hint: `${done.filter((r) => r.auto).length} on their own`, drill: drill("Sent on", done, { unit: "count", by: "By automation", group: (r) => DESTINATION_LABEL[r.destination] ?? r.destination, measure: () => 1, rec: routeRec }) },
    { id: "missed", label: "Didn't come in", value: inbox.misses.length + failed.length, unit: "count", tone: "danger", hint: `${inbox.misses.length} couldn't be read · ${failed.length} couldn't be sent on` },
  ];
  const kinds = ["supplier", "courier", "marketplace", "contact", "other"];
  const donut: Chart = {
    id: "inbox-senders",
    kind: "donut",
    title: "Who it's from",
    unit: "count",
    items: kinds
      .map((k, n) => {
        const xs = inbox.mail.filter((m) => (kinds.includes(m.kind) ? m.kind : "other") === k);
        return { key: k, label: KIND_LABEL[k], value: xs.length, tone: k === "other" ? ("muted" as Tone) : (((n % 8) + 1) as Tone), drill: mailDrill(xs, KIND_LABEL[k]) };
      })
      .filter((i) => i.value > 0),
  };
  const dests = [...new Set(inbox.routes.map((r) => r.destination))];
  const routeBars: Chart = {
    id: "inbox-routes",
    kind: "stacked",
    title: "Sent on to",
    description: "Emails and files each automation got from your Inbox.",
    unit: "count",
    series: [
      { key: "auto", label: "On its own", tone: 3 },
      { key: "hand", label: "By hand", tone: 1 },
      { key: "failed", label: "Failed", tone: "danger" },
    ],
    rows: dests.map((d) => {
      const xs = inbox.routes.filter((r) => r.destination === d);
      return { key: d, label: DESTINATION_LABEL[d] ?? d, values: [xs.filter((r) => r.status !== "failed" && r.auto).length, xs.filter((r) => r.status !== "failed" && !r.auto).length, xs.filter((r) => r.status === "failed").length], drill: drill(DESTINATION_LABEL[d] ?? d, xs, { unit: "count", by: "How", group: (r) => (r.status === "failed" ? "Failed" : r.auto ? "On its own" : "By hand"), measure: () => 1, rec: routeRec }) };
    }),
  };
  const perPeriod: Chart = {
    id: "inbox-trend",
    kind: "columns",
    title: "Emails per period",
    unit: "count",
    items: timePoints(c, inbox.mail, (m) => m.sentAt, () => 1, (xs, label) => mailDrill(xs, `Emails, ${label}`)),
  };
  const misses: Chart = {
    id: "inbox-misses",
    kind: "table",
    title: "Didn't come in",
    unit: "count",
    columns: [{ label: "What" }, { label: "Why" }, { label: "Tries", numeric: true }],
    rows: inbox.misses.slice(0, 10).map((m) => ({ cells: [m.label || m.item, m.reason, m.attempts], href: "/inbox?tab=missed" })),
  };
  if (!misses.rows.length) misses.note = "Everything that matched came in.";
  return { ...base, kpis, charts: [donut, routeBars, perPeriod, misses].filter((x) => x.kind !== "stacked" || (x as { rows: StackRow[] }).rows.length) };
}

// ─── The whole dashboard ────────────────────────────────────────────────────

/** The first day any record is dated, for "all time" charts. */
function firstSeen(r: Records): string | undefined {
  const dates = [...r.runs.map((x) => x.createdAt), ...r.invoices.map((x) => x.createdAt), ...r.cod.map((x) => x.postingDate || x.createdAt), ...r.settlements.map((x) => x.periodEnd || x.createdAt), ...r.rounds.map((x) => x.roundDate), ...r.inbox.mail.map((x) => x.sentAt)].filter(Boolean).map(day);
  return dates.length ? dates.reduce((a, b) => (a < b ? a : b)) : undefined;
}

export function buildDashboard(range: DateRange, records: Records): Dashboard {
  const first = firstSeen(records);
  const grain = grainFor(range, first);
  const c: Clock = { range, grain, slots: buckets(range, grain, first) };
  const sections = [
    reconSection(c, records.runs),
    invoiceSection(c, records.invoices),
    orderingSection(c, records.rounds, records.orderingCurrency),
    codSection(c, records.cod),
    settlementSection(c, records.settlements),
    inboxSection(c, records.inbox),
  ];
  // At a glance: the headline figure of each area, linking down to its section.
  const pick: Record<string, string> = { reconciliations: "match", "purchase-invoices": "value", "supplier-ordering": "spend", cod: "collected", settlements: "payout", inbox: "pulled" };
  const glance = sections.flatMap((s) => {
    const k = s.kpis.find((x) => x.id === pick[s.id]);
    return k ? [{ ...k, label: `${s.title}: ${k.label.toLowerCase()}`, section: s.id, drill: undefined }] : [];
  });
  return { range, grain, glance, sections };
}
