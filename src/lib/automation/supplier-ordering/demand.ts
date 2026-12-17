// Supplier ordering, step 1 (D-110): the day's demand file → one line per item and location.
// The file is the "sleeping orders" export (Aramex, Infor or any ERP): raw lines, the same item
// several times. Columns are found by name, like COD reports (D-74), so it reads without set-up.
// Pure functions; browser-safe.

export type DemandLine = {
  /** The item code as the file gives it (SKU, item no. or barcode). */
  code: string;
  description: string;
  /** The location as the file gives it ("Riyadh", "RUH", "Jeddah WH"…); "" when the file has none. */
  location: string;
  qty: number;
  /** Stock on hand, when the file has a column for it; null otherwise. */
  onHand: number | null;
  /** How many raw rows were merged into this line. */
  rows: number;
};

/** Set when the demand was read from the ERP's open sales orders rather than a file (D-111). */
export type ErpDemandSource = { kind: "erp"; connectionId: string; label: string; orders: number; lines: number; tooNew: number; minAgeDays: number; pulledAt: string };

export type ParsedDemand = {
  lines: DemandLine[];
  rows: number;
  skipped: number;
  columns: { item: string; qty: string; location: string | null; onHand: string | null; description: string | null };
  source?: ErpDemandSource;
};

export class DemandParseError extends Error {}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const COLS = {
  item: ["item no", "item number", "item code", "item", "sku", "main sku", "product code", "product sku", "article", "article no", "material", "barcode", "ean", "gtin", "international barcode", "code"],
  qty: ["qty to order", "quantity to order", "pending qty", "pending quantity", "open qty", "open quantity", "backorder qty", "sleeping qty", "required qty", "needed", "need", "qty needed", "order qty", "ordered qty", "qty", "quantity"],
  location: ["location code", "location", "warehouse", "warehouse code", "branch", "city", "store", "site", "wh"],
  onHand: ["on hand", "qty on hand", "stock", "stock on hand", "available", "available qty", "inventory", "soh"],
  description: ["description", "item description", "item name", "product name", "name", "product"],
};

function find(headers: string[], names: string[], taken: Set<number>): number {
  const h = headers.map(norm);
  for (const n of names) {
    const i = h.findIndex((x, j) => x === norm(n) && !taken.has(j));
    if (i >= 0) return i;
  }
  return -1;
}

/** A quantity cell: "1,200", "12.0", "(3)" for −3. Blank or text → undefined. */
export function quantity(raw: string | undefined): number | undefined {
  let s = (raw ?? "").trim().replace(/,/g, "");
  if (!s) return undefined;
  const neg = /^\(.*\)$/.test(s);
  if (neg) s = s.slice(1, -1);
  if (!/^-?\d+(\.\d+)?$/.test(s)) return undefined;
  const n = Number(s) * (neg ? -1 : 1);
  return Number.isFinite(n) ? n : undefined;
}

/** Merges the raw rows per item and location. Rows with no item code or no positive quantity are skipped and counted. */
export function parseDemand(table: { headers: string[]; rows: string[][] }): ParsedDemand {
  const H = table.headers;
  const taken = new Set<number>();
  const pick = (names: string[]) => {
    const i = find(H, names, taken);
    if (i >= 0) taken.add(i);
    return i;
  };
  // Quantity first: "qty on hand" mustn't be read as the quantity needed, nor "item" as the description.
  const onHand = pick(COLS.onHand);
  const qty = pick(COLS.qty);
  const item = pick(COLS.item);
  const location = pick(COLS.location);
  const description = pick(COLS.description);
  if (item < 0) throw new DemandParseError("No item column found. The file needs a column named Item No., SKU, Item code or Barcode.");
  if (qty < 0) throw new DemandParseError("No quantity column found. The file needs a column named Qty, Quantity, Pending qty or Needed.");
  const cell = (r: string[], i: number) => (i >= 0 ? String(r[i] ?? "").trim() : "");

  const merged = new Map<string, DemandLine>();
  let skipped = 0;
  for (const r of table.rows) {
    const code = cell(r, item);
    const q = quantity(cell(r, qty));
    if (!code || q === undefined || q <= 0) {
      if (r.some((c) => String(c ?? "").trim())) skipped++;
      continue;
    }
    const loc = cell(r, location);
    const key = `${code.toUpperCase()}\u0000${norm(loc)}`;
    const stock = onHand >= 0 ? quantity(cell(r, onHand)) : undefined;
    const prev = merged.get(key);
    if (prev) {
      prev.qty += q;
      prev.rows++;
      // Stock is per item and place, repeated on each raw line: keep it once, not summed.
      if (stock !== undefined) prev.onHand = Math.max(prev.onHand ?? 0, stock);
      if (!prev.description) prev.description = cell(r, description);
    } else {
      merged.set(key, { code, description: cell(r, description), location: loc, qty: q, onHand: stock ?? (onHand >= 0 ? 0 : null), rows: 1 });
    }
  }
  if (merged.size === 0) throw new DemandParseError("No lines with an item and a quantity above zero were found in this file.");
  return {
    lines: [...merged.values()],
    rows: table.rows.length,
    skipped,
    columns: { item: H[item], qty: H[qty], location: location >= 0 ? H[location] : null, onHand: onHand >= 0 ? H[onHand] : null, description: description >= 0 ? H[description] : null },
  };
}
