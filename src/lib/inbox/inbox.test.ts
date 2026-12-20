import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { listSuppliers, saveSupplier } from "@/lib/automation/supplier-ordering/pricing";
import { encryptSecret } from "@/lib/connectors/crypto";
import { resetDemoErpWrites } from "@/lib/connectors/mock";
import { DEMO_GMAIL_CREDENTIALS, gmailQuery, mockGmail } from "@/lib/connectors/mock/gmail";
import * as connStore from "@/lib/connectors/store";
import type { MailMessage } from "@/lib/connectors/types";
import { getDb } from "@/lib/db";
import { DEMO_ORG_KEY } from "@/lib/demo/demo";
import { wipeOrgData } from "@/lib/demo/store";
import * as inbox from "./inbox";
import { suggestionsFor } from "./routing";
import { classifyThread, cleanRules, counterpartyIndex, inboxQueries, NO_RULES } from "./rules";
import * as inboxStore from "./store";

// The Inbox (D-121): the rules as Gmail searches, who a thread is with, where each file is
// suggested to go, and the pull end to end against the mock mailbox (only the workspace's mail
// fetched; an invoice, a remittance and a settlement sent to their automations on their own; a
// thread that fails listed and tried again; Find an email and Pull this in; overlap and dedupe; the
// log; read state; "Not relevant"; the AI check on possibly relevant mail; one user's Inbox hidden
// from another; the cron's jobs). Nothing calls Google or Anthropic.

beforeAll(() => {
  process.env.SAWWI_CONNECTOR_KEY = randomBytes(32).toString("base64");
  vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-17T10:00:00Z"));
});
afterAll(() => {
  vi.useRealTimers();
});

const msg = (m: Partial<MailMessage>): MailMessage => ({ id: "m", threadId: "t", rfcId: "", from: "x@x.com", fromName: "", to: ["me@client.sa"], cc: [], subject: "", date: "2026-12-17T00:00:00Z", snippet: "", text: "", attachments: [], outgoing: false, ...m });

