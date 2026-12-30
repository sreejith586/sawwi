import type { RemittanceDraft } from "@/lib/automation/cod/remittance";
import type { Draft } from "@/lib/automation/purchase-invoices/draft";
import type { SettlementDraft } from "@/lib/automation/settlements/journal";
import type { OrderLine } from "@/lib/automation/supplier-ordering/allocate";
import { codRec, runRec, settlementRec } from "@/lib/dashboard/records";
import { getDb } from "@/lib/db";
import type { ReconException, ReconResult } from "@/lib/recon/match";
import { severityOf } from "@/lib/recon/severity";
import { getCustomTemplate } from "@/lib/runs/store";
import { getTemplate } from "@/lib/templates/catalog";
import { GENERIC_TEMPLATE_ID, isCustomId } from "@/lib/templates/custom";
import type { Template } from "@/lib/templates/types";
import type { Resource } from "./catalog";
import { BadRequest, encodeCursor, WRONG_CURSOR, type ListQuery } from "./query";

// Reads the API's records (D-131). Every statement here is limited to one workspace: `src` always filters on
// org_key first, and everything else is added to that. Answers hold exactly the fields in catalog.ts (tested).
// People, file names, stored paths and connection details are left out on purpose.

type Row = Record<string, string | number | null>;
type Out = Record<string, unknown>;
export type Page = { data: Out[]; next_cursor: string | null };

const s = (v: unknown) => String(v ?? "");
/** Empty text and missing values are null in the API. */
const orNull = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const parse = <T>(v: unknown) => JSON.parse(String(v)) as T;
const day = (v: unknown) => (/^\d{4}-\d{2}-\d{2}/.test(s(v)) ? s(v).slice(0, 10) : null);
const slug = (x: string) => x.toLowerCase().replace(/ /g, "_");

type Reader = {
  /** The workspace's rows, with one "?" for the workspace key. */
  src: string;
  sort: string;
  map: (orgKey: string, rows: Row[]) => Promise<Out[]>;
};

const ERP_DOC = (doc: unknown, company: unknown, at: unknown) => ({ document: orNull(doc), company: orNull(company), sent_at: orNull(at) });

async function templatesOf(orgKey: string, ids: string[]) {
  const found = new Map<string, Template | undefined>();
  for (const id of new Set(ids)) found.set(id, isCustomId(id) ? await getCustomTemplate(orgKey, id) : getTemplate(id));
  return found;
}

const DOC = "id, status, draft_json, erp_json, approved_at, created_at, updated_at";

