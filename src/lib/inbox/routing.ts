import type { ConnectorDeps, MailAttachmentRef, Mailbox } from "@/lib/connectors/types";
import type { StoredMail } from "@/lib/automation/supplier-ordering/store";
import type { MailReader } from "@/lib/automation/supplier-ordering/mail-ai";
import type { RoutedRecord } from "./store";
import * as inboxStore from "./store";

// Where an email goes (D-121). Each automation that can take an email or a file registers a router:
// a cheap matcher on the sender, subject and file name, and the capture it already has. The Inbox
// suggests one destination per file (or per email), "Send to …" runs the capture and records what
// it made, and a certain match (a known sender plus the right kind of file) is sent on its own when
// it comes in. Captures only make drafts or review items: nothing is approved or pushed from here.
//
// A new automation adds its router to ROUTERS below (or calls registerRouter).

export type RouteFile = { name: string; mime: string; bytes: Uint8Array };

/** What a router sees to decide: the message, the file (null for the email itself) and who it's from. */
export type MatchInput = { message: StoredMail; attachment: MailAttachmentRef | null; counterparty: { kind: string; name: string } | null };

/** What a capture gets: the mailbox to read more from, and the readers supplier ordering uses. */
export type RouteContext = {
  orgKey: string;
  userId: string | null;
  connectionId: string;
  box: Mailbox<Record<string, string>>;
  credentials: Record<string, string>;
  deps: ConnectorDeps;
  reader: MailReader;
};

export type Router = {
  id: string;
  /** The destination, as "Send to …" shows it. */
  label: string;
  /** Whether it takes a file (one route per file) or the whole email. */
  takes: "file" | "email";
  match(i: MatchInput): { certain: boolean; why: string } | null;
  route(ctx: RouteContext, i: { message: StoredMail; file: RouteFile | null }): Promise<RoutedRecord[]>;
};

export type Suggestion = { destination: string; label: string; attachment: string; certain: boolean; why: string };

const extOf = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";
const SHEETS = new Set(["csv", "xlsx", "xls", "txt", "tsv"]);
const hay = (i: MatchInput) => `${i.attachment?.name ?? ""} ${i.message.subject}`.toLowerCase();
const money = (n: number | null | undefined, cur?: string) => (n == null ? "" : `${n.toFixed(2)}${cur ? ` ${cur}` : ""}`);

const purchaseInvoices: Router = {
  id: "purchase_invoices",
  label: "Purchase invoices",
  takes: "file",
  match(i) {
    if (!i.attachment || extOf(i.attachment.name) !== "pdf") return null;
    const invoiceWord = /invoice|\binv\b|inv[-_ ]?\d|فاتورة|tax/.test(hay(i));
    if (i.counterparty?.kind === "supplier" && invoiceWord) return { certain: true, why: `An invoice PDF from ${i.counterparty.name || "a supplier"}.` };
    if (invoiceWord) return { certain: false, why: "A PDF that looks like an invoice." };
    if (i.counterparty?.kind === "supplier") return { certain: false, why: "A PDF from a supplier." };
    return null;
  },
  async route(ctx, { message, file }) {
    if (!file) throw new Error("Pick the invoice PDF.");
    const { capturePdf } = await import("@/lib/automation/purchase-invoices/service");
    const r = await capturePdf(ctx.orgKey, ctx.userId, { name: file.name, bytes: file.bytes }, { deps: ctx.deps });
    const d = r.capture.draft;
    if (r.failed) throw new Error(`${file.name}: Sawwi couldn't read it. It's waiting in Purchase invoices to be read again or typed in.`);
    return [{ id: r.capture.id, label: `Invoice ${d.invoiceNumber || file.name}${d.supplierName ? ` · ${d.supplierName}` : ""}`, href: `/automation/purchase-invoices/${r.capture.id}`, facts: [`Purchase invoice ${d.invoiceNumber || file.name} from ${d.supplierName || message.fromName || message.from}${d.total != null ? `, total ${money(d.total, d.currency)}` : ""}, in Sawwi as a draft (${r.capture.status.replace(/_/g, " ")}).`] }];
  },
};

