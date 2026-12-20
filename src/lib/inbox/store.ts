import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import { getMail, type CounterpartyKind, type MatchReason, type StoredMail } from "@/lib/automation/supplier-ordering/store";
import { isDemoOrg } from "@/lib/demo/demo";
import { cleanRules, NO_RULES, type InboxRules } from "./rules";

// The Inbox's SQL (D-121): threads of one mailbox, read state, the pull log, what didn't come in,
// where each email was sent, and the rules. Messages live in ordering_mail, the mailbox's message
// store since supplier ordering's Phase 4 (D-114). Everything is scoped by org key and the mailbox (connection) it came from: a
// user's Inbox is their own mailbox only (D-115).

type Row = Record<string, string | number | boolean | null>;
const now = () => new Date().toISOString();

/** Every message the Inbox pulled from this mailbox, newest first (dismissed ones only when asked). */
export async function mailboxMail(orgKey: string, connectionId: string, opts: { dismissed?: boolean; limit?: number } = {}): Promise<StoredMail[]> {
  const rows = await getDb().all<{ message_id: string }>(
    `SELECT message_id FROM ordering_mail WHERE org_key = ? AND connection_id = ? ${opts.dismissed ? "" : "AND COALESCE(match_reason, '') <> 'dismissed'"} ORDER BY sent_at DESC LIMIT ?`,
    orgKey,
    connectionId,
    opts.limit ?? 2000,
  );
  const out: StoredMail[] = [];
  for (const r of rows) {
    const m = await getMail(orgKey, String(r.message_id));
    if (m) out.push(m);
  }
  return out;
}

/** One thread's messages (from whichever mailbox they came in), oldest first. */
export async function threadMessages(orgKey: string, threadId: string): Promise<StoredMail[]> {
  const rows = await getDb().all<{ message_id: string }>("SELECT message_id FROM ordering_mail WHERE org_key = ? AND thread_id = ? ORDER BY sent_at", orgKey, threadId);
  const out: StoredMail[] = [];
  for (const r of rows) {
    const m = await getMail(orgKey, String(r.message_id));
    if (m) out.push(m);
  }
  return out;
}

export async function knownMessageIds(orgKey: string, connectionId: string, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await getDb().all<{ message_id: string }>(`SELECT message_id FROM ordering_mail WHERE org_key = ? AND connection_id = ? AND message_id IN (${ids.map(() => "?").join(", ")})`, orgKey, connectionId, ...ids);
  return new Set(rows.map((r) => String(r.message_id)));
}

export async function markThreadRead(orgKey: string, connectionId: string, threadId: string) {
  await getDb().run("UPDATE ordering_mail SET read_at = ? WHERE org_key = ? AND connection_id = ? AND thread_id = ? AND read_at IS NULL", now(), orgKey, connectionId, threadId);
}

/** "Not relevant": the thread leaves the Inbox (kept, so it isn't pulled in again). */
export async function setThreadReason(orgKey: string, connectionId: string, threadId: string, reason: MatchReason) {
  await getDb().run("UPDATE ordering_mail SET match_reason = ? WHERE org_key = ? AND connection_id = ? AND thread_id = ?", reason, orgKey, connectionId, threadId);
}

/** Links a thread to a counterparty (pulled in by hand, or a possibly relevant one kept). */
export async function linkThread(orgKey: string, connectionId: string, threadId: string, who: { kind: CounterpartyKind; name: string; supplierId: string | null } | null, reason: MatchReason) {
  await getDb().run(
    "UPDATE ordering_mail SET supplier_id = COALESCE(?, supplier_id), counterparty_kind = COALESCE(?, counterparty_kind), counterparty_name = COALESCE(?, counterparty_name), match_reason = ? WHERE org_key = ? AND connection_id = ? AND thread_id = ?",
    who?.supplierId ?? null,
    who?.kind ?? null,
    who?.name || null,
    reason,
    orgKey,
    connectionId,
    threadId,
  );
}

/** Ties a message to a round's price request (a supplier's sheet sent to supplier ordering by hand). */
export async function linkToRound(orgKey: string, messageId: string, roundId: string, rfqId: string) {
  await getDb().run("UPDATE ordering_mail SET round_id = ?, rfq_id = ? WHERE org_key = ? AND message_id = ?", roundId, rfqId, orgKey, messageId);
}

