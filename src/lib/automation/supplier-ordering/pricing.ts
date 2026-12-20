import { currentTarget, masterData } from "@/lib/automation/purchase-invoices/service";
import { getMasterData } from "@/lib/automation/purchase-invoices/store";
import { isDemoOrg } from "@/lib/demo/demo";
import { EmailError, sendEmail, type OutgoingEmail, type SendResult } from "@/lib/email/send";
import { rfqEmail } from "@/lib/email/templates";
import { parseUpload, UnsupportedFileError } from "@/lib/files/parse";
import { pricesWorkbook, rfqWorkbook } from "./excel";
import { fileName, shortName } from "./files";
import { lineRef, parseReply, possessive, quoteNotes, quotesFromReply, ReplyParseError, rfqCode, rfqLines, type Quote, type QuoteNote, type RfqLine } from "./rfq";
import { getSettings, MAX_DEMAND_BYTES, OrderingError } from "./service";
import * as store from "./store";
import type { Rfq, Round, Supplier } from "./store";

// Supplier ordering, step 2 "Ask for prices" (D-109, D-112): the supplier list, a price request
// per supplier with the round's lines frozen, its sheet (download or email), and the replies
// back in as quotes: a returned sheet, or prices typed in. Nothing here talks to the ERP except
// reading its vendor list (cached master data) to add suppliers.

// ─── Suppliers ─────────────────────────────────────────────────────────────

// The demo's suppliers: the mock Business Central's vendors (D-29), with made-up addresses (the demo sends no email).
const DEMO_SUPPLIERS: Omit<Supplier, "id">[] = [
  { vendorNo: "V0001", name: "Coolbreeze Air Systems Co.", shortName: "Coolbreeze", emails: ["quotes@coolbreeze.example"], currency: "SAR", active: true },
  { vendorNo: "V0002", name: "Gulf Lighting Supplies", shortName: "GulfLighting", emails: ["sales@gulflighting.example"], currency: "SAR", active: true },
  { vendorNo: "V0003", name: "Al Noor Packaging Materials", shortName: "AlNoor", emails: ["orders@alnoor.example"], currency: "USD", active: true },
];

export async function listSuppliers(orgKey: string): Promise<Supplier[]> {
  const list = await store.listSuppliers(orgKey);
  if (list.length || !isDemoOrg(orgKey)) return list;
  for (const s of DEMO_SUPPLIERS) await store.saveSupplier(orgKey, s);
  return store.listSuppliers(orgKey);
}

/** The ERP's vendors, to pick suppliers from: the purchase invoice target's master data, cached. */
export async function vendorOptions(orgKey: string): Promise<{ number: string; name: string; currency: string }[]> {
  const target = await currentTarget(orgKey);
  if (!target) return [];
  let md;
  try {
    md = await masterData(orgKey, target.connectionId);
  } catch {
    md = await getMasterData(orgKey, target.connectionId);
  }
  return (md?.vendors ?? []).map((v) => ({ number: v.number, name: v.name, currency: v.currency || md?.lcy || "" }));
}

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

export type SupplierInput = { vendorNo?: unknown; name?: unknown; shortName?: unknown; emails?: unknown; currency?: unknown; active?: unknown };

export function cleanSupplier(input: SupplierInput): Omit<Supplier, "id"> {
  const vendorNo = String(input.vendorNo ?? "").trim();
  const name = String(input.name ?? "").trim().slice(0, 100);
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,19}$/.test(vendorNo)) throw new OrderingError("The vendor no. is the supplier's number in Business Central: letters, digits and hyphens, up to 20.");
  if (!name) throw new OrderingError("Give the supplier's name.");
  const emails = (Array.isArray(input.emails) ? input.emails.map(String) : String(input.emails ?? "").split(/[,;\s]+/)).map((e) => e.trim()).filter(Boolean);
  const bad = emails.find((e) => !EMAIL.test(e));
  if (bad) throw new OrderingError(`${bad} isn't an email address.`);
  if (emails.length > 5) throw new OrderingError("Up to five email addresses per supplier.");
  const currency = String(input.currency ?? "").trim().toUpperCase();
  if (currency && !/^[A-Z]{3}$/.test(currency)) throw new OrderingError("The currency is a three-letter code, such as SAR or USD.");
  const short = String(input.shortName ?? "").replace(/[^A-Za-z0-9]/g, "").slice(0, 20);
  return { vendorNo, name, shortName: short || shortName(name), emails, currency, active: input.active !== false };
}

