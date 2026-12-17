// File names for every supplier ordering download (D-109): the step's kind, the round's date,
// "_R2" for a second round the same day, and, for a sheet that goes to or comes from one
// supplier, the supplier's vendor no. and short name (and location for order sheets).
//
//   Needs_2026-12-17.xlsx · RFQ_2026-12-17_V-10021-AlNoor.xlsx · PO_2026-12-17_R2_V-10021-AlNoor_Riyadh.xlsx
//
// Pure; used by the page and the export routes.

export type FileKind = "Needs" | "RFQ" | "Prices" | "Allocation" | "Orders" | "PO" | "BC-PO";

const LEGAL = new Set(["llc", "l", "fze", "fzco", "fzc", "fz", "co", "company", "est", "establishment", "trading", "trd", "general", "ltd", "limited", "inc", "wll", "spc", "the", "and", "group", "gmbh", "ag", "bv", "sarl", "pvt", "plc"]);

/** A supplier's short name for file names: its words in CamelCase, legal suffixes dropped, at most 20 characters. */
export function shortName(name: string): string {
  const words = name
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  const kept = words.filter((w) => !LEGAL.has(w.toLowerCase()));
  const camel = (kept.length ? kept : words).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join("");
  return camel.replace(/[^A-Za-z0-9]/g, "").slice(0, 20) || "Supplier";
}

const safe = (s: string) => s.replace(/[^A-Za-z0-9-]+/g, "");

export function fileName(kind: FileKind, opts: { date: string; seq?: number; supplier?: { vendorNo: string; name: string; short?: string }; location?: string }): string {
  const parts: string[] = [kind, opts.date];
  if (opts.seq && opts.seq > 1) parts.push(`R${opts.seq}`);
  if (opts.supplier) parts.push(`${safe(opts.supplier.vendorNo) || "V"}-${safe(opts.supplier.short ?? "") || shortName(opts.supplier.name)}`);
  if (opts.location) parts.push(safe(opts.location) || "Location");
  return `${parts.join("_")}.xlsx`;
}
