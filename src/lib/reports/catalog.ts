import { bucketLabel as bucketName, type Bucket } from "@/lib/automation/settlements/buckets";
import type { Cell, ReportTable } from "@/lib/agent/reports";
import type { Area } from "@/lib/dashboard/load";
import { DESTINATION_LABEL, feesOf, refundsOf, salesOf } from "@/lib/dashboard/metrics";
import { today, type DateRange } from "@/lib/dashboard/range";
import type { InvoiceRec, Records, RoundRec } from "@/lib/dashboard/records";

// The Reports catalogue (D-125): standard reports over the same records as the Dashboard, laid out as
// Excel, CSV or PDF by the agent's report writer (lib/agent/reports.ts, D-123). Each report says what
// it covers, which stores it reads and which filters it takes. Pure: records in, tables out.

export type FilterKey = "template" | "status" | "supplier" | "courier" | "issue" | "marketplace";
export type FilterDef = { key: FilterKey; label: string; options: (r: Records) => string[] };
export type ReportParams = { range: DateRange; filters: Partial<Record<FilterKey, string>> };
export type BuiltReport = { title: string; summary: string; tables: ReportTable[]; rows: number };

export type ReportDef = {
  id: string;
  title: string;
  area: Area;
  group: string;
  description: string;
  /** What's in the file, one line per table. */
  contents: string[];
  filters: FilterDef[];
  /** Needs every exception row of each run, not just the totals. */
  exceptionRows?: boolean;
  build: (r: Records, p: ReportParams) => Omit<BuiltReport, "rows">;
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const sum = <T>(xs: T[], f: (x: T) => number | null | undefined) => r2(xs.reduce((n, x) => n + (f(x) ?? 0), 0));
const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))].sort((a, b) => a.localeCompare(b));
const day = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : "");
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
const pick = (v: string | undefined, actual: string) => !v || v === actual;
const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const INVOICE_STATUS: Record<string, string> = { failed: "Couldn't read", needs_review: "Needs review", ready: "Ready to approve", approved: "Approved", pushing: "Being sent", pushed: "In the ERP" };
const invoiceStatus = (i: InvoiceRec) => INVOICE_STATUS[i.status] ?? i.status;
const statusText = (s: string) => s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

const F = {
  template: { key: "template", label: "Reconciliation", options: (r) => uniq(r.runs.map((x) => x.template)) },
  invoiceStatus: { key: "status", label: "Status", options: () => Object.values(INVOICE_STATUS) },
  invoiceSupplier: { key: "supplier", label: "Supplier", options: (r) => uniq(r.invoices.map((x) => x.supplier)) },
  orderSupplier: { key: "supplier", label: "Supplier", options: (r) => uniq(r.rounds.flatMap((x) => x.rfqs.map((q) => q.supplier))) },
  courier: { key: "courier", label: "Courier", options: (r) => uniq(r.cod.map((x) => x.courier)) },
  issue: { key: "issue", label: "Issue", options: () => ["Short", "No invoice", "Invoice already paid", "Already remitted", "Needs a decision", "Over", "Left out"] },
  marketplace: { key: "marketplace", label: "Marketplace", options: (r) => uniq(r.settlements.map((x) => x.marketplace)) },
} satisfies Record<string, FilterDef>;

/** The period and filters, for the first lines of every file. */
function heading(p: ReportParams, extra: string[] = []) {
  const f = Object.entries(p.filters).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`);
  return [`Period: ${p.range.label}${p.range.from ? ` (${p.range.from} to ${p.range.to})` : ` (to ${p.range.to})`}.`, f.length ? `Filters: ${f.join(", ")}.` : "", ...extra].filter(Boolean).join("\n");
}

const ccyNote = (ccys: string[]) => (uniq(ccys).length > 1 ? `Amounts are in each record's own currency (${uniq(ccys).join(", ")}); totals are per currency.` : "");

/** Rows per currency so a total never adds different currencies. */
function byCurrency<T>(rows: T[], ccy: (t: T) => string): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const r of rows) m.set(ccy(r) || "", [...(m.get(ccy(r) || "") ?? []), r]);
  return [...m].sort((a, b) => b[1].length - a[1].length);
}

