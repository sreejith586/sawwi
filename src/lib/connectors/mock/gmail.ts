import { parseRaw, type MimeAttachment } from "@/lib/email/mime";
import { GMAIL_API, GOOGLE_TOKEN_URL } from "../gmail";
import { codSample } from "@/lib/automation/cod/samples";
import { samplePdfBytes } from "@/lib/automation/purchase-invoices/samples";
import { settlementSample } from "@/lib/automation/settlements/samples";
import type { FetchLike } from "../types";

// An in-process stand-in for one invented Gmail mailbox (D-114). It answers Google's token
// endpoint, /profile, thread search, threads, attachments and messages.send in Gmail's JSON
// shapes, so tests and the demo run the real connector offline. Nothing leaves the process:
// "sent" messages are kept in memory, and an optional responder plays the suppliers, answering in
// the same thread (the demo's suppliers reply to price requests and orders). Only the demo tokens
// are accepted.

export const DEMO_GMAIL_ADDRESS = "purchasing@sawwi-demo.example";
const DEMO_ACCESS = "demo-only-gmail-access-token";
export const DEMO_GMAIL_CREDENTIALS = { accessToken: DEMO_ACCESS, refreshToken: "demo-only-gmail-refresh-token", expiresAt: String(Date.UTC(2100, 0, 1)), email: DEMO_GMAIL_ADDRESS };
export const DEMO_GMAIL_CODE = "demo-gmail-code";

export const isGmailMockUrl = (url: string) => url.startsWith(`${GMAIL_API}/`) || url === GOOGLE_TOKEN_URL;

/** What Sawwi sent, as the supplier receives it. */
export type SentMail = { to: string[]; subject: string; text: string; attachments: MimeAttachment[]; threadId: string; rfcId: string };
/** A supplier's answer: added to the same thread. */
export type MockReply = { from: string; fromName: string; text: string; attachments?: MimeAttachment[] };
export type Responder = (sent: SentMail) => Promise<MockReply[]> | MockReply[];

type Doc = Record<string, unknown>;
type Stored = { id: string; threadId: string; from: string; fromName: string; to: string[]; subject: string; text: string; date: number; rfcId: string; attachments: { id: string; name: string; mime: string; data: Uint8Array }[]; sent: boolean };

const reply = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => body });
const b64url = (b: Uint8Array | string) => Buffer.from(b).toString("base64url");

type SeedMessage = Omit<Stored, "id" | "rfcId" | "attachments" | "sent" | "threadId"> & { thread: string; attachments?: { name: string; mime: string; data: Uint8Array }[] };
export type MockGmailOptions = {
  address?: string;
  seed?: SeedMessage[];
  responder?: Responder;
  now?: () => number;
  /** Keeps two mock mailboxes' ids apart, like two real ones. */
  idPrefix?: string;
  /** Threads whose first reads fail with a 500 (more than the connector retries), like a flaky API (D-121's "didn't come in"). */
  failThreadsOnce?: string[];
};