const READERS: Record<Exclude<Resource["path"], "exceptions">, Reader> = {
  reconciliations: {
    // The exceptions can be thousands of rows: the database leaves them out.
    src: `SELECT r.id, r.template_id, r.status, r.created_at, rr.created_at AS ran_at, GREATEST(r.created_at, COALESCE(rr.created_at, r.created_at)) AS updated_at,
                 (rr.result_json::jsonb - 'exceptions')::text AS result
          FROM runs r LEFT JOIN run_results rr ON rr.run_id = r.id WHERE r.org_key = ?`,
    sort: "created_at",
    map: async (orgKey, rows) => {
      const templates = await templatesOf(orgKey, rows.map((r) => s(r.template_id)));
      return rows.map((r) => {
        const templateId = s(r.template_id);
        const t = templates.get(templateId);
        const x = runRec({
          id: s(r.id),
          templateId,
          template: t?.title ?? (templateId === GENERIC_TEMPLATE_ID ? "Two-file reconciliation" : templateId),
          status: s(r.status),
          createdAt: s(r.created_at),
          ranAt: orNull(r.ran_at),
          result: r.result ? parse<ReconResult>(r.result) : null,
          severityOf: (check) => severityOf(t?.checks.find((c) => c.id === check)?.rule),
        });
        return {
          id: x.id, template_id: x.templateId, template: x.template, status: x.status, currency: orNull(x.currency), records: x.leftRows, matched: x.matchedLeft, exceptions: x.exceptions, value: x.value,
          checks: x.checks.map((c) => ({ id: c.id, label: c.label, severity: c.severity, count: c.count, value: c.value })),
          created_at: x.createdAt, ran_at: x.ranAt,
        };
      });
    },
  },
  "purchase-invoices": {
    src: `SELECT ${DOC}, draft_json::jsonb ->> 'vendorNo' AS vendor_no FROM purchase_invoices WHERE org_key = ?`,
    sort: "created_at",
    map: async (_, rows) =>
      rows.map((r) => {
        const d = parse<Draft>(r.draft_json);
        const erp = r.erp_json ? parse<{ number?: string; company?: string; pushedAt?: string }>(r.erp_json) : null;
        return {
          id: s(r.id), number: orNull(d.invoiceNumber),
          supplier: { name: orNull(d.vendorName || d.supplierName), vendor_no: orNull(d.vendorNo), trn: orNull(d.supplierTrn) },
          invoice_date: day(d.invoiceDate), due_date: day(d.dueDate), currency: orNull(d.currency), net: num(d.subtotal), vat: num(d.vat), total: num(d.total),
          status: s(r.status), post_to: d.postTo === "order" ? "order" : "invoice", po_number: orNull(d.poNumber),
          lines: (d.lines ?? []).map((l, i) => ({
            line_no: i + 1, description: orNull(l.description), supplier_sku: orNull(l.sku), quantity: num(l.qty), unit_price: num(l.unitPrice), net: num(l.net), vat_rate: num(l.vatRate), vat: num(l.vat),
            erp_type: l.erpType ?? null, erp_no: orNull(l.erpNo), order_number: orNull(l.po?.orderNumber), receipt_number: orNull(l.grn?.number),
          })),
          erp: erp && ERP_DOC(erp.number, erp.company, erp.pushedAt), approved_at: orNull(r.approved_at), created_at: s(r.created_at), updated_at: s(r.updated_at),
        };
      }),
  },
  settlements: {
    src: `SELECT ${DOC}, marketplace FROM settlement_journals WHERE org_key = ?`,
    sort: "created_at",
    map: async (_, rows) =>
      rows.map((r) => {
        const d = parse<SettlementDraft>(r.draft_json);
        const x = settlementRec({ id: s(r.id), createdAt: s(r.created_at), status: s(r.status), draft: d });
        const erp = r.erp_json ? parse<{ journal?: string; company?: string; pushedAt?: string }>(r.erp_json) : null;
        return {
          id: x.id, marketplace: s(r.marketplace), settlement_id: x.settlementId, period_start: day(x.periodStart), period_end: day(x.periodEnd), posting_date: day(d.postingDate), currency: orNull(x.currency),
          payout: x.payout, orders: x.orders, status: x.status, amounts: d.categories.map((c) => ({ name: c.key, category: c.bucket, amount: c.amount })),
          erp: erp && ERP_DOC(erp.journal, erp.company, erp.pushedAt), approved_at: orNull(r.approved_at), created_at: x.createdAt, updated_at: s(r.updated_at),
        };
      }),
  },
  "cod-remittances": {
    src: `SELECT ${DOC}, courier FROM cod_remittances WHERE org_key = ?`,
    sort: "created_at",
    map: async (_, rows) =>
      rows.map((r) => {
        const x = codRec({ id: s(r.id), createdAt: s(r.created_at), status: s(r.status), draft: parse<RemittanceDraft>(r.draft_json) });
        const erp = r.erp_json ? parse<{ paymentJournal?: string; company?: string; pushedAt?: string }>(r.erp_json) : null;
        return {
          id: x.id, courier: s(r.courier), batch_id: x.batchId, posting_date: day(x.postingDate), currency: orNull(x.currency), collected: x.collected, fees: x.fees, vat: x.vat, net: x.net, stated_net: x.statedNet, status: x.status,
          parcels: x.parcels.map((p) => ({
            awb: p.awb, order_ref: orNull(p.orderRef), invoice_number: orNull(p.invoiceNumber), collected: p.collected, fee: p.fee, vat: p.vat, net: p.net, open_amount: p.openAmount, gap: p.gap, issue: p.issue && slug(p.issue),
          })),
          erp: erp && ERP_DOC(erp.paymentJournal, erp.company, erp.pushedAt), approved_at: orNull(r.approved_at), created_at: x.createdAt, updated_at: s(r.updated_at),
        };
      }),
  },
  "supplier-orders": {
    src: `SELECT c.id, c.po_ref, c.location, c.currency, c.value, c.value_local, c.lines_json, c.confirmed_at, c.sent_at, c.erp_status, c.erp_po_number, c.erp_company, c.erp_pushed_at, q.name, q.vendor_no, d.round_date
          FROM ordering_confirmations c JOIN ordering_rfqs q ON q.id = c.rfq_id AND q.org_key = c.org_key JOIN ordering_rounds d ON d.id = c.round_id AND d.org_key = c.org_key WHERE c.org_key = ?`,
    sort: "confirmed_at",
    map: async (_, rows) =>
      rows.map((r) => ({
        id: s(r.id), reference: s(r.po_ref), supplier: { name: s(r.name), vendor_no: orNull(r.vendor_no) }, order_day: s(r.round_date).slice(0, 10), location: orNull(r.location), currency: orNull(r.currency),
        value: Number(r.value), value_local: Number(r.value_local),
        lines: parse<OrderLine[]>(r.lines_json).map((l, i) => ({ line_no: l.lineNo ?? i + 1, item_no: orNull(l.itemNo), barcode: orNull(l.gtin), description: orNull(l.description), quantity: num(l.qty), unit_price: num(l.unitPrice) })),
        confirmed_at: s(r.confirmed_at), sent_at: orNull(r.sent_at), erp: r.erp_status === "created" ? ERP_DOC(r.erp_po_number, r.erp_company, r.erp_pushed_at) : null,
      })),
  },
};