/** Unread incoming messages in this mailbox's Inbox (not dismissed). */
export async function unreadCount(orgKey: string, connectionId: string): Promise<number> {
  const r = await getDb().get<Row>(
    "SELECT COUNT(*) AS n FROM ordering_mail WHERE org_key = ? AND connection_id = ? AND outgoing = FALSE AND read_at IS NULL AND match_reason IS NOT NULL AND match_reason <> 'dismissed'",
    orgKey,
    connectionId,
  );
  return Number(r?.n ?? 0);
}

/** Emails and files Sawwi sent on to an automation on its own since `since`. */
export async function autoRoutedSince(orgKey: string, connectionId: string, since: string): Promise<number> {
  const r = await getDb().get<Row>("SELECT COUNT(*) AS n FROM inbox_routes WHERE org_key = ? AND connection_id = ? AND auto = TRUE AND status = 'done' AND created_at >= ?", orgKey, connectionId, since);
  return Number(r?.n ?? 0);
}

// ─── The pull log ──────────────────────────────────────────────────────────

/** auto: the cron; manual: Check mail; retry: Try again; pull_in: Pull this in (neither of the last two moves the window). */
export type SyncTrigger = "auto" | "manual" | "retry" | "pull_in";
export type SyncLog = {
  id: string;
  connectionId: string;
  trigger: SyncTrigger;
  startedAt: string;
  finishedAt: string | null;
  windowFrom: string;
  queries: string[];
  threads: number;
  fetched: number;
  imported: number;
  skipped: number;
  failed: number;
  status: "running" | "done" | "failed";
  error: string | null;
};

const toSync = (r: Row): SyncLog => ({
  id: String(r.id),
  connectionId: String(r.connection_id),
  trigger: String(r.trigger) as SyncTrigger,
  startedAt: String(r.started_at),
  finishedAt: r.finished_at ? String(r.finished_at) : null,
  windowFrom: String(r.window_from),
  queries: JSON.parse(String(r.queries_json)) as string[],
  threads: Number(r.threads),
  fetched: Number(r.fetched),
  imported: Number(r.imported),
  skipped: Number(r.skipped),
  failed: Number(r.failed),
  status: String(r.status) as SyncLog["status"],
  error: r.error ? String(r.error) : null,
});

export async function startSync(orgKey: string, connectionId: string, trigger: SyncTrigger, windowFrom: string, queries: string[]): Promise<string> {
  const id = randomUUID();
  await getDb().run(
    "INSERT INTO mailbox_syncs (id, org_key, connection_id, trigger, started_at, window_from, queries_json, status) VALUES (?, ?, ?, ?, ?, ?, ?, 'running')",
    id,
    orgKey,
    connectionId,
    trigger,
    now(),
    windowFrom,
    JSON.stringify(queries),
  );
  return id;
}

export async function finishSync(orgKey: string, id: string, c: { threads: number; fetched: number; imported: number; skipped: number; failed: number; error?: string | null }) {
  await getDb().run(
    "UPDATE mailbox_syncs SET finished_at = ?, threads = ?, fetched = ?, imported = ?, skipped = ?, failed = ?, status = ?, error = ? WHERE org_key = ? AND id = ?",
    now(),
    c.threads,
    c.fetched,
    c.imported,
    c.skipped,
    c.failed,
    c.error ? "failed" : "done",
    c.error ?? null,
    orgKey,
    id,
  );
}

export async function listSyncs(orgKey: string, connectionId: string, limit = 20): Promise<SyncLog[]> {
  const rows = await getDb().all<Row>("SELECT * FROM mailbox_syncs WHERE org_key = ? AND connection_id = ? ORDER BY started_at DESC LIMIT ?", orgKey, connectionId, limit);
  return rows.map(toSync);
}

/** The last pull that reached the mailbox (not a retry of one item): where the next pull's window starts. */
export async function lastFullSync(orgKey: string, connectionId: string): Promise<SyncLog | undefined> {
  const r = await getDb().get<Row>("SELECT * FROM mailbox_syncs WHERE org_key = ? AND connection_id = ? AND status = 'done' AND trigger IN ('auto', 'manual') ORDER BY started_at DESC LIMIT 1", orgKey, connectionId);
  return r ? toSync(r) : undefined;
}