/** A mock mailbox. `sent` lists what was sent through it, for tests. */
export function mockGmail(opts: MockGmailOptions = {}) {
  const me = opts.address ?? DEMO_GMAIL_ADDRESS;
  const now = opts.now ?? Date.now;
  let n = 0;
  const messages: Stored[] = [];
  const sent: SentMail[] = [];
  // Five failures: more than the connector's own retries, so the first pull really misses it.
  const failsLeft = new Map((opts.failThreadsOnce ?? []).map((id) => [id, 5]));
  const nextId = (p: string) => `${opts.idPrefix ?? ""}${p}${(++n).toString(16).padStart(8, "0")}`;
  const add = (m: Omit<Stored, "id" | "rfcId">) => {
    const id = nextId("m");
    const s = { ...m, id, rfcId: `<${id}@mock.sawwi>` };
    messages.push(s);
    return s;
  };
  for (const { thread, ...s } of opts.seed ?? []) add({ ...s, threadId: thread, attachments: (s.attachments ?? []).map((a) => ({ ...a, id: nextId("a") })), sent: s.from === me });

  const resource = (m: Stored): Doc => ({
    id: m.id,
    threadId: m.threadId,
    internalDate: String(m.date),
    snippet: m.text.slice(0, 120),
    labelIds: m.sent ? ["SENT"] : ["INBOX"],
    payload: {
      mimeType: "multipart/mixed",
      headers: [
        { name: "From", value: m.fromName ? `"${m.fromName}" <${m.from}>` : m.from },
        { name: "To", value: m.to.join(", ") },
        { name: "Subject", value: m.subject },
        { name: "Date", value: new Date(m.date).toUTCString() },
        { name: "Message-ID", value: m.rfcId },
      ],
      parts: [
        { mimeType: "text/plain", body: { data: b64url(m.text), size: m.text.length } },
        ...m.attachments.map((a) => ({ mimeType: a.mime, filename: a.name, body: { attachmentId: a.id, size: a.data.length } })),
      ],
    },
  });

  const fetch: FetchLike = async (url, init) => {
    if (url === GOOGLE_TOKEN_URL) {
      const form = new URLSearchParams(init.body ?? "");
      if (form.get("grant_type") === "authorization_code" && form.get("code") !== DEMO_GMAIL_CODE) return reply(400, { error: "invalid_grant" });
      // Like Google: a refresh answer carries no refresh token.
      return reply(200, { access_token: DEMO_ACCESS, expires_in: 3599, ...(form.get("grant_type") === "authorization_code" ? { refresh_token: DEMO_GMAIL_CREDENTIALS.refreshToken } : {}) });
    }
    if (init.headers.Authorization !== `Bearer ${DEMO_ACCESS}`) return reply(401, { error: { message: "Invalid Credentials" } });
    const u = new URL(url);
    const path = u.pathname.replace("/gmail/v1/users/me", "");
    if (path === "/profile") return reply(200, { emailAddress: me, messagesTotal: messages.length });
    if (path === "/threads") {
      // The part of Gmail's search Sawwi uses (D-121): {OR groups}, from:/to: by address or domain,
      // subject:, has:attachment, filename:, after:/before:, -negation, and words or "phrases".
      const match = gmailQuery(u.searchParams.get("q") ?? "", me);
      const hit = messages.filter((m) => match({ ...m, sent: m.sent }));
      const threads = [...new Set(hit.sort((a, b) => b.date - a.date).map((m) => m.threadId))].slice(0, Number(u.searchParams.get("maxResults") ?? 100));
      return reply(200, { threads: threads.map((id) => ({ id })), resultSizeEstimate: threads.length });
    }
    const thread = /^\/threads\/([^/]+)$/.exec(path);
    if (thread) {
      const id = decodeURIComponent(thread[1]);
      const left = failsLeft.get(id) ?? 0;
      if (left > 0) {
        failsLeft.set(id, left - 1);
        return reply(500, { error: { message: "Backend Error" } });
      }
      const ms = messages.filter((m) => m.threadId === decodeURIComponent(thread[1])).sort((a, b) => a.date - b.date);
      return ms.length ? reply(200, { id: thread[1], messages: ms.map(resource) }) : reply(404, { error: { message: "Not Found" } });
    }
    const att = /^\/messages\/([^/]+)\/attachments\/([^/]+)$/.exec(path);
    if (att) {
      const a = messages.find((m) => m.id === decodeURIComponent(att[1]))?.attachments.find((x) => x.id === decodeURIComponent(att[2]));
      return a ? reply(200, { size: a.data.length, data: b64url(a.data) }) : reply(404, { error: { message: "Not Found" } });
    }
    if (path === "/messages/send" && init.method === "POST") {
      const body = JSON.parse(init.body ?? "{}") as { raw?: string; threadId?: string };
      const parsed = parseRaw(Buffer.from(body.raw ?? "", "base64url").toString("utf8"));
      const threadId = body.threadId && messages.some((m) => m.threadId === body.threadId) ? body.threadId : nextId("t");
      const mine = add({ threadId, from: me, fromName: "", to: parsed.to, subject: parsed.subject, text: parsed.text, date: now(), attachments: parsed.attachments.map((a) => ({ id: nextId("a"), name: a.filename, mime: a.contentType, data: a.data })), sent: true });
      const s: SentMail = { to: parsed.to, subject: parsed.subject, text: parsed.text, attachments: parsed.attachments, threadId, rfcId: mine.rfcId };
      sent.push(s);
      for (const [i, r] of (opts.responder ? await opts.responder(s) : []).entries())
        add({ threadId, from: r.from, fromName: r.fromName, to: [me], subject: parsed.subject.startsWith("Re:") ? parsed.subject : `Re: ${parsed.subject}`, text: r.text, date: now() + 60_000 * (i + 1), attachments: (r.attachments ?? []).map((a) => ({ id: nextId("a"), name: a.filename, mime: a.contentType, data: a.data })), sent: false });
      return reply(200, { id: mine.id, threadId, labelIds: ["SENT"] });
    }
    return reply(404, { error: { message: `Not found: ${path}` } });
  };
  return { fetch, sent, reset: () => ((messages.length = 0), (sent.length = 0)) };
}