const OP = { eq: "=", gte: ">=", lte: "<=" } as const;

/** One page, newest first. `q` comes from readListQuery, so its columns are the catalog's own. */
export async function readList(orgKey: string, r: Resource, q: ListQuery): Promise<Page> {
  if (r.path === "exceptions") return readExceptions(orgKey, q);
  const { src, sort, map } = READERS[r.path];
  const where = q.where.map((w) => `x.${w.column} ${OP[w.op]} ?`);
  const values = q.where.map((w) => w.value);
  if (q.after) {
    where.push(`(x.${sort}, x.id) < (?, ?)`);
    values.push(...q.after);
  }
  const rows = await getDb().all<Row>(`SELECT * FROM (${src}) x ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY x.${sort} DESC, x.id DESC LIMIT ${q.limit + 1}`, orgKey, ...values);
  const page = rows.slice(0, q.limit);
  const last = page.at(-1);
  return { data: await map(orgKey, page), next_cursor: rows.length > q.limit && last ? encodeCursor([s(last[sort]), s(last.id)]) : null };
}

export async function readOne(orgKey: string, r: Resource, id: string): Promise<Out | undefined> {
  if (r.path === "exceptions") return undefined;
  const { src, map } = READERS[r.path];
  const row = await getDb().get<Row>(`SELECT * FROM (${src}) x WHERE x.id = ?`, orgKey, id);
  return row && (await map(orgKey, [row]))[0];
}

/** The exceptions of one reconciliation, in report order. The cursor holds when the result was made: a new run starts over. */
async function readExceptions(orgKey: string, q: ListQuery): Promise<Page> {
  const runId = q.where.find((w) => w.column === "run_id")!.value;
  const check = q.where.find((w) => w.column === "check")?.value;
  const db = getDb();
  const run = await db.get<Row>(
    `SELECT r.id, r.template_id, rr.created_at AS ran_at, (rr.result_json::jsonb -> 'checks')::text AS checks FROM runs r LEFT JOIN run_results rr ON rr.run_id = r.id WHERE r.org_key = ? AND r.id = ?`,
    orgKey, runId,
  );
  if (!run) throw new BadRequest("There is no reconciliation with this reconciliation_id in your workspace");
  if (!run.ran_at) return { data: [], next_cursor: null };
  if (q.after && !/^\d{1,9}$/.test(q.after[1])) throw new BadRequest(WRONG_CURSOR);
  if (q.after && q.after[0] !== run.ran_at) throw new BadRequest("This reconciliation was run again. Read its exceptions again from the first page");
  const rows = await db.all<Row>(
    `SELECT e.ord AS ord, e.value::text AS value FROM runs r JOIN run_results rr ON rr.run_id = r.id, jsonb_array_elements(rr.result_json::jsonb -> 'exceptions') WITH ORDINALITY AS e(value, ord)
     WHERE r.org_key = ? AND r.id = ? AND rr.created_at = ? AND e.ord > ? ${check ? "AND e.value ->> 'check' = ?" : ""} ORDER BY e.ord LIMIT ${q.limit + 1}`,
    orgKey, runId, s(run.ran_at), Number(q.after?.[1] ?? 0), ...(check ? [check] : []),
  );
  const template = (await templatesOf(orgKey, [s(run.template_id)])).get(s(run.template_id));
  const labels = new Map(parse<ReconResult["checks"]>(run.checks ?? "[]").map((c) => [c.id, c.label]));
  const side = (x: ReconException["left"]) => (x?.rows.length ? { file: x.slot, rows: x.rows } : null);
  const page = rows.slice(0, q.limit);
  return {
    data: page.map((r) => {
      const e = parse<ReconException>(r.value);
      return {
        reconciliation_id: runId, line_no: Number(r.ord), check: { id: e.check, label: labels.get(e.check) ?? e.check, severity: severityOf(template?.checks.find((c) => c.id === e.check)?.rule) }, key: s(e.key),
        left: side(e.left), right: side(e.right), left_value: num(e.leftValue), right_value: num(e.rightValue), difference: num(e.diff), value: e.value, note: orNull(e.note),
      };
    }),
    next_cursor: rows.length > q.limit ? encodeCursor([s(run.ran_at), s(page.at(-1)!.ord)]) : null,
  };
}
