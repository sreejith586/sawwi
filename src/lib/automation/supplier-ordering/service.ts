import { currentTarget, masterData } from "@/lib/automation/purchase-invoices/service";
import { getMasterData, listCaptures } from "@/lib/automation/purchase-invoices/store";
import { openPoSources } from "@/lib/connectors/open-pos";
import { allLines, latestDone } from "@/lib/connectors/open-pos-store";
import { isDemoOrg } from "@/lib/demo/demo";
import { parseUpload, UnsupportedFileError } from "@/lib/files/parse";
import { DemandParseError, parseDemand, type ParsedDemand } from "./demand";
import { needsWorkbook } from "./excel";
import { fileName } from "./files";
import { net, type ItemRef, type LocationAlias, type NettingSettings, type SupplyInvoice, type SupplyPo } from "./netting";
import { demandFromSalesOrders, readOpenSalesOrders, salesOrderSources } from "./sales-orders";
import { DEMO_DEMAND_FILE, demoDemandTable } from "./samples";
import type { ConnectorDeps } from "@/lib/connectors/types";
import * as store from "./store";
import type { Round, RoundSources } from "./store";

// Supplier ordering, Phase 1 (D-109, D-110): the day's demand file, netted against the newest
// open PO pull and the supplier invoices Sawwi has read, into "what to order" per item and
// location. Read-only towards the ERP. Price requests, allocation and orders come in later PRs.

export class OrderingError extends Error {}

export const MAX_DEMAND_BYTES = 4 * 1024 * 1024;

const DEFAULTS: NettingSettings = { cutoffDays: 30, countStock: true, defaultLocation: "", locations: [], salesMinAgeDays: 0, currency: "SAR" };
// The demo's books are from October 2026, so its cut-off reaches back far enough to count them.
const DEMO_DEFAULTS: NettingSettings = {
  cutoffDays: 120,
  countStock: true,
  defaultLocation: "",
  salesMinAgeDays: 0,
  currency: "SAR",
  locations: [
    { code: "RUH", names: ["Riyadh", "Riyadh warehouse"] },
    { code: "JED", names: ["Jeddah", "Jeddah warehouse"] },
  ],
};
export const CUTOFF_CHOICES = [10, 30, 60, 90, 120];

export async function getSettings(orgKey: string): Promise<NettingSettings> {
  const saved = await store.getSettings(orgKey);
  return { ...(isDemoOrg(orgKey) ? DEMO_DEFAULTS : DEFAULTS), ...saved };
}

export type SettingsInput = { cutoffDays?: unknown; countStock?: unknown; defaultLocation?: unknown; locations?: unknown; salesMinAgeDays?: unknown; currency?: unknown };

function cleanSettings(current: NettingSettings, input: SettingsInput): NettingSettings {
  const cutoff = Number(input.cutoffDays);
  const minAge = Number(input.salesMinAgeDays);
  const locations: LocationAlias[] = Array.isArray(input.locations)
    ? input.locations
        .filter((l): l is { code: unknown; names: unknown } => typeof l === "object" && l !== null)
        .map((l) => ({
          code: String(l.code ?? "").trim().slice(0, 20),
          names: (Array.isArray(l.names) ? l.names : String(l.names ?? "").split(","))
            .map((n) => String(n).trim().slice(0, 60))
            .filter(Boolean)
            .slice(0, 10),
        }))
        .filter((l) => l.code)
        .slice(0, 50)
    : current.locations;
  return {
    cutoffDays: Number.isInteger(cutoff) && cutoff >= 1 && cutoff <= 365 ? cutoff : current.cutoffDays,
    countStock: typeof input.countStock === "boolean" ? input.countStock : current.countStock,
    defaultLocation: typeof input.defaultLocation === "string" ? input.defaultLocation.trim().slice(0, 20) : current.defaultLocation,
    locations,
    salesMinAgeDays: Number.isInteger(minAge) && minAge >= 0 && minAge <= 90 ? minAge : current.salesMinAgeDays,
    currency: typeof input.currency === "string" && /^[A-Za-z]{3}$/.test(input.currency.trim()) ? input.currency.trim().toUpperCase() : current.currency,
  };
}

