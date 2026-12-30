import type { PlanId } from "@/lib/saas/plans";

// What the customer API gives out (D-131): every address, filter and field. The API's checks, the documentation
// pages, the OpenAPI file and the tests all read this list, so they can't disagree. Pure and browser-safe.
// Only what is listed here leaves Sawwi: a test compares each answer with its fields.

/** The plans that include the API. To change it, edit this and the plan's features in plans.ts. */
export const API_PLANS: readonly PlanId[] = ["trial", "growth", "enterprise"];

export type Area = "reconciliations" | "invoices" | "settlements" | "remittances" | "orders";
export const AREAS: Record<Area, { label: string; about: string }> = {
  reconciliations: { label: "Reconciliations", about: "Reconciliation results and their exceptions" },
  invoices: { label: "Purchase invoices", about: "Supplier invoices with their lines and where they stand" },
  settlements: { label: "Marketplace settlements", about: "Settlements with their fees and payout" },
  remittances: { label: "COD remittances", about: "Courier remittances with every parcel" },
  orders: { label: "Supplier orders", about: "Confirmed supplier orders with their lines" },
};
export const AREA_KEYS = Object.keys(AREAS) as Area[];
export const isArea = (a: unknown): a is Area => typeof a === "string" && Object.hasOwn(AREAS, a);

export const API_VERSION = "1.0.0";
/** When the developer pages last changed, for the sitemap. */
export const DEVELOPERS_UPDATED = "2026-12-30";
export const PAGE_DEFAULT = 50;
export const PAGE_MAX = 100;
/** Calls a minute for one key. */
export const RATE_LIMIT = 120;

type Scalar = "id" | "string" | "date" | "datetime" | "number" | "integer" | "integer[]";
export type Field = {
  name: string;
  type: Scalar | "object" | "array";
  about: string;
  example?: string | number | number[] | null;
  nullable?: boolean;
  /** Every value it can have. */
  values?: readonly string[];
  fields?: Field[];
};
export type Filter = { name: string; type: "id" | "string" | "date" | "datetime"; about: string; column: string; op: "eq" | "gte" | "lte"; values?: readonly string[]; required?: boolean };
export type Resource = {
  /** The address: /api/v1/<path>. */
  path: "reconciliations" | "exceptions" | "purchase-invoices" | "settlements" | "cod-remittances" | "supplier-orders";
  title: string;
  /** For "Get one ...". Null: there is only a list. */
  one: string | null;
  about: string;
  notes?: string[];
  area: Area;
  filters: Filter[];
  fields: Field[];
};

const f = (name: string, type: Scalar, about: string, example: Field["example"], more: Partial<Field> = {}): Field => ({ name, type, about, example, ...more });
/** A field that can be null. */
const n = (name: string, type: Scalar, about: string, example: Field["example"], more: Partial<Field> = {}): Field => f(name, type, about, example, { ...more, nullable: true });
const obj = (name: string, about: string, fields: Field[], nullable = false): Field => ({ name, type: "object", about, fields, nullable });
const list = (name: string, about: string, fields: Field[]): Field => ({ name, type: "array", about, fields });

const U = (x: number) => `${String(x).repeat(8)}-0000-4000-8000-${String(x).repeat(12)}`;
const id = f("id", "id", "Its id. Never changes.", U(1));
const currency = n("currency", "string", "Currency code (ISO 4217)", "AED");
const added = f("created_at", "datetime", "When it was added to Sawwi", "2026-12-18T07:15:00.000Z");
const changed = f("updated_at", "datetime", "When it last changed", "2026-12-18T09:30:00.000Z");
const approved = n("approved_at", "datetime", "When it was approved", "2026-12-18T09:30:00.000Z");
const erpDoc = (about: string, example: string) =>
  obj("erp", "Where it went in your ERP. Null until it is sent.", [n("document", "string", about, example), n("company", "string", "The company in the ERP", "DEMO TRADING"), n("sent_at", "datetime", "When it was sent", "2026-12-18T09:31:00.000Z")], true);

const byStatus = (values: readonly string[]): Filter => ({ name: "status", type: "string", about: "Only with this status", column: "status", op: "eq", values });
const between = (column: string, what: string): Filter[] => [
  { name: "from", type: "datetime", about: `${what} at or after this time`, column, op: "gte" },
  { name: "to", type: "datetime", about: `${what} at or before this time`, column, op: "lte" },
];
const since: Filter = { name: "updated_since", type: "datetime", about: "Only what was added or changed at or after this time", column: "updated_at", op: "gte" };

