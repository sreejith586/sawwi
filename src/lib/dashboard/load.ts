import { getSettings as orderingSettings } from "@/lib/automation/supplier-ordering/service";
import type { RemittanceDraft } from "@/lib/automation/cod/remittance";
import type { Draft } from "@/lib/automation/purchase-invoices/draft";
import type { CaptureSource, CaptureStatus } from "@/lib/automation/purchase-invoices/store";
import type { SettlementDraft } from "@/lib/automation/settlements/journal";
import type { RfqSnapshot } from "@/lib/automation/supplier-ordering/rfq";
import { getDb } from "@/lib/db";
import { mailSource } from "@/lib/inbox/mailbox";
import type { ReconResult } from "@/lib/recon/match";
import { severityOf } from "@/lib/recon/severity";
import { getCustomTemplate } from "@/lib/runs/store";
import { getTemplate } from "@/lib/templates/catalog";
import { GENERIC_TEMPLATE_ID, isCustomId } from "@/lib/templates/custom";
import type { Template } from "@/lib/templates/types";
import { bounds, type DateRange } from "./range";
import { codRec, invoiceRec, runRec, settlementRec, type InboxRecs, type Records, type RoundRec } from "./records";

// Reads the workspace's stores for a period into plain records (D-124). Every query is scoped by the
// workspace key and the period; the Inbox part is the signed-in user's own mailbox only (D-115, D-121).
// Each area is capped so a very busy workspace still loads quickly.

type Row = Record<string, string | number | boolean | null>;
const CAP = 5000;
const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const parse = <T>(v: unknown): T => JSON.parse(String(v)) as T;
const isTrue = (v: unknown) => v === true || v === 1 || v === "t" || v === "true";

export type Area = "runs" | "invoices" | "cod" | "settlements" | "ordering" | "inbox";
export const ALL_AREAS: Area[] = ["runs", "invoices", "cod", "settlements", "ordering", "inbox"];

export async function loadRecords(orgKey: string, userId: string | null, range: DateRange, opts: { areas?: Area[]; exceptionRows?: boolean } = {}): Promise<Records> {
  const want = new Set(opts.areas ?? ALL_AREAS);
  const b = bounds(range);
  const [runs, invoices, cod, settlements, ordering, inbox] = await Promise.all([
    want.has("runs") ? loadRuns(orgKey, b, Boolean(opts.exceptionRows)) : [],
    want.has("invoices") ? loadInvoices(orgKey, b) : [],
    want.has("cod") ? loadCod(orgKey, b) : [],
    want.has("settlements") ? loadSettlements(orgKey, b) : [],
    want.has("ordering") ? loadOrdering(orgKey, range) : { rounds: [], currency: "" },
    want.has("inbox") ? loadInbox(orgKey, userId, b) : emptyInbox(),
  ]);
  return { runs, invoices, cod, settlements, rounds: ordering.rounds, orderingCurrency: ordering.currency, inbox };
}

const emptyInbox = (): InboxRecs => ({ connected: false, address: "", mail: [], routes: [], misses: [] });

async function loadRuns(orgKey: string, b: { start: string; end: string }, withRows: boolean) {
  const rows = await getDb().all<Row>(
    `SELECT r.id, r.template_id, r.status, r.created_at, rr.created_at AS ran_at, rr.result_json
     FROM runs r LEFT JOIN run_results rr ON rr.run_id = r.id
     WHERE r.org_key = ? AND r.created_at >= ? AND r.created_at < ? ORDER BY r.created_at DESC LIMIT ${CAP}`,
    orgKey, b.start, b.end,
  );
  const templates = new Map<string, Template | undefined>();
  for (const id of new Set(rows.map((r) => s(r.template_id)))) templates.set(id, isCustomId(id) ? await getCustomTemplate(orgKey, id) : getTemplate(id));
  return rows.map((r) => {
    const id = s(r.template_id);
    const t = templates.get(id);
    const result = r.result_json ? parse<ReconResult>(r.result_json) : null;
    return runRec(
      {
        id: s(r.id),
        templateId: id,
        template: t?.title ?? (id === GENERIC_TEMPLATE_ID ? "Two-file reconciliation" : id),
        status: s(r.status),
        createdAt: s(r.created_at),
        ranAt: r.ran_at ? s(r.ran_at) : null,
        result,
        severityOf: (checkId) => severityOf(t?.checks.find((c) => c.id === checkId)?.rule),
      },
      withRows,
    );
  });
}

