import type { RemittanceDraft } from "@/lib/automation/cod/remittance";
import type { Draft } from "@/lib/automation/purchase-invoices/draft";
import type { CaptureSource, CaptureStatus } from "@/lib/automation/purchase-invoices/store";
import type { SettlementDraft } from "@/lib/automation/settlements/journal";
import type { RfqSnapshot } from "@/lib/automation/supplier-ordering/rfq";
import type { ReconException, ReconResult } from "@/lib/recon/match";

// The plain records the Dashboard and Reports are built from (D-124): one type per area, read from the
// existing stores (load.ts) and turned into figures by pure functions (metrics.ts, reports catalogue).
// Nothing here is invented: every field is a stored value or a sum of stored values.

export type RunRec = {
  id: string;
  templateId: string;
  template: string;
  status: string;
  createdAt: string;
  ranAt: string | null;
  currency: string;
  /** Records on the left of the template's links, and how many of them matched. */
  leftRows: number;
  matchedLeft: number;
  exceptions: number;
  value: number;
  checks: { id: string; label: string; count: number; value: number; severity: "high" | "medium" | "info" }[];
  /** Only loaded for the exceptions report. */
  exceptionRows?: ReconException[];
};

export type InvoiceRec = {
  id: string;
  createdAt: string;
  fileName: string;
  number: string;
  supplier: string;
  vendorNo: string;
  invoiceDate: string;
  dueDate: string;
  currency: string;
  net: number | null;
  vat: number | null;
  total: number | null;
  status: CaptureStatus;
  /** "AI", "Text layer", "Scan (OCR)", "ZATCA XML", "ZATCA QR", or "Not read". */
  readBy: string;
  ai: boolean;
  postTo: "order" | "invoice";
  erpNumber: string | null;
  failure: string | null;
  approvedAt: string | null;
  pushedAt: string | null;
};

export type ParcelIssue = "Short" | "Over" | "No invoice" | "Invoice already paid" | "Already remitted" | "Left out" | "Needs a decision";

export type ParcelRec = {
  awb: string;
  orderRef: string;
  invoiceNumber: string;
  collected: number;
  fee: number;
  vat: number;
  net: number;
  openAmount: number | null;
  issue: ParcelIssue | null;
  /** How far short (positive) or over (negative) the cash is against the open invoice; null when unknown. */
  gap: number | null;
};

export type CodRec = {
  id: string;
  createdAt: string;
  courier: string;
  batchId: string;
  postingDate: string;
  currency: string;
  status: string;
  statedNet: number | null;
  collected: number;
  fees: number;
  vat: number;
  net: number;
  parcels: ParcelRec[];
};

export type SettlementRec = {
  id: string;
  createdAt: string;
  marketplace: string;
  settlementId: string;
  periodStart: string;
  periodEnd: string;
  currency: string;
  status: string;
  orders: number;
  /** Seller-side signed sums per bucket (+ paid to the seller, − deducted); "unclassified" for categories not sorted yet. */
  buckets: Record<string, number>;
  payout: number;
};

export type QuoteRec = { lineNo: number; unitPrice: number; currency: string };
export type RfqRec = { id: string; supplier: string; vendorNo: string; status: string; sentAt: string | null; repliedAt: string | null; currency: string; quotes: QuoteRec[] };
export type OrderRec = {
  id: string;
  poRef: string;
  supplier: string;
  location: string;
  currency: string;
  value: number;
  valueLocal: number;
  lines: number;
  confirmedAt: string;
  sentAt: string | null;
  erpStatus: "pushing" | "created" | "failed" | null;
  erpPoNumber: string | null;
};
export type RoundRec = { id: string; roundDate: string; seq: number; createdAt: string; lines: RfqSnapshot["lines"]; rfqs: RfqRec[]; orders: OrderRec[] };

export type MailRec = { messageId: string; threadId: string; sentAt: string; from: string; fromName: string; subject: string; kind: string; counterparty: string; attachments: number; reason: string };
export type RouteRec = { id: string; messageId: string; threadId: string; destination: string; status: string; auto: boolean; createdAt: string; error: string | null; record: string };
export type MissRec = { item: string; kind: string; threadId: string; label: string; reason: string; attempts: number; lastAt: string };
export type InboxRecs = { connected: boolean; address: string; mail: MailRec[]; routes: RouteRec[]; misses: MissRec[] };

export type Records = {
  runs: RunRec[];
  invoices: InvoiceRec[];
  cod: CodRec[];
  settlements: SettlementRec[];
  rounds: RoundRec[];
  /** The local currency supplier orders are valued in. */
  orderingCurrency: string;
  inbox: InboxRecs;
};

// ─── Pure conversions from stored shapes, tested on their own ───────────────────────────

const r2 = (n: number) => Math.round(n * 100) / 100;
const METHOD: Record<string, string> = { text: "Text layer", ocr: "Scan (OCR)", zatca_xml: "ZATCA XML", zatca_qr: "ZATCA QR" };