const RUN_STATUS = ["collecting", "clarifying", "ready", "done"] as const;
const DOC_STATUS = ["needs_review", "ready", "approved", "pushing", "pushed"] as const;
const DOC_ABOUT = "Where it stands: ready means ready to approve, pushing that it is on its way to the ERP, pushed that it is there";
export const SEVERITY = ["high", "medium", "info"] as const;
export const PARCEL_ISSUES = ["short", "over", "no_invoice", "invoice_already_paid", "already_remitted", "left_out", "needs_a_decision"] as const;
const CATEGORY = ["sales", "shipping", "promotions", "refunds", "commission", "fulfilment", "storage", "advertising", "fee_vat", "sales_vat", "reimbursements", "other_fees", "reserve", "ignore"] as const;
const side = (name: string, which: string) =>
  obj(name, `The rows in the ${which} file. Null when there are none.`, [f("file", "string", "Which file of the reconciliation", which === "first" ? "sales" : "settlement"), f("rows", "integer[]", "Row numbers in that file", [which === "first" ? 42 : 17])], true);

export const RESOURCES: Resource[] = [
  {
    path: "reconciliations", title: "Reconciliations", one: "a reconciliation", area: "reconciliations",
    about: "Your reconciliations, with how much matched and what each check found.",
    notes: ["The rows behind each check are under Exceptions. Figures are zero, and ran_at is null, until the reconciliation has run."],
    filters: [
      { name: "template_id", type: "string", about: "Only this kind of reconciliation", column: "template_id", op: "eq" },
      byStatus(RUN_STATUS), { ...since, about: "Only what was added or run at or after this time" }, ...between("created_at", "Started"),
    ],
    fields: [
      id, f("template_id", "string", "The kind of reconciliation. Never changes.", "mkt-settlement-vs-sales"), f("template", "string", "Its name", "Settlement vs. sales invoices"),
      f("status", "string", "Where it stands: done means that it has a result", "done", { values: RUN_STATUS }),
      currency,
      f("records", "integer", "Records in the first file of each match", 1240), f("matched", "integer", "How many of them matched", 1212),
      f("exceptions", "integer", "Exceptions found", 31), f("value", "number", "Value of the exceptions", 4820.5),
      list("checks", "The checks that found something", [
        f("id", "string", "Check id", "short_paid"), f("label", "string", "Its name", "Short paid"), f("severity", "string", "How serious it is", "high", { values: SEVERITY }),
        f("count", "integer", "Exceptions it found", 12), f("value", "number", "Their value", 1930.25),
      ]),
      f("created_at", "datetime", "When it was started", "2026-12-18T07:15:00.000Z"), n("ran_at", "datetime", "When its result was made", "2026-12-18T07:20:00.000Z"),
    ],
  },
  {
    path: "exceptions", title: "Exceptions", one: null, area: "reconciliations",
    about: "The rows a reconciliation found missing, short, over or duplicated.",
    notes: ["Always for one reconciliation, in the order of its report. A check keeps up to 2,000 rows. Its full count is on the reconciliation. If someone runs it again while you read the pages, the next page answers with an error, and you start again."],
    filters: [
      { name: "reconciliation_id", type: "id", about: "The reconciliation. You must send it.", column: "run_id", op: "eq", required: true },
      { name: "check", type: "string", about: "Only from this check: its id on the reconciliation", column: "check", op: "eq" },
    ],
    fields: [
      f("reconciliation_id", "id", "The reconciliation", U(1)), f("line_no", "integer", "Its place in the report", 1),
      obj("check", "The check that found it", [f("id", "string", "Check id", "short_paid"), f("label", "string", "Its name", "Short paid"), f("severity", "string", "How serious it is", "high", { values: SEVERITY })]),
      f("key", "string", "What was matched on, such as the order number", "NAE-100245"),
      side("left", "first"), side("right", "second"),
      n("left_value", "number", "Amount in the first file", 250), n("right_value", "number", "Amount in the second file", 210),
      n("difference", "number", "The difference between them", 40), f("value", "number", "What it adds to the value of the exceptions", 40),
      n("note", "string", "What Sawwi says about it", null),
    ],
  },
  {
    path: "purchase-invoices", title: "Purchase invoices", one: "a purchase invoice", area: "invoices",
    about: "Supplier invoices you captured, with their lines, where they stand and their number in the ERP.",
    notes: ["Until someone approves an invoice, its values are what Sawwi read from the file and may still change."],
    filters: [byStatus(["failed", ...DOC_STATUS]), { name: "vendor_no", type: "string", about: "Only from this supplier: your number for it in the ERP", column: "vendor_no", op: "eq" }, since, ...between("created_at", "Added")],
    fields: [
      id, n("number", "string", "The supplier's invoice number", "INV-20418"),
      obj("supplier", "Who sent it", [n("name", "string", "Name", "Al Noor Trading LLC"), n("vendor_no", "string", "Your number for it in the ERP", "V00140"), n("trn", "string", "VAT registration number", "100000000000003")]),
      n("invoice_date", "date", "Date on the invoice", "2026-12-15"), n("due_date", "date", "When it is due", "2027-01-14"), currency,
      n("net", "number", "Total before VAT", 1000), n("vat", "number", "VAT", 50), n("total", "number", "Total with VAT", 1050),
      f("status", "string", `${DOC_ABOUT}. Failed means that Sawwi couldn't read it.`, "pushed", { values: ["failed", ...DOC_STATUS] }),
      f("post_to", "string", "How it is booked: on its own, or against a purchase order", "invoice", { values: ["invoice", "order"] }),
      n("po_number", "string", "Purchase order number printed on it", "PO-1088"),
      list("lines", "What was invoiced", [
        f("line_no", "integer", "Line number", 1), n("description", "string", "Description", "Shipping boxes, medium"), n("supplier_sku", "string", "The supplier's own code", "BX-M"),
        n("quantity", "number", "Quantity", 100), n("unit_price", "number", "Price for one, before VAT", 10), n("net", "number", "Amount before VAT", 1000), n("vat_rate", "number", "VAT in percent", 5), n("vat", "number", "VAT", 50),
        n("erp_type", "string", "Booked on an item or an account", "account", { values: ["item", "account"] }), n("erp_no", "string", "The item or account number in the ERP", "60100"),
        n("order_number", "string", "The purchase order it is matched to", null), n("receipt_number", "string", "The goods receipt it is matched to", null),
      ]),
      erpDoc("Its number in the ERP", "PI-000512"), approved, added, changed,
    ],
  },
  {
    path: "settlements", title: "Marketplace settlements", one: "a settlement", area: "settlements",
    about: "Marketplace settlements, with the fees and other amounts that make up the payout.",
    notes: ["Amounts are from your side: plus was paid to you, minus was taken off."],
    filters: [byStatus(DOC_STATUS), { name: "marketplace", type: "string", about: "Only from this marketplace, written as in the marketplace field", column: "marketplace", op: "eq" }, since, ...between("created_at", "Added")],
    fields: [
      id, f("marketplace", "string", "The marketplace", "Noon"), f("settlement_id", "string", "The marketplace's own id for it", "NS-2026-12-1"),
      n("period_start", "date", "First day it covers", "2026-12-01"), n("period_end", "date", "Last day it covers", "2026-12-07"), n("posting_date", "date", "Date of the journal", "2026-12-07"),
      currency, f("payout", "number", "What the marketplace paid", 18240.75), f("orders", "integer", "Orders in it", 164),
      f("status", "string", DOC_ABOUT, "approved", { values: DOC_STATUS }),
      list("amounts", "What makes up the payout", [
        f("name", "string", "The marketplace's name for it", "Referral fee"), n("category", "string", "What kind of amount it is. Null until someone chooses. Amounts under ignore are not part of the payout.", "commission", { values: CATEGORY }),
        f("amount", "number", "The amount", -1820.4),
      ]),
      erpDoc("The journal it was sent to", "MARKETPLACE"), approved, added, changed,
    ],
  },
  {
    path: "cod-remittances", title: "COD remittances", one: "a COD remittance", area: "remittances",
    about: "What couriers collected in cash and paid to you, with every parcel and what is wrong with it.",
    filters: [byStatus(DOC_STATUS), { name: "courier", type: "string", about: "Only from this courier, written as in the courier field", column: "courier", op: "eq" }, since, ...between("created_at", "Added")],
    fields: [
      id, f("courier", "string", "The courier", "Aramex"), f("batch_id", "string", "The courier's own id for it", "RMT-5521"), n("posting_date", "date", "Date it is booked on", "2026-12-12"), currency,
      f("collected", "number", "Cash collected", 9450), f("fees", "number", "The courier's fees", 420), f("vat", "number", "VAT on the fees", 21), f("net", "number", "What is left for you", 9009),
      n("stated_net", "number", "What the courier says it paid", 9009),
      f("status", "string", DOC_ABOUT, "needs_review", { values: DOC_STATUS }),
      list("parcels", "The parcels in it", [
        f("awb", "string", "Air waybill number", "44120098765"), n("order_ref", "string", "Your order number", "#10245"), n("invoice_number", "string", "The sales invoice it pays", "SI-10245"),
        f("collected", "number", "Cash collected", 300), f("fee", "number", "Fee", 12), f("vat", "number", "VAT on the fee", 0.6), f("net", "number", "What is left", 287.4),
        n("open_amount", "number", "What was still open on the invoice", 320), n("gap", "number", "Open amount minus the cash collected", 20),
        n("issue", "string", "What is wrong, if anything", "short", { values: PARCEL_ISSUES }),
      ]),
      erpDoc("The payment journal it was sent to", "CASHRCPT"), approved, added, changed,
    ],
  },
  {
    path: "supplier-orders", title: "Supplier orders", one: "a supplier order", area: "orders",
    about: "Orders you confirmed with suppliers, by location, with their lines and purchase order number.",
    notes: ["An order that is changed or withdrawn before it is sent loses its confirmation and leaves this list until it is confirmed again."],
    filters: [{ name: "vendor_no", type: "string", about: "Only from this supplier: your number for it in the ERP", column: "vendor_no", op: "eq" }, ...between("confirmed_at", "Confirmed")],
    fields: [
      id, f("reference", "string", "Its reference in Sawwi", "PO-261218-ALN-DXB"), obj("supplier", "Who it is ordered from", [f("name", "string", "Name", "Al Noor Trading LLC"), n("vendor_no", "string", "Your number for it in the ERP", "V00140")]),
      f("order_day", "date", "The day the order round is for", "2026-12-18"), n("location", "string", "Where it is delivered", "DXB"), currency,
      f("value", "number", "Value in that currency", 2300), f("value_local", "number", "Value in your own currency", 2300),
      list("lines", "What is ordered", [
        f("line_no", "integer", "Line number in the order round", 1), n("item_no", "string", "Your item number", "SKU-1002"), n("barcode", "string", "Barcode (GTIN)", "6291000000017"), n("description", "string", "Description", "Body lotion 250 ml"),
        n("quantity", "number", "Quantity", 100), n("unit_price", "number", "Price for one", 23),
      ]),
      f("confirmed_at", "datetime", "When it was confirmed", "2026-12-18T09:30:00.000Z"), n("sent_at", "datetime", "When it was sent to the supplier", "2026-12-18T09:40:00.000Z"),
      erpDoc("Purchase order number in the ERP", "106512"),
    ],
  },
];