// ─── The catalogue ──────────────────────────────────────────────────────────

export const REPORTS: ReportDef[] = [
  {
    id: "recon-exceptions",
    title: "Reconciliation exceptions",
    area: "runs",
    group: "Reconciliations",
    description: "Every exception the reconciliations found in the period: the check, the key, both sides' values, the difference and the value at risk.",
    contents: ["Exceptions: one row per exception, with its run", "By check: count and value per check"],
    filters: [F.template],
    exceptionRows: true,
    build(r, p) {
      const runs = r.runs.filter((x) => x.ranAt && pick(p.filters.template, x.template));
      const rows = runs.flatMap((run) =>
        (run.exceptionRows ?? []).map((e) => {
          const check = run.checks.find((k) => k.id === e.check);
          return [day(run.createdAt), run.template, check?.label ?? e.check, check?.severity === "medium" ? "Timing" : check?.severity === "info" ? "Planning" : "Money", e.key, e.leftValue ?? null, e.rightValue ?? null, e.diff ?? null, e.value, run.currency, e.note ?? "", run.id] as Cell[];
        }),
      );
      const checks = runs.flatMap((run) => run.checks.map((k) => ({ ...k, template: run.template, currency: run.currency })));
      const byCheck = new Map<string, { template: string; label: string; currency: string; count: number; value: number }>();
      for (const k of checks) {
        const key = `${k.template}|${k.label}|${k.currency}`;
        const t = byCheck.get(key) ?? { template: k.template, label: k.label, currency: k.currency, count: 0, value: 0 };
        t.count += k.count;
        t.value = r2(t.value + k.value);
        byCheck.set(key, t);
      }
      return {
        title: "Reconciliation exceptions",
        summary: heading(p, [`${runs.length} runs, ${rows.length} exceptions listed.`, ccyNote(runs.map((x) => x.currency))]),
        tables: [
          { name: "Exceptions", columns: ["Run date", "Reconciliation", "Check", "Kind", "Key", "Left value", "Right value", "Difference", "Value at risk", "Currency", "Note", "Run id"], rows },
          { name: "By check", columns: ["Reconciliation", "Check", "Exceptions", "Value at risk", "Currency"], rows: [...byCheck.values()].sort((a, b) => b.value - a.value).map((t) => [t.template, t.label, t.count, t.value, t.currency]) },
        ],
      };
    },
  },
  {
    id: "recon-runs",
    title: "Reconciliation runs and match rates",
    area: "runs",
    group: "Reconciliations",
    description: "Each run in the period with its records, how many matched, its exceptions and value at risk, and a summary per reconciliation.",
    contents: ["Runs: one row per run", "By reconciliation: runs, match rate, exceptions, value"],
    filters: [F.template],
    build(r, p) {
      const runs = r.runs.filter((x) => pick(p.filters.template, x.template));
      const templates = uniq(runs.map((x) => x.template));
      return {
        title: "Reconciliation runs and match rates",
        summary: heading(p, [`${runs.length} runs.`, ccyNote(runs.filter((x) => x.ranAt).map((x) => x.currency))]),
        tables: [
          {
            name: "Runs",
            columns: ["Started", "Reconciliation", "Status", "Ran", "Records", "Matched", "Match rate %", "Exceptions", "Value at risk", "Currency", "Run id"],
            rows: runs.map((x) => [day(x.createdAt), x.template, statusText(x.status), day(x.ranAt), x.leftRows, x.matchedLeft, pct(x.matchedLeft, x.leftRows), x.exceptions, x.value, x.currency, x.id]),
          },
          {
            name: "By reconciliation",
            columns: ["Reconciliation", "Runs", "Records", "Matched", "Match rate %", "Exceptions", "Value at risk", "Currency"],
            rows: templates.flatMap((t) =>
              byCurrency(runs.filter((x) => x.template === t && x.ranAt), (x) => x.currency).map(([ccy, xs]) => [t, xs.length, sum(xs, (x) => x.leftRows), sum(xs, (x) => x.matchedLeft), pct(sum(xs, (x) => x.matchedLeft), sum(xs, (x) => x.leftRows)), sum(xs, (x) => x.exceptions), sum(xs, (x) => x.value), ccy] as Cell[]),
            ),
          },
        ],
      };
    },
  },
  {
    id: "invoice-register",
    title: "Purchase invoice register",
    area: "invoices",
    group: "Purchase invoices",
    description: "Every supplier invoice captured in the period: supplier, number, dates, net, VAT, total, where it is now and how it was read, with a count per status.",
    contents: ["Register: one row per invoice", "By status: invoices and totals per status"],
    filters: [F.invoiceStatus, F.invoiceSupplier],
    build(r, p) {
      const xs = r.invoices.filter((i) => pick(p.filters.status, invoiceStatus(i)) && pick(p.filters.supplier, i.supplier));
      const statuses = Object.values(INVOICE_STATUS);
      return {
        title: "Purchase invoice register",
        summary: heading(p, [`${xs.length} invoices.`, ccyNote(xs.map((i) => i.currency))]),
        tables: [
          {
            name: "Register",
            columns: ["Captured", "Supplier", "Vendor no.", "Invoice no.", "Invoice date", "Due date", "Currency", "Net", "VAT", "Total", "Status", "Read by", "Posts to", "ERP document", "Problem", "File"],
            rows: xs.map((i) => [day(i.createdAt), i.supplier, i.vendorNo, i.number, i.invoiceDate, i.dueDate, i.currency, i.net, i.vat, i.total, invoiceStatus(i), i.readBy, i.postTo === "order" ? "Purchase order" : "Standalone invoice", i.erpNumber ?? "", i.failure ?? "", i.fileName]),
          },
          {
            name: "By status",
            columns: ["Status", "Currency", "Invoices", "Net", "VAT", "Total"],
            rows: statuses.flatMap((s) => byCurrency(xs.filter((i) => invoiceStatus(i) === s), (i) => i.currency).map(([ccy, ys]) => [s, ccy, ys.length, sum(ys, (i) => i.net), sum(ys, (i) => i.vat), sum(ys, (i) => i.total)] as Cell[])),
          },
        ],
      };
    },
  },
  {
    id: "ap-by-supplier",
    title: "Accounts payable by supplier",
    area: "invoices",
    group: "Purchase invoices",
    description: "Invoice value per supplier for the period, how much is still in review, approved or in the ERP, and what's not yet in the ERP by due date.",
    contents: ["By supplier: invoices, net, VAT, total, and how many are in review, approved and in the ERP", "Not yet in the ERP, by due date: current and 1–30, 31–60, 61–90, over 90 days past due"],
    filters: [F.invoiceSupplier],
    build(r, p) {
      const xs = r.invoices.filter((i) => i.status !== "failed" && pick(p.filters.supplier, i.supplier));
      const groups = new Map<string, InvoiceRec[]>();
      for (const i of xs) groups.set(`${i.supplier}|${i.currency}`, [...(groups.get(`${i.supplier}|${i.currency}`) ?? []), i]);
      const asOf = p.range.to < today() ? p.range.to : today();
      const late = (i: InvoiceRec) => (i.dueDate ? Math.round((Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${i.dueDate}T00:00:00Z`)) / 86_400_000) : null);
      const bucket = (d: number | null) => (d === null ? "No due date" : d <= 0 ? "Current" : d <= 30 ? "1–30" : d <= 60 ? "31–60" : d <= 90 ? "61–90" : "Over 90");
      const ages = ["Current", "1–30", "31–60", "61–90", "Over 90", "No due date"];
      const rows = [...groups.values()].sort((a, b) => sum(b, (i) => i.total) - sum(a, (i) => i.total));
      return {
        title: "Accounts payable by supplier",
        summary: heading(p, [
          `${xs.length} invoices from ${uniq(xs.map((i) => i.supplier)).length} suppliers. Invoices Sawwi couldn't read are left out.`,
          `Ageing is as of ${asOf}, for invoices not yet sent to the ERP: whether they're paid is in the ERP, not here.`,
          ccyNote(xs.map((i) => i.currency)),
        ]),
        tables: [
          {
            name: "By supplier",
            columns: ["Supplier", "Vendor no.", "Currency", "Invoices", "Net", "VAT", "Total", "In review", "Approved", "In the ERP", "Value not yet in the ERP"],
            rows: rows.map((g) => {
              const open = g.filter((i) => i.status !== "pushed");
              return [g[0].supplier, g[0].vendorNo, g[0].currency, g.length, sum(g, (i) => i.net), sum(g, (i) => i.vat), sum(g, (i) => i.total), g.filter((i) => i.status === "needs_review" || i.status === "ready").length, g.filter((i) => i.status === "approved" || i.status === "pushing").length, g.filter((i) => i.status === "pushed").length, sum(open, (i) => i.total)];
            }),
          },
          {
            name: "Not yet in ERP by due date",
            columns: ["Supplier", "Currency", ...ages, "Total"],
            rows: rows
              .map((g) => g.filter((i) => i.status !== "pushed"))
              .filter((g) => g.length)
              .map((g) => [g[0].supplier, g[0].currency, ...ages.map((a) => sum(g.filter((i) => bucket(late(i)) === a), (i) => i.total)), sum(g, (i) => i.total)]),
          },
        ],
      };
    },
  },
  {
    id: "ordering-rounds",
    title: "Supplier ordering rounds and orders",
    area: "ordering",
    group: "Supplier ordering",
    description: "Each ordering round: lines priced, price requests sent and answered, orders confirmed and created in Business Central; then every order with its supplier, location and value.",
    contents: ["Rounds: one row per round", "Orders: one row per purchase order", "By supplier: orders and spend"],
    filters: [F.orderSupplier],
    build(r, p) {
      const rounds = r.rounds;
      const orders = rounds.flatMap((x) => x.orders.map((o) => ({ ...o, round: x }))).filter((o) => pick(p.filters.supplier, o.supplier));
      const rfqs = rounds.flatMap((x) => x.rfqs.map((q) => ({ ...q, round: x }))).filter((q) => pick(p.filters.supplier, q.supplier));
      const lc = r.orderingCurrency;
      const suppliers = uniq([...orders.map((o) => o.supplier), ...rfqs.map((q) => q.supplier)]);
      return {
        title: "Supplier ordering rounds and orders",
        summary: heading(p, [`${rounds.length} rounds, ${orders.length} orders.`, lc ? `Values in ${lc} use the round's exchange rates; each order's own currency is shown beside it.` : ""]),
        tables: [
          {
            name: "Rounds",
            columns: ["Round date", "Round", "Lines priced", "Price requests", "Sent", "Replied", "Reply rate %", "Orders", `Value${lc ? ` (${lc})` : ""}`, "Created in BC"],
            rows: rounds.map((x) => {
              const q = rfqs.filter((y) => y.round.id === x.id);
              const o = orders.filter((y) => y.round.id === x.id);
              const sent = q.filter((y) => y.sentAt).length;
              const replied = q.filter((y) => y.status === "replied" || y.repliedAt).length;
              return [x.roundDate, x.seq, x.lines.length, q.length, sent, replied, pct(replied, sent), o.length, sum(o, (y) => y.valueLocal), o.filter((y) => y.erpStatus === "created").length];
            }),
          },
          {
            name: "Orders",
            columns: ["Round date", "PO ref", "Supplier", "Location", "Lines", "Currency", "Value", `Value${lc ? ` (${lc})` : ""}`, "Confirmed", "Sent", "Business Central", "BC PO no."],
            rows: orders.map((o) => [o.round.roundDate, o.poRef, o.supplier, o.location, o.lines, o.currency, o.value, o.valueLocal, day(o.confirmedAt), day(o.sentAt), o.erpStatus ? statusText(o.erpStatus) : "Not created", o.erpPoNumber ?? ""]),
          },
          {
            name: "By supplier",
            columns: ["Supplier", "Price requests sent", "Replied", "Orders", `Spend${lc ? ` (${lc})` : ""}`],
            rows: suppliers.map((s) => {
              const q = rfqs.filter((y) => y.supplier === s);
              const o = orders.filter((y) => y.supplier === s);
              return [s, q.filter((y) => y.sentAt).length, q.filter((y) => y.status === "replied" || y.repliedAt).length, o.length, sum(o, (y) => y.valueLocal)];
            }),
          },
        ],
      };
    },
  },
  {
    id: "price-comparison",
    title: "Price comparison by supplier",
    area: "ordering",
    group: "Supplier ordering",
    description: "Every price suppliers quoted in the period's rounds, line by line, ranked cheapest first among quotes in the same currency, and how often each supplier was cheapest.",
    contents: ["Quotes: one row per line and supplier, with its rank", "By supplier: lines quoted and how often it was cheapest"],
    filters: [F.orderSupplier],
    build(r, p) {
      const rows: Cell[][] = [];
      const tally = new Map<string, { quoted: number; cheapest: number }>();
      for (const round of r.rounds) for (const line of round.lines) rows.push(...quoteRows(round, line, p.filters.supplier, tally));
      return {
        title: "Price comparison by supplier",
        summary: heading(p, [`${rows.length} quotes on ${sum(r.rounds, (x) => x.lines.length)} lines in ${r.rounds.length} rounds.`, "Rank 1 is the cheapest quote in its currency for that line; quotes in other currencies are ranked separately."]),
        tables: [
          { name: "Quotes", columns: ["Round date", "Line", "Item", "Description", "Location", "Qty", "Supplier", "Unit price", "Currency", "Rank", "Above cheapest %"], rows },
          { name: "By supplier", columns: ["Supplier", "Lines quoted", "Cheapest on", "Cheapest %"], rows: [...tally].sort((a, b) => b[1].cheapest - a[1].cheapest).map(([s, t]) => [s, t.quoted, t.cheapest, pct(t.cheapest, t.quoted)]) },
        ],
      };
    },
  },
  {
    id: "cod-summary",
    title: "COD remittance summary",
    area: "cod",
    group: "COD remittances",
    description: "Each courier remittance batch: parcels, cash collected, fees, VAT on fees, net paid and whether it matches what the courier stated; then totals per courier.",
    contents: ["Batches: one row per remittance", "By courier: totals and fee rate"],
    filters: [F.courier],
    build(r, p) {
      const xs = r.cod.filter((b) => pick(p.filters.courier, b.courier));
      const couriers = byCurrency(xs, (b) => `${b.courier}|${b.currency}`);
      return {
        title: "COD remittance summary",
        summary: heading(p, [`${xs.length} batches, ${sum(xs, (b) => b.parcels.length)} parcels.`, ccyNote(xs.map((b) => b.currency))]),
        tables: [
          {
            name: "Batches",
            columns: ["Remittance date", "Courier", "Batch", "Parcels", "Currency", "Cash collected", "Fees", "VAT on fees", "Net", "Net the courier stated", "Difference", "Parcels to look at", "Status"],
            rows: xs.map((b) => [b.postingDate, b.courier, b.batchId, b.parcels.length, b.currency, b.collected, b.fees, b.vat, b.net, b.statedNet, b.statedNet === null ? null : r2(b.statedNet - b.net), b.parcels.filter((x) => x.issue && x.issue !== "Over").length, statusText(b.status)]),
          },
          {
            name: "By courier",
            columns: ["Courier", "Currency", "Batches", "Parcels", "Cash collected", "Fees", "VAT on fees", "Net", "Fees as % of cash"],
            rows: couriers.map(([, bs]) => [bs[0].courier, bs[0].currency, bs.length, sum(bs, (b) => b.parcels.length), sum(bs, (b) => b.collected), sum(bs, (b) => b.fees), sum(bs, (b) => b.vat), sum(bs, (b) => b.net), pct(sum(bs, (b) => b.fees + b.vat), sum(bs, (b) => b.collected))]),
          },
        ],
      };
    },
  },
  {
    id: "cod-exceptions",
    title: "Short or unmatched COD parcels",
    area: "cod",
    group: "COD remittances",
    description: "Parcels whose cash doesn't line up: short or over against the invoice, no invoice, invoice already paid, remitted twice, left out or still undecided.",
    contents: ["Parcels: one row per parcel with an issue", "By issue: count and amount per courier"],
    filters: [F.courier, F.issue],
    build(r, p) {
      const xs = r.cod.filter((b) => pick(p.filters.courier, b.courier)).flatMap((b) => b.parcels.filter((x) => x.issue && pick(p.filters.issue, x.issue)).map((x) => ({ ...x, b })));
      const groups = byCurrency(xs, (x) => `${x.b.courier}|${x.issue}|${x.b.currency}`);
      return {
        title: "Short or unmatched COD parcels",
        summary: heading(p, [`${xs.length} parcels. Short: the cash is less than what's open on the invoice; the rest stays open.`, ccyNote(xs.map((x) => x.b.currency))]),
        tables: [
          {
            name: "Parcels",
            columns: ["Remittance date", "Courier", "Batch", "AWB", "Order", "Invoice", "Currency", "Collected", "Open on invoice", "Short (+) / over (-)", "Issue"],
            rows: xs.map((x) => [x.b.postingDate, x.b.courier, x.b.batchId, x.awb, x.orderRef, x.invoiceNumber, x.b.currency, x.collected, x.openAmount, x.gap, x.issue]),
          },
          { name: "By issue", columns: ["Courier", "Issue", "Currency", "Parcels", "Collected", "Short (+) / over (-)"], rows: groups.map(([, ys]) => [ys[0].b.courier, ys[0].issue, ys[0].b.currency, ys.length, sum(ys, (y) => y.collected), sum(ys, (y) => y.gap)]) },
        ],
      };
    },
  },
  {
    id: "settlement-summary",
    title: "Settlement summary by marketplace",
    area: "settlements",
    group: "Marketplace settlements",
    description: "Each marketplace settlement split into sales, shipping, promotions, refunds, each kind of fee, VAT and the payout; then the same per marketplace.",
    contents: ["Settlements: one row per settlement", "By marketplace: the same columns, totalled"],
    filters: [F.marketplace],
    build(r, p) {
      const xs = r.settlements.filter((s) => pick(p.filters.marketplace, s.marketplace));
      const ALL: (Bucket | "unclassified")[] = ["sales", "shipping", "promotions", "refunds", "commission", "fulfilment", "storage", "advertising", "other_fees", "fee_vat", "sales_vat", "reimbursements", "reserve", "unclassified"];
      // Only the kinds of amount these settlements have, so the file isn't columns of zeros.
      const keys = ALL.filter((k) => k === "sales" || xs.some((s) => (s.buckets[k] ?? 0) !== 0));
      const label = (k: string) => (k === "unclassified" ? "Not sorted yet" : bucketName(k as Bucket));
      const amounts = (ys: typeof xs) => keys.map((k) => sum(ys, (s) => s.buckets[k]));
      return {
        title: "Settlement summary by marketplace",
        summary: heading(p, [
          `${xs.length} settlements. Amounts are from the seller's side: + paid to you, - deducted. Payout is what the marketplace paid.`,
          `Sales ${money(sum(xs, salesOf))}, refunds and promotions ${money(sum(xs, refundsOf))}, fees ${money(sum(xs, feesOf))} (as positive amounts).`,
          ccyNote(xs.map((s) => s.currency)),
        ]),
        tables: [
          { name: "Settlements", columns: ["Marketplace", "Settlement", "From", "To", "Orders", "Currency", ...keys.map(label), "Payout", "Status"], rows: xs.map((s) => [s.marketplace, s.settlementId, s.periodStart, s.periodEnd, s.orders, s.currency, ...amounts([s]), s.payout, statusText(s.status)]) },
          { name: "By marketplace", columns: ["Marketplace", "Currency", "Settlements", "Orders", ...keys.map(label), "Payout"], rows: byCurrency(xs, (s) => `${s.marketplace}|${s.currency}`).map(([, ys]) => [ys[0].marketplace, ys[0].currency, ys.length, sum(ys, (s) => s.orders), ...amounts(ys), sum(ys, (s) => s.payout)]) },
        ],
      };
    },
  },
  {
    id: "inbox-activity",
    title: "Inbox activity",
    area: "inbox",
    group: "Inbox",
    description: "Your own mailbox: the work emails pulled in the period, who they were from, where each email and file was sent on, and what didn't come in.",
    contents: ["Emails: one row per email pulled", "Sent on: one row per email or file sent to an automation", "Didn't come in: what couldn't be read"],
    filters: [],
    build(r, p) {
      const i = r.inbox;
      return {
        title: "Inbox activity",
        summary: heading(p, [i.connected ? `Mailbox: ${i.address}. ${i.mail.length} emails, ${i.routes.length} sent on, ${i.misses.length} didn't come in.` : "Your Gmail isn't connected, so there's nothing to report."]),
        tables: [
          { name: "Emails", columns: ["Date", "From", "Sender", "Who", "Subject", "Files", "Why it came in"], rows: i.mail.map((m) => [day(m.sentAt), m.from, m.fromName, statusText(m.kind), m.subject, m.attachments, m.reason ? statusText(m.reason) : ""]) },
          { name: "Sent on", columns: ["Date", "Automation", "Record", "How", "Status", "Error"], rows: i.routes.map((x) => [day(x.createdAt), DESTINATION_LABEL[x.destination] ?? x.destination, x.record, x.auto ? "On its own" : "By hand", statusText(x.status), x.error ?? ""]) },
          { name: "Didn't come in", columns: ["Last tried", "What", "Kind", "Why", "Tries"], rows: i.misses.map((m) => [day(m.lastAt), m.label || m.item, statusText(m.kind), m.reason, m.attempts]) },
        ],
      };
    },
  },
];