export async function saveSupplier(orgKey: string, input: SupplierInput): Promise<Supplier> {
  const s = await store.saveSupplier(orgKey, cleanSupplier(input));
  await store.syncUnsentRfqs(orgKey, s);
  return s;
}

// ─── Asking for prices ─────────────────────────────────────────────────────

async function uniqueCode(orgKey: string): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const code = rfqCode();
    if (!(await store.codeTaken(orgKey, code))) return code;
  }
  throw new OrderingError("Couldn't make a price request code. Try again.");
}

async function gtins(orgKey: string): Promise<Map<string, string>> {
  const target = await currentTarget(orgKey);
  const md = target ? await getMasterData(orgKey, target.connectionId) : undefined;
  return new Map((md?.items ?? []).filter((i) => i.gtin).map((i) => [i.number.toUpperCase(), i.gtin]));
}

async function roundOrFail(orgKey: string, roundId: string): Promise<Round> {
  const round = await store.getRound(orgKey, roundId);
  if (!round) throw new OrderingError("That round no longer exists.");
  return round;
}

/**
 * Freezes what's left to order as the round's price-request lines, and makes a price request
 * for every active supplier. Asking again changes nothing: a new demand file starts a new round.
 */
export async function askForPrices(orgKey: string, roundId: string): Promise<{ round: Round; rfqs: Rfq[] }> {
  const round = await roundOrFail(orgKey, roundId);
  if (round.status === "pricing" && round.rfq) return { round, rfqs: await store.listRfqs(orgKey, roundId) };
  const suppliers = (await listSuppliers(orgKey)).filter((s) => s.active);
  if (suppliers.length === 0) throw new OrderingError("Add the suppliers to ask first (Suppliers, below).");
  const snapshot = rfqLines(round.result.lines, await gtins(orgKey));
  if (snapshot.lines.length === 0) throw new OrderingError("Nothing is left to order in this round, so there's nothing to price.");
  await store.startPricing(orgKey, roundId, snapshot);
  for (const s of suppliers) await store.addRfq(orgKey, roundId, s, await uniqueCode(orgKey));
  return { round: (await store.getRound(orgKey, roundId))!, rfqs: await store.listRfqs(orgKey, roundId) };
}

/** Adds a supplier to a round that's already asking for prices (one added to the list later). */
export async function addSupplierToRound(orgKey: string, roundId: string, supplierId: string): Promise<Rfq> {
  const round = await roundOrFail(orgKey, roundId);
  if (round.status !== "pricing") throw new OrderingError("Ask for prices first.");
  const s = (await store.listSuppliers(orgKey)).find((x) => x.id === supplierId);
  if (!s) throw new OrderingError("That supplier is no longer on the list.");
  return store.addRfq(orgKey, roundId, s, await uniqueCode(orgKey));
}

async function rfqOrFail(orgKey: string, rfqId: string): Promise<{ rfq: Rfq; round: Round; lines: RfqLine[] }> {
  const rfq = await store.getRfq(orgKey, rfqId);
  if (!rfq) throw new OrderingError("That price request no longer exists.");
  const round = await roundOrFail(orgKey, rfq.roundId);
  return { rfq, round, lines: round.rfq?.lines ?? [] };
}

