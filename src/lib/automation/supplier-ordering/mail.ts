import { personalConnection } from "@/lib/connectors/store";
import { demoConnectionId } from "@/lib/connectors/mock";
import { DEMO_GMAIL_ADDRESS } from "@/lib/connectors/mock/gmail";
import { liveDeps, openConnection } from "@/lib/connectors/service";
import { ConnectorError, type ConnectorDeps, type MailMessage } from "@/lib/connectors/types";
import { isDemoOrg } from "@/lib/demo/demo";
import { getUser } from "@/lib/saas/store";
import { buildRaw, toBase64Url } from "@/lib/email/mime";
import { logUsage } from "@/lib/runs/store";
import { planBlock } from "@/lib/saas/limits";
import { demoMailReader, installDemoSuppliers } from "./mail-demo";
import { MailReadError, readMailWithAi, replyFromPrices, type MailReader } from "./mail-ai";
import { allocationView, exportOrder } from "./orders";
import { captureReply, exportRfq, rfqFileName } from "./pricing";
import { checkDraft, demoDraftWriter, DraftWriteError, looksArabic, writeDraftWithAi, type DraftFacts, type DraftWriter } from "./draft-ai";
import { lineRef, quotesFromReply, type RfqLine } from "./rfq";
import { getSettings, OrderingError } from "./service";
import * as store from "./store";
import type { Draft, Rfq, Round, StoredMail } from "./store";

// Supplier ordering's mailbox (D-114). Each user reads and sends through their own Gmail (D-115);
// the demo's visitor uses the mock mailbox. With a mailbox:
//
// - Check mail: the threads with the round's suppliers (by address, last 30 days) are read into
//   ordering_mail and linked to the supplier and, when they belong to it, the round (its price
//   request or order thread, or a subject naming its RFQ code or PO ref). A new reply's sheet
//   attachments go through the Phase 2 reader as if uploaded. A reply with prices written in the
//   body and no sheet is read by AI once, and its prices wait for a person to use them.
// - Drafts: price requests, follow-ups on missing prices, order emails and replies are drafted
//   in Sawwi (ordering_drafts), editable, each with the right file named for its supplier.
//   Nothing is sent until a person approves that draft; then it goes through the mailbox, in the
//   supplier's thread. Resend and "Sent it myself" stay as the other ways out.

installDemoSuppliers();

const MAX_THREADS = 60;
const SHEET = /\.(xlsx|csv|tsv)$/i;
export const AI_MAIL_DAILY_LIMIT = 100;

export type MailSource = { connectionId: string; address: string; demo: boolean };

/** This user's mailbox (D-115): the demo's mock for the demo's visitor, else the Gmail they connected themselves. */
export async function mailSource(orgKey: string, userId: string | null): Promise<MailSource | null> {
  if (isDemoOrg(orgKey)) return { connectionId: demoConnectionId("gmail"), address: DEMO_GMAIL_ADDRESS, demo: true };
  const c = userId ? await personalConnection(orgKey, userId, "gmail") : undefined;
  return c ? { connectionId: c.id, address: c.accountLabel, demo: false } : null;
}

export const NO_MAILBOX = "You haven't connected your Gmail. Connect it in Settings → Connections, or send this another way: Email N suppliers (from Sawwi) or Sent it myself.";

async function mailbox(orgKey: string, userId: string | null, deps?: ConnectorDeps) {
  const source = await mailSource(orgKey, userId);
  if (!source) throw new OrderingError(NO_MAILBOX);
  const c = await openConnection(orgKey, source.connectionId, deps ?? liveDeps, userId);
  if (!c.connector.mailbox) throw new OrderingError("That connection isn't a mailbox.");
  return { source, box: c.connector.mailbox, credentials: c.credentials, deps: c.deps };
}

async function roundOrFail(orgKey: string, roundId: string): Promise<Round> {
  const round = await store.getRound(orgKey, roundId);
  if (!round?.rfq) throw new OrderingError(round ? "Ask for prices first." : "That round no longer exists.");
  return round;
}

/** A reply's own text: the quoted earlier message ("On … wrote:", "> …", Outlook's "From:" block) cut off. */
export function ownText(body: string): string {
  const lines = body.split(/\r?\n/);
  const cut = lines.findIndex((l) => /^On .+wrote:\s*$/.test(l) || /^-{2,}\s*Original Message/i.test(l) || /^From:\s.+/.test(l) || /^>/.test(l));
  return (cut >= 0 ? lines.slice(0, cut) : lines).join("\n").trim();
}

// ─── Check mail ────────────────────────────────────────────────────────────

export type SyncResult = { threads: number; newMessages: number; sheets: number; aiRead: number; notes: string[] };