/** A line's quotes, ranked within each currency; tallies how often each supplier quoted and was cheapest. */
function quoteRows(round: RoundRec, line: RoundRec["lines"][number], supplier: string | undefined, tally: Map<string, { quoted: number; cheapest: number }>): Cell[][] {
  const quotes = round.rfqs.flatMap((q) => q.quotes.filter((x) => x.lineNo === line.no).map((x) => ({ supplier: q.supplier, price: x.unitPrice, currency: x.currency || q.currency })));
  const out: Cell[][] = [];
  for (const [, qs] of byCurrency(quotes, (q) => q.currency)) {
    const sorted = [...qs].sort((a, b) => a.price - b.price);
    const best = sorted[0]?.price ?? 0;
    sorted.forEach((q) => {
      const rank = sorted.findIndex((x) => x.price === q.price) + 1;
      const t = tally.get(q.supplier) ?? { quoted: 0, cheapest: 0 };
      t.quoted++;
      if (rank === 1) t.cheapest++;
      tally.set(q.supplier, t);
      if (!pick(supplier, q.supplier)) return;
      out.push([round.roundDate, line.no, line.itemNo, line.description, line.location, line.qty, q.supplier, q.price, q.currency, rank, best > 0 ? pct(q.price - best, best) : null]);
    });
  }
  return out;
}

export const reportById = (id: string) => REPORTS.find((r) => r.id === id);

/** Runs a report: only the filters it takes, each only if it's one of its options or free text. */
export function buildReport(def: ReportDef, records: Records, p: ReportParams): BuiltReport {
  const filters: ReportParams["filters"] = {};
  for (const f of def.filters) if (p.filters[f.key]) filters[f.key] = p.filters[f.key]!.slice(0, 120);
  const out = def.build(records, { ...p, filters });
  return { ...out, rows: out.tables.reduce((n, t) => n + t.rows.length, 0) };
}
