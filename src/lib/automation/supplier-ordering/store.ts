import { randomUUID } from "node:crypto";
import { getDb, type Db } from "@/lib/db";
import type { ParsedDemand } from "./demand";
import type { NettingResult, NettingSettings } from "./netting";
import type { OrderLine, Override } from "./allocate";
import type { Quote, RfqSnapshot } from "./rfq";

// All SQL for supplier ordering (D-110, migration 14). Every query is scoped by org key, so a
// workspace wipe and the demo's daily reset clear it. A round keeps its demand file's merged lines
// and the netting worked out from them, as JSON: the dashboard reads one row.

/** draft: the demand can still be replaced. pricing: prices were asked for; a new file starts the next round (D-112). */
export type RoundStatus = "draft" | "pricing";

/** Where the round's supply numbers came from, kept with them. */
export type RoundSources = {
  computedAt: string;
  pull: { id: string; connectionId: string; source: string; finishedAt: string; lines: number } | null;
  invoices: { counted: number; lines: number };
  settings: NettingSettings;
  /** Whether the ERP's item list was available to match the file's codes. */
  items: boolean;
};

export type Round = {
  id: string;
  orgKey: string;
  roundDate: string;
  seq: number;
  status: RoundStatus;
  demandFile: string;
  demand: ParsedDemand;
  result: NettingResult & { sources: RoundSources };
  /** The price-request lines, frozen when prices were asked for (D-112). */
  rfq: RfqSnapshot | null;
  /** The team's choices in step 3 (D-113). */
  overrides: Override[];
  /** When the Business Central workbook was last downloaded. */
  bcExportedAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
};

type Row = Record<string, string | number | null>;

const toRound = (r: Row): Round => ({
  id: String(r.id),
  orgKey: String(r.org_key),
  roundDate: String(r.round_date),
  seq: Number(r.seq),
  status: String(r.status) as RoundStatus,
  demandFile: String(r.demand_file),
  demand: JSON.parse(String(r.demand_json)) as ParsedDemand,
  result: JSON.parse(String(r.result_json)) as Round["result"],
  rfq: r.rfq_json ? (JSON.parse(String(r.rfq_json)) as RfqSnapshot) : null,
  overrides: r.overrides_json ? (JSON.parse(String(r.overrides_json)) as Override[]) : [],
  bcExportedAt: r.bc_exported_at ? String(r.bc_exported_at) : null,
  createdBy: r.created_by === null ? null : String(r.created_by),
  createdAt: String(r.created_at),
  updatedAt: String(r.updated_at),
});

const now = () => new Date().toISOString();

export async function getSettings(orgKey: string): Promise<Partial<NettingSettings> | undefined> {
  const r = await getDb().get<Row>("SELECT settings_json FROM ordering_settings WHERE org_key = ?", orgKey);
  return r ? (JSON.parse(String(r.settings_json)) as Partial<NettingSettings>) : undefined;
}

export async function saveSettings(orgKey: string, settings: NettingSettings) {
  await getDb().run(
    `INSERT INTO ordering_settings (org_key, settings_json, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (org_key) DO UPDATE SET settings_json = EXCLUDED.settings_json, updated_at = EXCLUDED.updated_at`,
    orgKey,
    JSON.stringify(settings),
    now(),
  );
}

/** The day's open round (nothing sent to suppliers yet), if any: a new file replaces its demand. */
export async function openRoundFor(orgKey: string, roundDate: string): Promise<Round | undefined> {
  const r = await getDb().get<Row>("SELECT * FROM ordering_rounds WHERE org_key = ? AND round_date = ? AND status = 'draft' ORDER BY seq DESC LIMIT 1", orgKey, roundDate);
  return r ? toRound(r) : undefined;
}

export async function createRound(orgKey: string, input: { roundDate: string; demandFile: string; demand: ParsedDemand; result: Round["result"]; createdBy: string | null }): Promise<Round> {
  const id = randomUUID();
  await getDb().tx(async (db) => {
    const last = await db.get<Row>("SELECT MAX(seq) AS seq FROM ordering_rounds WHERE org_key = ? AND round_date = ?", orgKey, input.roundDate);
    const t = now();
    await db.run(
      "INSERT INTO ordering_rounds (id, org_key, round_date, seq, status, demand_file, demand_json, result_json, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?)",
      id,
      orgKey,
      input.roundDate,
      Number(last?.seq ?? 0) + 1,
      input.demandFile,
      JSON.stringify(input.demand),
      JSON.stringify(input.result),
      input.createdBy,
      t,
      t,
    );
  });
  return (await getRound(orgKey, id))!;
}

