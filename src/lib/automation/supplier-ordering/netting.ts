import type { DemandLine } from "./demand";

// Supplier ordering, the netting rule (D-109, D-110): per item and location,
//
//   to order = needed − in stock − invoiced, on the way − on open PO, not invoiced − ordered today
//
// Supply comes from the newest "Pull open POs" (D-103) and the supplier invoices Sawwi has read
// (D-60). An invoice for goods not yet received is first set against the same vendor's open PO
// lines for that item (oldest order first), so the units count once, as "invoiced"; only what's
// left over counts on its own. Invoices linked to a goods receipt or to a received PO line (D-88,
// D-92) are already in stock, so they don't count. Pure and browser-safe: the page and the Excel
// download show the same numbers.

export type ItemRef = { number: string; name: string; gtin: string };

/** An open PO line, as the pull saved it. */
export type SupplyPo = {
  orderNumber: string;
  orderDate: string;
  vendorNumber: string;
  vendorName: string;
  itemNumber: string;
  description: string;
  quantity: number;
  received: number | null;
  invoiced: number | null;
  location: string;
};

/** An invoice line Sawwi has read, with no goods receipt or received PO line behind it. */
export type SupplyInvoice = {
  invoiceId: string;
  invoiceNumber: string;
  supplierName: string;
  vendorNo: string;
  invoiceDate: string;
  itemNo: string;
  description: string;
  qty: number;
};

export type LocationAlias = { code: string; names: string[] };

export type NettingSettings = {
  /** Open POs and invoices older than this many days before the round's date aren't counted. */
  cutoffDays: number;
  /** Take "in stock" from the demand file's stock column (when it has one). */
  countStock: boolean;
  /** Where supply with no location counts; "" = only when the demand has a single location. */
  defaultLocation: string;
  locations: LocationAlias[];
  /** Open sales orders younger than this many days aren't counted as sleeping yet (D-111). 0 = all. */
  salesMinAgeDays: number;
  /** The workspace's own currency: prices in another are flagged in step 2 (D-112). */
  currency: string;
  /** Units of the workspace's currency per unit of another, to compare quotes (D-113). */
  fxRates: Record<string, number>;
};

export type PoSource = { orderNumber: string; orderDate: string; vendorName: string; toReceive: number; invoiced: number; openPo: number };
export type InvoiceSource = { invoiceNumber: string; supplierName: string; invoiceDate: string; qty: number; against: string | null };

export type NeedLine = {
  key: string;
  itemNo: string;
  /** The code as the demand file gives it. */
  code: string;
  description: string;
  location: string;
  /** How the file's code was matched to an ERP item: by item no., by barcode, or not at all. */
  matchedBy: "item" | "gtin" | "none";
  needed: number;
  inStock: number;
  invoiced: number;
  openPo: number;
  /** Confirmed in an earlier round today and not in the ERP yet (D-113). */
  orderedToday: number;
  toOrder: number;
  demandRows: number;
  pos: PoSource[];
  invoices: InvoiceSource[];
};

export type NettingResult = {
  lines: NeedLine[];
  /** Units of supply with no location and no default location to count them against. */
  unlocated: { openPo: number; invoiced: number };
  /** Open PO lines and invoice lines left out for being older than the cut-off. */
  tooOld: { poLines: number; invoiceLines: number };
  /** Supply for items or locations nobody needs today: not used, shown as a count. */
  unusedSupplyLines: number;
  defaultLocation: string;
};

const EPS = 1e-9;
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, " ").trim();

/** The ERP location code a demand file's text stands for: a code, a name set in Settings, or the text itself. */
export function locationCode(raw: string, aliases: LocationAlias[]): string {
  const n = norm(raw);
  if (!n) return "";
  for (const a of aliases) if (norm(a.code) === n || a.names.some((x) => norm(x) === n)) return a.code;
  return raw.trim();
}