const cod: Router = {
  id: "cod",
  label: "COD remittances",
  takes: "file",
  match(i) {
    if (!i.attachment || !SHEETS.has(extOf(i.attachment.name))) return null;
    const word = /remit|\bcod\b|cash on delivery|حوالة|تحصيل/.test(hay(i));
    if (i.counterparty?.kind === "courier" && word) return { certain: true, why: `A remittance file from ${i.counterparty.name}.` };
    if (i.counterparty?.kind === "courier") return { certain: false, why: `A file from ${i.counterparty.name}.` };
    if (word) return { certain: false, why: "A file that looks like a COD remittance." };
    return null;
  },
  async route(ctx, { file }) {
    if (!file) throw new Error("Pick the remittance file.");
    const { captureFile } = await import("@/lib/automation/cod/service");
    const rs = await captureFile(ctx.orgKey, ctx.userId, { name: file.name, bytes: file.bytes }, ctx.deps);
    return rs.map((r) => ({ id: r.id, label: `${r.courier} remittance ${r.batchId}`, href: `/automation/cod/${r.id}`, facts: [`${r.courier} COD remittance ${r.batchId}, in Sawwi for review${r.existing ? " (it was already there)" : ""}.`] }));
  },
};

const settlements: Router = {
  id: "settlements",
  label: "Settlements",
  takes: "file",
  match(i) {
    if (!i.attachment || !SHEETS.has(extOf(i.attachment.name))) return null;
    const word = /settlement|payout|statement|disbursement|تسوية/.test(hay(i));
    if (i.counterparty?.kind === "marketplace" && word) return { certain: true, why: `A settlement report from ${i.counterparty.name}.` };
    if (i.counterparty?.kind === "marketplace") return { certain: false, why: `A file from ${i.counterparty.name}.` };
    if (word) return { certain: false, why: "A file that looks like a settlement report." };
    return null;
  },
  async route(ctx, { file }) {
    if (!file) throw new Error("Pick the settlement file.");
    const { captureFile } = await import("@/lib/automation/settlements/service");
    const rs = await captureFile(ctx.orgKey, ctx.userId, { name: file.name, bytes: file.bytes });
    return rs.map((r) => ({ id: r.id, label: `${r.marketplace} settlement ${r.settlementId}`, href: `/automation/settlements/${r.id}`, facts: [`${r.marketplace} settlement ${r.settlementId}, in Sawwi for review${r.existing ? " (it was already there)" : ""}.`] }));
  },
};

const supplierOrdering: Router = {
  id: "supplier_ordering",
  label: "Supplier ordering",
  takes: "email",
  match(i) {
    if (i.message.outgoing || i.attachment) return null;
    if (i.message.roundId && i.message.supplierId) return { certain: true, why: "A supplier's reply to a price request or order." };
    if (i.message.supplierId && i.message.attachments.some((a) => SHEETS.has(extOf(a.name)))) return { certain: false, why: "A sheet from a supplier: read it into their latest price request." };
    return null;
  },
  async route(ctx, { message }) {
    const store = await import("@/lib/automation/supplier-ordering/store");
    const { readReply } = await import("@/lib/automation/supplier-ordering/mail");
    if (!message.supplierId) throw new Error("This email isn't from a supplier on the list.");
    let target = message.roundId && message.rfqId ? { roundId: message.roundId, rfqId: message.rfqId } : undefined;
    if (!target && message.roundId) {
      const rfq = (await store.listRfqs(ctx.orgKey, message.roundId)).find((r) => r.supplierId === message.supplierId);
      if (rfq) target = { roundId: message.roundId, rfqId: rfq.id };
    }
    target ??= await inboxStore.latestRfqFor(ctx.orgKey, message.supplierId);
    if (!target) throw new Error("No price request has gone to this supplier yet.");
    const round = await store.getRound(ctx.orgKey, target.roundId);
    const rfq = (await store.listRfqs(ctx.orgKey, target.roundId)).find((r) => r.id === target.rfqId);
    if (!round || !rfq) throw new Error("That price request no longer exists.");
    if (message.roundId !== round.id) await inboxStore.linkToRound(ctx.orgKey, message.messageId, round.id, rfq.id);
    const mail = { messageId: message.messageId, threadId: message.threadId, rfcId: message.rfcId, from: message.from, fromName: message.fromName, to: message.to, cc: [], subject: message.subject, date: message.sentAt, snippet: message.snippet, text: message.body, attachments: message.attachments, outgoing: false, id: message.messageId };
    const done = await readReply(ctx.orgKey, round, rfq, mail, { box: ctx.box, credentials: ctx.credentials, deps: ctx.deps, reader: ctx.reader });
    const results = (await store.getMail(ctx.orgKey, message.messageId))?.results ?? [];
    const failed = results.filter((r) => r.error);
    if (failed.length) throw new Error(failed.map((r) => `${r.file}: ${r.error}`).join(" "));
    const what = done.sheets ? `${done.sheets} sheet${done.sheets === 1 ? "" : "s"} read` : done.ai ? "prices in the email read, waiting to be used" : "linked";
    return [{ id: round.id, label: `Price request ${rfq.code}`, href: `/automation/supplier-ordering?round=${round.id}&step=prices`, facts: [`Supplier ordering: price request ${rfq.code} of the round of ${round.roundDate}; this reply: ${what}.`] }];
  },
};