export const rfqFileName = (round: Pick<Round, "roundDate" | "seq">, rfq: Pick<Rfq, "vendorNo" | "name" | "shortName">) =>
  fileName("RFQ", { date: round.roundDate, seq: round.seq, supplier: { vendorNo: rfq.vendorNo, name: rfq.name, short: rfq.shortName } });

export async function exportRfq(orgKey: string, rfqId: string): Promise<{ name: string; data: ArrayBuffer } | undefined> {
  if (!(await store.getRfq(orgKey, rfqId))) return undefined;
  const { rfq, round, lines } = await rfqOrFail(orgKey, rfqId);
  const settings = await getSettings(orgKey);
  return {
    name: rfqFileName(round, rfq),
    data: await rfqWorkbook({ code: rfq.code, supplier: rfq.name, vendorNo: rfq.vendorNo, roundDate: round.roundDate, currency: rfq.currency || settings.currency, lines }),
  };
}

/** "I sent it myself": the sheet went out from their own mailbox. */
export async function markSent(orgKey: string, rfqId: string) {
  await rfqOrFail(orgKey, rfqId);
  await store.markSent(orgKey, rfqId, "download");
}

/** Why a "Sent it myself" can't be undone, or null when it can (D-117). The store enforces the same. */
export function undoSentBlock(r: Pick<Rfq, "sentAt" | "sentVia" | "status" | "repliedAt">, quotes: number, replies: number): string | null {
  if (!r.sentAt) return "It isn't marked as sent.";
  if (r.sentVia !== "download") return "Sawwi emailed this price request, so it can't be marked unsent.";
  if (r.status === "replied" || r.repliedAt || quotes > 0) return "Prices are in already for this supplier, so it stays sent.";
  if (replies > 0) return "The supplier has replied already, so it stays sent.";
  return null;
}

/** Puts a price request marked "Sent it myself" by mistake back to not sent: only while nothing has come back. */
export async function undoSent(orgKey: string, rfqId: string) {
  const { rfq } = await rfqOrFail(orgKey, rfqId);
  const [quotes, mail] = await Promise.all([store.quotesForRound(orgKey, rfq.roundId), store.incomingMail(orgKey, rfq.roundId)]);
  const blocked = undoSentBlock(rfq, quotes.filter((q) => q.rfqId === rfq.id).length, mail.filter((m) => m.rfqId === rfq.id).length);
  if (blocked) throw new OrderingError(blocked);
  if (!(await store.unmarkSent(orgKey, rfqId))) throw new OrderingError("It changed meanwhile: look again.");
}

export type Sender = { name: string; email: string; workspace: string };

/**
 * Emails each price request with its sheet attached, from Sawwi with replies to the person who
 * sent it (D-112). Without a list, every request not sent yet that has an address. Sent one by
 * one, straight away: the idempotency key drops a double click, and a deliberate resend goes again.
 */
export async function emailRfqs(orgKey: string, roundId: string, sender: Sender, rfqIds?: string[], send: (e: OutgoingEmail) => Promise<SendResult> = sendEmail): Promise<{ sent: string[]; noEmail: string[] }> {
  if (isDemoOrg(orgKey)) throw new OrderingError("The live demo doesn't send email. Download the sheets instead, or sign up to email your suppliers.");
  const round = await roundOrFail(orgKey, roundId);
  if (!round.rfq) throw new OrderingError("Ask for prices first.");
  const all = await store.listRfqs(orgKey, roundId);
  const chosen = rfqIds ? all.filter((r) => rfqIds.includes(r.id)) : all.filter((r) => r.status === "draft");
  const units = round.rfq.lines.reduce((n, l) => n + l.qty, 0);
  const sent: string[] = [];
  const noEmail: string[] = [];
  for (const rfq of chosen) {
    if (rfq.emails.length === 0) {
      noEmail.push(rfq.name);
      continue;
    }
    const out = (await exportRfq(orgKey, rfq.id))!;
    const body = rfqEmail({ supplier: rfq.name, workspace: sender.workspace, sender: sender.name ? `${sender.name} <${sender.email}>` : sender.email, roundDate: round.roundDate, lines: round.rfq.lines.length, units, fileName: out.name, code: rfq.code });
    try {
      await send({ to: rfq.emails, replyTo: sender.email, ...body, attachments: [{ filename: out.name, content: Buffer.from(out.data).toString("base64") }], idempotencyKey: `rfq:${rfq.id}:${rfq.updatedAt}` });
    } catch (error) {
      if (error instanceof EmailError) throw new OrderingError(`The email to ${rfq.name} didn't go out (${error.message}).${sent.length ? ` ${sent.join(", ")} got theirs.` : ""}`);
      throw error;
    }
    await store.markSent(orgKey, rfq.id, "email");
    sent.push(rfq.name);
  }
  return { sent, noEmail };
}