/** Item code in the file → ERP item: exact item no. (any case), then barcode (GTIN). Never fuzzy (D-62). */
export function resolveItem(code: string, items: ItemRef[]): { itemNo: string; name: string; matchedBy: NeedLine["matchedBy"] } {
  const c = code.trim().toUpperCase();
  const byNo = items.find((i) => i.number.toUpperCase() === c);
  if (byNo) return { itemNo: byNo.number, name: byNo.name, matchedBy: "item" };
  const digits = code.replace(/\s/g, "");
  if (/^\d{8,14}$/.test(digits)) {
    const byGtin = items.find((i) => i.gtin && i.gtin.replace(/\s/g, "") === digits);
    if (byGtin) return { itemNo: byGtin.number, name: byGtin.name, matchedBy: "gtin" };
  }
  return { itemNo: code.trim(), name: "", matchedBy: "none" };
}

/** YYYY-MM-DD minus n days. */
export function daysBefore(date: string, n: number): string {
  const t = Date.parse(`${date}T00:00:00Z`) - n * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

const keyOf = (itemNo: string, location: string) => `${itemNo.toUpperCase()}\u0000${location.toUpperCase()}`;

/** Confirmed in an earlier round today and not in the ERP yet (D-113): taken off as "ordered today". */
export type OrderedToday = { itemNo: string; location: string; qty: number };

export function net(input: { asOf: string; demand: DemandLine[]; items: ItemRef[]; pos: SupplyPo[]; invoices: SupplyInvoice[]; settings: NettingSettings; orderedToday?: OrderedToday[] }): NettingResult {
  const { asOf, settings } = input;
  const since = daysBefore(asOf, settings.cutoffDays);
  const recent = (d: string) => !d || d.slice(0, 10) >= since;

  // 1. Demand, by ERP item and location code.
  const lines = new Map<string, NeedLine>();
  for (const d of input.demand) {
    const item = resolveItem(d.code, input.items);
    // A demand line with no location (a sales order line without one) counts at the default location.
    const location = locationCode(d.location, settings.locations) || settings.defaultLocation;
    const key = keyOf(item.itemNo, location);
    const prev = lines.get(key);
    if (prev) {
      prev.needed += d.qty;
      prev.demandRows += d.rows;
      if (d.onHand !== null) prev.inStock = Math.max(prev.inStock, d.onHand);
      continue;
    }
    lines.set(key, {
      key, itemNo: item.itemNo, code: d.code, description: item.name || d.description, location, matchedBy: item.matchedBy,
      needed: d.qty, inStock: d.onHand ?? 0, invoiced: 0, openPo: 0, orderedToday: 0, toOrder: 0, demandRows: d.rows, pos: [], invoices: [],
    });
  }
  const demandLocations = new Set([...lines.values()].map((l) => l.location));
  const defaultLocation = settings.defaultLocation || (demandLocations.size === 1 ? [...demandLocations][0] : "");

  // 2. Open PO lines still to be received, within the cut-off.
  let oldPo = 0;
  const pos = input.pos.flatMap((p) => {
    if (!recent(p.orderDate)) {
      oldPo++;
      return [];
    }
    const toReceive = Math.max(0, p.quantity - (p.received ?? p.invoiced ?? 0));
    return toReceive > EPS ? [{ ...p, toReceive, absorbed: 0 }] : [];
  });
  pos.sort((a, b) => a.orderDate.localeCompare(b.orderDate) || a.orderNumber.localeCompare(b.orderNumber));

  // 3. Invoices not yet received: against the vendor's open PO lines for the item first.
  let oldInv = 0;
  const loose: { inv: SupplyInvoice; qty: number }[] = [];
  const invoiceSources = new Map<string, InvoiceSource[]>();
  const addInvoiceSource = (key: string, s: InvoiceSource) => invoiceSources.set(key, [...(invoiceSources.get(key) ?? []), s]);
  for (const inv of input.invoices) {
    if (!recent(inv.invoiceDate)) {
      oldInv++;
      continue;
    }
    let left = inv.qty;
    for (const p of pos) {
      if (left <= EPS) break;
      if (!inv.vendorNo || p.vendorNumber !== inv.vendorNo || p.itemNumber.toUpperCase() !== inv.itemNo.toUpperCase()) continue;
      const take = Math.min(left, p.toReceive - p.absorbed);
      if (take <= EPS) continue;
      p.absorbed += take;
      left -= take;
      addInvoiceSource(keyOf(p.itemNumber, p.location || defaultLocation), { invoiceNumber: inv.invoiceNumber, supplierName: inv.supplierName, invoiceDate: inv.invoiceDate, qty: round3(take), against: p.orderNumber });
    }
    if (left > EPS) loose.push({ inv, qty: left });
  }

  // 4. Supply onto the demand lines.
  const unlocated = { openPo: 0, invoiced: 0 };
  let unused = 0;
  for (const p of pos) {
    const location = p.location || defaultLocation;
    const line = lines.get(keyOf(p.itemNumber, location));
    const openPo = p.toReceive - p.absorbed;
    if (!location) {
      unlocated.openPo += openPo;
      unlocated.invoiced += p.absorbed;
      continue;
    }
    if (!line) {
      unused++;
      continue;
    }
    line.openPo += openPo;
    line.invoiced += p.absorbed;
    line.pos.push({ orderNumber: p.orderNumber, orderDate: p.orderDate, vendorName: p.vendorName, toReceive: round3(p.toReceive), invoiced: round3(p.absorbed), openPo: round3(openPo) });
  }
  for (const { inv, qty } of loose) {
    if (!defaultLocation) {
      unlocated.invoiced += qty;
      continue;
    }
    const line = lines.get(keyOf(inv.itemNo, defaultLocation));
    if (!line) {
      unused++;
      continue;
    }
    line.invoiced += qty;
    line.invoices.push({ invoiceNumber: inv.invoiceNumber, supplierName: inv.supplierName, invoiceDate: inv.invoiceDate, qty: round3(qty), against: null });
  }
  for (const [key, list] of invoiceSources) lines.get(key)?.invoices.unshift(...list);

  // 5. Ordered in an earlier round today (D-113).
  for (const o of input.orderedToday ?? []) {
    const line = lines.get(keyOf(o.itemNo, o.location));
    if (line) line.orderedToday += o.qty;
  }

  // 6. The rule.
  const out = [...lines.values()].map((l) => {
    const inStock = settings.countStock ? l.inStock : 0;
    const invoiced = round3(l.invoiced);
    const openPo = round3(l.openPo);
    return { ...l, needed: round3(l.needed), inStock: round3(inStock), invoiced, openPo, orderedToday: round3(l.orderedToday), toOrder: round3(Math.max(0, l.needed - inStock - invoiced - openPo - l.orderedToday)) };
  });
  out.sort((a, b) => b.toOrder - a.toOrder || a.itemNo.localeCompare(b.itemNo) || a.location.localeCompare(b.location));
  return {
    lines: out,
    unlocated: { openPo: round3(unlocated.openPo), invoiced: round3(unlocated.invoiced) },
    tooOld: { poLines: oldPo, invoiceLines: oldInv },
    unusedSupplyLines: unused,
    defaultLocation,
  };
}

export function totals(lines: NeedLine[]) {
  const sum = (k: "needed" | "inStock" | "invoiced" | "openPo" | "toOrder") => round3(lines.reduce((a, l) => a + l[k], 0));
  return {
    lines: lines.length,
    needed: sum("needed"),
    inStock: sum("inStock"),
    invoiced: sum("invoiced"),
    openPo: sum("openPo"),
    covered: round3(sum("inStock") + sum("invoiced") + sum("openPo")),
    toOrder: sum("toOrder"),
    linesToOrder: lines.filter((l) => l.toOrder > EPS).length,
    notMatched: lines.filter((l) => l.matchedBy === "none").length,
  };
}
