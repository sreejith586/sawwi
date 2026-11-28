import { PRICE_TOLERANCE, type Draft, type DraftLine } from "./draft";

// The three-way match workspace (D-101): every captured supplier invoice, line by line, against
// its purchase order line and goods receipt (GRN), from the links D-88 and D-92 already keep on the
// draft. Pure and browser-safe: no ERP calls, so the list loads fast; "Match again" refreshes links.

const EPS = 1e-9;

/** How one invoice line stands against its PO and GRN. "uncoded": an item line with no ERP item yet. */
export type LineMatch = "matched" | "no_po" | "qty_over" | "price" | "grn_qty" | "grn_order" | "uncoded";

/**
 * How a whole invoice stands:
 * - matched: every stock line agrees with its PO and GRN, and the match is confirmed (or pushed against the order);
 * - to_confirm: every stock line agrees, but nobody has confirmed Sawwi's suggestion yet;
 * - exceptions: some line is off (not on a PO, more than received, price, GRN quantity or order);
 * - no_po: no stock line is on an open purchase order with goods received;
 * - not_checked: no ERP connected, no vendor yet, or no stock lines to match.
 */
export type InvoiceMatch = "matched" | "to_confirm" | "exceptions" | "no_po" | "not_checked";

export type LineResult = { index: number; match: LineMatch; note: string };

export type ThreeWay = {
  match: InvoiceMatch;
  /** Why "not_checked", or a one-line summary otherwise. */
  reason: string;
  lines: LineResult[];
  /** Stock lines that agree with PO and GRN, out of all stock lines. */
  matchedLines: number;
  stockLines: number;
  orders: string[];
  grns: string[];
  /** Invoiced minus PO price, times quantity, over lines with a price variance. Positive: billed above the PO. */
  priceVariance: number;
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const isStock = (l: DraftLine) => l.erpType === "item";
const priceOff = (l: DraftLine) => Boolean(l.po && l.unitPrice !== null && l.po.poPrice > 0 && Math.abs(l.unitPrice - l.po.poPrice) > l.po.poPrice * PRICE_TOLERANCE);

/** One line against its PO line and GRN, worst problem first. */
export function lineMatch(l: DraftLine): Omit<LineResult, "index"> {
  if (!l.erpNo || l.qty === null) return { match: "uncoded", note: l.erpNo ? "No quantity read." : "No Business Central item yet." };
  if (!l.po) return { match: "no_po", note: "Not on an open purchase order with goods received and not invoiced." };
  if (l.grn && l.grn.orderNumber && l.grn.orderNumber !== l.po.orderNumber) return { match: "grn_order", note: `GRN ${l.grn.number} is for ${l.grn.orderNumber}, not ${l.po.orderNumber}.` };
  if (l.qty > l.po.open + EPS) return { match: "qty_over", note: `${l.qty} invoiced, ${l.po.open} received and not invoiced on ${l.po.orderNumber}.` };
  if (priceOff(l)) {
    const pct = ((l.unitPrice! - l.po.poPrice) / l.po.poPrice) * 100;
    return { match: "price", note: `Price ${l.unitPrice} vs ${l.po.poPrice} on ${l.po.orderNumber} (${pct > 0 ? "+" : ""}${pct.toFixed(1)}%).` };
  }
  // Invoicing part of a receipt is normal (the rest comes on a later invoice); more than it received isn't.
  if (l.grn && l.qty > l.grn.quantity + EPS) return { match: "grn_qty", note: `${l.qty} invoiced, only ${l.grn.quantity} received on GRN ${l.grn.number}.` };
  const part = l.grn && l.qty < l.grn.quantity - EPS ? ` (${l.qty} of ${l.grn.quantity} received)` : "";
  return { match: "matched", note: `${l.po.orderNumber}${l.grn ? ` · GRN ${l.grn.number}${part}` : ""}` };
}

/**
 * The three-way match of one invoice. `erp`: a Business Central connection reads orders and
 * receipts; without one nothing can be matched. `pushedToOrder`: it was already pushed against
 * its purchase orders, which needed the match confirmed.
 */
export function threeWay(d: Draft, opts: { erp: boolean; pushedToOrder?: boolean }): ThreeWay {
  const stock = d.lines.map((l, index) => ({ l, index })).filter(({ l }) => isStock(l));
  const lines = stock.map(({ l, index }) => ({ index, ...lineMatch(l) }));
  const orders = [...new Set(stock.flatMap(({ l }) => (l.po ? [l.po.orderNumber] : [])))];
  const grns = [...new Set(stock.flatMap(({ l }) => (l.grn ? [l.grn.number] : (l.po?.receipts ?? []))))];
  const priceVariance = r2(stock.reduce((sum, { l }) => sum + (priceOff(l) ? (l.unitPrice! - l.po!.poPrice) * (l.qty ?? 0) : 0), 0));
  const matchedLines = lines.filter((x) => x.match === "matched").length;
  const base = { lines, matchedLines, stockLines: stock.length, orders, grns, priceVariance };

  if (!opts.erp) return { ...base, match: "not_checked", reason: "Connect Business Central to read purchase orders and goods receipts." };
  if (!d.vendorNo) return { ...base, match: "not_checked", reason: "No Business Central vendor yet: pick one on the invoice." };
  if (stock.length === 0) return { ...base, match: "not_checked", reason: "No stock lines: services and expenses aren't matched to orders." };
  if (lines.every((x) => x.match === "uncoded")) return { ...base, match: "not_checked", reason: "No line is matched to a Business Central item yet." };
  if (!lines.some((x) => x.match !== "no_po" && x.match !== "uncoded")) return { ...base, match: "no_po", reason: "No line is on an open purchase order of this vendor with goods received." };

  const off = lines.filter((x) => x.match !== "matched");
  if (off.length) return { ...base, match: "exceptions", reason: `${off.length} of ${stock.length} stock line${stock.length === 1 ? "" : "s"} to look at.` };
  if (d.poConfirmed || opts.pushedToOrder) return { ...base, match: "matched", reason: "Invoice, purchase order and goods received agree." };
  return { ...base, match: "to_confirm", reason: "Everything agrees. Confirm Sawwi's suggested order lines on the invoice." };
}

export const MATCH_LABEL: Record<InvoiceMatch, string> = {
  matched: "Matched",
  to_confirm: "To confirm",
  exceptions: "Exceptions",
  no_po: "No PO",
  not_checked: "Not checked",
};

export const LINE_LABEL: Record<LineMatch, string> = {
  matched: "Matched",
  no_po: "No PO",
  qty_over: "More than received",
  price: "Price variance",
  grn_qty: "More than the GRN",
  grn_order: "GRN on another PO",
  uncoded: "No item",
};