type Matchable = { from: string; to: string[]; subject: string; text: string; date: number; sent: boolean; attachments: { name: string }[] };

/** A Gmail search as a test on one message: the subset the Inbox's searches use. */
export function gmailQuery(q: string, me: string): (m: Matchable) => boolean {
  const tokens = q.match(/-?\{[^}]*\}|-?[a-z_]+:\([^)]*\)|-?[a-z_]+:"[^"]*"|-?"[^"]*"|-?\S+/gi) ?? [];
  const addr = (who: string, x: string) => {
    const v = x.toLowerCase().replace(/^@/, "");
    if (v === "me") return who === me;
    return v.includes("@") ? who === v : who.endsWith(`@${v}`) || who.endsWith(`.${v}`);
  };
  const day = (s: string) => Date.parse(`${s.replace(/\//g, "-")}T00:00:00Z`);
  const one = (raw: string): ((m: Matchable) => boolean) => {
    const neg = raw.startsWith("-");
    const t = neg ? raw.slice(1) : raw;
    let test: (m: Matchable) => boolean;
    if (t.startsWith("{")) {
      const inner = (t.slice(1, -1).match(/[a-z_]+:\([^)]*\)|[a-z_]+:"[^"]*"|"[^"]*"|\S+/gi) ?? []).map(one);
      test = (m) => inner.some((f) => f(m));
    } else {
      const kv = /^([a-z_]+):(.*)$/i.exec(t);
      const val = (kv?.[2] ?? t).replace(/^\(|\)$/g, "").replace(/^"|"$/g, "").toLowerCase();
      const key = kv?.[1].toLowerCase();
      if (key === "from") test = (m) => addr(m.from, val);
      else if (key === "to") test = (m) => m.to.some((x) => addr(x, val));
      else if (key === "subject") test = (m) => val.split(/\s+/).every((w) => m.subject.toLowerCase().includes(w));
      else if (key === "has") test = (m) => val !== "attachment" || m.attachments.length > 0;
      else if (key === "filename") test = (m) => m.attachments.some((a) => a.name.toLowerCase().endsWith(val.startsWith(".") ? val : `.${val}`) || a.name.toLowerCase().includes(val));
      else if (key === "after") test = (m) => m.date >= day(val);
      else if (key === "before") test = (m) => m.date < day(val);
      else if (key === "newer_than") test = (m) => m.date >= Date.now() - Number(/\d+/.exec(val)?.[0] ?? 0) * (val.endsWith("m") ? 30 : val.endsWith("y") ? 365 : 1) * 86_400_000;
      else if (key === "in") test = (m) => (val === "sent" ? m.sent : true);
      else if (key === "label") test = () => false;
      else test = (m) => `${m.subject}\n${m.text}`.toLowerCase().includes(val);
    }
    return neg ? (m) => !test(m) : test;
  };
  const all = tokens.map(one);
  return (m) => all.every((f) => f(m));
}

