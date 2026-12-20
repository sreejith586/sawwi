import { randomUUID } from "node:crypto";
import { getDb, type Db } from "@/lib/db";
import type { ParsedDemand } from "./demand";
import type { NettingResult, NettingSettings } from "./netting";
import type { OrderLine, Override } from "./allocate";
import type { DraftFacts } from "./draft-ai";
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
  /** The mailbox thread its price request went out in (D-114), so replies and orders stay in it. */
  threadId: string | null;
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
  threadId: r.thread_id ? String(r.thread_id) : null,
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

/**
 * Undoes a "Sent it myself" mark (D-117): only a mark made by hand (never an email Sawwi sent), and
 * only while nothing has come back: no reply recorded, no quote of any kind, no reply in the mailbox.
 * The rules are in the statement itself, so they hold whatever the page shows. True when undone.
 */
export async function unmarkSent(orgKey: string, id: string): Promise<boolean> {
  const r = await getDb().run(
    `UPDATE ordering_rfqs SET status = 'draft', sent_at = NULL, sent_via = NULL, updated_at = ?
     WHERE org_key = ? AND id = ? AND sent_via = 'download' AND status = 'sent' AND replied_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM ordering_quotes q WHERE q.org_key = ordering_rfqs.org_key AND q.rfq_id = ordering_rfqs.id)
       AND NOT EXISTS (SELECT 1 FROM ordering_mail m WHERE m.org_key = ordering_rfqs.org_key AND m.rfq_id = ordering_rfqs.id AND m.outgoing = FALSE)`,
    now(),
    orgKey,
    id,
  );
  return r.changes > 0;
}