async function loadInvoices(orgKey: string, b: { start: string; end: string }) {
  const rows = await getDb().all<Row>(
    `SELECT id, created_at, file_name, status, draft_json, source_json, erp_json, failure_json, approved_at FROM purchase_invoices
     WHERE org_key = ? AND created_at >= ? AND created_at < ? ORDER BY created_at DESC LIMIT ${CAP}`,
    orgKey, b.start, b.end,
  );
  return rows.map((r) =>
    invoiceRec({
      id: s(r.id),
      createdAt: s(r.created_at),
      fileName: s(r.file_name),
      status: s(r.status) as CaptureStatus,
      draft: parse<Draft>(r.draft_json),
      source: parse<CaptureSource>(r.source_json),
      erp: r.erp_json ? parse<{ number: string; pushedAt: string }>(r.erp_json) : null,
      failure: r.failure_json ? parse<{ message: string }>(r.failure_json) : null,
      approvedAt: r.approved_at ? s(r.approved_at) : null,
    }),
  );
}

async function loadCod(orgKey: string, b: { start: string; end: string }) {
  const rows = await getDb().all<Row>(
    `SELECT id, created_at, status, draft_json FROM cod_remittances WHERE org_key = ? AND created_at >= ? AND created_at < ? ORDER BY created_at DESC LIMIT ${CAP}`,
    orgKey, b.start, b.end,
  );
  return rows.map((r) => codRec({ id: s(r.id), createdAt: s(r.created_at), status: s(r.status), draft: parse<RemittanceDraft>(r.draft_json) }));
}

async function loadSettlements(orgKey: string, b: { start: string; end: string }) {
  const rows = await getDb().all<Row>(
    `SELECT id, created_at, status, draft_json FROM settlement_journals WHERE org_key = ? AND created_at >= ? AND created_at < ? ORDER BY created_at DESC LIMIT ${CAP}`,
    orgKey, b.start, b.end,
  );
  return rows.map((r) => settlementRec({ id: s(r.id), createdAt: s(r.created_at), status: s(r.status), draft: parse<SettlementDraft>(r.draft_json) }));
}

async function loadOrdering(orgKey: string, range: DateRange): Promise<{ rounds: RoundRec[]; currency: string }> {
  const db = getDb();
  // Rounds are dated by their round date (the day the orders are for), not when the file came in.
  const rounds = await db.all<Row>(
    `SELECT id, round_date, seq, created_at, rfq_json FROM ordering_rounds WHERE org_key = ? AND round_date >= ? AND round_date <= ? ORDER BY round_date DESC, seq DESC LIMIT 1000`,
    orgKey, range.from ?? "0000", range.to,
  );
  const currency = (await orderingSettings(orgKey).catch(() => null))?.currency ?? "";
  if (!rounds.length) return { rounds: [], currency };
  const ids = rounds.map((r) => s(r.id));
  const marks = ids.map(() => "?").join(", ");
  const [rfqs, quotes, orders] = await Promise.all([
    db.all<Row>(`SELECT id, round_id, name, vendor_no, status, sent_at, replied_at, currency FROM ordering_rfqs WHERE org_key = ? AND round_id IN (${marks})`, orgKey, ...ids),
    db.all<Row>(`SELECT q.rfq_id, q.line_no, q.unit_price, q.currency FROM ordering_quotes q JOIN ordering_rfqs r ON r.id = q.rfq_id WHERE q.org_key = ? AND r.round_id IN (${marks})`, orgKey, ...ids),
    db.all<Row>(
      `SELECT c.id, c.round_id, c.po_ref, c.location, c.currency, c.value, c.value_local, c.lines_json, c.confirmed_at, c.sent_at, c.erp_status, c.erp_po_number, r.name
       FROM ordering_confirmations c JOIN ordering_rfqs r ON r.id = c.rfq_id WHERE c.org_key = ? AND c.round_id IN (${marks})`,
      orgKey, ...ids,
    ),
  ]);
  return {
    currency,
    rounds: rounds.map((r) => {
      const id = s(r.id);
      return {
        id,
        roundDate: s(r.round_date),
        seq: Number(r.seq),
        createdAt: s(r.created_at),
        lines: r.rfq_json ? parse<RfqSnapshot>(r.rfq_json).lines : [],
        rfqs: rfqs
          .filter((q) => s(q.round_id) === id)
          .map((q) => ({
            id: s(q.id),
            supplier: s(q.name),
            vendorNo: s(q.vendor_no),
            status: s(q.status),
            sentAt: q.sent_at ? s(q.sent_at) : null,
            repliedAt: q.replied_at ? s(q.replied_at) : null,
            currency: s(q.currency),
            quotes: quotes.filter((x) => s(x.rfq_id) === s(q.id)).map((x) => ({ lineNo: Number(x.line_no), unitPrice: Number(x.unit_price), currency: s(x.currency) || s(q.currency) })),
          })),
        orders: orders
          .filter((o) => s(o.round_id) === id)
          .map((o) => ({
            id: s(o.id),
            poRef: s(o.po_ref),
            supplier: s(o.name),
            location: s(o.location),
            currency: s(o.currency),
            value: Number(o.value),
            valueLocal: Number(o.value_local),
            lines: (parse<unknown[]>(o.lines_json) ?? []).length,
            confirmedAt: s(o.confirmed_at),
            sentAt: o.sent_at ? s(o.sent_at) : null,
            erpStatus: o.erp_status ? (s(o.erp_status) as "pushing" | "created" | "failed") : null,
            erpPoNumber: o.erp_po_number ? s(o.erp_po_number) : null,
          })),
      };
    }),
  };
}