export async function removeRfq(orgKey: string, rfqId: string) {
  await rfqOrFail(orgKey, rfqId);
  await store.removeRfq(orgKey, rfqId);
}

// ─── Replies ───────────────────────────────────────────────────────────────

export type ReplyResult = { rfq: Rfq; priced: number; lines: number; unmatched: number; noPrice: number; replaced: boolean };

async function applyReply(orgKey: string, round: Round, table: { headers: string[]; rows: string[][] }, file: string, rfqId?: string): Promise<ReplyResult> {
  if (!round.rfq) throw new OrderingError("Ask for prices first.");
  let reply;
  try {
    reply = parseReply(table);
  } catch (error) {
    if (error instanceof ReplyParseError) throw new OrderingError(`${file}: ${error.message}`);
    throw error;
  }
  const rfqs = await store.listRfqs(orgKey, round.id);
  if (reply.codes.length > 1) throw new OrderingError(`${file} has lines from more than one price request (${reply.codes.join(", ")}). Upload each supplier's sheet on its own.`);
  let rfq: Rfq | undefined;
  if (reply.codes.length === 1) {
    rfq = rfqs.find((r) => r.code === reply.codes[0]);
    if (!rfq) {
      const other = await store.rfqByCode(orgKey, reply.codes[0]);
      const otherRound = other && (await store.getRound(orgKey, other.roundId));
      throw new OrderingError(other ? `${file} is ${possessive(other.name)} reply to the price request of ${otherRound?.roundDate ?? "another round"}, not this round's.` : `${file}'s line refs (${reply.codes[0]}) aren't from a price request in this workspace.`);
    }
    if (rfqId && rfq.id !== rfqId) throw new OrderingError(`${file} is ${possessive(rfq.name)} sheet, not ${possessive(rfqs.find((r) => r.id === rfqId)?.name ?? "this supplier")}.`);
  } else if (rfqId) {
    rfq = rfqs.find((r) => r.id === rfqId);
  } else {
    // No line refs (the supplier copied the lines into their own file): the vendor no. in the file name.
    const byName = rfqs.filter((r) => file.toUpperCase().includes(`_${r.vendorNo.toUpperCase()}-`));
    if (byName.length === 1) rfq = byName[0];
  }
  if (!rfq) throw new OrderingError(`${file} has no line refs to tell whose reply it is. Use Upload reply on the supplier's row.`);
  const settings = await getSettings(orgKey);
  const { quotes, unmatched, noPrice } = quotesFromReply(reply, round.rfq.lines, { code: rfq.code, currency: rfq.currency || settings.currency, file });
  if (quotes.length === 0 && unmatched > 0) throw new OrderingError(`None of the rows in ${file} matched a line in ${possessive(rfq.name)} price request.`);
  const replaced = rfq.status === "replied";
  await store.replaceQuotes(orgKey, rfq.id, quotes, file);
  return { rfq: (await store.getRfq(orgKey, rfq.id))!, priced: quotes.length, lines: round.rfq.lines.length, unmatched, noPrice, replaced };
}