export function invoiceRec(x: { id: string; createdAt: string; fileName: string; status: CaptureStatus; draft: Draft; source: CaptureSource; erp: { number: string; pushedAt: string } | null; failure: { message: string } | null; approvedAt: string | null }): InvoiceRec {
  const d = x.draft;
  const ai = x.source.ai?.used === "ai";
  return {
    id: x.id,
    createdAt: x.createdAt,
    fileName: x.fileName,
    number: d.invoiceNumber || x.fileName,
    supplier: d.vendorName || d.supplierName || "Unknown supplier",
    vendorNo: d.vendorNo,
    invoiceDate: d.invoiceDate,
    dueDate: d.dueDate,
    currency: d.currency || "",
    net: d.subtotal,
    vat: d.vat,
    total: d.total,
    status: x.status,
    readBy: x.status === "failed" ? "Not read" : ai ? "AI" : (METHOD[x.source.method] ?? x.source.method),
    ai,
    postTo: d.postTo === "order" ? "order" : "invoice",
    erpNumber: x.erp?.number ?? null,
    failure: x.failure?.message ?? null,
    approvedAt: x.approvedAt,
    pushedAt: x.erp?.pushedAt ?? null,
  };
}

/** What's wrong with a parcel, in the order the COD review names it (D-74, D-77). */
export function parcelIssue(p: RemittanceDraft["parcels"][number]): ParcelIssue | null {
  if (p.duplicateOf) return "Already remitted";
  if (p.action === "exclude") return "Left out";
  if (p.invoiceState === "none") return "No invoice";
  if (p.invoiceState === "paid") return "Invoice already paid";
  if (!p.action) return "Needs a decision";
  if (p.openAmount !== null && Math.round(p.collected * 100) < Math.round(p.openAmount * 100)) return "Short";
  if (p.openAmount !== null && Math.round(p.collected * 100) > Math.round(p.openAmount * 100)) return "Over";
  return null;
}

export function codRec(x: { id: string; createdAt: string; status: string; draft: RemittanceDraft }): CodRec {
  const d = x.draft;
  const parcels: ParcelRec[] = d.parcels.map((p) => ({
    awb: p.awb,
    orderRef: p.orderRef,
    invoiceNumber: p.invoiceNumber,
    collected: p.collected,
    fee: p.fee,
    vat: p.vat,
    net: p.net,
    openAmount: p.openAmount,
    issue: parcelIssue(p),
    gap: p.openAmount === null ? null : r2(p.openAmount - p.collected),
  }));
  const sum = (k: "collected" | "fee" | "vat" | "net") => r2(parcels.reduce((n, p) => n + p[k], 0));
  return { id: x.id, createdAt: x.createdAt, courier: d.courier, batchId: d.batchId, postingDate: d.postingDate, currency: d.currency, status: x.status, statedNet: d.statedNet, collected: sum("collected"), fees: sum("fee"), vat: sum("vat"), net: sum("net"), parcels };
}

export function settlementRec(x: { id: string; createdAt: string; status: string; draft: SettlementDraft }): SettlementRec {
  const d = x.draft;
  const buckets: Record<string, number> = {};
  for (const c of d.categories) {
    const b = c.bucket ?? "unclassified";
    if (b === "ignore") continue;
    buckets[b] = r2((buckets[b] ?? 0) + c.amount);
  }
  const sum = r2(Object.values(buckets).reduce((n, v) => n + v, 0));
  return { id: x.id, createdAt: x.createdAt, marketplace: d.marketplace, settlementId: d.settlementId, periodStart: d.periodStart, periodEnd: d.periodEnd, currency: d.currency, status: x.status, orders: d.orders, buckets, payout: d.statedPayout ?? sum };
}

/** A run's headline figures from its stored result: match rate from the links, exceptions and value per check. */
export function runRec(x: { id: string; templateId: string; template: string; status: string; createdAt: string; ranAt: string | null; result: ReconResult | null; severityOf: (checkId: string) => "high" | "medium" | "info" }, withRows = false): RunRec {
  const res = x.result;
  const links = (res?.links ?? []).filter((l) => !l.skipped);
  return {
    id: x.id,
    templateId: x.templateId,
    template: x.template,
    status: x.status,
    createdAt: x.createdAt,
    ranAt: x.ranAt,
    currency: res?.currency ?? "",
    leftRows: links.reduce((n, l) => n + l.leftRows, 0),
    matchedLeft: links.reduce((n, l) => n + l.matchedLeft, 0),
    exceptions: res?.totals.exceptions ?? 0,
    value: res?.totals.value ?? 0,
    checks: (res?.checks ?? []).filter((c) => c.count > 0).map((c) => ({ id: c.id, label: c.label, count: c.count, value: c.value, severity: x.severityOf(c.id) })),
    ...(withRows ? { exceptionRows: res?.exceptions ?? [] } : {}),
  };
}