export async function replaceDemand(orgKey: string, id: string, demandFile: string, demand: ParsedDemand, result: Round["result"]) {
  await getDb().run("UPDATE ordering_rounds SET demand_file = ?, demand_json = ?, result_json = ?, updated_at = ? WHERE id = ? AND org_key = ?", demandFile, JSON.stringify(demand), JSON.stringify(result), now(), id, orgKey);
}

export async function saveResult(orgKey: string, id: string, result: Round["result"]) {
  await getDb().run("UPDATE ordering_rounds SET result_json = ?, updated_at = ? WHERE id = ? AND org_key = ?", JSON.stringify(result), now(), id, orgKey);
}

export async function getRound(orgKey: string, id: string): Promise<Round | undefined> {
  const r = await getDb().get<Row>("SELECT * FROM ordering_rounds WHERE id = ? AND org_key = ?", id, orgKey);
  return r ? toRound(r) : undefined;
}

export async function latestRound(orgKey: string): Promise<Round | undefined> {
  const r = await getDb().get<Row>("SELECT * FROM ordering_rounds WHERE org_key = ? ORDER BY round_date DESC, seq DESC LIMIT 1", orgKey);
  return r ? toRound(r) : undefined;
}

export type RoundSummary = { id: string; roundDate: string; seq: number; demandFile: string; updatedAt: string };

export async function listRounds(orgKey: string, limit = 14): Promise<RoundSummary[]> {
  const rows = await getDb().all<Row>("SELECT id, round_date, seq, demand_file, updated_at FROM ordering_rounds WHERE org_key = ? ORDER BY round_date DESC, seq DESC LIMIT ?", orgKey, limit);
  return rows.map((r) => ({ id: String(r.id), roundDate: String(r.round_date), seq: Number(r.seq), demandFile: String(r.demand_file), updatedAt: String(r.updated_at) }));
}

// ─── Suppliers, price requests and quotes (D-112, migration 15) ─────────────

export type Supplier = { id: string; vendorNo: string; name: string; shortName: string; emails: string[]; currency: string; active: boolean };

type AnyRow = Record<string, string | number | boolean | null>;
const emailsOf = (s: unknown) => String(s ?? "").split(/[,;\s]+/).filter(Boolean);

const toSupplier = (r: AnyRow): Supplier => ({
  id: String(r.id),
  vendorNo: String(r.vendor_no),
  name: String(r.name),
  shortName: String(r.short_name),
  emails: emailsOf(r.emails),
  currency: String(r.currency ?? ""),
  active: r.active === true || r.active === 1 || r.active === "t" || r.active === "true",
});

export async function listSuppliers(orgKey: string): Promise<Supplier[]> {
  const rows = await getDb().all<AnyRow>("SELECT * FROM ordering_suppliers WHERE org_key = ? ORDER BY name, vendor_no", orgKey);
  return rows.map(toSupplier);
}

/** Adds a supplier, or updates the one with the same vendor no. */
export async function saveSupplier(orgKey: string, s: Omit<Supplier, "id">): Promise<Supplier> {
  const t = now();
  await getDb().run(
    `INSERT INTO ordering_suppliers (id, org_key, vendor_no, name, short_name, emails, currency, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (org_key, vendor_no) DO UPDATE SET name = EXCLUDED.name, short_name = EXCLUDED.short_name, emails = EXCLUDED.emails, currency = EXCLUDED.currency, active = EXCLUDED.active, updated_at = EXCLUDED.updated_at`,
    randomUUID(),
    orgKey,
    s.vendorNo,
    s.name,
    s.shortName,
    s.emails.join(", "),
    s.currency,
    s.active,
    t,
    t,
  );
  const r = await getDb().get<AnyRow>("SELECT * FROM ordering_suppliers WHERE org_key = ? AND vendor_no = ?", orgKey, s.vendorNo);
  return toSupplier(r!);
}

export async function removeSupplier(orgKey: string, id: string) {
  await getDb().run("DELETE FROM ordering_suppliers WHERE org_key = ? AND id = ?", orgKey, id);
}

export type RfqStatus = "draft" | "sent" | "replied";

/** One supplier's price request in a round, with the supplier's details as they were when it was made. */
export type Rfq = {
  id: string;
  roundId: string;
  supplierId: string;
  vendorNo: string;
  name: string;
  shortName: string;
  emails: string[];
  currency: string;
  code: string;
  status: RfqStatus;
  sentAt: string | null;
  sentVia: "email" | "download" | null;
  repliedAt: string | null;
  replyFile: string | null;
  replySource: "sheet" | "manual" | null;
  updatedAt: string;
};