/** Reads this user's mailbox for the round's suppliers (D-115: their own threads). */
export async function syncMail(orgKey: string, roundId: string, userId: string | null, opts: { deps?: ConnectorDeps; reader?: MailReader } = {}): Promise<SyncResult> {
  const round = await roundOrFail(orgKey, roundId);
  const rfqs = await store.listRfqs(orgKey, roundId);
  const byEmail = new Map<string, Rfq>();
  for (const r of rfqs) for (const e of r.emails) byEmail.set(e.toLowerCase(), r);
  if (byEmail.size === 0) return { threads: 0, newMessages: 0, sheets: 0, aiRead: 0, notes: ["None of this round's suppliers has an email address."] };
  const { source, box, credentials, deps } = await mailbox(orgKey, userId, opts.deps);
  const emails = [...byEmail.keys()];
  const query = `{${emails.map((e) => `from:${e} to:${e}`).join(" ")}} newer_than:30d`;
  const threads = await box.threads(credentials, query, MAX_THREADS, deps);
  const confirmations = await store.listConfirmations(orgKey, roundId);
  const roundThreads = new Set([...rfqs.map((r) => r.threadId), ...(await store.listDrafts(orgKey, roundId)).map((d) => d.threadId)].filter(Boolean));
  const result: SyncResult = { threads: threads.length, newMessages: 0, sheets: 0, aiRead: 0, notes: [] };
  const reader = opts.reader ?? (source.demo ? demoMailReader : readMailWithAi);

  for (const thread of threads) {
    const inRound = thread.some((m) => roundThreads.has(m.threadId) || rfqs.some((r) => m.subject.includes(r.code)) || confirmations.some((c) => m.subject.includes(c.poRef)));
    for (const m of thread) {
      const rfq = m.outgoing ? [...m.to, ...m.cc].map((e) => byEmail.get(e)).find(Boolean) : byEmail.get(m.from);
      if (!rfq) continue;
      const isNew = await store.saveMail(orgKey, {
        messageId: m.id,
        connectionId: source.connectionId,
        threadId: m.threadId,
        rfcId: m.rfcId,
        from: m.from,
        fromName: m.fromName,
        to: m.to,
        subject: m.subject,
        sentAt: m.date,
        snippet: m.snippet,
        body: m.text,
        attachments: m.attachments,
        outgoing: m.outgoing,
        supplierId: rfq.supplierId,
        roundId: inRound ? roundId : null,
        rfqId: inRound ? rfq.id : null,
      });
      if (!isNew) continue;
      result.newMessages++;
      if (m.outgoing || !inRound) continue;
      const done = await readReply(orgKey, round, rfq, m, { box, credentials, deps, reader });
      result.sheets += done.sheets;
      result.aiRead += done.ai ? 1 : 0;
      if (done.note) result.notes.push(done.note);
    }
  }
  return result;
}

async function readReply(
  orgKey: string,
  round: Round,
  rfq: Rfq,
  m: MailMessage,
  ctx: { box: Awaited<ReturnType<typeof mailbox>>["box"]; credentials: Record<string, string>; deps: ConnectorDeps; reader: MailReader },
): Promise<{ sheets: number; ai: boolean; note?: string }> {
  // 1. Returned sheets: the Phase 2 reader, as if uploaded on the supplier's row (D-112).
  const sheets = m.attachments.filter((a) => SHEET.test(a.name));
  if (sheets.length) {
    const results: store.SheetResult[] = [];
    for (const a of sheets) {
      try {
        const bytes = await ctx.box.attachment(ctx.credentials, m.id, a.id, ctx.deps);
        const r = await captureReply(orgKey, round.id, { name: a.name, bytes }, rfq.id);
        results.push({ file: a.name, priced: r.priced, lines: r.lines, unmatched: r.unmatched });
      } catch (error) {
        if (!(error instanceof OrderingError || error instanceof ConnectorError)) console.error("Reading an emailed sheet failed", error);
        results.push({ file: a.name, error: error instanceof OrderingError || error instanceof ConnectorError ? error.message : "Sawwi couldn't read this file." });
      }
    }
    await store.setMailResults(orgKey, m.id, results);
    return { sheets: results.filter((r) => !r.error).length, ai: false };
  }
  // 2. Prices in the body: only when the text names a line we asked about, and once per message.
  const lines = round.rfq!.lines;
  const text = ownText(m.text);
  const mentions = lines.some((l) => text.toUpperCase().includes(l.itemNo.toUpperCase()) || text.toUpperCase().includes(lineRef(rfq.code, l.no)));
  if (!mentions || !/\d/.test(text)) return { sheets: 0, ai: false };
  const refused = await aiRefusal(orgKey, ctx.reader);
  if (refused) {
    await store.setMailAi(orgKey, m.id, { status: "refused", quotes: [], notes: refused, model: "" });
    return { sheets: 0, ai: false, note: `${rfq.name}: ${refused}` };
  }
  try {
    const reading = await ctx.reader(text, lines, rfq.code);
    if (reading.usage) await logUsage(null, "supplier_price_email", reading.usage, orgKey);
    const settings = await getSettings(orgKey);
    const { quotes } = quotesFromReply(replyFromPrices(reading.prices, rfq.code), lines, { code: rfq.code, currency: rfq.currency || settings.currency, file: `Email: ${m.subject}`.slice(0, 200) });
    const status = reading.prices.is_price_reply && quotes.length ? "read" : "not_prices";
    await store.setMailAi(orgKey, m.id, { status, quotes: quotes.map((q) => ({ ...q, source: "ai" })), notes: reading.prices.notes.slice(0, 1000), model: reading.model });
    return { sheets: 0, ai: true };
  } catch (error) {
    const usage = (error as { usage?: import("@/lib/mapping/llm").LlmUsage }).usage;
    if (usage) await logUsage(null, "supplier_price_email", usage, orgKey);
    if (!(error instanceof MailReadError)) console.error("AI reading of a supplier email failed", error);
    await store.setMailAi(orgKey, m.id, { status: "failed", quotes: [], notes: "The AI couldn't read this email. Type the prices in on the supplier's row.", model: "" });
    return { sheets: 0, ai: true };
  }
}

