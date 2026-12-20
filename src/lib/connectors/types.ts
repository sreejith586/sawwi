import type { ParsedTable } from "@/lib/files/parse";

// A connector is just another way a file arrives (D-27, D-28): it pulls a report from a
// provider's API and returns the same table parseUpload returns, with fixed column names
// per report so the mapping cache recognises it next time.

export type CredentialField = {
  key: string;
  label: string;
  /** Secret fields are never sent back to the browser or shown again. */
  secret: boolean;
  /** May be left empty. */
  optional?: boolean;
  placeholder?: string;
  help?: string;
};

export type ConnectorReport = {
  id: string;
  label: string;
  description: string;
  /** Slots this report usually fills: "slot" for any template, or "template/slot" when the
   *  same slot key means different data in different templates. Only a hint for the UI. */
  slots: string[];
};

/** Inclusive ISO days, UTC. */
export type PullWindow = { from: string; to: string };

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
}>;

export type ConnectorDeps = {
  fetch: FetchLike;
  /** Waits between retries; tests pass a no-op. */
  sleep: (ms: number) => Promise<void>;
  /**
   * Stores changed credentials, e.g. a rotated OAuth refresh token (D-81). The service sets it
   * for saved connections; without it a connector still works but refreshes on every call.
   */
  saveCredentials?: (next: Record<string, string>) => Promise<void>;
};

/** Sawwi's own registered app at a provider that signs in with OAuth 2.0 (D-81). */
export type OAuthApp = { clientId: string; clientSecret: string };

/**
 * A connector the user connects by signing in at the provider ("Connect with …") instead of
 * typing credentials (D-81). Sawwi's app keys come from the server's environment.
 */
export type OAuthSpec<C> = {
  /** Sawwi's app at this provider, or null when this server has none configured. */
  app(): OAuthApp | null;
  /** The environment variables an operator sets, for the "not set up" message. */
  envVars: string[];
  /** Where to send the user to sign in and consent. */
  authorizeUrl(app: OAuthApp, redirectUri: string, state: string): string;
  /** Turns the callback's query (code, realm…) into credentials. Throws ConnectorError. */
  complete(app: OAuthApp, query: URLSearchParams, redirectUri: string, deps: ConnectorDeps): Promise<C>;
};

export type Connector<C extends Record<string, string> = Record<string, string>> = {
  id: string;
  label: string;
  description: string;
  fields: CredentialField[];
  reports: ConnectorReport[];
  /** Normalises and validates what the user typed; throws ConnectorError with a message for them. */
  parseCredentials(input: Record<string, string>): C;
  /** A short label for the account, e.g. the shop name, from a cheap read-only call. */
  test(credentials: C, deps: ConnectorDeps): Promise<{ accountLabel: string }>;
  pull(credentials: C, report: string, window: PullWindow, deps: ConnectorDeps): Promise<ParsedTable>;
  /** Set for connectors that connect by signing in at the provider (D-81); their `fields` are empty. */
  oauth?: OAuthSpec<C>;
  /** Writing draft purchase invoices (D-64). Only connectors that can are push targets. */
  purchaseInvoices?: PurchaseInvoiceWriter<C>;
  /** Writing unposted general journal lines (D-71). */
  journals?: JournalWriter<C>;
  /** Reading open invoices and writing unposted customer payments (D-75). */
  customerPayments?: CustomerPaymentWriter<C>;
  /** Reading every open purchase order line, page by page, for "Pull open POs" (D-103). */
  openPurchaseOrders?: OpenPurchaseOrderReader<C>;
  /** Sales order lines not yet shipped (D-111): the demand for supplier ordering. */
  openSalesOrders?: OpenSalesOrderReader<C>;
  /** Creating purchase orders a person confirmed and chose to create (D-116). Never releases or posts. */
  purchaseOrders?: PurchaseOrderWriter<C>;
  /**
   * A mailbox (D-114): reading supplier threads and sending approved messages. Mailbox connections
   * aren't an ERP, so they're used whatever the workspace's Sandbox/Production mode (D-104).
   */
  mailbox?: Mailbox<C>;
};

