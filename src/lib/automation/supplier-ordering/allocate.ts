import { createHash } from "node:crypto";
import type { Quote, RfqLine } from "./rfq";

// Supplier ordering, step 3 "Pick suppliers" (D-109 §3.5, D-113): per line asked (item ×
// location), the lowest valid price wins, compared in the workspace's currency after conversion.
// If the cheapest can't supply all of it, the rest goes to the next cheapest (a split); what
// nobody can supply is short. The team can move a line to another supplier, or take it out;
// that choice is kept with its reason. Then the winners are grouped per supplier × location,
// one Business Central PO each (§3.6). Pure, apart from the hash.

export type Bidder = { rfqId: string; vendorNo: string; name: string; shortName: string; currency: string; quotes: Quote[] };

/** A person's choice for one line: all of it to this supplier, or not ordered today. */
export type Override = { lineNo: number; rfqId: string | null; reason: string; by: string | null; at: string };

export type Flag = "tie" | "split" | "short" | "moq" | "expired" | "no_price" | "no_rate" | "manual" | "not_ordered";

export type Pick = { rfqId: string; qty: number; unitPrice: number; currency: string; /** Unit price in the workspace's currency. */ unitLocal: number; reason: "lowest" | "split" | "manual" };

/** Every supplier's offer on a line, as step 3 shows it side by side. */
export type Offer = { rfqId: string; unitPrice: number; currency: string; unitLocal: number | null; available: number; moq: number | null; validUntil: string | null; usable: boolean; why: "" | "expired" | "moq" | "no_rate" | "none_available" };

export type Allocation = { line: RfqLine; offers: Offer[]; picks: Pick[]; ordered: number; short: number; flags: Flag[]; lowest: string | null; override: Override | null };

const EPS = 1e-9;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const r4 = (n: number) => Math.round(n * 10000) / 10000;

/** A price in the workspace's currency, or null when there's no rate for its currency. */
export function toLocal(price: number, currency: string, local: string, rates: Record<string, number>): number | null {
  if (!currency || currency === local) return price;
  const rate = rates[currency];
  return rate && rate > 0 ? r4(price * rate) : null;
}

export function allocate(lines: RfqLine[], bidders: Bidder[], opts: { asOf: string; currency: string; rates: Record<string, number>; overrides?: Override[] }): Allocation[] {
  const overrides = new Map((opts.overrides ?? []).map((o) => [o.lineNo, o]));
  const offersOf = (line: RfqLine): Offer[] =>
    bidders.flatMap((b) => {
      const q = b.quotes.find((x) => x.lineNo === line.no);
      if (!q) return [];
      const unitLocal = toLocal(q.unitPrice, q.currency, opts.currency, opts.rates);
      const available = q.qty === null ? line.qty : Math.max(0, q.qty);
      const why: Offer["why"] = unitLocal === null ? "no_rate" : q.validUntil && q.validUntil < opts.asOf ? "expired" : q.moq !== null && q.moq > line.qty ? "moq" : available <= EPS ? "none_available" : "";
      return [{ rfqId: b.rfqId, unitPrice: q.unitPrice, currency: q.currency, unitLocal, available, moq: q.moq, validUntil: q.validUntil, usable: why === "", why }];
    });

  // Ties go to the supplier already winning more lines (fewer POs), so count clear wins first.
  const wins = new Map<string, number>();
  const all = lines.map((line) => ({ line, offers: offersOf(line) }));
  for (const { line, offers } of all) {
    if (overrides.has(line.no)) continue;
    const usable = offers.filter((o) => o.usable).sort((a, b) => a.unitLocal! - b.unitLocal!);
    if (usable[0] && (usable.length === 1 || usable[1].unitLocal! - usable[0].unitLocal! > EPS)) wins.set(usable[0].rfqId, (wins.get(usable[0].rfqId) ?? 0) + 1);
  }
  const vendor = new Map(bidders.map((b) => [b.rfqId, b.vendorNo]));

  return all.map(({ line, offers }) => {
    const flags = new Set<Flag>();
    const usable = offers
      .filter((o) => o.usable)
      .sort((a, b) => a.unitLocal! - b.unitLocal! || (wins.get(b.rfqId) ?? 0) - (wins.get(a.rfqId) ?? 0) || (vendor.get(a.rfqId) ?? "").localeCompare(vendor.get(b.rfqId) ?? ""));
    const lowest = usable[0]?.rfqId ?? null;
    const override = overrides.get(line.no) ?? null;
    const picks: Pick[] = [];

    if (override) {
      flags.add("manual");
      const o = override.rfqId ? offers.find((x) => x.rfqId === override.rfqId) : undefined;
      if (!override.rfqId) flags.add("not_ordered");
      else if (o) {
        // All of it to the chosen supplier; a minimum above the need orders the minimum (§7).
        const qty = Math.max(line.qty, o.moq ?? 0);
        picks.push({ rfqId: o.rfqId, qty: r3(qty), unitPrice: o.unitPrice, currency: o.currency, unitLocal: o.unitLocal ?? o.unitPrice, reason: "manual" });
        if (o.why === "expired") flags.add("expired");
        if (o.why === "moq") flags.add("moq");
        if (o.why === "no_rate") flags.add("no_rate");
      }
    } else {
      if (usable.length > 1 && Math.abs(usable[1].unitLocal! - usable[0].unitLocal!) <= EPS) flags.add("tie");
      let left = line.qty;
      for (const o of usable) {
        if (left <= EPS) break;
        const take = Math.min(left, o.available);
        picks.push({ rfqId: o.rfqId, qty: r3(take), unitPrice: o.unitPrice, currency: o.currency, unitLocal: o.unitLocal!, reason: picks.length ? "split" : "lowest" });
        left -= take;
      }
      if (picks.length > 1) flags.add("split");
      if (offers.length === 0) flags.add("no_price");
      if (offers.some((o) => o.why === "moq")) flags.add("moq");
      if (offers.some((o) => o.why === "expired") && usable.length === 0) flags.add("expired");
      if (offers.some((o) => o.why === "no_rate")) flags.add("no_rate");
    }
    const ordered = r3(picks.reduce((n, p) => n + p.qty, 0));
    const short = r3(Math.max(0, line.qty - ordered));
    if (short > EPS && !flags.has("not_ordered")) flags.add("short");
    return { line, offers, picks, ordered, short, flags: [...flags], lowest, override };
  });
}