/** Why the AI may not read an email now, or undefined. The demo's reader is a stand-in and costs nothing. */
async function aiRefusal(orgKey: string, reader: MailReader): Promise<string | undefined> {
  if (reader === demoMailReader) return undefined;
  if (reader === readMailWithAi && !process.env.ANTHROPIC_API_KEY) return "AI reading isn't switched on for this server, so prices written in the email weren't read. Type them in on the supplier's row.";
  const overPlan = await planBlock(orgKey, "ai_read");
  if (overPlan) return overPlan.message;
  if ((await store.aiMailReadsSince(orgKey, new Date(Date.now() - 86_400_000).toISOString())) >= AI_MAIL_DAILY_LIMIT) return `This workspace read ${AI_MAIL_DAILY_LIMIT} supplier emails with AI in the last 24 hours. Type the prices in, or try again later.`;
  return undefined;
}

/** A person checked the AI's reading of an email and uses its prices: they become the supplier's quotes for those lines. */
export async function useEmailPrices(orgKey: string, messageId: string, by: string | null): Promise<number> {
  const m = await store.getMail(orgKey, messageId);
  if (!m?.ai || m.ai.status !== "read" || !m.rfqId) throw new OrderingError("There are no prices from that email to use.");
  if (m.ai.appliedAt) throw new OrderingError("Those prices are in already.");
  await store.setQuotes(orgKey, m.rfqId, m.ai.quotes.map((q) => ({ lineNo: q.lineNo, quote: { ...q, source: "ai" } })));
  await store.setMailAi(orgKey, messageId, { ...m.ai, appliedAt: new Date().toISOString(), appliedBy: by });
  return m.ai.quotes.length;
}

// ─── Drafts ────────────────────────────────────────────────────────────────

const OPEN: Draft["status"][] = ["draft", "failed", "sending"];
const sign = (sender: { name: string; workspace: string }) => `Kind regards,\n${sender.name ? `${sender.name}\n` : ""}${sender.workspace}`;
const n = (x: number) => x.toLocaleString("en-US");

/** The last message in a thread, to reply to it (threading headers). */
async function lastIn(orgKey: string, supplierId: string, threadId: string | null): Promise<StoredMail | undefined> {
  if (!threadId) return undefined;
  return (await store.mailFor(orgKey, [supplierId])).find((m) => m.threadId === threadId);
}

export type DraftSender = { name: string; workspace: string; userId: string | null };

// ─── AI-written text (D-120) ───────────────────────────────────────────────

export const AI_DRAFT_DAILY_LIMIT = 200;

/** Tests pass `writer` (or null for templates only); otherwise the demo's sample writer, the AI, or none. */
export type DraftOptions = { writer?: DraftWriter | null };

async function writerFor(orgKey: string, opts: DraftOptions): Promise<{ writer: DraftWriter | null; note: string | null }> {
  if (opts.writer !== undefined) return { writer: opts.writer, note: null };
  if (isDemoOrg(orgKey)) return { writer: demoDraftWriter, note: null };
  if (!process.env.ANTHROPIC_API_KEY) return { writer: null, note: null };
  const overPlan = await planBlock(orgKey, "ai_read");
  if (overPlan) return { writer: null, note: overPlan.message };
  if ((await store.aiDraftsSince(orgKey, new Date(Date.now() - 86_400_000).toISOString())) >= AI_DRAFT_DAILY_LIMIT)
    return { writer: null, note: `This workspace had ${AI_DRAFT_DAILY_LIMIT} AI drafts in the last 24 hours, so this is the template.` };
  return { writer: writeDraftWithAi, note: null };
}

