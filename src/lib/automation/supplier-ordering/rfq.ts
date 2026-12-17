import { quantity } from "./demand";
import type { NeedLine } from "./netting";

// Supplier ordering, step 2 "Ask for prices" (D-109, D-112): the price-request lines, the
// columns of the sheet each supplier gets, and reading a returned sheet back into quotes.
//
// One set of lines per round, frozen when the team asks for prices: every supplier gets the same
// lines (as today). Each supplier's sheet carries line refs made of its own price request's code
// and the line number ("K7Q2M-003"), so a returned sheet is matched to its supplier and its lines
// whatever it's called. Pure and browser-safe: the page, the downloads and the tests share it.

export type RfqLine = {
  /** 1, 2, 3… in the order the lines were asked. */
  no: number;
  /** The netting line's key (item × location). */
  key: string;
  itemNo: string;
  gtin: string;
  description: string;
  location: string;
  qty: number;
};

/** Kept on the round once prices are asked for. */
export type RfqSnapshot = {
  createdAt: string;
  lines: RfqLine[];
  /** Lines to order that weren't asked for: their codes aren't items in the ERP, so they can't go on a PO. */
  leftOut: { code: string; location: string; qty: number }[];
};

/** sheet: a returned sheet (uploaded or attached to an email); manual: typed in; ai: read from an email body and checked by a person (D-114). */
export type QuoteSource = "sheet" | "manual" | "ai";

export type Quote = {
  lineNo: number;
  unitPrice: number;
  currency: string;
  /** What the supplier can deliver; null = all of it. */
  qty: number | null;
  moq: number | null;
  validUntil: string | null;
  remarks: string;
  source: QuoteSource;
  file: string | null;
};

const ROUND = (n: number) => Math.round(n * 1000) / 1000;

/** The lines to ask prices for: everything left to order whose code is an ERP item. */
export function rfqLines(needs: NeedLine[], gtins: Map<string, string> = new Map(), createdAt = new Date().toISOString()): RfqSnapshot {
  const asked = needs.filter((l) => l.toOrder > 0 && l.matchedBy !== "none");
  const leftOut = needs.filter((l) => l.toOrder > 0 && l.matchedBy === "none").map((l) => ({ code: l.code, location: l.location, qty: ROUND(l.toOrder) }));
  return {
    createdAt,
    lines: asked.map((l, i) => ({ no: i + 1, key: l.key, itemNo: l.itemNo, gtin: gtins.get(l.itemNo.toUpperCase()) ?? "", description: l.description, location: l.location, qty: ROUND(l.toOrder) })),
    leftOut,
  };
}

// No 0/O or 1/I: the code is read off paper and screens.
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function rfqCode(random: () => number = Math.random): string {
  let s = "";
  for (let i = 0; i < 5; i++) s += CODE_CHARS[Math.floor(random() * CODE_CHARS.length)];
  return s;
}

export const lineRef = (code: string, no: number) => `${code}-${String(no).padStart(3, "0")}`;

/** "K7Q2M-003" → { code: "K7Q2M", no: 3 }. */
export function parseRef(raw: string): { code: string; no: number } | undefined {
  const m = /^\s*([A-Z2-9]{5})-(\d{1,5})\s*$/i.exec(raw ?? "");
  return m ? { code: m[1].toUpperCase(), no: Number(m[2]) } : undefined;
}

// ─── The sheet ─────────────────────────────────────────────────────────────

/** The sheet's columns: ours first, then the supplier's (shaded in the file). */
export const SHEET_COLUMNS = {
  ours: ["Line ref", "Item No.", "Barcode", "Description", "Location", "Quantity"],
  theirs: ["Unit price", "Currency", "Qty you can supply", "MOQ", "Price valid until", "Remarks"],
} as const;

// ─── Reading a returned sheet ──────────────────────────────────────────────

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const COLS: Record<string, string[]> = {
  ref: ["line ref", "ref", "line reference", "reference", "line"],
  item: ["item no", "item number", "item code", "our item no", "sku", "item"],
  gtin: ["barcode", "gtin", "ean", "international barcode"],
  location: ["location", "warehouse", "location code"],
  price: ["unit price", "price", "unit cost", "cost", "rate", "price per unit"],
  currency: ["currency", "currency code", "ccy", "cur"],
  qty: ["qty you can supply", "qty available", "available qty", "quantity available", "can supply", "qty supplied", "supply qty", "available"],
  moq: ["moq", "minimum order qty", "minimum order quantity", "min order qty", "minimum"],
  validUntil: ["price valid until", "valid until", "validity", "valid till", "expiry", "expiry date"],
  remarks: ["remarks", "remark", "notes", "note", "comments", "comment"],
};

function column(headers: string[], names: string[]): number {
  const h = headers.map(norm);
  for (const n of names) {
    const i = h.indexOf(norm(n));
    if (i >= 0) return i;
  }
  return -1;
}

/** A price cell: "12.50", "SAR 1,250.00", "12,5" is not guessed. Blank or text → undefined. */
export function price(raw: string | undefined): number | undefined {
  const s = (raw ?? "").replace(/[A-Za-z\s$€£﷼]/g, "");
  const n = quantity(s);
  return n !== undefined && n >= 0 ? n : undefined;
}

/** A date cell: ISO (as Excel dates are read), dd/mm/yyyy or dd-mm-yyyy. Anything else → null. */
export function dateCell(raw: string | undefined): string | null {
  const s = (raw ?? "").trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m && Number(m[2]) <= 12 && Number(m[1]) <= 31) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}

export class ReplyParseError extends Error {}

export type ParsedReply = {
  /** The price request codes the sheet's line refs name (normally one). */
  codes: string[];
  rows: { ref?: { code: string; no: number }; itemNo: string; gtin: string; location: string; price?: number; currency: string; qty?: number; moq?: number; validUntil: string | null; remarks: string }[];
  columns: { price: string; matchedOn: string[] };
};