// ─── What didn't come in ───────────────────────────────────────────────────

export type MissKind = "thread" | "attachment";
export type Miss = { item: string; kind: MissKind; threadId: string; messageId: string | null; label: string; reason: string; attempts: number; firstAt: string; lastAt: string };

const toMiss = (r: Row): Miss => ({
  item: String(r.item),
  kind: String(r.kind) as MissKind,
  threadId: String(r.thread_id),
  messageId: r.message_id ? String(r.message_id) : null,
  label: String(r.label ?? ""),
  reason: String(r.reason),
  attempts: Number(r.attempts),
  firstAt: String(r.first_at),
  lastAt: String(r.last_at),
});

/** Records (or records again) something that didn't come in: a thread that couldn't be read, an attachment that couldn't be. */
export async function recordMiss(orgKey: string, connectionId: string, m: { item: string; kind: MissKind; threadId: string; messageId?: string | null; label?: string; reason: string }) {
  const t = now();
  await getDb().run(
    `INSERT INTO mailbox_misses (org_key, connection_id, item, kind, thread_id, message_id, label, reason, attempts, first_at, last_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
     ON CONFLICT (org_key, connection_id, item) DO UPDATE SET reason = EXCLUDED.reason, label = CASE WHEN EXCLUDED.label <> '' THEN EXCLUDED.label ELSE mailbox_misses.label END,
       attempts = mailbox_misses.attempts + 1, last_at = EXCLUDED.last_at, resolved_at = NULL`,
    orgKey,
    connectionId,
    m.item,
    m.kind,
    m.threadId,
    m.messageId ?? null,
    (m.label ?? "").slice(0, 300),
    m.reason.slice(0, 500),
    t,
    t,
  );
}

export async function resolveMiss(orgKey: string, connectionId: string, item: string) {
  await getDb().run("UPDATE mailbox_misses SET resolved_at = ? WHERE org_key = ? AND connection_id = ? AND item = ? AND resolved_at IS NULL", now(), orgKey, connectionId, item);
}

export async function listMisses(orgKey: string, connectionId: string): Promise<Miss[]> {
  const rows = await getDb().all<Row>("SELECT * FROM mailbox_misses WHERE org_key = ? AND connection_id = ? AND resolved_at IS NULL ORDER BY last_at DESC", orgKey, connectionId);
  return rows.map(toMiss);
}

export async function getMiss(orgKey: string, connectionId: string, item: string): Promise<Miss | undefined> {
  const r = await getDb().get<Row>("SELECT * FROM mailbox_misses WHERE org_key = ? AND connection_id = ? AND item = ? AND resolved_at IS NULL", orgKey, connectionId, item);
  return r ? toMiss(r) : undefined;
}

/** The email a record came from (sent there from an Inbox, by Sawwi or a person), newest first. */
export async function routesToRecord(orgKey: string, destination: string, recordId: string): Promise<(Route & { connectionId: string })[]> {
  const rows = await getDb().all<Row>(
    "SELECT * FROM inbox_routes WHERE org_key = ? AND destination = ? AND status IN ('done', 'linked') AND records_json LIKE ? ORDER BY created_at DESC LIMIT 5",
    orgKey,
    destination,
    `%"id":${JSON.stringify(recordId)}%`,
  );
  return rows.map((r) => ({ ...toRoute(r), connectionId: String(r.connection_id) }));
}

// ─── What the rules look for ───────────────────────────────────────────────

// ─── The rules ─────────────────────────────────────────────────────────────

/** The demo's rules: its courier and marketplace, so their remittance and settlement come in. */
const DEMO_RULES: InboxRules = { ...NO_RULES, couriers: ["aramex.example"], marketplaces: ["amazon.example"] };

export async function getRules(orgKey: string): Promise<InboxRules> {
  const r = await getDb().get<Row>("SELECT rules_json FROM inbox_settings WHERE org_key = ?", orgKey);
  const base = isDemoOrg(orgKey) ? DEMO_RULES : NO_RULES;
  return r ? { ...base, ...(JSON.parse(String(r.rules_json)) as Partial<InboxRules>) } : base;
}