/** Replies from suppliers recorded for a round (from any mailbox), to tell whether a "sent" mark can still be undone. */
export async function incomingMail(orgKey: string, roundId: string): Promise<{ rfqId: string | null; supplierId: string | null; sentAt: string }[]> {
  const rows = await getDb().all<AnyRow>("SELECT rfq_id, supplier_id, sent_at FROM ordering_mail WHERE org_key = ? AND round_id = ? AND outgoing = FALSE", orgKey, roundId);
  return rows.map((r) => ({ rfqId: r.rfq_id ? String(r.rfq_id) : null, supplierId: r.supplier_id ? String(r.supplier_id) : null, sentAt: String(r.sent_at) }));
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
  /** The order in the ERP (D-116): not sent (null), being created, created, or failed with a reason. */
  erp: { status: "pushing" | "created" | "failed"; connectionId: string | null; poId: string | null; poNumber: string | null; company: string | null; link: string | null; error: string | null; pushedAt: string | null; pushedBy: string | null } | null;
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
  erp: r.erp_status
    ? {
        status: String(r.erp_status) as "pushing" | "created" | "failed",
        connectionId: r.erp_connection_id ? String(r.erp_connection_id) : null,
        poId: r.erp_po_id ? String(r.erp_po_id) : null,
        poNumber: r.erp_po_number ? String(r.erp_po_number) : null,
        company: r.erp_company ? String(r.erp_company) : null,
        link: r.erp_link ? String(r.erp_link) : null,
        error: r.erp_error ? String(r.erp_error) : null,
        pushedAt: r.erp_pushed_at ? String(r.erp_pushed_at) : null,
        pushedBy: r.erp_pushed_by ? String(r.erp_pushed_by) : null,
      }
    : null,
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
export async function saveConfirmation(orgKey: string, c: Omit<Confirmation, "id" | "confirmedAt" | "sentAt" | "sentVia" | "erp">): Promise<void> {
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

/**
 * Undoes an order's "Sent it myself" (D-117): only a mark made by hand, and only while the supplier
 * hasn't replied in the round since it was marked. Nothing else about the order changes.
 */
export async function unmarkConfirmationSent(orgKey: string, id: string): Promise<boolean> {
  const r = await getDb().run(
    `UPDATE ordering_confirmations SET sent_at = NULL, sent_via = NULL
     WHERE org_key = ? AND id = ? AND sent_via = 'download'
       AND NOT EXISTS (
         SELECT 1 FROM ordering_mail m JOIN ordering_rfqs r ON r.id = ordering_confirmations.rfq_id AND r.org_key = ordering_confirmations.org_key
         WHERE m.org_key = ordering_confirmations.org_key AND m.round_id = ordering_confirmations.round_id AND m.supplier_id = r.supplier_id
           AND m.outgoing = FALSE AND m.sent_at >= ordering_confirmations.sent_at)`,
    orgKey,
    id,
  );
  return r.changes > 0;
}

/**
 * Confirmed lines of the day's other rounds, with when they reached the ERP: the round's BC workbook
 * download (D-113), or the order's own creation in the ERP (D-116), for "ordered today".
 */
export async function confirmedOn(orgKey: string, roundDate: string, exceptRoundId?: string): Promise<{ roundId: string; location: string; lines: OrderLine[]; bcExportedAt: string | null; pushedAt: string | null }[]> {
  const rows = await getDb().all<AnyRow>(
    `SELECT c.round_id, c.location, c.lines_json, c.erp_pushed_at, c.erp_status, r.bc_exported_at FROM ordering_confirmations c JOIN ordering_rounds r ON r.id = c.round_id
     WHERE c.org_key = ? AND r.round_date = ? AND c.round_id <> ?`,
    orgKey,
    roundDate,
    exceptRoundId ?? "",
  );
  return rows.map((r) => ({
    roundId: String(r.round_id),
    location: String(r.location),
    lines: JSON.parse(String(r.lines_json)) as OrderLine[],
    bcExportedAt: r.bc_exported_at ? String(r.bc_exported_at) : null,
    pushedAt: r.erp_status === "created" && r.erp_pushed_at ? String(r.erp_pushed_at) : null,
  }));
}

/** Claims a confirmation for creating in the ERP: only one push at a time, and never again once created. */
export async function claimErpPush(orgKey: string, id: string, connectionId: string, by: string | null): Promise<boolean> {
  const r = await getDb().run(
    "UPDATE ordering_confirmations SET erp_status = 'pushing', erp_connection_id = ?, erp_pushed_by = ?, erp_error = NULL WHERE org_key = ? AND id = ? AND (erp_status IS NULL OR erp_status = 'failed')",
    connectionId,
    by,
    orgKey,
    id,
  );
  return r.changes > 0;
}

export async function finishErpPush(orgKey: string, id: string, result: { status: "created"; poId: string; poNumber: string; company: string; link: string | null } | { status: "failed"; error: string }) {
  if (result.status === "created")
    await getDb().run(
      "UPDATE ordering_confirmations SET erp_status = 'created', erp_po_id = ?, erp_po_number = ?, erp_company = ?, erp_link = ?, erp_error = NULL, erp_pushed_at = ? WHERE org_key = ? AND id = ?",
      result.poId,
      result.poNumber,
      result.company,
      result.link,
      now(),
      orgKey,
      id,
    );
  else await getDb().run("UPDATE ordering_confirmations SET erp_status = 'failed', erp_error = ? WHERE org_key = ? AND id = ?", result.error.slice(0, 1000), orgKey, id);
}

// ─── Supplier mail and drafts (D-114, migration 17) ─────────────────────────

export async function setRfqThread(orgKey: string, rfqId: string, threadId: string) {
  await getDb().run("UPDATE ordering_rfqs SET thread_id = ? WHERE org_key = ? AND id = ?", threadId, orgKey, rfqId);
}

/** What reading a message's attachments did (a returned sheet each). */
export type SheetResult = { file: string; priced?: number; lines?: number; unmatched?: number; error?: string };
/** The AI's reading of prices written in an email body, kept with the message so it's read once (D-114). */
export type AiMailReading = { status: "read" | "not_prices" | "refused" | "failed"; quotes: Quote[]; notes: string; model: string; appliedAt?: string; appliedBy?: string | null };

export type StoredMail = {
  messageId: string;
  connectionId: string;
  threadId: string;
  rfcId: string;
  from: string;
  fromName: string;
  to: string[];
  subject: string;
  sentAt: string;
  snippet: string;
  body: string;
  attachments: { id: string; name: string; mime: string; size: number }[];
  outgoing: boolean;
  supplierId: string | null;
  roundId: string | null;
  rfqId: string | null;
  results: SheetResult[] | null;
  ai: AiMailReading | null;
  aiAt: string | null;
  /** Why it came in (D-121): a known counterparty's address or domain, a thread Sawwi sent in, one of our refs, an Inbox rule, a possibly relevant email, or pulled in by hand. */
  matchReason: MatchReason | null;
  /** Who it's with (D-121): a supplier, courier, marketplace or payment provider, or a contact from the Inbox rules. */
  counterpartyKind: CounterpartyKind | null;
  counterpartyName: string | null;
  /** When the mailbox's owner opened its thread in the Inbox. */
  readAt: string | null;
};

export type MatchReason = "counterparty" | "thread" | "ref" | "rule" | "candidate" | "manual" | "dismissed";
export type CounterpartyKind = "supplier" | "courier" | "marketplace" | "contact";

const toMail = (r: AnyRow): StoredMail => ({
  messageId: String(r.message_id),
  connectionId: String(r.connection_id),
  threadId: String(r.thread_id),
  rfcId: String(r.rfc_id ?? ""),
  from: String(r.from_addr),
  fromName: String(r.from_name ?? ""),
  to: emailsOf(r.to_addrs),
  subject: String(r.subject),
  sentAt: String(r.sent_at),
  snippet: String(r.snippet ?? ""),
  body: String(r.body ?? ""),
  attachments: JSON.parse(String(r.attachments_json)) as StoredMail["attachments"],
  outgoing: r.outgoing === true || r.outgoing === 1 || r.outgoing === "t" || r.outgoing === "true",
  supplierId: r.supplier_id ? String(r.supplier_id) : null,
  roundId: r.round_id ? String(r.round_id) : null,
  rfqId: r.rfq_id ? String(r.rfq_id) : null,
  results: r.result_json ? (JSON.parse(String(r.result_json)) as SheetResult[]) : null,
  ai: r.ai_json ? (JSON.parse(String(r.ai_json)) as AiMailReading) : null,
  aiAt: r.ai_at ? String(r.ai_at) : null,
  matchReason: r.match_reason ? (String(r.match_reason) as MatchReason) : null,
  readAt: r.read_at ? String(r.read_at) : null,
  counterpartyKind: r.counterparty_kind ? (String(r.counterparty_kind) as CounterpartyKind) : null,
  counterpartyName: r.counterparty_name ? String(r.counterparty_name) : null,
});

/** Saves a message the first time it's seen; true when it's new. Links (supplier, round) are refreshed either way. */
export async function saveMail(orgKey: string, m: Omit<StoredMail, "results" | "ai" | "aiAt" | "matchReason" | "readAt" | "counterpartyKind" | "counterpartyName"> & { matchReason?: MatchReason | null; counterpartyKind?: CounterpartyKind | null; counterpartyName?: string | null }): Promise<boolean> {
  const r = await getDb().run(
    `INSERT INTO ordering_mail (org_key, message_id, connection_id, thread_id, rfc_id, from_addr, from_name, to_addrs, subject, sent_at, snippet, body, attachments_json, outgoing, supplier_id, round_id, rfq_id, created_at, match_reason, read_at, counterparty_kind, counterparty_name)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (org_key, message_id) DO NOTHING`,
    orgKey,
    m.messageId,
    m.connectionId,
    m.threadId,
    m.rfcId,
    m.from,
    m.fromName,
    m.to.join(", "),
    m.subject.slice(0, 500),
    m.sentAt,
    m.snippet.slice(0, 300),
    m.body,
    JSON.stringify(m.attachments),
    m.outgoing,
    m.supplierId,
    m.roundId,
    m.rfqId,
    now(),
    m.matchReason ?? null,
    // Sawwi's own sent messages start read.
    m.outgoing ? now() : null,
    m.counterpartyKind ?? null,
    m.counterpartyName ?? null,
  );
  if (r.changes === 0)
    await getDb().run(
      "UPDATE ordering_mail SET supplier_id = COALESCE(?, supplier_id), round_id = COALESCE(?, round_id), rfq_id = COALESCE(?, rfq_id) WHERE org_key = ? AND message_id = ?",
      m.supplierId,
      m.roundId,
      m.rfqId,
      orgKey,
      m.messageId,
    );
  return r.changes > 0;
}

export async function getMail(orgKey: string, messageId: string): Promise<StoredMail | undefined> {
  const r = await getDb().get<AnyRow>("SELECT * FROM ordering_mail WHERE org_key = ? AND message_id = ?", orgKey, messageId);
  return r ? toMail(r) : undefined;
}

/** The mail with these suppliers, newest first; from one mailbox when a connection is given (D-115). */
export async function mailFor(orgKey: string, supplierIds: string[], limit = 300, connectionId?: string): Promise<StoredMail[]> {
  if (supplierIds.length === 0) return [];
  const rows = await getDb().all<AnyRow>(
    `SELECT * FROM ordering_mail WHERE org_key = ? AND supplier_id IN (${supplierIds.map(() => "?").join(", ")})${connectionId ? " AND connection_id = ?" : ""} ORDER BY sent_at DESC LIMIT ?`,
    orgKey,
    ...supplierIds,
    ...(connectionId ? [connectionId] : []),
    limit,
  );
  return rows.map(toMail);
}

/** Whether this mailbox has the thread: a thread id means nothing in another user's mailbox (D-115). */
export async function threadInMailbox(orgKey: string, connectionId: string, threadId: string): Promise<boolean> {
  const seen = await getDb().get<AnyRow>("SELECT 1 AS x FROM ordering_mail WHERE org_key = ? AND connection_id = ? AND thread_id = ? LIMIT 1", orgKey, connectionId, threadId);
  if (seen) return true;
  return Boolean(await getDb().get<AnyRow>("SELECT 1 AS x FROM ordering_drafts WHERE org_key = ? AND sent_connection_id = ? AND thread_id = ? AND status = 'sent' LIMIT 1", orgKey, connectionId, threadId));
}

export async function setMailResults(orgKey: string, messageId: string, results: SheetResult[]) {
  await getDb().run("UPDATE ordering_mail SET result_json = ? WHERE org_key = ? AND message_id = ?", JSON.stringify(results), orgKey, messageId);
}

export async function setMailAi(orgKey: string, messageId: string, ai: AiMailReading) {
  await getDb().run("UPDATE ordering_mail SET ai_json = ?, ai_at = COALESCE(ai_at, ?) WHERE org_key = ? AND message_id = ?", JSON.stringify(ai), now(), orgKey, messageId);
}

/** AI readings of email bodies in the last 24 hours, for the daily cap. */
export async function aiMailReadsSince(orgKey: string, since: string): Promise<number> {
  const r = await getDb().get<AnyRow>("SELECT COUNT(*) AS n FROM ordering_mail WHERE org_key = ? AND ai_at >= ? AND ai_json NOT LIKE '%\"model\":\"demo\"%'", orgKey, since);
  return Number(r?.n ?? 0);
}

export type DraftKind = "rfq" | "follow_up" | "order" | "reply";
export type DraftStatus = "draft" | "sending" | "sent" | "discarded" | "failed";
/** The file a draft carries, made fresh when it's sent so it matches the round then. */
export type DraftAttachment = { kind: "rfq"; rfqId: string; name: string } | { kind: "po"; confirmationId: string; hash: string; name: string };

export type Draft = {
  id: string;
  roundId: string;
  supplierId: string;
  rfqId: string | null;
  confirmationId: string | null;
  kind: DraftKind;
  to: string[];
  subject: string;
  body: string;
  attachment: DraftAttachment | null;
  threadId: string | null;
  inReplyTo: string | null;
  status: DraftStatus;
  error: string | null;
  createdBy: string | null;
  createdAt: string;
  approvedBy: string | null;
  sentAt: string | null;
  sentMessageId: string | null;
  /** The mailbox it went out from, and its address (D-115). */
  sentConnectionId: string | null;
  sentFrom: string | null;
  /** Who wrote the text (D-120): the AI, the demo's sample writer, or the template. */
  author: DraftAuthor;
  /** The template's text, for "Use the template instead". */
  templateBody: string | null;
  /** What the draft was written from, for a rewrite. */
  facts: DraftFacts | null;
  /** Why it's the template when AI drafting was tried (off, over the limit, or its text didn't match the round). */
  aiNote: string | null;
  updatedAt: string;
};

export type DraftAuthor = "ai" | "demo" | "template";

const toDraft = (r: AnyRow): Draft => ({
  id: String(r.id),
  roundId: String(r.round_id),
  supplierId: String(r.supplier_id),
  rfqId: r.rfq_id ? String(r.rfq_id) : null,
  confirmationId: r.confirmation_id ? String(r.confirmation_id) : null,
  kind: String(r.kind) as DraftKind,
  to: emailsOf(r.to_addrs),
  subject: String(r.subject),
  body: String(r.body),
  attachment: r.attachment_json ? (JSON.parse(String(r.attachment_json)) as DraftAttachment) : null,
  threadId: r.thread_id ? String(r.thread_id) : null,
  inReplyTo: r.in_reply_to ? String(r.in_reply_to) : null,
  status: String(r.status) as DraftStatus,
  error: r.error ? String(r.error) : null,
  createdBy: r.created_by ? String(r.created_by) : null,
  createdAt: String(r.created_at),
  approvedBy: r.approved_by ? String(r.approved_by) : null,
  sentAt: r.sent_at ? String(r.sent_at) : null,
  sentMessageId: r.sent_message_id ? String(r.sent_message_id) : null,
  sentConnectionId: r.sent_connection_id ? String(r.sent_connection_id) : null,
  sentFrom: r.sent_from ? String(r.sent_from) : null,
  author: (["ai", "demo"].includes(String(r.author)) ? String(r.author) : "template") as DraftAuthor,
  templateBody: r.template_body ? String(r.template_body) : null,
  facts: r.facts_json ? (JSON.parse(String(r.facts_json)) as DraftFacts) : null,
  aiNote: r.ai_note ? String(r.ai_note) : null,
  updatedAt: String(r.updated_at),
});

export async function insertDraft(
  orgKey: string,
  d: Pick<Draft, "roundId" | "supplierId" | "rfqId" | "confirmationId" | "kind" | "to" | "subject" | "body" | "attachment" | "threadId" | "inReplyTo" | "createdBy"> & Partial<Pick<Draft, "author" | "templateBody" | "facts" | "aiNote">>,
): Promise<Draft> {
  const id = randomUUID();
  const t = now();
  await getDb().run(
    `INSERT INTO ordering_drafts (id, org_key, round_id, supplier_id, rfq_id, confirmation_id, kind, to_addrs, subject, body, attachment_json, thread_id, in_reply_to, status, created_by, created_at, updated_at, author, template_body, facts_json, ai_note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?)`,
    id,
    orgKey,
    d.roundId,
    d.supplierId,
    d.rfqId,
    d.confirmationId,
    d.kind,
    d.to.join(", "),
    d.subject,
    d.body,
    d.attachment ? JSON.stringify(d.attachment) : null,
    d.threadId,
    d.inReplyTo,
    d.createdBy,
    t,
    t,
    d.author ?? "template",
    d.templateBody ?? null,
    d.facts ? JSON.stringify(d.facts) : null,
    d.aiNote ?? null,
  );
  return (await getDraft(orgKey, id))!;
}

/** New text for a draft still waiting: the template again, or an AI rewrite (D-120). */
export async function setDraftBody(orgKey: string, id: string, body: string, author: DraftAuthor, aiNote: string | null) {
  await getDb().run("UPDATE ordering_drafts SET body = ?, author = ?, ai_note = ?, updated_at = ? WHERE org_key = ? AND id = ? AND status IN ('draft', 'failed')", body, author, aiNote, now(), orgKey, id);
}

/** AI drafts written for this workspace in the last 24 hours, for the daily cap (D-120). */
export async function aiDraftsSince(orgKey: string, since: string): Promise<number> {
  const r = await getDb().get<AnyRow>("SELECT COUNT(*) AS n FROM llm_usage WHERE org_key = ? AND purpose = 'supplier_email_draft' AND created_at >= ?", orgKey, since);
  return Number(r?.n ?? 0);
}

export async function getDraft(orgKey: string, id: string): Promise<Draft | undefined> {
  const r = await getDb().get<AnyRow>("SELECT * FROM ordering_drafts WHERE org_key = ? AND id = ?", orgKey, id);
  return r ? toDraft(r) : undefined;
}

export async function listDrafts(orgKey: string, roundId: string): Promise<Draft[]> {
  const rows = await getDb().all<AnyRow>("SELECT * FROM ordering_drafts WHERE org_key = ? AND round_id = ? ORDER BY created_at, id", orgKey, roundId);
  return rows.map(toDraft);
}

export async function editDraft(orgKey: string, id: string, e: { to: string[]; subject: string; body: string }) {
  await getDb().run("UPDATE ordering_drafts SET to_addrs = ?, subject = ?, body = ?, updated_at = ? WHERE org_key = ? AND id = ? AND status = 'draft'", e.to.join(", "), e.subject, e.body, now(), orgKey, id);
}

/** Claims a draft for sending: only one approval can send it. */
export async function claimDraft(orgKey: string, id: string, by: string | null): Promise<boolean> {
  const r = await getDb().run("UPDATE ordering_drafts SET status = 'sending', approved_by = ?, updated_at = ? WHERE org_key = ? AND id = ? AND status IN ('draft', 'failed')", by, now(), orgKey, id);
  return r.changes > 0;
}

export async function finishDraft(orgKey: string, id: string, result: { status: "sent"; messageId: string; threadId: string; connectionId: string; from: string } | { status: "failed"; error: string } | { status: "discarded" }) {
  const t = now();
  if (result.status === "sent")
    await getDb().run(
      "UPDATE ordering_drafts SET status = 'sent', sent_at = ?, sent_message_id = ?, thread_id = ?, sent_connection_id = ?, sent_from = ?, error = NULL, updated_at = ? WHERE org_key = ? AND id = ?",
      t,
      result.messageId,
      result.threadId,
      result.connectionId,
      result.from,
      t,
      orgKey,
      id,
    );
  else if (result.status === "failed") await getDb().run("UPDATE ordering_drafts SET status = 'failed', error = ?, updated_at = ? WHERE org_key = ? AND id = ?", result.error, t, orgKey, id);
  else await getDb().run("UPDATE ordering_drafts SET status = 'discarded', updated_at = ? WHERE org_key = ? AND id = ? AND status IN ('draft', 'failed')", t, orgKey, id);
}