const ROUTERS = new Map<string, Router>([purchaseInvoices, cod, settlements, supplierOrdering].map((r) => [r.id, r]));

/** For a new automation: its matcher and capture, after the built-in ones. */
export function registerRouter(r: Router) {
  ROUTERS.set(r.id, r);
}

export const routerFor = (id: string) => ROUTERS.get(id);
export const destinations = () => [...ROUTERS.values()].map((r) => ({ id: r.id, label: r.label, takes: r.takes }));

/** The suggested destination for each file of a message, and for the message itself: the certain match first, else the first likely one. */
export function suggestionsFor(message: StoredMail, counterparty: MatchInput["counterparty"]): Suggestion[] {
  const out: Suggestion[] = [];
  const pick = (attachment: MailAttachmentRef | null) => {
    const hits = [...ROUTERS.values()]
      .filter((r) => (r.takes === "file") === Boolean(attachment))
      .map((r) => ({ r, m: r.match({ message, attachment, counterparty }) }))
      .filter((x): x is { r: Router; m: { certain: boolean; why: string } } => Boolean(x.m));
    const best = hits.find((x) => x.m.certain) ?? hits[0];
    if (best) out.push({ destination: best.r.id, label: best.r.label, attachment: attachment?.name ?? "", certain: best.m.certain, why: best.m.why });
  };
  pick(null);
  // A supplier's reply in a round has its sheets read with it; only its other files are suggested apart.
  const sheetsGoWithEmail = out.some((s) => s.destination === "supplier_ordering");
  for (const a of message.attachments) if (!(sheetsGoWithEmail && SHEETS.has(extOf(a.name)))) pick(a);
  return out;
}

/** Sends one email or file to an automation, and records the outcome: the records it made, or why it couldn't. */
export async function routeTo(ctx: RouteContext, message: StoredMail, destination: string, attachment: string, auto: boolean): Promise<{ ok: true; records: RoutedRecord[] } | { ok: false; error: string }> {
  const router = ROUTERS.get(destination);
  const label = `${attachment || message.subject} → ${router?.label ?? destination}`;
  const item = `route:${message.messageId}:${destination}:${attachment}`;
  try {
    if (!router) throw new Error("That automation can't take email.");
    if (router.takes === "file" && !attachment) throw new Error(`Pick a file to send to ${router.label}.`);
    let file: RouteFile | null = null;
    if (attachment) {
      const a = message.attachments.find((x) => x.name === attachment);
      if (!a) throw new Error(`${attachment} isn't on this email.`);
      file = { name: a.name, mime: a.mime, bytes: await ctx.box.attachment(ctx.credentials, message.messageId, a.id, ctx.deps) };
    }
    const records = await router.route(ctx, { message, file });
    await inboxStore.saveRoute(ctx.orgKey, ctx.connectionId, { threadId: message.threadId, messageId: message.messageId, attachment, destination, status: "done", auto, records, error: null, createdBy: ctx.userId });
    await inboxStore.resolveMiss(ctx.orgKey, ctx.connectionId, item);
    return { ok: true, records };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    await inboxStore.saveRoute(ctx.orgKey, ctx.connectionId, { threadId: message.threadId, messageId: message.messageId, attachment, destination, status: "failed", auto, records: [], error: reason, createdBy: ctx.userId });
    await inboxStore.recordMiss(ctx.orgKey, ctx.connectionId, { item, kind: "attachment", threadId: message.threadId, messageId: message.messageId, label, reason });
    return { ok: false, error: reason };
  }
}