const toRfq = (r: AnyRow): Rfq => ({
  id: String(r.id),
  roundId: String(r.round_id),
  supplierId: String(r.supplier_id),
  vendorNo: String(r.vendor_no),
  name: String(r.name),
  shortName: String(r.short_name),
  emails: emailsOf(r.emails),
  currency: String(r.currency ?? ""),
  code: String(r.code),
  status: String(r.status) as RfqStatus,
  sentAt: r.sent_at === null ? null : String(r.sent_at),
  sentVia: r.sent_via === null ? null : (String(r.sent_via) as Rfq["sentVia"]),
  repliedAt: r.replied_at === null ? null : String(r.replied_at),
  replyFile: r.reply_file === null ? null : String(r.reply_file),
  replySource: r.reply_source === null ? null : (String(r.reply_source) as Rfq["replySource"]),
  updatedAt: String(r.updated_at),
});

/** Freezes the round's price-request lines and moves it to "pricing". */
export async function startPricing(orgKey: string, roundId: string, rfq: RfqSnapshot) {
  await getDb().run("UPDATE ordering_rounds SET status = 'pricing', rfq_json = ?, updated_at = ? WHERE id = ? AND org_key = ?", JSON.stringify(rfq), now(), roundId, orgKey);
}

/** A price request for this supplier in this round; the existing one if it's there already. */
export async function addRfq(orgKey: string, roundId: string, s: Supplier, code: string): Promise<Rfq> {
  const t = now();
  await getDb().run(
    `INSERT INTO ordering_rfqs (id, org_key, round_id, supplier_id, vendor_no, name, short_name, emails, currency, code, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?) ON CONFLICT (round_id, supplier_id) DO NOTHING`,
    randomUUID(),
    orgKey,
    roundId,
    s.id,
    s.vendorNo,
    s.name,
    s.shortName,
    s.emails.join(", "),
    s.currency,
    code,
    t,
    t,
  );
  const r = await getDb().get<AnyRow>("SELECT * FROM ordering_rfqs WHERE org_key = ? AND round_id = ? AND supplier_id = ?", orgKey, roundId, s.id);
  return toRfq(r!);
}

export async function codeTaken(orgKey: string, code: string): Promise<boolean> {
  return Boolean(await getDb().get("SELECT 1 FROM ordering_rfqs WHERE org_key = ? AND code = ?", orgKey, code));
}

export async function listRfqs(orgKey: string, roundId: string): Promise<Rfq[]> {
  const rows = await getDb().all<AnyRow>("SELECT * FROM ordering_rfqs WHERE org_key = ? AND round_id = ? ORDER BY name, vendor_no", orgKey, roundId);
  return rows.map(toRfq);
}

export async function getRfq(orgKey: string, id: string): Promise<Rfq | undefined> {
  const r = await getDb().get<AnyRow>("SELECT * FROM ordering_rfqs WHERE org_key = ? AND id = ?", orgKey, id);
  return r ? toRfq(r) : undefined;
}

export async function rfqByCode(orgKey: string, code: string): Promise<Rfq | undefined> {
  const r = await getDb().get<AnyRow>("SELECT * FROM ordering_rfqs WHERE org_key = ? AND code = ?", orgKey, code);
  return r ? toRfq(r) : undefined;
}

/** A supplier's new details reach its price requests that haven't gone out yet. */
export async function syncUnsentRfqs(orgKey: string, s: Supplier) {
  await getDb().run(
    "UPDATE ordering_rfqs SET name = ?, short_name = ?, emails = ?, currency = ?, updated_at = ? WHERE org_key = ? AND supplier_id = ? AND sent_at IS NULL",
    s.name,
    s.shortName,
    s.emails.join(", "),
    s.currency,
    now(),
    orgKey,
    s.id,
  );
}

export async function markSent(orgKey: string, id: string, via: "email" | "download") {
  const t = now();
  await getDb().run(
    "UPDATE ordering_rfqs SET status = CASE WHEN status = 'replied' THEN status ELSE 'sent' END, sent_at = ?, sent_via = ?, updated_at = ? WHERE org_key = ? AND id = ?",
    t,
    via,
    t,
    orgKey,
    id,
  );
}

export async function removeRfq(orgKey: string, id: string) {
  await getDb().tx(async (db) => {
    await db.run("DELETE FROM ordering_quotes WHERE org_key = ? AND rfq_id = ?", orgKey, id);
    await db.run("DELETE FROM ordering_rfqs WHERE org_key = ? AND id = ?", orgKey, id);
  });
}