/** One call; the AI's body only if it passes the facts check, else the template with the reason. */
async function compose(orgKey: string, facts: DraftFacts, template: string, opts: DraftOptions): Promise<{ body: string; author: store.DraftAuthor; aiNote: string | null }> {
  const { writer, note } = await writerFor(orgKey, opts);
  if (!writer) return { body: template, author: "template", aiNote: note };
  try {
    const w = await writer({ facts, template });
    if (w.usage) await logUsage(null, "supplier_email_draft", w.usage, orgKey);
    const problems = checkDraft(w.body, facts);
    if (problems.length) return { body: template, author: "template", aiNote: `The AI's draft was set aside (${problems.join(" ")}), so this is the template.` };
    return { body: w.body, author: w.model === "demo" ? "demo" : "ai", aiNote: null };
  } catch (error) {
    const usage = (error as { usage?: import("@/lib/mapping/llm").LlmUsage }).usage;
    if (usage) await logUsage(null, "supplier_email_draft", usage, orgKey);
    if (!(error instanceof DraftWriteError)) console.error("AI drafting failed", error);
    return { body: template, author: "template", aiNote: "The AI couldn't write this draft, so this is the template." };
  }
}

/** The thread so far with this supplier, oldest first, each message's own words only (quoted earlier text cut off). */
async function threadOf(orgKey: string, supplierId: string, threadId: string | null): Promise<NonNullable<DraftFacts["thread"]>> {
  if (!threadId) return [];
  const msgs = (await store.mailFor(orgKey, [supplierId])).filter((m) => m.threadId === threadId).sort((a, b) => a.sentAt.localeCompare(b.sentAt));
  return msgs.slice(-4).map((m) => ({ from: m.outgoing ? "us" : "supplier", text: ownText(m.body).slice(0, 1500) }));
}

/** Arabic when the supplier writes in Arabic (this thread first, else their latest message), else English. */
async function languageOf(orgKey: string, supplierId: string, threadId: string | null): Promise<"en" | "ar"> {
  const theirs = (await store.mailFor(orgKey, [supplierId], 20)).filter((m) => !m.outgoing);
  const sample = theirs.find((m) => threadId && m.threadId === threadId) ?? theirs[0];
  return sample && looksArabic(ownText(sample.body)) ? "ar" : "en";
}

type NewDraft = Parameters<typeof store.insertDraft>[1];

/** Saves a draft with the AI's text when it passes, the template otherwise; the template and facts are kept beside it. */
async function saveDraft(orgKey: string, d: NewDraft, facts: DraftFacts, opts: DraftOptions): Promise<Draft> {
  const text = await compose(orgKey, facts, d.body, opts);
  return store.insertDraft(orgKey, { ...d, body: text.body, author: text.author, aiNote: text.aiNote, templateBody: d.body, facts });
}

/** Price requests not sent yet, one draft each, with the supplier's RFQ sheet. */
export async function draftPriceRequests(orgKey: string, roundId: string, sender: DraftSender, opts: DraftOptions = {}): Promise<{ drafted: number; noEmail: string[] }> {
  const round = await roundOrFail(orgKey, roundId);
  const [rfqs, drafts] = await Promise.all([store.listRfqs(orgKey, roundId), store.listDrafts(orgKey, roundId)]);
  const units = round.rfq!.lines.reduce((a, l) => a + l.qty, 0);
  let drafted = 0;
  const noEmail: string[] = [];
  for (const r of rfqs.filter((x) => x.status === "draft" && !drafts.some((d) => d.rfqId === x.id && d.kind === "rfq" && OPEN.includes(d.status)))) {
    if (!r.emails.length) {
      noEmail.push(r.name);
      continue;
    }
    const file = rfqFileName(round, r);
    const facts: DraftFacts = {
      kind: "rfq",
      workspace: sender.workspace,
      senderName: sender.name,
      signature: sign(sender),
      supplier: r.name,
      language: await languageOf(orgKey, r.supplierId, null),
      roundDate: round.roundDate,
      code: r.code,
      attachment: file,
      lines: round.rfq!.lines.map((l) => ({ ref: lineRef(r.code, l.no), itemNo: l.itemNo, description: l.description, location: l.location, qty: l.qty })),
    };
    await saveDraft(
      orgKey,
      {
        roundId,
        supplierId: r.supplierId,
        rfqId: r.id,
        confirmationId: null,
        kind: "rfq",
        to: r.emails,
        subject: `Price request ${r.code} from ${sender.workspace} (${round.roundDate})`,
        body: `Dear ${r.name},\n\nPlease send us your prices for the ${n(round.rfq!.lines.length)} lines (${n(units)} units) in the attached sheet, ${file}.\n\nFill in the yellow columns (unit price, currency, the quantity you can supply, your minimum order and until when the price holds) and reply to this email with the sheet attached. Please leave the Line ref column as it is.\n\n${sign(sender)}`,
        attachment: { kind: "rfq", rfqId: r.id, name: file },
        threadId: null,
        inReplyTo: null,
        createdBy: sender.userId,
      },
      facts,
      opts,
    );
    drafted++;
  }
  return { drafted, noEmail };
}