/** Reads a returned sheet's rows. Matching them to lines comes after, once the supplier is known. */
export function parseReply(table: { headers: string[]; rows: string[][] }): ParsedReply {
  const at = Object.fromEntries(Object.entries(COLS).map(([k, names]) => [k, column(table.headers, names)])) as Record<keyof typeof COLS, number>;
  if (at.price < 0) throw new ReplyParseError("No unit price column. Use the price-request sheet Sawwi sent, or name the column \"Unit price\".");
  if (at.ref < 0 && at.item < 0 && at.gtin < 0) throw new ReplyParseError("No line ref, item no. or barcode column to match the prices to.");
  const cell = (r: string[], i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
  const rows = table.rows.map((r) => ({
    ref: parseRef(cell(r, at.ref)),
    itemNo: cell(r, at.item),
    gtin: cell(r, at.gtin),
    location: cell(r, at.location),
    price: price(cell(r, at.price)),
    currency: cell(r, at.currency).toUpperCase().slice(0, 3),
    qty: quantity(cell(r, at.qty)),
    moq: quantity(cell(r, at.moq)),
    validUntil: dateCell(cell(r, at.validUntil)),
    remarks: cell(r, at.remarks).slice(0, 300),
  }));
  const codes = [...new Set(rows.map((r) => r.ref?.code).filter((c): c is string => Boolean(c)))];
  const matchedOn = (["ref", "item", "gtin"] as const).filter((k) => at[k] >= 0).map((k) => table.headers[at[k]]);
  return { codes, rows, columns: { price: table.headers[at.price], matchedOn } };
}

/**
 * The reply's rows as quotes on the round's lines: by line ref (this supplier's code), then item
 * no., then barcode, each with the location when the item is asked for at more than one.
 * Rows with no price are skipped (not priced); rows that match nothing are counted.
 */
export function quotesFromReply(reply: ParsedReply, lines: RfqLine[], opts: { code: string; currency: string; file: string }): { quotes: Quote[]; unmatched: number; noPrice: number } {
  const byNo = new Map(lines.map((l) => [l.no, l]));
  const find = (field: "itemNo" | "gtin", value: string, location: string): RfqLine | undefined => {
    if (!value) return undefined;
    const hits = lines.filter((l) => l[field] && l[field].toUpperCase() === value.toUpperCase());
    if (hits.length <= 1) return hits[0];
    return hits.find((l) => location && norm(l.location) === norm(location));
  };
  const out = new Map<number, Quote>();
  let unmatched = 0;
  let noPrice = 0;
  for (const r of reply.rows) {
    const line = (r.ref && r.ref.code === opts.code ? byNo.get(r.ref.no) : undefined) ?? find("itemNo", r.itemNo, r.location) ?? find("gtin", r.gtin, r.location);
    if (!line) {
      if (r.price !== undefined || r.itemNo || r.gtin || r.ref) unmatched++;
      continue;
    }
    if (r.price === undefined || r.price <= 0) {
      noPrice++;
      continue;
    }
    out.set(line.no, {
      lineNo: line.no,
      unitPrice: r.price,
      currency: r.currency || opts.currency,
      qty: r.qty !== undefined && r.qty >= 0 ? r.qty : null,
      moq: r.moq !== undefined && r.moq > 0 ? r.moq : null,
      validUntil: r.validUntil,
      remarks: r.remarks,
      source: "sheet",
      file: opts.file,
    });
  }
  return { quotes: [...out.values()].sort((a, b) => a.lineNo - b.lineNo), unmatched, noPrice };
}

// ─── Worth knowing ─────────────────────────────────────────────────────────

export type QuoteNote = { kind: "part" | "currency" | "moq" | "expired"; supplier: string; line?: RfqLine; text: string };

/** "Al Noor's", "Gulf Supplies'". */
export const possessive = (name: string) => (/s$/i.test(name.trim()) ? `${name.trim()}'` : `${name.trim()}'s`);

/**
 * Quotes a person should look at before comparing: part quantities, minimums above the need,
 * expired prices (per line), and another currency (once per supplier and currency).
 */
export function quoteNotes(entries: { supplier: string; quotes: Quote[] }[], lines: RfqLine[], opts: { asOf: string; currency: string }): QuoteNote[] {
  const byNo = new Map(lines.map((l) => [l.no, l]));
  const notes: QuoteNote[] = [];
  for (const { supplier, quotes } of entries) {
    const foreign = new Map<string, number>();
    for (const q of quotes) {
      const line = byNo.get(q.lineNo);
      if (!line) continue;
      const name = `${line.description || line.itemNo} (${line.location || "no location"})`;
      if (q.qty !== null && q.qty < line.qty) notes.push({ kind: "part", supplier, line, text: `${supplier} can supply ${q.qty} of ${line.qty} ${name}.` });
      if (q.moq !== null && q.moq > line.qty) notes.push({ kind: "moq", supplier, line, text: `${possessive(supplier)} minimum for ${name} is ${q.moq}; ${line.qty} are needed.` });
      if (q.validUntil && q.validUntil < opts.asOf) notes.push({ kind: "expired", supplier, line, text: `${possessive(supplier)} price for ${name} ran out on ${q.validUntil}.` });
      if (q.currency && opts.currency && q.currency !== opts.currency) foreign.set(q.currency, (foreign.get(q.currency) ?? 0) + 1);
    }
    for (const [currency, n] of foreign)
      notes.push({ kind: "currency", supplier, text: `${supplier} priced ${n} line${n === 1 ? "" : "s"} in ${currency}, not ${opts.currency}: they're compared after conversion in the next step.` });
  }
  return notes;
}