describe("what comes in", () => {
  it("knows suppliers by address and own domain, couriers and marketplaces from the rules and the well-known list; never free-mail or shared domains", () => {
    const idx = counterpartyIndex(
      [
        { id: "s1", name: "Red Sea", emails: ["buy@redsea.example", "ali@gmail.com"] },
        { id: "s2", name: "Two", emails: ["ops@shared.example"] },
        { id: "s3", name: "Three", emails: ["sales@shared.example"] },
      ],
      { ...NO_RULES, couriers: ["fastbox.example"], marketplaces: ["payouts@shop.example"], domains: ["agent.example"] },
    );
    expect(idx.byEmail.get("ali@gmail.com")).toMatchObject({ kind: "supplier", supplierId: "s1" });
    expect([...idx.byDomain.keys()].sort()).toEqual(["agent.example", "fastbox.example", "redsea.example"]);
    expect(idx.byDomain.get("fastbox.example")).toMatchObject({ kind: "courier", name: "Fastbox" });
    expect(idx.byEmail.get("payouts@shop.example")).toMatchObject({ kind: "marketplace" });
    expect(idx.wellKnown.get("aramex.com")).toMatchObject({ kind: "courier", name: "Aramex" });
    expect(counterpartyIndex([], { ...NO_RULES, wellKnown: false }).wellKnown.size).toBe(0);
  });

  it("builds Gmail searches (counterparties, well-known senders only with a file or a remittance word, refs, rules, possibly relevant), all within the window", () => {
    const idx = counterpartyIndex([{ id: "s1", name: "Red Sea", emails: ["buy@redsea.example"] }], { ...NO_RULES, wellKnown: false, couriers: ["fastbox.example"] });
    const q = inboxQueries(idx, ["K7Q2M", "ARX-RMT-2026-11-07"], { ...NO_RULES, terms: ["tender"], labels: ["Sawwi"] }, "2026-12-10T09:00:00Z");
    expect(q[0]).toBe("{from:buy@redsea.example to:buy@redsea.example from:redsea.example to:redsea.example from:fastbox.example to:fastbox.example} after:2026/12/10");
    expect(q.slice(1, 4)).toEqual(["{K7Q2M ARX-RMT-2026-11-07} after:2026/12/10", "{tender} after:2026/12/10", "label:Sawwi after:2026/12/10"]);
    expect(q[4]).toMatch(/^has:attachment \{filename:pdf .*\} \{invoice .*\} -from:me after:2026\/12\/10$/);
    const wk = inboxQueries(counterpartyIndex([], NO_RULES), [], NO_RULES, "2026-12-10T09:00:00Z")[0];
    expect(wk).toMatch(/^\{from:aramex\.com from:smsaexpress\.com .*\} \{has:attachment remittance settlement payout statement "cash on delivery" COD\} after:2026\/12\/10$/);
    // The mock reads them as Gmail would.
    const m = (x: Partial<Parameters<ReturnType<typeof gmailQuery>>[0]>) => ({ from: "x@x.com", to: ["me@client.sa"], subject: "", text: "", date: Date.parse("2026-12-15"), sent: false, attachments: [], ...x });
    expect(gmailQuery(q[0], "me@client.sa")(m({ from: "anyone@redsea.example" }))).toBe(true);
    expect(gmailQuery(q[0], "me@client.sa")(m({ from: "friend@example.com" }))).toBe(false);
    expect(gmailQuery(q[0], "me@client.sa")(m({ from: "buy@redsea.example", date: Date.parse("2026-12-01") }))).toBe(false);
    expect(gmailQuery(wk, "me@client.sa")(m({ from: "news@aramex.com", subject: "Our new service" }))).toBe(false);
    expect(gmailQuery(wk, "me@client.sa")(m({ from: "cod@aramex.com", subject: "Remittance", attachments: [{ name: "r.csv" }] }))).toBe(true);
    expect(gmailQuery(q[4], "me@client.sa")(m({ subject: "Invoice 42", attachments: [{ name: "inv.pdf" }] }))).toBe(true);
    expect(gmailQuery(q[4], "me@client.sa")(m({ subject: "Invoice 42" }))).toBe(false);
  });

  it("classifies a thread: Sawwi's own thread, a ref, a counterparty, a rule, else possibly relevant; and suggests where each file goes", () => {
    const so = { destination: "supplier_ordering", recordId: "r2", label: "", href: "", roundId: "r2", rfqId: "f2", supplierId: "s1" };
    const ctx = {
      index: counterpartyIndex([{ id: "s1", name: "Red Sea", emails: ["buy@redsea.example"] }], { ...NO_RULES, couriers: ["fastbox.example"] }),
      refs: new Map([["ARX-RMT-2026-11-07", { destination: "cod", recordId: "c1", label: "Aramex remittance ARX-RMT-2026-11-07", href: "/automation/cod/c1", roundId: null, rfqId: null, supplierId: null }]]),
      sent: new Map([["t-sent", so]]),
      rules: { ...NO_RULES, terms: ["tender"] },
    };
    expect(classifyThread([msg({ threadId: "t-sent", from: "new@other.example" })], ctx)).toMatchObject({ reason: "thread", ref: { roundId: "r2" } });
    expect(classifyThread([msg({ subject: "About ARX-RMT-2026-11-07", from: "x@other.example" })], ctx)).toMatchObject({ reason: "ref", ref: { destination: "cod", recordId: "c1" } });
    expect(classifyThread([msg({ from: "Sales@RedSea.example" })], ctx)).toMatchObject({ reason: "counterparty", counterparty: { kind: "supplier", supplierId: "s1" } });
    expect(classifyThread([msg({ from: "cod@fastbox.example" })], ctx)).toMatchObject({ reason: "counterparty", counterparty: { kind: "courier", name: "Fastbox" } });
    expect(classifyThread([msg({ from: "payouts@noon.com" })], ctx)).toMatchObject({ reason: "counterparty", counterparty: { kind: "marketplace", name: "Noon" } });
    expect(classifyThread([msg({ text: "Our tender documents" })], ctx)).toMatchObject({ reason: "rule", counterparty: null });
    expect(classifyThread([msg({ subject: "Invoice" })], ctx)).toMatchObject({ reason: "candidate" });

    const stored = (x: Partial<Parameters<typeof suggestionsFor>[0]>) => ({ messageId: "m", connectionId: "c", threadId: "t", rfcId: "", from: "a@b.c", fromName: "", to: [], subject: "", sentAt: "", snippet: "", body: "", attachments: [], outgoing: false, supplierId: null, roundId: null, rfqId: null, results: null, ai: null, aiAt: null, matchReason: null, readAt: null, counterpartyKind: null, counterpartyName: null, ...x });
    const pdf = { id: "a1", name: "INV-2201.pdf", mime: "application/pdf", size: 1 };
    const csv = { id: "a2", name: "remittance-2026-12.csv", mime: "text/csv", size: 1 };
    expect(suggestionsFor(stored({ attachments: [pdf], subject: "Tax invoice" }), { kind: "supplier", name: "Red Sea" })).toEqual([{ destination: "purchase_invoices", label: "Purchase invoices", attachment: "INV-2201.pdf", certain: true, why: "An invoice PDF from Red Sea." }]);
    expect(suggestionsFor(stored({ attachments: [csv] }), { kind: "courier", name: "Aramex" })).toMatchObject([{ destination: "cod", certain: true }]);
    expect(suggestionsFor(stored({ attachments: [{ ...csv, name: "data.csv" }] }), { kind: "marketplace", name: "Noon" })).toMatchObject([{ destination: "settlements", certain: false }]);
    expect(suggestionsFor(stored({ attachments: [csv] }), null)).toMatchObject([{ destination: "cod", certain: false }]);
    // A supplier's reply in a round: the email goes to supplier ordering with its sheets; an invoice PDF on it goes apart.
    expect(suggestionsFor(stored({ supplierId: "s1", roundId: "r1", attachments: [{ ...csv, name: "prices.csv" }, pdf] }), { kind: "supplier", name: "Red Sea" }).map((s) => [s.destination, s.attachment, s.certain])).toEqual([
      ["supplier_ordering", "", true],
      ["purchase_invoices", "INV-2201.pdf", true],
    ]);
    expect(suggestionsFor(stored({ attachments: [{ ...pdf, name: "brochure.pdf" }] }), null)).toEqual([]);
    expect(cleanRules({ domains: "@Agent.Example, not a domain", addresses: "a@b.co, nope", couriers: "Fastbox.example, cod@x.example", terms: 'price "list"', labels: " Sawwi ", wellKnown: false })).toEqual({ addresses: ["a@b.co"], domains: ["agent.example"], couriers: ["fastbox.example", "cod@x.example"], marketplaces: [], terms: ["price list"], labels: ["Sawwi"], wellKnown: false });
  });
});