// ─── Purchase orders (D-116) ─────────────────────────────────────────────────

/** A purchase order to create: one supplier, one location (D-113), our reference on it. */
export type ErpPurchaseOrder = {
  vendorNumber: string;
  orderDate: string;
  /** The supplier's currency; the company's own currency is sent as none. */
  currency: string;
  /** Sawwi's PO ref, written on the order so it's found again and never created twice. */
  reference: string;
  locationCode: string;
  lines: { itemNumber: string; quantity: number; directUnitCost: number }[];
};

export type PurchaseOrderWriter<C> = {
  /**
   * What the ERP would refuse, per order, before anything is created: an unknown or blocked
   * vendor or item, a location or currency the company doesn't have. Read-only.
   */
  check(credentials: C, orders: Pick<ErpPurchaseOrder, "vendorNumber" | "currency" | "locationCode" | "lines">[], deps: ConnectorDeps): Promise<{ company: string; lcy: string; problems: string[][] }>;
  /** An order of this vendor and date that carries our reference: created before (a retry after a lost answer). */
  findByReference(credentials: C, po: Pick<ErpPurchaseOrder, "vendorNumber" | "orderDate" | "reference">, deps: ConnectorDeps): Promise<ErpDocumentRef | undefined>;
  /** Creates the order and its lines; deletes it again if a line fails. Never releases it. */
  create(credentials: C, po: ErpPurchaseOrder, deps: ConnectorDeps): Promise<ErpDocumentRef & { company: string; link: string | null }>;
};

// ─── Mailboxes (D-114) ───────────────────────────────────────────────────────

export type MailAttachmentRef = { id: string; name: string; mime: string; size: number };

/** One message as Sawwi keeps it: addresses lower-cased, text only (HTML reduced to text). */
export type MailMessage = {
  id: string;
  threadId: string;
  /** The RFC 5322 Message-ID header, for threading replies. */
  rfcId: string;
  from: string;
  fromName: string;
  to: string[];
  cc: string[];
  subject: string;
  /** ISO time. */
  date: string;
  snippet: string;
  text: string;
  attachments: MailAttachmentRef[];
  /** Sent from the connected mailbox itself. */
  outgoing: boolean;
};

export type Mailbox<C> = {
  /** Threads matching a provider search (e.g. Gmail's "from:a@x.com newer_than:30d"), newest first, with their messages. */
  threads(credentials: C, query: string, max: number, deps: ConnectorDeps): Promise<MailMessage[][]>;
  /** Only the ids of the threads matching a search, newest first (D-121): each is then read on its own, so one failure doesn't stop the rest. */
  listThreads(credentials: C, query: string, max: number, deps: ConnectorDeps): Promise<string[]>;
  /** One thread's messages, oldest first. */
  thread(credentials: C, id: string, deps: ConnectorDeps): Promise<MailMessage[]>;
  attachment(credentials: C, messageId: string, attachmentId: string, deps: ConnectorDeps): Promise<Uint8Array>;
  /** Sends a whole RFC 5322 message (base64url), in a thread when one is given. */
  send(credentials: C, raw: string, threadId: string | undefined, deps: ConnectorDeps): Promise<{ id: string; threadId: string }>;
};

// ─── Open purchase orders (D-103) ────────────────────────────────────────────

/** One line of an open purchase order. Quantities the ERP doesn't track (received, invoiced) are null. */
export type OpenPoLine = {
  orderNumber: string;
  orderDate: string;
  vendorNumber: string;
  vendorName: string;
  expectedDate: string;
  itemNumber: string;
  description: string;
  quantity: number;
  received: number | null;
  invoiced: number | null;
  unitPrice: number;
  lineAmount: number;
  currency: string;
  status: string;
  /** The line's warehouse location code (D-110), "" when the ERP gives none. Business Central only so far. */
  location?: string;
};