/** A reminder in the price request's thread for every supplier who was asked and hasn't priced every line. */
export async function draftFollowUps(orgKey: string, roundId: string, sender: DraftSender, opts: DraftOptions = {}): Promise<{ drafted: number }> {
  const round = await roundOrFail(orgKey, roundId);
  const [rfqs, drafts, quotes] = await Promise.all([store.listRfqs(orgKey, roundId), store.listDrafts(orgKey, roundId), store.quotesForRound(orgKey, roundId)]);
  let drafted = 0;
  for (const r of rfqs.filter((x) => x.sentAt && x.emails.length && !drafts.some((d) => d.rfqId === x.id && d.kind === "follow_up" && OPEN.includes(d.status)))) {
    const priced = new Set(quotes.filter((q) => q.rfqId === r.id).map((q) => q.lineNo));
    const missing = round.rfq!.lines.filter((l) => !priced.has(l.no));
    if (missing.length === 0) continue;
    const last = await lastIn(orgKey, r.supplierId, r.threadId);
    const list = missing.map((l) => `- ${lineRef(r.code, l.no)} ${l.itemNo} ${l.description} (${l.location || "no location"}): ${n(l.qty)}`).join("\n");
    const facts: DraftFacts = {
      kind: "follow_up",
      workspace: sender.workspace,
      senderName: sender.name,
      signature: sign(sender),
      supplier: r.name,
      language: await languageOf(orgKey, r.supplierId, r.threadId),
      roundDate: round.roundDate,
      code: r.code,
      lines: missing.map((l) => ({ ref: lineRef(r.code, l.no), itemNo: l.itemNo, description: l.description, location: l.location, qty: l.qty })),
      thread: await threadOf(orgKey, r.supplierId, r.threadId),
    };
    await saveDraft(
      orgKey,
      {
        roundId,
        supplierId: r.supplierId,
        rfqId: r.id,
        confirmationId: null,
        kind: "follow_up",
        to: r.emails,
        subject: last ? (last.subject.startsWith("Re:") ? last.subject : `Re: ${last.subject}`) : `Re: Price request ${r.code} from ${sender.workspace} (${round.roundDate})`,
        body: `Dear ${r.name},\n\n${priced.size ? "Thank you for your prices. We still need" : "We haven't had your prices yet for"} ${missing.length === 1 ? "this line" : `these ${missing.length} lines`}:\n\n${list}\n\nCould you send them today, in the sheet or in a reply to this email? If you can't supply a line, please say so.\n\n${sign(sender)}`,
        attachment: null,
        threadId: r.threadId,
        inReplyTo: last?.rfcId ?? null,
        createdBy: sender.userId,
      },
      facts,
      opts,
    );
    drafted++;
  }
  return { drafted };
}

