import type { MailReader } from "@/lib/automation/supplier-ordering/mail-ai";
import { readMailWithAi } from "@/lib/automation/supplier-ordering/mail-ai";
import { demoMailReader } from "@/lib/automation/supplier-ordering/mail-demo";
import { listSuppliers, saveSupplier } from "@/lib/automation/supplier-ordering/pricing";
import * as ordering from "@/lib/automation/supplier-ordering/store";
import type { CounterpartyKind, Draft, MatchReason, StoredMail } from "@/lib/automation/supplier-ordering/store";
import { allPersonalConnections } from "@/lib/connectors/store";
import { ConnectorError, type ConnectorDeps } from "@/lib/connectors/types";
import { enqueueJob } from "@/lib/jobs/store";
import { getUser } from "@/lib/saas/store";
import { candidateChecker, type CandidateChecker } from "./check-ai";
import { InboxError, mailSource, NO_INBOX, openMailbox, type MailSource } from "./mailbox";
import { routeTo, suggestionsFor, destinations, type RouteContext, type Suggestion } from "./routing";
import { classifyThread, counterpartyIndex, counterpartyOf, domainOf, gmailDay, inboxQueries, type Counterparty, type InboxRules, type RefTarget } from "./rules";
import * as inboxStore from "./store";

// The Inbox (D-121): each user's own mailbox, with the email that's about the workspace's work in
// Sawwi. One pull, used by the cron every 15 minutes, by "Check mail" (here and on a supplier
// ordering round), by "Try again" and by "Pull this in":
//
// 1. The window: from the last full pull, minus two days of overlap (a late-delivered email isn't
//    skipped), or the last 30 days for a mailbox's first pull. Messages are deduped by id.
// 2. The searches: the rules as Gmail queries (rules.ts). Only what they match is listed and read;
//    nothing else in the mailbox is fetched.
// 3. Each thread is read on its own. One that can't be read goes on "Didn't come in" with the
//    reason, and the rest carry on. A thread is linked to its counterparty and, through Sawwi's own
//    thread or a ref it names, to a record. Each new email and file gets a suggested destination
//    (routing.ts); a certain one is sent there at once, into a draft or review queue only.
// 4. A log row per pull: window, searches, counts fetched, imported, skipped and failed, errors.
//
// "Find an email" searches the user's mailbox live (read scope), and "Pull this in" imports a
// thread the rules missed and offers to add the sender to a supplier or to the rules.

export const OVERLAP_DAYS = 2;
export const FIRST_PULL_DAYS = 30;
const MAX_THREADS_PER_QUERY = 100;
const REF_DAYS = 60;

export type PullResult = { syncId: string; threads: number; fetched: number; imported: number; skipped: number; failed: number; routed: number; sheets: number; aiRead: number; notes: string[] };
type Opts = { deps?: ConnectorDeps; reader?: MailReader; checker?: CandidateChecker | null };

type Ctx = RouteContext & {
  source: MailSource;
  index: ReturnType<typeof counterpartyIndex>;
  refs: Map<string, RefTarget>;
  sent: Map<string, RefTarget>;
  rules: InboxRules;
  checker: CandidateChecker | null;
};

/** A ref worth searching for: long enough, with a digit and a letter or dash, so it doesn't match everyday text. */
const usableRef = (r: string) => r.length >= 5 && /\d/.test(r) && /[A-Za-z-]/.test(r);