export async function saveRules(orgKey: string, input: unknown): Promise<InboxRules> {
  const rules = cleanRules(input, await getRules(orgKey));
  await getDb().run(
    "INSERT INTO inbox_settings (org_key, rules_json, updated_at) VALUES (?, ?, ?) ON CONFLICT (org_key) DO UPDATE SET rules_json = EXCLUDED.rules_json, updated_at = EXCLUDED.updated_at",
    orgKey,
    JSON.stringify(rules),
    now(),
  );
  return rules;
}

// ─── Where each email went ─────────────────────────────────────────────────

export type RoutedRecord = { id: string; label: string; href: string; facts: string[] };
export type Route = {
  id: string;
  threadId: string;
  messageId: string;
  /** The file it was about; "" for the email itself. */
  attachment: string;
  destination: string;
  /** done: sent there; linked: names one of that automation's records; failed: couldn't be. */
  status: "done" | "linked" | "failed";
  auto: boolean;
  records: RoutedRecord[];
  error: string | null;
  createdBy: string | null;
  createdAt: string;
};

const toRoute = (r: Row): Route => ({
  id: String(r.id),
  threadId: String(r.thread_id),
  messageId: String(r.message_id),
  attachment: String(r.attachment ?? ""),
  destination: String(r.destination),
  status: String(r.status) as Route["status"],
  auto: r.auto === true || r.auto === 1 || r.auto === "t" || r.auto === "true",
  records: JSON.parse(String(r.records_json)) as RoutedRecord[],
  error: r.error ? String(r.error) : null,
  createdBy: r.created_by ? String(r.created_by) : null,
  createdAt: String(r.created_at),
});

/** Records where an email or file went (again: the latest outcome wins). */
export async function saveRoute(orgKey: string, connectionId: string, r: Omit<Route, "id" | "createdAt">): Promise<void> {
  await getDb().run(
    `INSERT INTO inbox_routes (id, org_key, connection_id, thread_id, message_id, attachment, destination, status, auto, records_json, error, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (org_key, message_id, attachment, destination) DO UPDATE SET status = EXCLUDED.status, auto = EXCLUDED.auto, records_json = EXCLUDED.records_json, error = EXCLUDED.error, created_by = EXCLUDED.created_by, created_at = EXCLUDED.created_at`,
    randomUUID(),
    orgKey,
    connectionId,
    r.threadId,
    r.messageId,
    r.attachment,
    r.destination,
    r.status,
    r.auto,
    JSON.stringify(r.records),
    r.error,
    r.createdBy,
    now(),
  );
}

export async function routesInThread(orgKey: string, threadId: string): Promise<Route[]> {
  const rows = await getDb().all<Row>("SELECT * FROM inbox_routes WHERE org_key = ? AND thread_id = ? ORDER BY created_at", orgKey, threadId);
  return rows.map(toRoute);
}

export async function routesInMailbox(orgKey: string, connectionId: string): Promise<Route[]> {
  const rows = await getDb().all<Row>("SELECT * FROM inbox_routes WHERE org_key = ? AND connection_id = ? ORDER BY created_at DESC LIMIT 2000", orgKey, connectionId);
  return rows.map(toRoute);
}

// ─── What the rules look for ───────────────────────────────────────────────

/** Price requests and orders of the last weeks: their codes, PO refs and supplier addresses, so mail naming them comes in. */
export async function recentRefs(orgKey: string, since: string): Promise<{ code: string; rfqId: string; roundId: string; supplierId: string; emails: string; threadId: string | null; poRefs: string[] }[]> {
  const rows = await getDb().all<Row>(
    `SELECT f.id, f.code, f.round_id, f.supplier_id, f.emails, f.thread_id FROM ordering_rfqs f JOIN ordering_rounds r ON r.id = f.round_id
     WHERE f.org_key = ? AND r.round_date >= ? ORDER BY r.round_date DESC, r.seq DESC`,
    orgKey,
    since,
  );
  const confs = await getDb().all<Row>("SELECT rfq_id, po_ref FROM ordering_confirmations WHERE org_key = ?", orgKey);
  return rows.map((r) => ({
    code: String(r.code),
    rfqId: String(r.id),
    roundId: String(r.round_id),
    supplierId: String(r.supplier_id),
    emails: String(r.emails ?? ""),
    threadId: r.thread_id ? String(r.thread_id) : null,
    poRefs: confs.filter((c) => c.rfq_id === r.id).map((c) => String(c.po_ref)),
  }));
}