const toQuote = (r: AnyRow): Quote & { rfqId: string } => ({
  rfqId: String(r.rfq_id),
  lineNo: Number(r.line_no),
  unitPrice: Number(r.unit_price),
  currency: String(r.currency ?? ""),
  qty: r.qty === null ? null : Number(r.qty),
  moq: r.moq === null ? null : Number(r.moq),
  validUntil: r.valid_until === null ? null : String(r.valid_until),
  remarks: String(r.remarks ?? ""),
  source: String(r.source) as Quote["source"],
  file: r.file === null ? null : String(r.file),
});

export async function quotesForRound(orgKey: string, roundId: string): Promise<(Quote & { rfqId: string })[]> {
  const rows = await getDb().all<AnyRow>(
    "SELECT q.* FROM ordering_quotes q JOIN ordering_rfqs r ON r.id = q.rfq_id WHERE q.org_key = ? AND r.round_id = ? ORDER BY q.rfq_id, q.line_no",
    orgKey,
    roundId,
  );
  return rows.map(toQuote);
}

async function insertQuote(db: Pick<Db, "run">, orgKey: string, rfqId: string, q: Quote, t: string) {
  await db.run(
    `INSERT INTO ordering_quotes (org_key, rfq_id, line_no, unit_price, currency, qty, moq, valid_until, remarks, source, file, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (rfq_id, line_no) DO UPDATE SET unit_price = EXCLUDED.unit_price, currency = EXCLUDED.currency, qty = EXCLUDED.qty, moq = EXCLUDED.moq, valid_until = EXCLUDED.valid_until,
       remarks = EXCLUDED.remarks, source = EXCLUDED.source, file = EXCLUDED.file, updated_at = EXCLUDED.updated_at`,
    orgKey,
    rfqId,
    q.lineNo,
    q.unitPrice,
    q.currency,
    q.qty,
    q.moq,
    q.validUntil,
    q.remarks,
    q.source,
    q.file,
    t,
  );
}

/** A returned sheet: its quotes replace every earlier quote from this supplier in the round. */
export async function replaceQuotes(orgKey: string, rfqId: string, quotes: Quote[], file: string) {
  const t = now();
  await getDb().tx(async (db) => {
    await db.run("DELETE FROM ordering_quotes WHERE org_key = ? AND rfq_id = ?", orgKey, rfqId);
    for (const q of quotes) await insertQuote(db, orgKey, rfqId, q, t);
    await db.run(
      "UPDATE ordering_rfqs SET status = ?, replied_at = ?, reply_file = ?, reply_source = 'sheet', updated_at = ? WHERE org_key = ? AND id = ?",
      quotes.length ? "replied" : "sent",
      t,
      file,
      t,
      orgKey,
      rfqId,
    );
  });
}

/** Prices typed in: set or change these lines' quotes, or clear them (price null). */
export async function setQuotes(orgKey: string, rfqId: string, changes: { lineNo: number; quote: Quote | null }[]) {
  const t = now();
  await getDb().tx(async (db) => {
    for (const c of changes) {
      if (c.quote) await insertQuote(db, orgKey, rfqId, c.quote, t);
      else await db.run("DELETE FROM ordering_quotes WHERE org_key = ? AND rfq_id = ? AND line_no = ?", orgKey, rfqId, c.lineNo);
    }
    const n = await db.get<AnyRow>("SELECT COUNT(*) AS n FROM ordering_quotes WHERE org_key = ? AND rfq_id = ?", orgKey, rfqId);
    const priced = Number(n?.n ?? 0) > 0;
    await db.run(
      `UPDATE ordering_rfqs SET status = CASE WHEN ? THEN 'replied' WHEN sent_at IS NULL THEN 'draft' ELSE 'sent' END,
         replied_at = CASE WHEN ? THEN COALESCE(replied_at, ?) ELSE replied_at END, reply_source = COALESCE(reply_source, 'manual'), updated_at = ? WHERE org_key = ? AND id = ?`,
      priced,
      priced,
      t,
      t,
      orgKey,
      rfqId,
    );
  });
}

// ─── Supplier choices and confirmations (D-113, migration 16) ──────────────

export async function saveOverrides(orgKey: string, roundId: string, overrides: Override[]) {
  await getDb().run("UPDATE ordering_rounds SET overrides_json = ?, updated_at = ? WHERE id = ? AND org_key = ?", JSON.stringify(overrides), now(), roundId, orgKey);
}

export async function markBcExported(orgKey: string, roundId: string) {
  const t = now();
  await getDb().run("UPDATE ordering_rounds SET bc_exported_at = ?, updated_at = ? WHERE id = ? AND org_key = ?", t, t, roundId, orgKey);
}