/** Saves the settings and works the day's open round out again with them. */
export async function updateSettings(orgKey: string, input: SettingsInput, roundId?: string): Promise<NettingSettings> {
  const settings = cleanSettings(await getSettings(orgKey), input);
  await store.saveSettings(orgKey, settings);
  if (roundId) await recompute(orgKey, roundId);
  return settings;
}

// ─── Supply: open POs, invoices, items ─────────────────────────────────────

/** The newest finished pull from a connection that's still here (as on Three-way match). */
export async function latestPull(orgKey: string) {
  const [sources, done] = await Promise.all([openPoSources(orgKey), latestDone(orgKey)]);
  const source = done && sources.find((s) => s.connectionId === done.connectionId);
  return { sources, pull: done && source ? { id: done.id, connectionId: done.connectionId, source: source.label, finishedAt: done.finishedAt ?? done.updatedAt, lines: done.lines } : null };
}

/** Item lines of the invoices Sawwi has read that aren't in stock yet: no goods receipt, no received PO line. */
export async function invoiceSupply(orgKey: string): Promise<{ lines: SupplyInvoice[]; invoices: number }> {
  const captures = (await listCaptures(orgKey)).filter((c) => c.status !== "failed");
  const lines: SupplyInvoice[] = [];
  const counted = new Set<string>();
  for (const c of captures) {
    const d = c.draft;
    for (const l of d.lines) {
      if (l.erpType !== "item" || !l.erpNo || !l.qty || l.qty <= 0 || l.grn || l.po) continue;
      lines.push({ invoiceId: c.id, invoiceNumber: d.invoiceNumber, supplierName: d.supplierName, vendorNo: d.vendorNo, invoiceDate: d.invoiceDate, itemNo: l.erpNo, description: l.description, qty: l.qty });
      counted.add(c.id);
    }
  }
  return { lines, invoices: counted.size };
}

/** The ERP's items, to match the file's codes; from the purchase invoice target's cached master data. */
async function items(orgKey: string): Promise<ItemRef[] | undefined> {
  const target = await currentTarget(orgKey);
  if (!target) return undefined;
  let md;
  try {
    md = await masterData(orgKey, target.connectionId);
  } catch {
    md = await getMasterData(orgKey, target.connectionId);
  }
  return md?.items.map((i) => ({ number: i.number, name: i.name, gtin: i.gtin ?? "" }));
}

async function poSupply(pullId: string): Promise<SupplyPo[]> {
  const out: SupplyPo[] = [];
  for await (const chunk of allLines(pullId)) {
    for (const l of chunk)
      out.push({ orderNumber: l.orderNumber, orderDate: l.orderDate, vendorNumber: l.vendorNumber, vendorName: l.vendorName, itemNumber: l.itemNumber, description: l.description, quantity: l.quantity, received: l.received, invoiced: l.invoiced, location: l.location ?? "" });
  }
  return out;
}

/** Works the netting out for a demand, with today's supply and settings. */
export async function compute(orgKey: string, roundDate: string, demand: ParsedDemand): Promise<Round["result"]> {
  const [settings, { pull }, inv, itemList] = await Promise.all([getSettings(orgKey), latestPull(orgKey), invoiceSupply(orgKey), items(orgKey)]);
  const pos = pull ? await poSupply(pull.id) : [];
  const result = net({ asOf: roundDate, demand: demand.lines, items: itemList ?? [], pos, invoices: inv.lines, settings });
  const sources: RoundSources = { computedAt: new Date().toISOString(), pull, invoices: { counted: inv.invoices, lines: inv.lines.length }, settings, items: Boolean(itemList) };
  return { ...result, sources };
}