/** COD batches, settlements and supplier invoices of the last weeks, by the ref an email about them would name. */
export async function recordRefs(orgKey: string, since: string): Promise<{ destination: string; ref: string; recordId: string; label: string }[]> {
  const db = getDb();
  const [cod, settlements, invoices] = await Promise.all([
    db.all<Row>("SELECT id, courier, batch_id FROM cod_remittances WHERE org_key = ? AND created_at >= ?", orgKey, since),
    db.all<Row>("SELECT id, marketplace, settlement_id FROM settlement_journals WHERE org_key = ? AND created_at >= ?", orgKey, since),
    db.all<Row>("SELECT id, draft_json FROM purchase_invoices WHERE org_key = ? AND created_at >= ?", orgKey, since),
  ]);
  return [
    ...cod.map((r) => ({ destination: "cod", ref: String(r.batch_id), recordId: String(r.id), label: `${r.courier} remittance ${r.batch_id}` })),
    ...settlements.map((r) => ({ destination: "settlements", ref: String(r.settlement_id), recordId: String(r.id), label: `${r.marketplace} settlement ${r.settlement_id}` })),
    ...invoices.map((r) => {
      const d = JSON.parse(String(r.draft_json)) as { invoiceNumber?: string; supplierName?: string };
      return { destination: "purchase_invoices", ref: String(d.invoiceNumber ?? ""), recordId: String(r.id), label: `Invoice ${d.invoiceNumber ?? ""} · ${d.supplierName ?? ""}` };
    }),
  ];
}

/** The latest price request sent to this supplier: where a sheet sent to supplier ordering by hand goes. */
export async function latestRfqFor(orgKey: string, supplierId: string): Promise<{ rfqId: string; roundId: string } | undefined> {
  const r = await getDb().get<Row>(
    "SELECT f.id, f.round_id FROM ordering_rfqs f JOIN ordering_rounds r ON r.id = f.round_id WHERE f.org_key = ? AND f.supplier_id = ? ORDER BY r.round_date DESC, r.seq DESC LIMIT 1",
    orgKey,
    supplierId,
  );
  return r ? { rfqId: String(r.id), roundId: String(r.round_id) } : undefined;
}

/** Threads Sawwi sent drafts in from this mailbox, with their round. */
export async function sentThreads(orgKey: string, connectionId: string): Promise<{ threadId: string; roundId: string; rfqId: string | null; supplierId: string }[]> {
  const rows = await getDb().all<Row>("SELECT thread_id, round_id, rfq_id, supplier_id FROM ordering_drafts WHERE org_key = ? AND sent_connection_id = ? AND status = 'sent' AND thread_id IS NOT NULL", orgKey, connectionId);
  return rows.map((r) => ({ threadId: String(r.thread_id), roundId: String(r.round_id), rfqId: r.rfq_id ? String(r.rfq_id) : null, supplierId: String(r.supplier_id) }));
}

export async function draftsInThread(orgKey: string, threadId: string): Promise<string[]> {
  const rows = await getDb().all<Row>("SELECT id FROM ordering_drafts WHERE org_key = ? AND thread_id = ? AND status <> 'discarded' ORDER BY created_at", orgKey, threadId);
  return rows.map((r) => String(r.id));
}

/** Drafts started in the Inbox outside any thread (a new email), still waiting. */
export async function newEmailDrafts(orgKey: string, createdBy: string | null): Promise<string[]> {
  const rows = await getDb().all<Row>("SELECT id FROM ordering_drafts WHERE org_key = ? AND thread_id IS NULL AND kind = 'reply' AND status IN ('draft', 'failed', 'sending') AND created_by IS NOT DISTINCT FROM ? ORDER BY created_at", orgKey, createdBy);
  return rows.map((r) => String(r.id));
}