/**
 * Reads all open purchase order lines in pages, so any number of them can be pulled over several
 * requests (D-103). `cursor` is undefined to start, or a `next` this reader returned before; it is
 * opaque and kept on the server. Each page ends with `next` until the last, which has none.
 */
export type OpenPurchaseOrderReader<C> = {
  pages(credentials: C, cursor: string | undefined, deps: ConnectorDeps): AsyncGenerator<{ lines: OpenPoLine[]; next?: string }>;
};

/** A sales order line with something still to ship (D-111). */
export type OpenSoLine = {
  orderNumber: string;
  orderDate: string;
  customerName: string;
  /** The order's status as the ERP gives it (Business Central API: Draft, In Review, Open). */
  status: string;
  itemNumber: string;
  description: string;
  quantity: number;
  shipped: number;
  /** Warehouse location code, "" when the line has none. */
  location: string;
  shipmentDate: string;
};

/** Reads open sales order lines in pages, like open purchase orders (D-103). */
export type OpenSalesOrderReader<C> = {
  pages(credentials: C, cursor: string | undefined, deps: ConnectorDeps): AsyncGenerator<{ lines: OpenSoLine[]; next?: string }>;
};

// ─── Writes (D-64) ───────────────────────────────────────────────────────────

export type ErpMasterData = {
  company: string;
  /** The company's local currency; documents in it carry no currency code. */
  lcy: string;
  vendors: { number: string; name: string; trn: string; currency: string }[];
  items: { number: string; name: string; gtin: string }[];
  /** G/L accounts that allow direct posting. */
  accounts: { number: string; name: string }[];
};

export type ErpPurchaseInvoice = {
  vendorNumber: string;
  vendorInvoiceNumber: string;
  invoiceDate: string;
  /** "" lets the ERP apply the vendor's payment terms. */
  dueDate: string;
  currency: string;
  lines: { type: "item" | "account"; number: string; description: string; quantity: number; directUnitCost: number }[];
};

export type ErpDocumentRef = { id: string; number: string; status: string };

export type PurchaseInvoiceWriter<C> = {
  masterData(credentials: C, deps: ConnectorDeps): Promise<ErpMasterData>;
  /** Purchase invoices of this vendor with this vendor invoice number, posted or not (D-63). */
  findExisting(credentials: C, vendorNumber: string, vendorInvoiceNumber: string, deps: ConnectorDeps): Promise<ErpDocumentRef[]>;
  /** Creates an unposted purchase invoice; never posts. Returns it with the ERP's total incl. VAT. */
  createDraft(credentials: C, invoice: ErpPurchaseInvoice, deps: ConnectorDeps): Promise<ErpDocumentRef & { company: string; totalIncludingTax: number | null }>;
  /**
   * Purchase order item lines with their receipts (D-88). By vendor: the lines with goods received
   * and not yet invoiced. By order number: every item line of that order, to show side by side.
   */
  openOrderLines?(credentials: C, by: { vendorNumber: string } | { orderNumber: string }, deps: ConnectorDeps): Promise<ErpOpenOrderLine[]>;
  /**
   * Sets the order lines up to be invoiced: quantity to invoice and direct unit cost on the given
   * lines, nothing to receive or invoice on the order's other lines. Never posts. On a failure,
   * puts back what it changed (D-88).
   */
  prepareOrderInvoice?(credentials: C, plan: ErpOrderInvoicePlan, deps: ConnectorDeps): Promise<{ company: string; orders: string[] }>;
  /** Posted purchase receipts (GRNs) with their item lines: a vendor's since a date, or one by number (D-92). */
  receipts?(credentials: C, by: { vendorNumber: string; since: string } | { receiptNumber: string }, deps: ConnectorDeps): Promise<ErpReceipt[]>;
};