async function context(orgKey: string, userId: string | null, opts: Opts): Promise<Ctx> {
  const { source, box, credentials, deps } = await openMailbox(orgKey, userId, opts.deps);
  const since = new Date(Date.now() - REF_DAYS * 86_400_000).toISOString().slice(0, 10);
  const [suppliers, recent, records, sentThreads, rules] = await Promise.all([
    listSuppliers(orgKey),
    inboxStore.recentRefs(orgKey, since),
    inboxStore.recordRefs(orgKey, since),
    inboxStore.sentThreads(orgKey, source.connectionId),
    inboxStore.getRules(orgKey),
  ]);
  // A price request keeps the addresses it went to, even if the supplier list changed since.
  const name = (id: string) => suppliers.find((s) => s.id === id)?.name ?? "";
  const index = counterpartyIndex([...suppliers.map((s) => ({ id: s.id, name: s.name, emails: s.emails })), ...recent.map((r) => ({ id: r.supplierId, name: name(r.supplierId), emails: r.emails.split(/[,;\s]+/) }))], rules);
  const orderingRef = (r: (typeof recent)[number], label: string): RefTarget => ({ destination: "supplier_ordering", recordId: r.roundId, label, href: `/automation/supplier-ordering?round=${r.roundId}&step=prices`, roundId: r.roundId, rfqId: r.rfqId, supplierId: r.supplierId });
  const refs = new Map<string, RefTarget>();
  for (const r of recent) {
    if (!refs.has(r.code)) refs.set(r.code, orderingRef(r, `Price request ${r.code}`));
    for (const p of r.poRefs) refs.set(p, orderingRef(r, `Order ${p}`));
  }
  for (const r of records) if (usableRef(r.ref) && !refs.has(r.ref)) refs.set(r.ref, { destination: r.destination, recordId: r.recordId, label: r.label, href: `/automation/${r.destination.replace(/_/g, "-")}/${r.recordId}`, roundId: null, rfqId: null, supplierId: null });
  const sent = new Map<string, RefTarget>();
  for (const t of sentThreads) if (t.roundId) sent.set(t.threadId, { destination: "supplier_ordering", recordId: t.roundId, label: "Supplier ordering", href: `/automation/supplier-ordering?round=${t.roundId}&step=prices`, roundId: t.roundId, rfqId: t.rfqId, supplierId: t.supplierId || null });
  for (const r of recent) if (r.threadId && !sent.has(r.threadId)) sent.set(r.threadId, orderingRef(r, `Price request ${r.code}`));
  return {
    orgKey,
    userId,
    connectionId: source.connectionId,
    source,
    box: box as RouteContext["box"],
    credentials,
    deps,
    reader: opts.reader ?? (source.demo ? demoMailReader : readMailWithAi),
    index,
    refs,
    sent,
    rules,
    checker: opts.checker !== undefined ? opts.checker : await candidateChecker(orgKey, source.demo),
  };
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

type ThreadOutcome = { fetched: number; imported: number; skipped: number; routed: number; sheets: number; aiRead: number; notes: string[] };
type Forced = { counterparty: Counterparty | null };

/** Reads one thread into the Inbox. `force` (pulled in by hand) imports it whatever the rules say, for this counterparty. */
async function takeThread(ctx: Ctx, threadId: string, force?: Forced): Promise<ThreadOutcome> {
  const out: ThreadOutcome = { fetched: 0, imported: 0, skipped: 0, routed: 0, sheets: 0, aiRead: 0, notes: [] };
  const messages = await ctx.box.thread(ctx.credentials, threadId, ctx.deps);
  out.fetched = messages.length;
  if (messages.length === 0) return out;
  const known = await inboxStore.knownMessageIds(ctx.orgKey, ctx.connectionId, messages.map((m) => m.id));
  const classified = classifyThread(messages, ctx);
  let reason: MatchReason = force ? "manual" : classified.reason;
  const counterparty = force?.counterparty ?? classified.counterparty;
  const ref = classified.ref;
  if (counterparty?.kind === "supplier" && !counterparty.name) counterparty.name = (await listSuppliers(ctx.orgKey)).find((s) => s.id === counterparty.supplierId)?.name ?? "";
  // A possibly relevant thread is checked on its sender, subject and snippet first, when the AI check is on.
  if (!force && reason === "candidate" && ctx.checker && messages.some((m) => !known.has(m.id))) {
    const first = messages.find((m) => !m.outgoing) ?? messages[0];
    const verdict = await ctx.checker(ctx.orgKey, { from: first.from, fromName: first.fromName, subject: first.subject, snippet: first.snippet || first.text.slice(0, 200), attachments: messages.flatMap((m) => m.attachments.map((a) => a.name)) }).catch(() => null);
    if (verdict && !verdict.relevant) reason = "dismissed";
  }
  const inRound = ref?.destination === "supplier_ordering" ? ref : null;
  const fresh: StoredMail[] = [];
  for (const m of messages) {
    if (known.has(m.id) && !force) {
      out.skipped++;
      continue;
    }
    const isNew = await ordering.saveMail(ctx.orgKey, {
      messageId: m.id,
      connectionId: ctx.connectionId,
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
      supplierId: counterparty?.supplierId ?? inRound?.supplierId ?? null,
      roundId: inRound?.roundId ?? null,
      rfqId: inRound?.rfqId ?? null,
      matchReason: reason,
      counterpartyKind: counterparty?.kind ?? null,
      counterpartyName: counterparty?.name || null,
    });
    if (!isNew) {
      if (force) await inboxStore.linkThread(ctx.orgKey, ctx.connectionId, m.threadId, counterparty, "manual");
      out.skipped++;
      continue;
    }
    out.imported++;
    if (!m.outgoing) fresh.push((await ordering.getMail(ctx.orgKey, m.id))!);
  }
  // A thread naming another automation's record (a COD batch, a settlement, an invoice) is linked to it.
  if (ref && ref.destination !== "supplier_ordering" && out.imported > 0) {
    await inboxStore.saveRoute(ctx.orgKey, ctx.connectionId, { threadId, messageId: messages[0].id, attachment: "", destination: ref.destination, status: "linked", auto: true, records: [{ id: ref.recordId, label: ref.label, href: ref.href, facts: [`This thread is about ${ref.label}.`] }], error: null, createdBy: null });
  }
  if (reason !== "dismissed") for (const m of fresh) await autoRoute(ctx, m, counterparty, out);
  await inboxStore.resolveMiss(ctx.orgKey, ctx.connectionId, `thread:${threadId}`);
  return out;
}

/** A new email's certain destinations: sent there at once (a draft or review item, nothing more). */
async function autoRoute(ctx: Ctx, m: StoredMail, counterparty: Counterparty | null, out: ThreadOutcome) {
  for (const s of suggestionsFor(m, counterparty)) {
    if (!s.certain) continue;
    const r = await routeTo(ctx, m, s.destination, s.attachment, true);
    if (!r.ok) continue;
    out.routed++;
    if (s.destination === "supplier_ordering") {
      const after = await ordering.getMail(ctx.orgKey, m.messageId);
      out.sheets += (after?.results ?? []).filter((x) => !x.error).length;
      if (after?.ai?.status === "read") out.aiRead++;
    }
  }
}

/**
 * One pull of this user's mailbox: the searches over the window, each thread read on its own, and
 * a log row. Throws only when the mailbox can't be searched at all.
 */
export async function pullMailbox(orgKey: string, userId: string | null, trigger: inboxStore.SyncTrigger, opts: Opts = {}): Promise<PullResult> {
  const ctx = await context(orgKey, userId, opts);
  const last = await inboxStore.lastFullSync(orgKey, ctx.connectionId);
  const from = last ? new Date(Date.parse(last.startedAt) - OVERLAP_DAYS * 86_400_000) : new Date(Date.now() - FIRST_PULL_DAYS * 86_400_000);
  const queries = inboxQueries(ctx.index, [...ctx.refs.keys()], ctx.rules, from.toISOString());
  const syncId = await inboxStore.startSync(orgKey, ctx.connectionId, trigger, from.toISOString(), queries);
  const result: PullResult = { syncId, threads: 0, fetched: 0, imported: 0, skipped: 0, failed: 0, routed: 0, sheets: 0, aiRead: 0, notes: [] };
  const ids = new Set<string>();
  try {
    for (const q of queries) for (const id of await ctx.box.listThreads(ctx.credentials, q, MAX_THREADS_PER_QUERY, ctx.deps)) ids.add(id);
  } catch (error) {
    await inboxStore.finishSync(orgKey, syncId, { ...result, error: `Couldn't search the mailbox: ${errorText(error)}` });
    throw error instanceof ConnectorError ? error : new InboxError(`Couldn't search the mailbox: ${errorText(error)}`);
  }
  result.threads = ids.size;
  for (const id of ids) {
    try {
      const o = await takeThread(ctx, id);
      result.fetched += o.fetched;
      result.imported += o.imported;
      result.skipped += o.skipped;
      result.routed += o.routed;
      result.sheets += o.sheets;
      result.aiRead += o.aiRead;
      result.notes.push(...o.notes);
    } catch (error) {
      result.failed++;
      await inboxStore.recordMiss(orgKey, ctx.connectionId, { item: `thread:${id}`, kind: "thread", threadId: id, reason: errorText(error) });
    }
  }
  if (result.failed) result.notes.push(`${result.failed} thread${result.failed === 1 ? "" : "s"} couldn't be read: see "Didn't come in" in the Inbox.`);
  await inboxStore.finishSync(orgKey, syncId, result);
  return result;
}

/** "Try again" on one thing that didn't come in: the thread read again, or the email or file sent on again. */
export async function retryMiss(orgKey: string, userId: string | null, item: string, opts: Opts = {}): Promise<{ ok: boolean; reason?: string }> {
  const ctx = await context(orgKey, userId, opts);
  const miss = await inboxStore.getMiss(orgKey, ctx.connectionId, item);
  if (!miss) throw new InboxError("That's in already, or no longer on the list.");
  const syncId = await inboxStore.startSync(orgKey, ctx.connectionId, "retry", new Date().toISOString(), [`thread ${miss.threadId}`]);
  try {
    if (miss.kind === "thread") {
      const o = await takeThread(ctx, miss.threadId);
      await inboxStore.finishSync(orgKey, syncId, { threads: 1, fetched: o.fetched, imported: o.imported, skipped: o.skipped, failed: 0 });
      return { ok: true };
    }
    const route = /^route:([^:]+):([^:]+):(.*)$/.exec(item);
    const stored = miss.messageId ? await ordering.getMail(orgKey, miss.messageId) : undefined;
    if (!route || !stored) throw new InboxError("That email is no longer in the Inbox.");
    const r = await routeTo(ctx, stored, route[2], route[3], false);
    await inboxStore.finishSync(orgKey, syncId, { threads: 1, fetched: 1, imported: 0, skipped: 0, failed: r.ok ? 0 : 1, error: r.ok ? null : r.error });
    return r.ok ? { ok: true } : { ok: false, reason: r.error };
  } catch (error) {
    const reason = errorText(error);
    await inboxStore.recordMiss(orgKey, ctx.connectionId, { item, kind: miss.kind, threadId: miss.threadId, messageId: miss.messageId, reason });
    await inboxStore.finishSync(orgKey, syncId, { threads: 1, fetched: 0, imported: 0, skipped: 0, failed: 1, error: reason });
    return { ok: false, reason };
  }
}

export async function retryAllMisses(orgKey: string, userId: string | null, opts: Opts = {}): Promise<{ ok: number; failed: number }> {
  const source = await mailSource(orgKey, userId);
  if (!source) throw new InboxError(NO_INBOX);
  let ok = 0;
  let failed = 0;
  for (const m of await inboxStore.listMisses(orgKey, source.connectionId)) {
    const r = await retryMiss(orgKey, userId, m.item, opts);
    if (r.ok) ok++;
    else failed++;
  }
  return { ok, failed };
}

// ─── Send to … ─────────────────────────────────────────────────────────────

/** "Send to …": one email or file of this user's mailbox into an automation's capture; the thread is linked to what it made. */
export async function sendTo(orgKey: string, userId: string | null, messageId: string, destination: string, attachment: string, opts: Opts = {}) {
  const ctx = await context(orgKey, userId, opts);
  const m = await ordering.getMail(orgKey, messageId);
  if (!m || m.connectionId !== ctx.connectionId) throw new InboxError("That email isn't in your Inbox.");
  const r = await routeTo(ctx, m, destination, attachment, false);
  if (!r.ok) throw new InboxError(r.error);
  return r.records;
}

// ─── Find an email, pull it in ─────────────────────────────────────────────

export type FoundEmail = { threadId: string; messageId: string; from: string; fromName: string; subject: string; date: string; snippet: string; attachments: string[]; messages: number; imported: boolean; counterparty: Counterparty | null };

/** Searches this user's mailbox live, for an email the rules didn't pull: by sender, subject, words or dates. Reads only. */
export async function findEmails(orgKey: string, userId: string | null, q: { from?: string; subject?: string; text?: string; after?: string; before?: string }, opts: Opts = {}): Promise<{ query: string; results: FoundEmail[] }> {
  const ctx = await context(orgKey, userId, { ...opts, checker: null });
  const clean = (s?: string) => (s ?? "").replace(/["(){}]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
  const day = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? gmailDay(s) : "");
  const parts = [clean(q.from) && `from:${clean(q.from).replace(/\s/g, "")}`, clean(q.subject) && `subject:(${clean(q.subject)})`, clean(q.text) && `"${clean(q.text)}"`, day(q.after) && `after:${day(q.after)}`, day(q.before) && `before:${day(q.before)}`].filter(Boolean);
  if (!parts.some((p) => !p.startsWith("after:") && !p.startsWith("before:"))) throw new InboxError("Give a sender, subject or words to look for.");
  const query = parts.join(" ");
  const results: FoundEmail[] = [];
  for (const id of await ctx.box.listThreads(ctx.credentials, query, 15, ctx.deps)) {
    const msgs = await ctx.box.thread(ctx.credentials, id, ctx.deps);
    const m = [...msgs].reverse().find((x) => !x.outgoing) ?? msgs[msgs.length - 1];
    if (!m) continue;
    const known = await inboxStore.knownMessageIds(orgKey, ctx.connectionId, msgs.map((x) => x.id));
    results.push({ threadId: id, messageId: m.id, from: m.from, fromName: m.fromName, subject: m.subject, date: m.date, snippet: m.snippet || m.text.slice(0, 160), attachments: m.attachments.map((a) => a.name), messages: msgs.length, imported: msgs.every((x) => known.has(x.id)), counterparty: counterpartyOf(m.from, ctx.index) });
  }
  return { query, results };
}

/** Who a thread pulled in by hand is with: a supplier on the list, else what the rules know of the sender, else a contact. */
export type PullInAs = { supplierId: string } | { kind: Exclude<CounterpartyKind, "supplier">; name?: string } | null;

/** "Pull this in": the whole thread into the Inbox, as this counterparty. Says whether the rules would catch the sender from now on. */
export async function pullThisIn(orgKey: string, userId: string | null, threadId: string, as: PullInAs, opts: Opts = {}): Promise<{ imported: number; routed: number; counterparty: Counterparty | null; sender: string; senderKnown: boolean }> {
  const ctx = await context(orgKey, userId, { ...opts, checker: null });
  let counterparty: Counterparty | null = null;
  if (as && "supplierId" in as) {
    const s = (await listSuppliers(orgKey)).find((x) => x.id === as.supplierId);
    if (!s) throw new InboxError("That supplier is no longer on the list.");
    counterparty = { kind: "supplier", name: s.name, supplierId: s.id };
  } else if (as) counterparty = { kind: as.kind, name: (as.name ?? "").trim().slice(0, 80), supplierId: null };
  const syncId = await inboxStore.startSync(orgKey, ctx.connectionId, "pull_in", new Date().toISOString(), [`pulled in by hand: thread ${threadId}`]);
  let o: ThreadOutcome;
  try {
    const msgs = await ctx.box.thread(ctx.credentials, threadId, ctx.deps);
    const first = msgs.find((m) => !m.outgoing) ?? msgs[0];
    if (counterparty && !counterparty.name && first) counterparty.name = first.fromName || domainOf(first.from);
    o = await takeThread(ctx, threadId, { counterparty: counterparty ?? (first ? counterpartyOf(first.from, ctx.index) : null) });
  } catch (error) {
    await inboxStore.finishSync(orgKey, syncId, { threads: 1, fetched: 0, imported: 0, skipped: 0, failed: 1, error: errorText(error) });
    throw new InboxError(`Couldn't pull it in: ${errorText(error)}`);
  }
  await inboxStore.finishSync(orgKey, syncId, { threads: 1, fetched: o.fetched, imported: o.imported, skipped: o.skipped, failed: 0 });
  const mail = (await inboxStore.threadMessages(orgKey, threadId)).filter((m) => m.connectionId === ctx.connectionId);
  const first = mail.find((m) => !m.outgoing) ?? mail[0];
  const sender = first?.from ?? "";
  const now = sender ? counterpartyOf(sender, ctx.index) : null;
  const senderKnown = Boolean(now && (!counterparty || (now.kind === counterparty.kind && (counterparty.kind !== "supplier" || now.supplierId === counterparty.supplierId))));
  return { imported: o.imported, routed: o.routed, counterparty: counterparty ?? (first?.counterpartyKind ? { kind: first.counterpartyKind, name: first.counterpartyName ?? "", supplierId: first.supplierId } : null), sender, senderKnown };
}

/** Adds an address to a supplier, so the rules pull its mail from now on. */
export async function addSenderToSupplier(orgKey: string, supplierId: string, email: string) {
  const s = (await listSuppliers(orgKey)).find((x) => x.id === supplierId);
  if (!s) throw new InboxError("That supplier is no longer on the list.");
  const e = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new InboxError(`${email} isn't an email address.`);
  if (s.emails.map((x) => x.toLowerCase()).includes(e)) return;
  if (s.emails.length >= 5) throw new InboxError(`${s.name} has five addresses already; replace one under Suppliers.`);
  await saveSupplier(orgKey, { vendorNo: s.vendorNo, name: s.name, shortName: s.shortName, emails: [...s.emails, e], currency: s.currency, active: s.active });
}

/** Adds a sender (its address, or its whole domain) to the Inbox rules as a courier, marketplace or contact. */
export async function addSenderToRules(orgKey: string, kind: "courier" | "marketplace" | "contact", who: string) {
  const v = who.trim().toLowerCase().replace(/^@/, "");
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
  if (!isEmail && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(v)) throw new InboxError(`${who} isn't an address or a domain.`);
  const rules = await inboxStore.getRules(orgKey);
  const key = kind === "courier" ? "couriers" : kind === "marketplace" ? "marketplaces" : isEmail ? "addresses" : "domains";
  if (rules[key].includes(v)) return rules;
  return inboxStore.saveRules(orgKey, { ...rules, [key]: [...rules[key], v] });
}

export const saveRules = (orgKey: string, input: unknown) => inboxStore.saveRules(orgKey, input);

// ─── The Inbox view ────────────────────────────────────────────────────────

export type InboxThread = {
  threadId: string;
  subject: string;
  counterparty: { kind: CounterpartyKind; name: string; supplierId: string | null } | null;
  reason: MatchReason | null;
  latestAt: string;
  latestFrom: string;
  snippet: string;
  messages: number;
  unread: number;
  attachments: number;
  /** Suggested destinations not acted on yet. */
  toSend: number;
  /** Where its emails went: the records they made or are linked to. */
  sentTo: { destination: string; label: string; href: string }[];
  pricesWaiting: number;
  roundId: string | null;
};

export type InboxFilter = "all" | "unread" | "to_send" | "possible";

export type MessageRouting = { suggestions: (Suggestion & { status: "done" | "linked" | "failed" | null; error: string | null })[]; routes: inboxStore.Route[] };

export type InboxView = {
  source: MailSource | null;
  rules: InboxRules;
  lastPull: inboxStore.SyncLog | null;
  syncs: inboxStore.SyncLog[];
  misses: inboxStore.Miss[];
  threads: InboxThread[];
  thread: {
    threadId: string;
    counterparty: InboxThread["counterparty"];
    reason: MatchReason | null;
    roundId: string | null;
    messages: StoredMail[];
    routing: Record<string, MessageRouting>;
    drafts: (Draft & { supplier: string; sentBy: string })[];
    lines: NonNullable<ordering.Round["rfq"]>["lines"];
    codes: Record<string, string>;
    rfqId: string | null;
  } | null;
  newDrafts: (Draft & { supplier: string; sentBy: string })[];
  suppliers: { id: string; name: string; vendorNo: string; emails: string[] }[];
  destinations: { id: string; label: string; takes: "file" | "email" }[];
};

async function withSenders(drafts: Draft[], userId: string | null, supplierName: (id: string) => string) {
  const names = new Map<string, string>();
  for (const uid of new Set(drafts.map((d) => d.approvedBy).filter((x): x is string => Boolean(x)))) names.set(uid, (await getUser(uid))?.name || "a teammate");
  return drafts.map((d) => ({ ...d, supplier: supplierName(d.supplierId), sentBy: d.approvedBy ? (d.approvedBy === userId ? "you" : (names.get(d.approvedBy) ?? "a teammate")) : "" }));
}

const whoOf = (ms: StoredMail[]): InboxThread["counterparty"] => {
  const m = ms.find((x) => x.counterpartyKind);
  return m ? { kind: m.counterpartyKind!, name: m.counterpartyName ?? "", supplierId: m.supplierId } : null;
};

/** Each message's suggestions, with what became of them. */
function routingOf(ms: StoredMail[], routes: inboxStore.Route[]): Record<string, MessageRouting> {
  const out: Record<string, MessageRouting> = {};
  const who = whoOf(ms);
  for (const m of ms) {
    if (m.outgoing) continue;
    const mine = routes.filter((r) => r.messageId === m.messageId);
    const suggestions = suggestionsFor(m, who).map((s) => {
      const r = mine.find((x) => x.destination === s.destination && x.attachment === s.attachment);
      return { ...s, status: r?.status ?? null, error: r?.error ?? null };
    });
    out[m.messageId] = { suggestions, routes: mine };
  }
  return out;
}

/** This user's own Inbox: their mailbox's threads, one opened, its drafts, and the controls' state. */
export async function inboxView(orgKey: string, userId: string | null, opts: { threadId?: string; filter?: InboxFilter } = {}): Promise<InboxView> {
  const [source, rules, suppliers] = await Promise.all([mailSource(orgKey, userId), inboxStore.getRules(orgKey), listSuppliers(orgKey)]);
  const supplierList = suppliers.map((s) => ({ id: s.id, name: s.name, vendorNo: s.vendorNo, emails: s.emails }));
  const supplierName = (id: string | null) => (id ? (suppliers.find((s) => s.id === id)?.name ?? "") : "");
  const base = { source, rules, suppliers: supplierList, destinations: destinations() };
  if (!source) return { ...base, lastPull: null, syncs: [], misses: [], threads: [], thread: null, newDrafts: [] };
  const [mail, syncs, misses, routes] = await Promise.all([inboxStore.mailboxMail(orgKey, source.connectionId), inboxStore.listSyncs(orgKey, source.connectionId), inboxStore.listMisses(orgKey, source.connectionId), inboxStore.routesInMailbox(orgKey, source.connectionId)]);
  const byThread = new Map<string, StoredMail[]>();
  for (const m of mail) byThread.set(m.threadId, [...(byThread.get(m.threadId) ?? []), m]);
  let threads: InboxThread[] = [...byThread.entries()].map(([threadId, ms]) => {
    const sorted = [...ms].sort((a, b) => a.sentAt.localeCompare(b.sentAt));
    const latest = sorted[sorted.length - 1];
    const tRoutes = routes.filter((r) => r.threadId === threadId);
    const who = whoOf(sorted);
    if (who?.kind === "supplier" && !who.name) who.name = supplierName(who.supplierId);
    const toSend = Object.values(routingOf(sorted, tRoutes)).reduce((a, r) => a + r.suggestions.filter((s) => s.status !== "done").length, 0);
    return {
      threadId,
      subject: sorted[0].subject,
      counterparty: who,
      reason: sorted.find((m) => m.matchReason)?.matchReason ?? null,
      latestAt: latest.sentAt,
      latestFrom: latest.outgoing ? "You" : latest.fromName || latest.from,
      snippet: (latest.snippet || latest.body).slice(0, 160),
      messages: sorted.length,
      unread: sorted.filter((m) => !m.outgoing && !m.readAt).length,
      attachments: sorted.reduce((a, m) => a + m.attachments.length, 0),
      toSend,
      sentTo: tRoutes.filter((r) => r.status !== "failed").flatMap((r) => r.records.map((x) => ({ destination: r.destination, label: x.label, href: x.href }))),
      pricesWaiting: sorted.filter((m) => m.ai?.status === "read" && !m.ai.appliedAt).length,
      roundId: sorted.find((m) => m.roundId)?.roundId ?? null,
    };
  });
  threads.sort((a, b) => b.latestAt.localeCompare(a.latestAt));
  if (opts.filter === "unread") threads = threads.filter((t) => t.unread > 0);
  if (opts.filter === "to_send") threads = threads.filter((t) => t.toSend > 0 || t.pricesWaiting > 0);
  if (opts.filter === "possible") threads = threads.filter((t) => t.reason === "candidate");

  let thread: InboxView["thread"] = null;
  if (opts.threadId && byThread.has(opts.threadId)) {
    const ms = [...byThread.get(opts.threadId)!].sort((a, b) => a.sentAt.localeCompare(b.sentAt));
    const who = whoOf(ms);
    if (who?.kind === "supplier" && !who.name) who.name = supplierName(who.supplierId);
    const roundId = ms.find((m) => m.roundId)?.roundId ?? null;
    const round = roundId ? await ordering.getRound(orgKey, roundId) : undefined;
    const rfqs = round ? await ordering.listRfqs(orgKey, round.id) : [];
    const draftIds = await inboxStore.draftsInThread(orgKey, opts.threadId);
    const drafts = (await Promise.all(draftIds.map((id) => ordering.getDraft(orgKey, id)))).filter((d): d is Draft => Boolean(d));
    thread = {
      threadId: opts.threadId,
      counterparty: who,
      reason: ms.find((m) => m.matchReason)?.matchReason ?? null,
      roundId,
      messages: ms.map((m) => ({ ...m, body: m.body.slice(0, 8000) })),
      routing: routingOf(ms, routes.filter((r) => r.threadId === opts.threadId)),
      drafts: await withSenders(drafts, userId, supplierName),
      lines: round?.rfq?.lines ?? [],
      codes: Object.fromEntries(rfqs.map((r) => [r.id, r.code])),
      rfqId: rfqs.find((r) => r.supplierId === who?.supplierId)?.id ?? null,
    };
  }
  const newIds = await inboxStore.newEmailDrafts(orgKey, userId);
  const newDrafts = await withSenders((await Promise.all(newIds.map((id) => ordering.getDraft(orgKey, id)))).filter((d): d is Draft => Boolean(d)), userId, supplierName);
  return { ...base, lastPull: syncs.find((s) => s.trigger === "auto" || s.trigger === "manual") ?? null, syncs: syncs.slice(0, 15), misses, threads: threads.slice(0, 300), thread, newDrafts };
}

export async function openThread(orgKey: string, userId: string | null, threadId: string) {
  const source = await mailSource(orgKey, userId);
  if (source) await inboxStore.markThreadRead(orgKey, source.connectionId, threadId);
}

/** "Not relevant": out of the Inbox (kept, so it isn't pulled in again). "Keep" confirms a possibly relevant one, for a supplier or as a contact. */
export async function setThread(orgKey: string, userId: string | null, threadId: string, action: { dismiss: true } | { keep: PullInAs }) {
  const source = await mailSource(orgKey, userId);
  if (!source) throw new InboxError(NO_INBOX);
  if ("dismiss" in action) return inboxStore.setThreadReason(orgKey, source.connectionId, threadId, "dismissed");
  const ms = (await inboxStore.threadMessages(orgKey, threadId)).filter((m) => m.connectionId === source.connectionId);
  if (ms.length === 0) throw new InboxError("That thread isn't in your Inbox.");
  const keep = action.keep;
  let who: Counterparty | null = null;
  if (keep && "supplierId" in keep) {
    const s = (await listSuppliers(orgKey)).find((x) => x.id === keep.supplierId);
    if (!s) throw new InboxError("That supplier is no longer on the list.");
    who = { kind: "supplier", name: s.name, supplierId: s.id };
  } else if (keep) {
    const first = ms.find((m) => !m.outgoing) ?? ms[0];
    who = { kind: keep.kind, name: keep.name?.trim() || first.fromName || domainOf(first.from), supplierId: null };
  }
  await inboxStore.linkThread(orgKey, source.connectionId, threadId, who, "manual");
}

/** The thread's messages and what Sawwi did with them, for a reply's facts (D-120: facts come from Sawwi). */
export async function threadFacts(orgKey: string, threadId: string): Promise<{ counterparty: string; records: string[] }> {
  const [ms, routes] = await Promise.all([inboxStore.threadMessages(orgKey, threadId), inboxStore.routesInThread(orgKey, threadId)]);
  const who = whoOf(ms);
  return { counterparty: who?.name ?? "", records: routes.filter((r) => r.status !== "failed").flatMap((r) => r.records.flatMap((x) => x.facts)) };
}

/** The Inbox at a glance, for Home and the sidebar: cheap counts only. Null without a mailbox. */
export async function inboxSummary(orgKey: string, userId: string | null): Promise<{ address: string; unread: number; missed: number; sentOn: number; lastPull: inboxStore.SyncLog | null } | null> {
  const source = await mailSource(orgKey, userId);
  if (!source) return null;
  const week = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const [unread, misses, sentOn, syncs] = await Promise.all([inboxStore.unreadCount(orgKey, source.connectionId), inboxStore.listMisses(orgKey, source.connectionId), inboxStore.autoRoutedSince(orgKey, source.connectionId, week), inboxStore.listSyncs(orgKey, source.connectionId, 10)]);
  return { address: source.address, unread, missed: misses.length, sentOn, lastPull: syncs.find((x) => x.trigger === "auto" || x.trigger === "manual") ?? null };
}

/** Unread count for the sidebar's Inbox entry; 0 without a mailbox or on any error. */
export async function inboxUnread(orgKey: string, userId: string | null): Promise<number> {
  const source = await mailSource(orgKey, userId).catch(() => null);
  return source ? inboxStore.unreadCount(orgKey, source.connectionId).catch(() => 0) : 0;
}

/**
 * Where a record came from, for its page: the email's sender, subject and date, whether Sawwi sent it
 * there on its own, and (only for the mailbox's owner) a link to the thread in their Inbox.
 */
export async function emailSourceOf(orgKey: string, userId: string | null, destination: string, recordId: string): Promise<{ from: string; fromName: string; subject: string; sentAt: string; auto: boolean; linked: boolean; href: string | null } | null> {
  const [route] = await inboxStore.routesToRecord(orgKey, destination, recordId);
  if (!route) return null;
  const m = await ordering.getMail(orgKey, route.messageId);
  if (!m) return null;
  const mine = (await mailSource(orgKey, userId))?.connectionId === route.connectionId;
  return { from: m.from, fromName: m.fromName, subject: m.subject, sentAt: m.sentAt, auto: route.auto, linked: route.status === "linked", href: mine ? `/inbox?thread=${encodeURIComponent(m.threadId)}` : null };
}

// ─── The auto pull (cron, D-42) ────────────────────────────────────────────

/** Every 15 minutes: one pull job per personal mailbox, keyed by the slot so a second tick adds none. */
export async function queueMailboxPulls(now: Date): Promise<{ queued: number }> {
  const slot = `${now.toISOString().slice(0, 13)}:${String(Math.floor(now.getUTCMinutes() / 15) * 15).padStart(2, "0")}`;
  let queued = 0;
  for (const c of await allPersonalConnections("gmail")) if (await enqueueJob("mailbox_pull", `mailbox_pull:${c.id}:${slot}`, { orgKey: c.orgKey, userId: c.ownerUserId }, now)) queued++;
  return { queued };
}

/** One mailbox's scheduled pull. A mailbox that needs signing in again is logged and skipped, not retried. */
export async function runMailboxPull(payload: { orgKey?: unknown; userId?: unknown }): Promise<PullResult | { skipped: string }> {
  const orgKey = String(payload.orgKey ?? "");
  const userId = String(payload.userId ?? "");
  if (!orgKey || !userId) return { skipped: "No mailbox in the job." };
  try {
    return await pullMailbox(orgKey, userId, "auto");
  } catch (error) {
    if (error instanceof InboxError || error instanceof ConnectorError) return { skipped: error.message };
    throw error;
  }
}