/** A returned sheet (xlsx or CSV): matched by line ref, then item no., then barcode. No AI. */
export async function captureReply(orgKey: string, roundId: string, file: { name: string; bytes: Uint8Array }, rfqId?: string): Promise<ReplyResult> {
  if (file.bytes.length > MAX_DEMAND_BYTES) throw new OrderingError("The file is over 4 MB.");
  const round = await roundOrFail(orgKey, roundId);
  let table;
  try {
    table = await parseUpload(file.name, file.bytes);
  } catch (error) {
    if (error instanceof UnsupportedFileError) throw new OrderingError(`${file.name}: ${error.message}`);
    throw error;
  }
  if (table.pdf) throw new OrderingError(`${file.name}: reading PDF quotes comes in a later release. Type the prices in on the supplier's row for now.`);
  return applyReply(orgKey, round, table, file.name.slice(0, 200), rfqId);
}

export type QuoteInput = { lineNo?: unknown; unitPrice?: unknown; currency?: unknown; qty?: unknown; moq?: unknown; validUntil?: unknown; remarks?: unknown };

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : NaN;
};

/** Prices typed in for one supplier; a blank price takes the line's quote away. */
export async function saveQuotes(orgKey: string, rfqId: string, rows: QuoteInput[]): Promise<void> {
  const { rfq, lines } = await rfqOrFail(orgKey, rfqId);
  const settings = await getSettings(orgKey);
  const known = new Set(lines.map((l) => l.no));
  const changes: { lineNo: number; quote: Quote | null }[] = [];
  for (const r of rows.slice(0, 2000)) {
    const lineNo = Number(r.lineNo);
    if (!known.has(lineNo)) continue;
    const unitPrice = num(r.unitPrice);
    if (unitPrice === null) {
      changes.push({ lineNo, quote: null });
      continue;
    }
    const qty = num(r.qty);
    const moq = num(r.moq);
    if (Number.isNaN(unitPrice) || unitPrice <= 0) throw new OrderingError(`Line ${lineNo}: the price is a number above 0.`);
    if (Number.isNaN(qty) || (qty !== null && qty < 0)) throw new OrderingError(`Line ${lineNo}: the quantity they can supply is a number.`);
    if (Number.isNaN(moq) || (moq !== null && moq < 0)) throw new OrderingError(`Line ${lineNo}: the minimum order is a number.`);
    const currency = String(r.currency ?? "").trim().toUpperCase() || rfq.currency || settings.currency;
    if (!/^[A-Z]{3}$/.test(currency)) throw new OrderingError(`Line ${lineNo}: the currency is a three-letter code.`);
    const validUntil = typeof r.validUntil === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.validUntil) ? r.validUntil : null;
    changes.push({ lineNo, quote: { lineNo, unitPrice, currency, qty, moq: moq || null, validUntil, remarks: String(r.remarks ?? "").slice(0, 300), source: "manual", file: null } });
  }
  await store.setQuotes(orgKey, rfqId, changes);
}

// The demo's sample replies: one per supplier, through the same reading as an uploaded sheet.
// Coolbreeze prices everything; Gulf Lighting is cheaper on lighting, short on one line and has
// an expired price; Al Noor prices in USD with a minimum above the need.
const BASE_PRICE: Record<string, number> = { "FAN-1200": 185, "LED-40": 42.5, "AC-18K": 1650, "CBL-25": 210 };