/** An order email for every confirmed order not sent yet, with its order sheet, in the price request's thread. */
export async function draftOrders(orgKey: string, roundId: string, sender: DraftSender, opts: DraftOptions = {}): Promise<{ drafted: number; noEmail: string[] }> {
  const round = await roundOrFail(orgKey, roundId);
  const [view, rfqs, drafts] = await Promise.all([allocationView(orgKey, round), store.listRfqs(orgKey, roundId), store.listDrafts(orgKey, roundId)]);
  let drafted = 0;
  const noEmail: string[] = [];
  for (const g of view.groups.filter((x) => x.confirmation?.current && !x.confirmation.sentAt)) {
    const c = g.confirmation!;
    if (drafts.some((d) => d.confirmationId === c.id && d.kind === "order" && OPEN.includes(d.status) && d.attachment?.kind === "po" && d.attachment.hash === c.hash)) continue;
    const r = rfqs.find((x) => x.id === g.rfqId)!;
    if (!r.emails.length) {
      noEmail.push(r.name);
      continue;
    }
    const last = await lastIn(orgKey, r.supplierId, r.threadId);
    const total = `${g.currency} ${g.value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const facts: DraftFacts = {
      kind: "order",
      workspace: sender.workspace,
      senderName: sender.name,
      signature: sign(sender),
      supplier: r.name,
      language: await languageOf(orgKey, r.supplierId, r.threadId),
      roundDate: round.roundDate,
      code: r.code,
      poRef: c.poRef,
      location: g.location,
      attachment: g.fileName,
      lines: g.lines.map((l) => ({ ref: lineRef(r.code, l.lineNo), itemNo: l.itemNo, description: l.description, location: g.location, qty: l.qty, unitPrice: l.unitPrice, currency: l.currency })),
      total: { currency: g.currency, value: g.value },
      thread: await threadOf(orgKey, r.supplierId, r.threadId),
    };
    await saveDraft(
      orgKey,
      {
        roundId,
        supplierId: r.supplierId,
        rfqId: r.id,
        confirmationId: c.id,
        kind: "order",
        to: r.emails,
        subject: `Purchase order ${c.poRef} from ${sender.workspace}${g.location ? ` (${g.location})` : ""}`,
        body: `Dear ${r.name},\n\nThank you for your prices. Please supply the ${g.lines.length} line${g.lines.length === 1 ? "" : "s"} in the attached order sheet, ${g.fileName}${g.location ? `, for delivery to ${g.location}` : ""}, at the prices you quoted: ${total} in all.\n\nOur PO ref is ${c.poRef}. Please quote it on your delivery note and invoice, and reply to confirm, or to tell us of any line you can't supply in full.\n\n${sign(sender)}`,
        attachment: { kind: "po", confirmationId: c.id, hash: c.hash, name: g.fileName },
        threadId: r.threadId,
        inReplyTo: last?.rfcId ?? null,
        createdBy: sender.userId,
      },
      facts,
      opts,
    );
    drafted++;
  }
  return { drafted, noEmail };
}

/** A reply to one message, in its thread: written by the AI from the thread and the round's facts, or a blank template. */
export async function draftReply(orgKey: string, messageId: string, sender: DraftSender, opts: DraftOptions = {}): Promise<Draft> {
  const m = await store.getMail(orgKey, messageId);
  if (!m || !m.supplierId) throw new OrderingError("That email isn't from one of your suppliers.");
  const roundId = m.roundId;
  if (!roundId) throw new OrderingError("That email isn't part of a round; reply from Gmail.");
  const round = await roundOrFail(orgKey, roundId);
  const rfq = (await store.listRfqs(orgKey, roundId)).find((r) => r.supplierId === m.supplierId);
  const quotes = rfq ? (await store.quotesForRound(orgKey, roundId)).filter((q) => q.rfqId === rfq.id) : [];
  const facts: DraftFacts = {
    kind: "reply",
    workspace: sender.workspace,
    senderName: sender.name,
    signature: sign(sender),
    supplier: rfq?.name ?? m.fromName ?? m.from,
    language: looksArabic(ownText(m.body)) ? "ar" : await languageOf(orgKey, m.supplierId, m.threadId),
    roundDate: round.roundDate,
    code: rfq?.code,
    lines: rfq
      ? round.rfq!.lines.map((l) => {
          const q = quotes.find((x) => x.lineNo === l.no);
          return { ref: lineRef(rfq.code, l.no), itemNo: l.itemNo, description: l.description, location: l.location, qty: l.qty, ...(q ? { unitPrice: q.unitPrice, currency: q.currency } : {}) };
        })
      : [],
    thread: await threadOf(orgKey, m.supplierId, m.threadId),
  };
  return saveDraft(
    orgKey,
    {
      roundId,
      supplierId: m.supplierId,
      rfqId: rfq?.id ?? null,
      confirmationId: null,
      kind: "reply",
      to: m.outgoing ? m.to : [m.from],
      subject: m.subject.startsWith("Re:") ? m.subject : `Re: ${m.subject}`,
      body: `Dear ${m.fromName || rfq?.name || "Sir or Madam"},\n\n\n\n${sign(sender)}`,
      attachment: null,
      threadId: m.threadId,
      inReplyTo: m.rfcId || null,
      createdBy: sender.userId,
    },
    facts,
    opts,
  );
}

/** Puts the template's text back on a draft still waiting (D-120). */
export async function useTemplate(orgKey: string, id: string) {
  const d = await store.getDraft(orgKey, id);
  if (!d || (d.status !== "draft" && d.status !== "failed")) throw new OrderingError("That draft can't be changed any more.");
  if (!d.templateBody) throw new OrderingError("This draft is the template already.");
  await store.setDraftBody(orgKey, id, d.templateBody, "template", null);
}