/** A posted purchase receipt (GRN) and its item lines (D-92). */
export type ErpReceipt = {
  id: string;
  number: string;
  orderNumber: string;
  vendorNumber: string;
  postingDate: string;
  lines: { itemNumber: string; description: string; quantity: number; unitCost: number }[];
};

export type ErpOpenOrderLine = {
  orderId: string;
  orderNumber: string;
  vendorNumber: string;
  orderDate: string;
  lineId: string;
  sequence: number;
  itemNumber: string;
  description: string;
  quantity: number;
  received: number;
  invoiced: number;
  directUnitCost: number;
  /** Posted receipt (GRN) numbers for this order with this item. */
  receipts: string[];
};

/** Per order: the vendor it must belong to, and each line's item, quantity to invoice and price. */
export type ErpOrderInvoicePlan = { orderId: string; orderNumber: string; vendorNumber: string; lines: { lineId: string; itemNumber: string; invoiceQuantity: number; directUnitCost: number }[] }[];

/** A problem the user can act on (bad token, wrong shop, missing scope). */
export class ConnectorError extends Error {}

/** A connection of the other environment than the workspace's mode (D-104): nothing wrong with the connection itself. */
export class ModeMismatchError extends ConnectorError {}

export type ErpJournalLine = { accountNumber: string; postingDate: string; documentNumber: string; externalDocumentNumber: string; amount: number; description: string };

export type JournalWriter<C> = {
  /** G/L accounts that allow direct posting, and the company's local currency. */
  accounts(credentials: C, deps: ConnectorDeps): Promise<{ company: string; lcy: string; accounts: { number: string; name: string }[] }>;
  /** General journal batches. */
  listJournals(credentials: C, deps: ConnectorDeps): Promise<{ id: string; code: string; name: string }[]>;
  /** The document number among the batch's unposted lines or the posted G/L entries (D-72). */
  findDocument(credentials: C, journalId: string, documentNumber: string, deps: ConnectorDeps): Promise<{ where: "unposted" | "posted"; detail: string }[]>;
  /** Adds unposted lines to the batch; never posts. On a failed line, deletes the lines it added. */
  createLines(credentials: C, journalId: string, lines: ErpJournalLine[], deps: ConnectorDeps): Promise<{ company: string; journal: string; count: number }>;
};

export type ErpInvoiceRef = {
  number: string;
  externalDocumentNumber: string;
  orderNumber: string;
  customerNumber: string;
  customerName: string;
  remainingAmount: number;
  status: string;
  currency: string;
};

export type ErpCustomerPayment = {
  customerNumber: string;
  /** "" for a payment on account. */
  appliesToInvoiceNumber: string;
  postingDate: string;
  documentNumber: string;
  externalDocumentNumber: string;
  /** Negative for a payment received (a credit to the customer). */
  amount: number;
  description: string;
};

export type CustomerPaymentWriter<C> = {
  /** Posted sales invoices still open. */
  openInvoices(credentials: C, deps: ConnectorDeps): Promise<ErpInvoiceRef[]>;
  /** Posted sales invoices by external document number or number, open or not (for "already paid"). */
  lookupInvoices(credentials: C, refs: string[], deps: ConnectorDeps): Promise<ErpInvoiceRef[]>;
  customers(credentials: C, deps: ConnectorDeps): Promise<{ number: string; name: string }[]>;
  /** Customer payment journal batches. */
  listJournals(credentials: C, deps: ConnectorDeps): Promise<{ id: string; code: string; name: string }[]>;
  findDocument(credentials: C, journalId: string, documentNumber: string, deps: ConnectorDeps): Promise<{ where: "unposted" | "posted"; detail: string }[]>;
  /** Adds unposted payments; on a failed one, deletes those it added. Returns their ids for a later rollback. */
  createPayments(credentials: C, journalId: string, payments: ErpCustomerPayment[], deps: ConnectorDeps): Promise<{ company: string; journal: string; ids: string[] }>;
  deletePayments(credentials: C, journalId: string, ids: string[], deps: ConnectorDeps): Promise<void>;
};