/** A supplier × location's lines as the team confirmed them: one purchase order. */
export type Confirmation = {
  id: string;
  roundId: string;
  rfqId: string;
  location: string;
  poRef: string;
  hash: string;
  lines: OrderLine[];
  currency: string;
  value: number;
  valueLocal: number;
  confirmedBy: string | null;
  confirmedAt: string;
  sentAt: string | null;
  sentVia: "email" | "download" | null;
};

const toConfirmation = (r: AnyRow): Confirmation => ({
  id: String(r.id),
  roundId: String(r.round_id),
  rfqId: String(r.rfq_id),
  location: String(r.location),
  poRef: String(r.po_ref),
  hash: String(r.hash),
  lines: JSON.parse(String(r.lines_json)) as OrderLine[],
  currency: String(r.currency),
  value: Number(r.value),
  valueLocal: Number(r.value_local),
  confirmedBy: r.confirmed_by === null ? null : String(r.confirmed_by),
  confirmedAt: String(r.confirmed_at),
  sentAt: r.sent_at === null ? null : String(r.sent_at),
  sentVia: r.sent_via === null ? null : (String(r.sent_via) as Confirmation["sentVia"]),
});

export async function listConfirmations(orgKey: string, roundId: string): Promise<Confirmation[]> {
  const rows = await getDb().all<AnyRow>("SELECT * FROM ordering_confirmations WHERE org_key = ? AND round_id = ? ORDER BY po_ref", orgKey, roundId);
  return rows.map(toConfirmation);
}

export async function getConfirmation(orgKey: string, id: string): Promise<Confirmation | undefined> {
  const r = await getDb().get<AnyRow>("SELECT * FROM ordering_confirmations WHERE org_key = ? AND id = ?", orgKey, id);
  return r ? toConfirmation(r) : undefined;
}

/** Confirms (or confirms again) a supplier × location's lines; it keeps its PO ref, and a changed one is no longer "sent". */
export async function saveConfirmation(orgKey: string, c: Omit<Confirmation, "id" | "confirmedAt" | "sentAt" | "sentVia">): Promise<void> {
  await getDb().run(
    `INSERT INTO ordering_confirmations (id, org_key, round_id, rfq_id, location, po_ref, hash, lines_json, currency, value, value_local, confirmed_by, confirmed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (round_id, rfq_id, location) DO UPDATE SET hash = EXCLUDED.hash, lines_json = EXCLUDED.lines_json, currency = EXCLUDED.currency, value = EXCLUDED.value,
       value_local = EXCLUDED.value_local, confirmed_by = EXCLUDED.confirmed_by, confirmed_at = EXCLUDED.confirmed_at,
       sent_at = CASE WHEN ordering_confirmations.hash = EXCLUDED.hash THEN ordering_confirmations.sent_at ELSE NULL END,
       sent_via = CASE WHEN ordering_confirmations.hash = EXCLUDED.hash THEN ordering_confirmations.sent_via ELSE NULL END`,
    randomUUID(),
    orgKey,
    c.roundId,
    c.rfqId,
    c.location,
    c.poRef,
    c.hash,
    JSON.stringify(c.lines),
    c.currency,
    c.value,
    c.valueLocal,
    c.confirmedBy,
    now(),
  );
}

export async function removeConfirmation(orgKey: string, id: string) {
  await getDb().run("DELETE FROM ordering_confirmations WHERE org_key = ? AND id = ?", orgKey, id);
}

export async function markConfirmationSent(orgKey: string, id: string, via: "email" | "download") {
  await getDb().run("UPDATE ordering_confirmations SET sent_at = ?, sent_via = ? WHERE org_key = ? AND id = ?", now(), via, orgKey, id);
}

/** Confirmed lines of the day's other rounds, with when each round's BC workbook was downloaded (D-113 "ordered today"). */
export async function confirmedOn(orgKey: string, roundDate: string, exceptRoundId?: string): Promise<{ roundId: string; location: string; lines: OrderLine[]; bcExportedAt: string | null }[]> {
  const rows = await getDb().all<AnyRow>(
    `SELECT c.round_id, c.location, c.lines_json, r.bc_exported_at FROM ordering_confirmations c JOIN ordering_rounds r ON r.id = c.round_id
     WHERE c.org_key = ? AND r.round_date = ? AND c.round_id <> ?`,
    orgKey,
    roundDate,
    exceptRoundId ?? "",
  );
  return rows.map((r) => ({ roundId: String(r.round_id), location: String(r.location), lines: JSON.parse(String(r.lines_json)) as OrderLine[], bcExportedAt: r.bc_exported_at ? String(r.bc_exported_at) : null }));
}