// ─── Rounds ────────────────────────────────────────────────────────────────

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** The round's date: the user's own date, if it's within a day of now (time zones); else today in UTC. */
export function roundDate(clientDate: unknown, now = Date.now()): string {
  const utc = new Date(now).toISOString().slice(0, 10);
  if (typeof clientDate !== "string" || !isDate(clientDate)) return utc;
  return Math.abs(Date.parse(`${clientDate}T00:00:00Z`) - Date.parse(`${utc}T00:00:00Z`)) <= 86_400_000 ? clientDate : utc;
}

async function startRound(orgKey: string, userId: string | null, date: string, file: string, demand: ParsedDemand): Promise<Round> {
  const result = await compute(orgKey, date, demand);
  // Until anything has gone to suppliers, a new file replaces the day's demand (a mistaken file is easy to redo).
  const open = await store.openRoundFor(orgKey, date);
  if (open) {
    await store.replaceDemand(orgKey, open.id, file, demand, result);
    return (await store.getRound(orgKey, open.id))!;
  }
  return store.createRound(orgKey, { roundDate: date, demandFile: file, demand, result, createdBy: userId });
}

export async function captureDemand(orgKey: string, userId: string | null, file: { name: string; bytes: Uint8Array }, clientDate?: unknown): Promise<Round> {
  if (file.bytes.length > MAX_DEMAND_BYTES) throw new OrderingError("The file is over 4 MB. Save it as CSV, or upload it in parts.");
  let demand: ParsedDemand;
  try {
    const table = await parseUpload(file.name, file.bytes);
    if (table.pdf) throw new OrderingError("Upload the sleeping orders export as Excel (.xlsx) or CSV, not PDF.");
    demand = parseDemand(table);
  } catch (error) {
    if (error instanceof DemandParseError || error instanceof UnsupportedFileError) throw new OrderingError(`${file.name}: ${error.message}`);
    throw error;
  }
  return startRound(orgKey, userId, roundDate(clientDate), file.name.slice(0, 200), demand);
}

/** The demo's sample demand file (the demo takes no uploads). */
export async function captureSample(orgKey: string, userId: string | null, clientDate?: unknown): Promise<Round> {
  return startRound(orgKey, userId, roundDate(clientDate), DEMO_DEMAND_FILE, parseDemand(demoDemandTable()));
}

/**
 * The demand straight from the ERP (D-111): open sales order lines, outstanding = quantity − shipped,
 * per item and the line's location. Read-only; a new pull the same day replaces the day's demand, like a new file.
 */
export async function pullSalesOrders(orgKey: string, userId: string | null, connectionId: string, clientDate?: unknown, deps?: ConnectorDeps): Promise<Round> {
  const source = (await salesOrderSources(orgKey)).find((s) => s.connectionId === connectionId);
  if (!source) throw new OrderingError("That connection can't list open sales orders.");
  const date = roundDate(clientDate);
  const settings = await getSettings(orgKey);
  const lines = await readOpenSalesOrders(orgKey, connectionId, deps);
  const demand = demandFromSalesOrders(lines, { asOf: date, minAgeDays: settings.salesMinAgeDays }, source);
  if (demand.lines.length === 0) throw new OrderingError(lines.length ? "Every open sales order line is newer than the minimum age in Settings, so there's nothing to order yet." : "Business Central has no sales order lines left to ship.");
  return startRound(orgKey, userId, date, `Business Central sales orders (${source.label.replace(/^Business Central: /, "")})`, demand);
}

/** Works a round out again with the newest open POs, invoices and settings. */
export async function recompute(orgKey: string, roundId: string): Promise<Round> {
  const round = await store.getRound(orgKey, roundId);
  if (!round) throw new OrderingError("That round no longer exists.");
  await store.saveResult(orgKey, roundId, await compute(orgKey, round.roundDate, round.demand));
  return (await store.getRound(orgKey, roundId))!;
}

export async function exportNeeds(orgKey: string, roundId: string): Promise<{ name: string; data: ArrayBuffer } | undefined> {
  const round = await store.getRound(orgKey, roundId);
  if (!round) return undefined;
  return { name: fileName("Needs", { date: round.roundDate, seq: round.seq }), data: await needsWorkbook(round.result) };
}