export const resourceAt = (path: string) => RESOURCES.find((r) => r.path === path);

export const ERRORS = {
  bad_request: { status: 400, about: "A filter is unknown, missing or has a wrong value. The message says which one." },
  invalid_key: { status: 401, about: "The key is missing, wrong, expired or deleted." },
  plan_required: { status: 402, about: "The workspace's plan doesn't include the API." },
  forbidden: { status: 403, about: "The key can't read this kind of record, or the workspace is suspended." },
  not_found: { status: 404, about: "There is no such address or record in your workspace." },
  method_not_allowed: { status: 405, about: "The API only reads. Use GET." },
  rate_limited: { status: 429, about: "Too many calls in this minute. Wait for the seconds in Retry-After." },
  server_error: { status: 500, about: "Something went wrong on our side. Try again in a minute." },
} as const;
export type ErrorCode = keyof typeof ERRORS;

// ─── Examples, for the documentation and the OpenAPI file ───────────────────────────────

export const exampleOf = (fields: Field[]): Record<string, unknown> =>
  Object.fromEntries(fields.map((x) => [x.name, x.type === "array" ? [exampleOf(x.fields!)] : x.type === "object" ? exampleOf(x.fields!) : (x.example ?? null)]));

export const ME_EXAMPLE = { data: { workspace: { name: "Sawwi Demo Store" }, key: { name: "Finance dashboard", areas: ["reconciliations", "invoices"], expires_at: null } } };