// ─── Orders: per supplier × location ───────────────────────────────────────

export type OrderLine = { lineNo: number; itemNo: string; gtin: string; description: string; qty: number; unitPrice: number; currency: string; unitLocal: number; reason: Pick["reason"] };

/** One purchase order to be: a supplier's lines at one location. */
export type OrderGroup = { key: string; rfqId: string; location: string; currency: string; lines: OrderLine[]; value: number; valueLocal: number; units: number; hash: string };

const value = (lines: OrderLine[], k: "unitPrice" | "unitLocal") => Math.round(lines.reduce((n, l) => n + l.qty * l[k], 0) * 100) / 100;

/** What a confirmation holds: changing any line, quantity or price changes the hash and withdraws it. */
export function groupHash(rfqId: string, location: string, lines: OrderLine[]): string {
  const canonical = JSON.stringify([rfqId, location, lines.map((l) => [l.lineNo, l.itemNo, l.qty, l.unitPrice, l.currency])]);
  return createHash("sha256").update(canonical).digest("hex").slice(0, 32);
}

export function orderGroups(allocations: Allocation[]): OrderGroup[] {
  const groups = new Map<string, OrderLine[]>();
  for (const a of allocations)
    for (const p of a.picks) {
      const key = `${p.rfqId}|${a.line.location}`;
      groups.set(key, [...(groups.get(key) ?? []), { lineNo: a.line.no, itemNo: a.line.itemNo, gtin: a.line.gtin, description: a.line.description, qty: p.qty, unitPrice: p.unitPrice, currency: p.currency, unitLocal: p.unitLocal, reason: p.reason }]);
    }
  return [...groups.entries()].map(([key, lines]) => {
    const [rfqId, location] = key.split("|");
    lines.sort((a, b) => a.lineNo - b.lineNo);
    // A supplier prices in one currency per sheet as a rule; a mixed one is shown as such.
    const currencies = [...new Set(lines.map((l) => l.currency))];
    return { key, rfqId, location, currency: currencies.length === 1 ? currencies[0] : currencies.join("/"), lines, value: value(lines, "unitPrice"), valueLocal: value(lines, "unitLocal"), units: r3(lines.reduce((n, l) => n + l.qty, 0)), hash: groupHash(rfqId, location, lines) };
  });
}

export function allocationTotals(allocations: Allocation[], groups: OrderGroup[]) {
  return {
    lines: allocations.length,
    ordered: r3(allocations.reduce((n, a) => n + a.ordered, 0)),
    short: r3(allocations.reduce((n, a) => n + a.short, 0)),
    shortLines: allocations.filter((a) => a.short > EPS).length,
    valueLocal: Math.round(groups.reduce((n, g) => n + g.valueLocal, 0) * 100) / 100,
    orders: groups.length,
    flagged: allocations.filter((a) => a.flags.some((f) => f !== "manual")).length,
  };
}

/** Sawwi's reference for a PO: SW + yymmdd, the round, and a running number. "Your Reference" in Business Central. */
export function poRef(roundDate: string, seq: number, n: number): string {
  return `SW${roundDate.slice(2).replace(/-/g, "")}-${seq}-${String(n).padStart(2, "0")}`;
}