export async function loadSampleReplies(orgKey: string, roundId: string): Promise<ReplyResult[]> {
  if (!isDemoOrg(orgKey)) throw new OrderingError("The sample replies are for the demo store.");
  const round = await roundOrFail(orgKey, roundId);
  if (!round.rfq) throw new OrderingError("Ask for prices first.");
  const rfqs = await store.listRfqs(orgKey, roundId);
  const headers = ["Line ref", "Item No.", "Barcode", "Description", "Location", "Quantity", "Unit price", "Currency", "Qty you can supply", "MOQ", "Price valid until", "Remarks"];
  const out: ReplyResult[] = [];
  const ROLE: Record<string, number> = { V0001: 0, V0002: 1, V0003: 2 };
  for (const [n0, rfq] of rfqs.entries()) {
    const i = ROLE[rfq.vendorNo] ?? n0;
    const rows = round.rfq.lines.map((l, n) => {
      const base = BASE_PRICE[l.itemNo] ?? 100;
      const factor = [1, l.itemNo.startsWith("LED") ? 0.92 : 1.06, 1.02 / 3.75][i % 3];
      const unit = Math.round(base * factor * 100) / 100;
      const part = i % 3 === 1 && n === 0 ? String(Math.floor(l.qty / 2)) : "";
      const noPrice = i % 3 === 1 && n === round.rfq!.lines.length - 1 && round.rfq!.lines.length > 2;
      const expired = i % 3 === 1 && n === 1 ? "2026-01-31" : "";
      const moq = i % 3 === 2 && n === 0 ? String(Math.ceil(l.qty / 10) * 10 + 50) : "";
      return [lineRef(rfq.code, l.no), l.itemNo, l.gtin, l.description, l.location, String(l.qty), noPrice ? "" : String(unit), i % 3 === 2 ? "USD" : "SAR", part, moq, expired, part ? "Rest in 3 weeks" : ""];
    });
    if (!rfq.sentAt) await store.markSent(orgKey, rfq.id, "download");
    out.push(await applyReply(orgKey, round, { headers, rows }, `${rfqFileName(round, rfq).replace(/\.xlsx$/, "")}_reply.xlsx`, rfq.id));
  }
  return out;
}

// ─── The step's view and Excel ─────────────────────────────────────────────

export type PricingView = {
  rfqs: (Rfq & { quotes: Quote[]; fileName: string; undoable: boolean })[];
  notes: QuoteNote[];
};

export async function pricingView(orgKey: string, round: Round): Promise<PricingView> {
  if (!round.rfq) return { rfqs: [], notes: [] };
  const [rfqs, quotes, settings, mail] = await Promise.all([store.listRfqs(orgKey, round.id), store.quotesForRound(orgKey, round.id), getSettings(orgKey), store.incomingMail(orgKey, round.id)]);
  const withQuotes = rfqs.map((r) => {
    const mine = quotes.filter((q) => q.rfqId === r.id).map((q): Quote => ({ lineNo: q.lineNo, unitPrice: q.unitPrice, currency: q.currency, qty: q.qty, moq: q.moq, validUntil: q.validUntil, remarks: q.remarks, source: q.source, file: q.file }));
    return { ...r, quotes: mine, fileName: rfqFileName(round, r), undoable: undoSentBlock(r, mine.length, mail.filter((m) => m.rfqId === r.id).length) === null };
  });
  return { rfqs: withQuotes, notes: quoteNotes(withQuotes.map((r) => ({ supplier: r.name, quotes: r.quotes })), round.rfq.lines, { asOf: round.roundDate, currency: settings.currency }) };
}

export async function exportPrices(orgKey: string, roundId: string): Promise<{ name: string; data: ArrayBuffer } | undefined> {
  const round = await store.getRound(orgKey, roundId);
  if (!round?.rfq) return undefined;
  const view = await pricingView(orgKey, round);
  const rows = view.rfqs.flatMap((r) => round.rfq!.lines.map((line) => ({ supplier: r.name, vendorNo: r.vendorNo, ref: lineRef(r.code, line.no), line, quote: r.quotes.find((q) => q.lineNo === line.no) ?? null })));
  return { name: fileName("Prices", { date: round.roundDate, seq: round.seq }), data: await pricesWorkbook(rows) };
}