async function loadInbox(orgKey: string, userId: string | null, b: { start: string; end: string }): Promise<InboxRecs> {
  const source = await mailSource(orgKey, userId).catch(() => null);
  if (!source) return emptyInbox();
  const db = getDb();
  const [mail, routes, misses] = await Promise.all([
    db.all<Row>(
      `SELECT message_id, thread_id, sent_at, from_addr, from_name, subject, counterparty_kind, counterparty_name, attachments_json, match_reason FROM ordering_mail
       WHERE org_key = ? AND connection_id = ? AND outgoing = FALSE AND sent_at >= ? AND sent_at < ? AND (match_reason IS NULL OR match_reason <> 'dismissed') ORDER BY sent_at DESC LIMIT ${CAP}`,
      orgKey, source.connectionId, b.start, b.end,
    ),
    db.all<Row>(
      `SELECT id, message_id, thread_id, destination, status, auto, created_at, error, records_json FROM inbox_routes
       WHERE org_key = ? AND connection_id = ? AND created_at >= ? AND created_at < ? ORDER BY created_at DESC LIMIT ${CAP}`,
      orgKey, source.connectionId, b.start, b.end,
    ),
    db.all<Row>(
      `SELECT item, kind, thread_id, label, reason, attempts, last_at FROM mailbox_misses
       WHERE org_key = ? AND connection_id = ? AND resolved_at IS NULL AND last_at >= ? AND last_at < ? ORDER BY last_at DESC LIMIT 500`,
      orgKey, source.connectionId, b.start, b.end,
    ),
  ]);
  return {
    connected: true,
    address: source.address,
    mail: mail.map((m) => ({
      messageId: s(m.message_id),
      threadId: s(m.thread_id),
      sentAt: s(m.sent_at),
      from: s(m.from_addr),
      fromName: s(m.from_name),
      subject: s(m.subject),
      kind: s(m.counterparty_kind) || "other",
      counterparty: s(m.counterparty_name) || s(m.from_name) || s(m.from_addr),
      attachments: (parse<unknown[]>(m.attachments_json) ?? []).length,
      reason: s(m.match_reason),
    })),
    routes: routes.map((r) => {
      const recs = parse<{ label: string }[]>(r.records_json ?? "[]");
      return { id: s(r.id), messageId: s(r.message_id), threadId: s(r.thread_id), destination: s(r.destination), status: s(r.status), auto: isTrue(r.auto), createdAt: s(r.created_at), error: r.error ? s(r.error) : null, record: recs[0]?.label ?? "" };
    }),
    misses: misses.map((m) => ({ item: s(m.item), kind: s(m.kind), threadId: s(m.thread_id), label: s(m.label), reason: s(m.reason), attempts: n(m.attempts) ?? 1, lastAt: s(m.last_at) })),
  };
}