// The demo's mailbox: one per process, cleared at the nightly reset like the mock ERP's writes.
// Its responder is set by supplier ordering (whose suppliers it plays), so connectors don't depend on it.
// On globalThis, so route handlers and server actions (bundled apart) share one mailbox (D-116).
const shared = globalThis as typeof globalThis & { __sawwiDemoGmail?: { responder?: Responder; box?: ReturnType<typeof mockGmail> } };
const state = (shared.__sawwiDemoGmail ??= {});
export const setDemoGmailResponder = (r: Responder) => (state.responder = r);
const DAY = 86_400_000;
const demoSeed = (): MockGmailOptions["seed"] => {
  const t = Date.now();
  return [
    { thread: "t-demo-1", from: "quotes@coolbreeze.example", fromName: "Coolbreeze Air Systems", to: [DEMO_GMAIL_ADDRESS], subject: "December delivery schedule", text: "Dear team,\n\nOur trucks run to Riyadh on Sundays and Wednesdays and to Jeddah on Tuesdays this month. Orders confirmed before 2 pm go out on the next run.\n\nRegards,\nSales desk", date: t - 6 * DAY },
    { thread: "t-demo-1", from: DEMO_GMAIL_ADDRESS, fromName: "", to: ["quotes@coolbreeze.example"], subject: "Re: December delivery schedule", text: "Thank you, noted.", date: t - 6 * DAY + 3_600_000 },
    { thread: "t-demo-2", from: "sales@gulflighting.example", fromName: "Gulf Lighting Supplies", to: [DEMO_GMAIL_ADDRESS], subject: "New LED range from January", text: "Hello,\n\nWe add a 60 W LED panel to our range from January. Prices to follow with your next request.\n\nBest regards", date: t - 3 * DAY },
    // Fails on the first read: the inbox lists it under "Didn't come in" until Try again (D-121).
    { thread: "t-demo-flaky", from: "orders@alnoor.example", fromName: "Al Noor Packaging Materials", to: [DEMO_GMAIL_ADDRESS], subject: "Revised payment terms", text: "Dear team,\n\nFrom January our payment terms are 45 days from invoice. Prices are unchanged.\n\nRegards,\nAl Noor", date: t - 2 * DAY },
    // Files for the other automations (D-121): an invoice PDF from a supplier (to purchase invoices), a
    // courier's remittance (to COD) and a marketplace's settlement report (to settlements), each sent
    // there on its own as it comes in: a known sender and the right kind of file.
    { thread: "t-demo-invoice", from: "accounts@coolbreeze.example", fromName: "Coolbreeze Accounts", to: [DEMO_GMAIL_ADDRESS], subject: "Tax invoice CAS-55188", text: "Dear team,\n\nPlease find attached our tax invoice CAS-55188 for your PO-7004.\n\nRegards,\nAccounts, Coolbreeze Air Systems", date: t - 5 * DAY, attachments: [{ name: "CAS-55188.pdf", mime: "application/pdf", data: samplePdfBytes("coolbreeze-cas-55188") ?? new Uint8Array() }] },
    { thread: "t-demo-cod", from: "cod.remittance@aramex.example", fromName: "Aramex COD", to: [DEMO_GMAIL_ADDRESS], subject: "COD remittance ARX-RMT-2026-11-07", text: "Dear customer,\n\nAttached is your cash on delivery remittance for batch ARX-RMT-2026-11-07.\n\nAramex Finance", date: t - 4 * DAY, attachments: [{ name: codSample("aramex-2026-11-07")!.fileName, mime: "text/csv", data: new TextEncoder().encode(codSample("aramex-2026-11-07")!.text()) }] },
    { thread: "t-demo-settlement", from: "settlements@amazon.example", fromName: "Amazon Seller Central", to: [DEMO_GMAIL_ADDRESS], subject: "Your settlement report is ready", text: "Hello,\n\nYour settlement report for settlement 24681357911 is attached.\n\nAmazon.ae Seller Services", date: t - 2 * DAY - 3_600_000, attachments: [{ name: settlementSample("amazon-ae-24681357911")!.fileName, mime: "text/plain", data: new TextEncoder().encode(settlementSample("amazon-ae-24681357911")!.text()) }] },
    // A new supplier nobody has added yet: not pulled by the rules; "Find an email" finds it (D-121).
    { thread: "t-demo-new", from: "sales@desertlight.example", fromName: "Desert Light Trading", to: [DEMO_GMAIL_ADDRESS], subject: "Our 2027 catalogue and introduction", text: "Hello,\n\nWe supply LED panels and ceiling fans in Riyadh and Jeddah and would like to quote for your next orders.\n\nBest regards,\nDesert Light Trading", date: t - DAY },
    // Not the workspace's business: never fetched by the rules.
    { thread: "t-demo-personal", from: "friend@example.com", fromName: "A friend", to: [DEMO_GMAIL_ADDRESS], subject: "Dinner on Friday?", text: "Are you free on Friday evening?", date: t - DAY },
  ];
};
const newDemoBox = () => mockGmail({ seed: demoSeed(), responder: (s) => state.responder?.(s) ?? [], failThreadsOnce: ["t-demo-flaky"] });
export const demoGmailFetch: FetchLike = (url, init) => (state.box ??= newDemoBox()).fetch(url, init);
export const resetDemoGmail = () => (state.box = newDemoBox());