/** Rewrites a draft with the team's instruction ("more formal", "ask for delivery by Thursday"): one AI call, the same facts check. On failure the text stays as it was. */
export async function rewriteDraft(orgKey: string, id: string, instruction: string, opts: DraftOptions = {}) {
  const d = await store.getDraft(orgKey, id);
  if (!d || (d.status !== "draft" && d.status !== "failed")) throw new OrderingError("That draft can't be changed any more.");
  const ask = instruction.replace(/\s+/g, " ").trim().slice(0, 300);
  if (!ask) throw new OrderingError("Say how to change it, e.g. \"more formal\".");
  if (!d.facts) throw new OrderingError("This draft was made before AI drafting; draft it again to rewrite it.");
  const { writer, note } = await writerFor(orgKey, opts);
  if (!writer) throw new OrderingError(note ?? "AI drafting isn't switched on for this server.");
  let w: Awaited<ReturnType<DraftWriter>>;
  try {
    w = await writer({ facts: d.facts, template: d.templateBody ?? d.body, instruction: ask, current: d.body });
  } catch (error) {
    const usage = (error as { usage?: import("@/lib/mapping/llm").LlmUsage }).usage;
    if (usage) await logUsage(null, "supplier_email_draft", usage, orgKey);
    throw new OrderingError("The AI couldn't rewrite it; the draft is unchanged.");
  }
  if (w.usage) await logUsage(null, "supplier_email_draft", w.usage, orgKey);
  const problems = checkDraft(w.body, d.facts, ask);
  if (problems.length) throw new OrderingError(`The rewrite was set aside (${problems.join(" ")}); the draft is unchanged.`);
  await store.setDraftBody(orgKey, id, w.body, w.model === "demo" ? "demo" : "ai", null);
}

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

export async function editDraft(orgKey: string, id: string, input: { to?: unknown; subject?: unknown; body?: unknown }) {
  const d = await store.getDraft(orgKey, id);
  if (!d || d.status !== "draft") throw new OrderingError("That draft can't be changed any more.");
  const to = (Array.isArray(input.to) ? input.to.map(String) : String(input.to ?? d.to.join(", ")).split(/[,;\s]+/)).map((e) => e.trim()).filter(Boolean);
  const bad = to.find((e) => !EMAIL.test(e));
  if (bad || to.length === 0) throw new OrderingError(bad ? `${bad} isn't an email address.` : "Add at least one recipient.");
  const subject = String(input.subject ?? d.subject).replace(/[\r\n]+/g, " ").trim().slice(0, 300);
  if (!subject) throw new OrderingError("Give it a subject.");
  await store.editDraft(orgKey, id, { to: to.slice(0, 10), subject, body: String(input.body ?? d.body).slice(0, 20_000) });
}

export async function discardDraft(orgKey: string, id: string) {
  const d = await store.getDraft(orgKey, id);
  if (!d) throw new OrderingError("That draft no longer exists.");
  await store.finishDraft(orgKey, id, { status: "discarded" });
}

/**
 * The one way a draft leaves Sawwi: a person approves it. Its file is made now, so it matches the
 * round as it stands (an order whose lines changed since it was drafted is refused), and it goes
 * from the approver's own mailbox (D-115), in the supplier's thread when that thread is in their
 * mailbox; otherwise as a new thread that still answers the supplier's message (In-Reply-To), so
 * the supplier's mail client keeps it together. Then the price request or order counts as sent,
 * and the draft records who sent it, from which address.
 */