describe("the pull, end to end", () => {
  it("the demo: only the workspace's mail; an invoice, a remittance and a settlement sent on their own; a failed thread tried again; Find an email and Pull this in; overlap, dedupe, log, read state", async () => {
    await wipeOrgData(DEMO_ORG_KEY);
    resetDemoErpWrites();
    const first = await inbox.pullMailbox(DEMO_ORG_KEY, "u1", "manual");
    expect(first).toMatchObject({ threads: 6, imported: 6, failed: 1, routed: 3 });
    let view = await inbox.inboxView(DEMO_ORG_KEY, "u1");
    expect(view.threads.map((t) => [t.counterparty?.kind, t.counterparty?.name, t.subject])).toEqual([
      ["marketplace", "Amazon", "Your settlement report is ready"],
      ["supplier", "Gulf Lighting Supplies", "New LED range from January"],
      ["courier", "Aramex", "COD remittance ARX-RMT-2026-11-07"],
      ["supplier", "Coolbreeze Air Systems Co.", "Tax invoice CAS-55188"],
      ["supplier", "Coolbreeze Air Systems Co.", "December delivery schedule"],
    ]);
    const sent = Object.fromEntries(view.threads.map((t) => [t.subject, t.sentTo.map((x) => x.label)]));
    expect(sent["Tax invoice CAS-55188"]).toEqual([expect.stringMatching(/^Invoice CAS-55188/)]);
    expect(sent["COD remittance ARX-RMT-2026-11-07"]).toEqual(["Aramex remittance ARX-RMT-2026-11-07"]);
    expect(sent["Your settlement report is ready"]).toEqual([expect.stringMatching(/settlement 24681357911$/)]);
    expect(view.threads.every((t) => t.toSend === 0)).toBe(true);
    // The records are there, as drafts to review.
    const db = getDb();
    expect(await db.get<{ status: string }>("SELECT status FROM cod_remittances WHERE org_key = ? AND batch_id = ?", DEMO_ORG_KEY, "ARX-RMT-2026-11-07")).toBeTruthy();
    expect((await db.get<{ status: string }>("SELECT status FROM settlement_journals WHERE org_key = ? AND settlement_id = ?", DEMO_ORG_KEY, "24681357911"))!.status).not.toMatch(/approved|pushed/);
    expect((await db.get<{ status: string }>("SELECT status FROM purchase_invoices WHERE org_key = ? AND file_name = ?", DEMO_ORG_KEY, "CAS-55188.pdf"))!.status).not.toMatch(/approved|pushed/);
    // Never fetched: the friend's email, and the new supplier nobody added.
    const stored = await db.all<{ from_addr: string }>("SELECT from_addr FROM ordering_mail WHERE org_key = ?", DEMO_ORG_KEY);
    expect(stored.map((r) => r.from_addr)).not.toContain("friend@example.com");
    expect(stored.map((r) => r.from_addr)).not.toContain("sales@desertlight.example");
    expect(view.misses).toMatchObject([{ kind: "thread", threadId: "t-demo-flaky", reason: expect.stringMatching(/Gmail is busy/) }]);
    expect(view.syncs[0]).toMatchObject({ trigger: "manual", threads: 6, imported: 6, failed: 1, status: "done" });
    // The thread view: what went where, and by whom.
    const inv = (await inbox.inboxView(DEMO_ORG_KEY, "u1", { threadId: "t-demo-invoice" })).thread!;
    const r = Object.values(inv.routing)[0];
    expect(r.suggestions).toMatchObject([{ destination: "purchase_invoices", attachment: "CAS-55188.pdf", certain: true, status: "done" }]);
    expect(r.routes).toMatchObject([{ auto: true, status: "done", records: [{ href: expect.stringMatching(/^\/automation\/purchase-invoices\//) }] }]);
    // The record knows where it came from: the link to the thread only for the mailbox's owner.
    const invId = r.routes[0].records[0].id;
    expect(await inbox.emailSourceOf(DEMO_ORG_KEY, "u1", "purchase_invoices", invId)).toMatchObject({ subject: "Tax invoice CAS-55188", from: "accounts@coolbreeze.example", auto: true, href: "/inbox?thread=t-demo-invoice" });
    expect(await inbox.emailSourceOf(DEMO_ORG_KEY, "u1", "cod", invId)).toBeNull();
    // Home and the sidebar: cheap counts.
    expect(await inbox.inboxSummary(DEMO_ORG_KEY, "u1")).toMatchObject({ unread: 5, missed: 1, sentOn: 3 });
    expect(await inbox.inboxUnread(DEMO_ORG_KEY, "u1")).toBe(5);

    // Try again: it comes in.
    expect(await inbox.retryMiss(DEMO_ORG_KEY, "u1", "thread:t-demo-flaky")).toEqual({ ok: true });
    view = await inbox.inboxView(DEMO_ORG_KEY, "u1");
    expect(view.misses).toEqual([]);
    expect(view.threads.map((t) => t.subject)).toContain("Revised payment terms");

    // A second pull overlaps the window by two days and doesn't import or route anything twice.
    const second = await inbox.pullMailbox(DEMO_ORG_KEY, "u1", "auto");
    expect(second).toMatchObject({ imported: 0, failed: 0, routed: 0 });
    const syncs = await inboxStore.listSyncs(DEMO_ORG_KEY, "demo:gmail");
    const auto = syncs.find((s) => s.trigger === "auto")!;
    const manual = syncs.find((s) => s.trigger === "manual")!;
    expect(Date.parse(manual.startedAt) - Date.parse(auto.windowFrom)).toBeGreaterThanOrEqual(2 * 86_400_000 - 1000);
    expect(auto.queries.some((q) => q.includes("ARX-RMT-2026-11-07"))).toBe(true);

    // Find an email, pull it in for a supplier, add the sender so the rules catch it next time.
    const found = await inbox.findEmails(DEMO_ORG_KEY, "u1", { from: "desertlight.example" });
    expect(found.query).toBe("from:desertlight.example");
    expect(found.results).toMatchObject([{ threadId: "t-demo-new", subject: "Our 2027 catalogue and introduction", imported: false, counterparty: null }]);
    await expect(inbox.findEmails(DEMO_ORG_KEY, "u1", { after: "2026-12-01" })).rejects.toThrow(/sender, subject or words/);
    const gulf = (await listSuppliers(DEMO_ORG_KEY)).find((s) => s.vendorNo === "V0002")!;
    const pulled = await inbox.pullThisIn(DEMO_ORG_KEY, "u1", "t-demo-new", { supplierId: gulf.id });
    expect(pulled).toMatchObject({ imported: 1, sender: "sales@desertlight.example", senderKnown: false, counterparty: { kind: "supplier", supplierId: gulf.id } });
    await inbox.addSenderToSupplier(DEMO_ORG_KEY, gulf.id, "sales@desertlight.example");
    expect((await listSuppliers(DEMO_ORG_KEY)).find((s) => s.id === gulf.id)!.emails).toContain("sales@desertlight.example");
    view = await inbox.inboxView(DEMO_ORG_KEY, "u1", { threadId: "t-demo-new" });
    expect(view.thread).toMatchObject({ counterparty: { name: "Gulf Lighting Supplies" }, reason: "manual" });
    expect((await inboxStore.lastFullSync(DEMO_ORG_KEY, "demo:gmail"))!.trigger).toBe("auto");
    // Or to the rules, as a courier.
    expect((await inbox.addSenderToRules(DEMO_ORG_KEY, "courier", "@fastbox.example")).couriers).toEqual(["aramex.example", "fastbox.example"]);

    // Opening a thread marks it read; "Not relevant" takes it out.
    await inbox.openThread(DEMO_ORG_KEY, "u1", "t-demo-new");
    view = await inbox.inboxView(DEMO_ORG_KEY, "u1", { filter: "unread" });
    expect(view.threads.map((t) => t.threadId)).not.toContain("t-demo-new");
    await inbox.setThread(DEMO_ORG_KEY, "u1", "t-demo-new", { dismiss: true });
    expect((await inbox.inboxView(DEMO_ORG_KEY, "u1")).threads.map((t) => t.threadId)).not.toContain("t-demo-new");

    // A reply in the courier's thread: drafted from the thread and the remittance Sawwi made of it.
    const { draftReply } = await import("@/lib/automation/supplier-ordering/mail");
    const codMsg = (await inboxStore.threadMessages(DEMO_ORG_KEY, "t-demo-cod"))[0];
    const d = await draftReply(DEMO_ORG_KEY, codMsg.messageId, { name: "Maha", workspace: "Demo", userId: "u1" });
    expect(d).toMatchObject({ roundId: "", threadId: "t-demo-cod", kind: "reply", author: "demo", to: ["cod.remittance@aramex.example"] });
    expect(d.facts).toMatchObject({ supplier: "Aramex", records: [expect.stringMatching(/Aramex COD remittance ARX-RMT-2026-11-07/)] });
    expect((await inbox.inboxView(DEMO_ORG_KEY, "u1", { threadId: "t-demo-cod" })).thread!.drafts.map((x) => x.id)).toEqual([d.id]);
    // The agent can only propose sending it: a card, run by the user's Confirm.
    const { proposeInboxSend, decide } = await import("@/lib/agent/actions");
    const card = await proposeInboxSend(DEMO_ORG_KEY, "u1", [d.id]);
    expect(card).toMatchObject({ kind: "inbox_send", status: "pending", invoices: [{ id: d.id, total: "cod.remittance@aramex.example", href: "/inbox?thread=t-demo-cod" }] });
    await expect(proposeInboxSend(DEMO_ORG_KEY, "u2", [d.id])).rejects.toThrow(/teammate's draft/);
    expect((await decide(DEMO_ORG_KEY, "u1", card.id, "confirm")).results).toEqual([{ label: expect.any(String), ok: true, message: "Sent." }]);
    await wipeOrgData(DEMO_ORG_KEY);
    resetDemoErpWrites();
  });

  it("a workspace: each user's Inbox is their own; Send to by hand and its failure listed; the AI check on possibly relevant mail; the cron queues a pull per mailbox", async () => {
    const org = "inbox-org";
    const t = Date.now();
    const box = mockGmail({
      address: "maha@client.example",
      seed: [
        { thread: "t-x", from: "buy@redsea.example", fromName: "Red Sea", to: ["maha@client.example"], subject: "Hello", text: "Our news.", date: t - 86_400_000, attachments: [{ name: "statement.pdf", mime: "application/pdf", data: new TextEncoder().encode("not a pdf") }] },
        { thread: "t-spam", from: "billing@saas.example", fromName: "SaaS", to: ["maha@client.example"], subject: "Your invoice", text: "Thanks for your subscription.", date: t - 86_400_000, attachments: [{ name: "invoice.pdf", mime: "application/pdf", data: new Uint8Array([1]) }] },
        { thread: "t-cand", from: "new@vendor.example", fromName: "New Vendor", to: ["maha@client.example"], subject: "Quotation", text: "Our quote.", date: t - 86_400_000, attachments: [{ name: "quote.xlsx", mime: "application/vnd.ms-excel", data: new Uint8Array([1]) }] },
      ],
    });
    const deps = { fetch: box.fetch, sleep: async () => {} };
    await connStore.insertConnection({ orgKey: org, provider: "gmail", accountLabel: "maha@client.example", secretEnc: encryptSecret({ ...DEMO_GMAIL_CREDENTIALS, email: "maha@client.example" }, `sawwi:${org}:gmail`), createdBy: "user-a", environment: "production", ownerUserId: "user-a" });
    await saveSupplier(org, { vendorNo: "V-1", name: "Red Sea Trading", emails: "buy@redsea.example" });
    // The AI check sees only the sender, subject, snippet and file names; it sets the SaaS bill aside.
    const seen: string[] = [];
    const checker = async (_: string, c: { from: string; subject: string }) => (seen.push(c.from), { relevant: c.from !== "billing@saas.example", why: "" });
    const r = await inbox.pullMailbox(org, "user-a", "manual", { deps, checker });
    expect(r).toMatchObject({ threads: 3, imported: 3, routed: 0 });
    expect(seen.sort()).toEqual(["billing@saas.example", "new@vendor.example"]);
    const v = await inbox.inboxView(org, "user-a");
    expect(v.threads.map((x) => [x.subject, x.reason])).toEqual(expect.arrayContaining([["Hello", "counterparty"], ["Quotation", "candidate"]]));
    expect(v.threads.map((x) => x.subject)).not.toContain("Your invoice");
    // Not certain (no invoice word), so it waits for a person: Send to purchase invoices, which can't read it.
    const hello = v.threads.find((x) => x.subject === "Hello")!;
    expect(hello.toSend).toBe(1);
    const m = (await inboxStore.threadMessages(org, "t-x"))[0];
    await expect(inbox.sendTo(org, "user-a", m.messageId, "purchase_invoices", "statement.pdf", { deps })).rejects.toThrow(/statement\.pdf/);
    const misses = (await inbox.inboxView(org, "user-a")).misses;
    expect(misses).toMatchObject([{ kind: "attachment", label: "statement.pdf → Purchase invoices", reason: expect.stringMatching(/statement\.pdf/) }]);
    expect(await inbox.retryMiss(org, "user-a", misses[0].item, { deps })).toMatchObject({ ok: false });
    // Keeping a possibly relevant one, as a supplier.
    const red = (await listSuppliers(org))[0];
    await inbox.setThread(org, "user-a", "t-cand", { keep: { supplierId: red.id } });
    expect((await inbox.inboxView(org, "user-a", { threadId: "t-cand" })).thread).toMatchObject({ reason: "manual", counterparty: { kind: "supplier", name: "Red Sea Trading" } });

    // Someone else in the workspace sees nothing of it, and can't pull it or send it anywhere.
    expect(await inbox.inboxView(org, "user-b")).toMatchObject({ source: null, threads: [] });
    await expect(inbox.pullMailbox(org, "user-b", "manual", { deps })).rejects.toThrow(/haven't connected your Gmail/);
    await expect(inbox.sendTo(org, "user-b", m.messageId, "purchase_invoices", "statement.pdf", { deps })).rejects.toThrow(/haven't connected your Gmail/);

    // The cron: one pull job per personal mailbox and 15-minute slot.
    const now = new Date("2026-12-17T10:07:00Z");
    expect((await inbox.queueMailboxPulls(now)).queued).toBeGreaterThanOrEqual(1);
    expect((await inbox.queueMailboxPulls(now)).queued).toBe(0);
    expect(await getDb().get("SELECT payload_json FROM jobs WHERE key LIKE ?", `mailbox_pull:%:2026-12-17T10:00`)).toBeTruthy();
    expect(await inbox.runMailboxPull({})).toEqual({ skipped: "No mailbox in the job." });
    expect(await inbox.runMailboxPull({ orgKey: org, userId: "user-b" })).toMatchObject({ skipped: expect.stringMatching(/haven't connected/) });
  });
});