export async function approveAndSend(orgKey: string, id: string, by: string | null, opts: { deps?: ConnectorDeps; reader?: MailReader } = {}): Promise<{ threadId: string }> {
  const d = await store.getDraft(orgKey, id);
  if (!d) throw new OrderingError("That draft no longer exists.");
  if (d.status === "sent") throw new OrderingError("That draft was sent already.");
  if (d.status === "discarded") throw new OrderingError("That draft was discarded.");
  let attachment: { filename: string; contentType: string; data: Uint8Array } | undefined;
  if (d.attachment?.kind === "rfq") {
    const out = await exportRfq(orgKey, d.attachment.rfqId);
    if (!out) throw new OrderingError("That price request no longer exists.");
    attachment = { filename: out.name, contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", data: new Uint8Array(out.data) };
  } else if (d.attachment?.kind === "po") {
    const c = await store.getConfirmation(orgKey, d.attachment.confirmationId);
    const out = c && c.hash === d.attachment.hash ? await exportOrder(orgKey, c.id) : undefined;
    if (!out) throw new OrderingError("This order changed since it was drafted. Confirm it again on Send orders, then draft its email again.");
    attachment = { filename: out.name, contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", data: new Uint8Array(out.data) };
  }
  const { source, box, credentials, deps } = await mailbox(orgKey, by, opts.deps);
  const threadId = d.threadId && (await store.threadInMailbox(orgKey, source.connectionId, d.threadId)) ? d.threadId : undefined;
  if (!(await store.claimDraft(orgKey, id, by))) throw new OrderingError("That draft is being sent already.");
  let sent: { id: string; threadId: string };
  try {
    const raw = buildRaw({ to: d.to, subject: d.subject, text: d.body, inReplyTo: d.inReplyTo ?? undefined, attachments: attachment ? [attachment] : [] });
    sent = await box.send(credentials, toBase64Url(raw), threadId, deps);
  } catch (error) {
    const message = error instanceof ConnectorError ? error.message : "The mailbox didn't take it. Try again.";
    if (!(error instanceof ConnectorError)) console.error("Sending a draft failed", error);
    await store.finishDraft(orgKey, id, { status: "failed", error: message });
    throw new OrderingError(message);
  }
  await store.finishDraft(orgKey, id, { status: "sent", messageId: sent.id, threadId: sent.threadId, connectionId: source.connectionId, from: source.address });
  if (d.rfqId) {
    const rfq = await store.getRfq(orgKey, d.rfqId);
    if (rfq && !rfq.threadId) await store.setRfqThread(orgKey, rfq.id, sent.threadId);
    if (d.kind === "rfq") await store.markSent(orgKey, d.rfqId, "email");
  }
  if (d.kind === "order" && d.confirmationId) await store.markConfirmationSent(orgKey, d.confirmationId, "email");
  return { threadId: sent.threadId };
}

// ─── The view ──────────────────────────────────────────────────────────────

export type ThreadView = { threadId: string; subject: string; inRound: boolean; latest: string; messages: (Omit<StoredMail, "body"> & { body: string })[] };
export type SupplierMail = { supplierId: string; rfqId: string; name: string; vendorNo: string; emails: string[]; threads: ThreadView[] };
export type MailView = {
  /** AI drafting (D-120): on, the demo's sample writer, or off (templates only). */
  aiDrafts: "on" | "demo" | "off";
  source: MailSource | null;
  drafts: (Draft & { supplier: string; sentBy: string })[]; suppliers: SupplierMail[]; lines: RfqLine[]; codes: Record<string, string> };

/** The round's drafts (shared by the team) and this user's own threads with its suppliers (D-115). */
export async function mailView(orgKey: string, round: Round, userId: string | null): Promise<MailView> {
  const source = await mailSource(orgKey, userId);
  const aiDrafts = isDemoOrg(orgKey) ? "demo" : process.env.ANTHROPIC_API_KEY ? "on" : "off";
  if (!round.rfq) return { aiDrafts, source, drafts: [], suppliers: [], lines: [], codes: {} };
  const [rfqs, drafts] = await Promise.all([store.listRfqs(orgKey, round.id), store.listDrafts(orgKey, round.id)]);
  const mail = source ? await store.mailFor(orgKey, rfqs.map((r) => r.supplierId), 300, source.connectionId) : [];
  const suppliers = rfqs.map((r) => {
    const mine = mail.filter((m) => m.supplierId === r.supplierId);
    const byThread = new Map<string, StoredMail[]>();
    for (const m of mine) byThread.set(m.threadId, [...(byThread.get(m.threadId) ?? []), m]);
    const threads = [...byThread.entries()]
      .map(([threadId, ms]) => {
        const sorted = ms.sort((a, b) => a.sentAt.localeCompare(b.sentAt));
        return { threadId, subject: sorted[0].subject, inRound: sorted.some((m) => m.roundId === round.id), latest: sorted[sorted.length - 1].sentAt, messages: sorted.map((m) => ({ ...m, body: m.body.slice(0, 6000) })) };
      })
      .sort((a, b) => Number(b.inRound) - Number(a.inRound) || b.latest.localeCompare(a.latest))
      .slice(0, 8);
    return { supplierId: r.supplierId, rfqId: r.id, name: r.name, vendorNo: r.vendorNo, emails: r.emails, threads };
  });
  const name = new Map(rfqs.map((r) => [r.supplierId, r.name]));
  const senders = new Map<string, string>();
  for (const uid of new Set(drafts.map((d) => d.approvedBy).filter((x): x is string => Boolean(x)))) senders.set(uid, (await getUser(uid))?.name || "a teammate");
  return {
    aiDrafts,
    source,
    drafts: drafts
      .filter((d) => d.status !== "discarded")
      .map((d) => ({ ...d, supplier: name.get(d.supplierId) ?? "", sentBy: d.approvedBy ? (d.approvedBy === userId ? "you" : (senders.get(d.approvedBy) ?? "a teammate")) : "" })),
    suppliers,
    lines: round.rfq.lines,
    codes: Object.fromEntries(rfqs.map((r) => [r.id, r.code])),
  };
}
