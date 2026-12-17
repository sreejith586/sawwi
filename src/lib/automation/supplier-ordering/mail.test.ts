import { randomBytes } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { gmail, htmlToText, toMailMessage, GOOGLE_TOKEN_URL } from "@/lib/connectors/gmail";
import { resetDemoErpWrites } from "@/lib/connectors/mock";
import { DEMO_GMAIL_CODE, DEMO_GMAIL_CREDENTIALS, mockGmail } from "@/lib/connectors/mock/gmail";
import { startPull, stepPull } from "@/lib/connectors/open-pos";
import { demoConnectionId } from "@/lib/connectors/mock";
import * as connStore from "@/lib/connectors/store";
import { encryptSecret } from "@/lib/connectors/crypto";
import { DEMO_ORG_KEY } from "@/lib/demo/demo";
import { wipeOrgData } from "@/lib/demo/store";
import { buildRaw, parseRaw } from "@/lib/email/mime";
import * as mail from "./mail";
import type { MailReader } from "./mail-ai";
import * as orders from "./orders";
import * as pricing from "./pricing";
import * as service from "./service";
import * as store from "./store";

// Supplier ordering, Phase 4 (D-114): the Gmail connector against the mock mailbox, raw messages,
// and the round's mail end to end: drafts that send nothing until approved, sending in the
// supplier's thread, returned sheets read from replies, prices in an email body read by a fake
// AI and used only when a person says so. Nothing reaches Google, Resend or the AI.

beforeAll(() => {
  process.env.SAWWI_CONNECTOR_KEY = randomBytes(32).toString("base64");
});
afterEach(() => {
  delete process.env.SAWWI_GOOGLE_CLIENT_ID;
  delete process.env.SAWWI_GOOGLE_CLIENT_SECRET;
});

describe("raw messages", () => {
  it("build and read back: text, an attachment, threading headers and a non-ASCII subject", () => {
    const raw = buildRaw({ to: ["a@b.sa"], subject: "Price request — Riyadh", text: "Hello\nسلام", inReplyTo: "<m1@x>", attachments: [{ filename: "RFQ_2026-12-17_V1-Red.xlsx", contentType: "application/octet-stream", data: new Uint8Array([1, 2, 3]) }] });
    expect(raw).toMatch(/Subject: =\?UTF-8\?B\?/);
    expect(raw).toMatch(/In-Reply-To: <m1@x>\r\nReferences: <m1@x>/);
    const back = parseRaw(raw);
    expect(back).toMatchObject({ to: ["a@b.sa"], subject: "Price request — Riyadh", inReplyTo: "<m1@x>", text: "Hello\nسلام" });
    expect([...back.attachments[0].data]).toEqual([1, 2, 3]);
    expect(parseRaw(buildRaw({ to: ["a@b.sa"], subject: "Hi", text: "Just text" })).text).toBe("Just text");
  });
});

describe("the Gmail connector", () => {
  it("signs in with Google (offline access), keeps the refresh token Google doesn't resend, and reads the profile", async () => {
    process.env.SAWWI_GOOGLE_CLIENT_ID = "id";
    process.env.SAWWI_GOOGLE_CLIENT_SECRET = "secret";
    const box = mockGmail();
    const deps = { fetch: box.fetch, sleep: async () => {} };
    const url = new URL(gmail.oauth!.authorizeUrl(gmail.oauth!.app()!, "https://app/cb", "st"));
    expect(url.searchParams.get("scope")).toBe("https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send");
    expect(url.searchParams.get("access_type")).toBe("offline");
    const creds = await gmail.oauth!.complete(gmail.oauth!.app()!, new URLSearchParams({ code: DEMO_GMAIL_CODE }), "https://app/cb", deps);
    expect(creds.email).toBe(DEMO_GMAIL_CREDENTIALS.email);
    await expect(gmail.oauth!.complete(gmail.oauth!.app()!, new URLSearchParams({ code: DEMO_GMAIL_CODE, scope: "openid" }), "https://app/cb", deps)).rejects.toThrow(/needs to read your mail/);
    // An expired access token is refreshed; the refresh answer has no refresh token, so the old one stays.
    const saved: Record<string, string>[] = [];
    const expired = { ...creds, expiresAt: "0" };
    expect(await gmail.test(expired, { ...deps, saveCredentials: async (c) => void saved.push(c) })).toEqual({ accountLabel: DEMO_GMAIL_CREDENTIALS.email });
    expect(saved[0].refreshToken).toBe(DEMO_GMAIL_CREDENTIALS.refreshToken);
    expect(GOOGLE_TOKEN_URL).toBe("https://oauth2.googleapis.com/token");
  });

  it("reads Gmail's message shape: addresses, text from HTML, attachments", () => {
    const b = (s: string) => Buffer.from(s).toString("base64url");
    const m = toMailMessage(
      {
        id: "m1",
        threadId: "t1",
        internalDate: String(Date.UTC(2026, 11, 17)),
        snippet: "Prices",
        payload: {
          mimeType: "multipart/mixed",
          headers: [
            { name: "From", value: '"Red Sea Trading" <Buy@RedSea.example>' },
            { name: "To", value: "me@x.sa, Other <o@x.sa>" },
            { name: "Subject", value: "Re: Price request" },
            { name: "Message-ID", value: "<abc@mail>" },
          ],
          parts: [{ mimeType: "multipart/alternative", parts: [{ mimeType: "text/html", body: { data: b("<p>LED&nbsp;40: <b>39.10</b></p><br>Thanks") } }] }, { mimeType: "text/csv", filename: "prices.csv", body: { attachmentId: "a1", size: 10 } }],
        },
      },
      "me@x.sa",
    );
    expect(m).toMatchObject({ from: "buy@redsea.example", fromName: "Red Sea Trading", to: ["me@x.sa", "o@x.sa"], rfcId: "<abc@mail>", text: "LED 40: 39.10\n\nThanks", outgoing: false, date: "2026-12-17T00:00:00.000Z" });
    expect(m.attachments).toEqual([{ id: "a1", name: "prices.csv", mime: "text/csv", size: 10 }]);
    expect(htmlToText("<td>A</td><td>B</td></tr>")).toBe("A\tB");
  });
});

describe("supplier mail, end to end", () => {
  it("the demo: drafts send nothing until approved; replies come back in the thread, sheets are read and body prices wait for a person", async () => {
    await wipeOrgData(DEMO_ORG_KEY);
    resetDemoErpWrites();
    let pull = await startPull(DEMO_ORG_KEY, demoConnectionId("business-central"), null);
    while (pull.status === "running") pull = await stepPull(DEMO_ORG_KEY, pull.id);
    const round = await service.captureSample(DEMO_ORG_KEY, null, "2026-12-17");
    const { rfqs } = await pricing.askForPrices(DEMO_ORG_KEY, round.id);
    const sender = { name: "Maha", workspace: "Sawwi Demo Trading", userId: "u1" };

    // Before anything is sent, Check mail finds the older threads with the suppliers, outside the round.
    let synced = await mail.syncMail(DEMO_ORG_KEY, round.id);
    expect(synced).toMatchObject({ threads: 2, sheets: 0, aiRead: 0 });
    let view = await mail.mailView(DEMO_ORG_KEY, (await store.getRound(DEMO_ORG_KEY, round.id))!);
    expect(view.source).toMatchObject({ demo: true });
    expect(view.suppliers.find((s) => s.vendorNo === "V0001")!.threads.map((t) => [t.subject, t.inRound, t.messages.length])).toEqual([["December delivery schedule", false, 2]]);

    // Drafting sends nothing: every price request waits for approval.
    expect(await mail.draftPriceRequests(DEMO_ORG_KEY, round.id, sender)).toEqual({ drafted: 3, noEmail: [] });
    expect(await mail.draftPriceRequests(DEMO_ORG_KEY, round.id, sender)).toEqual({ drafted: 0, noEmail: [] });
    let drafts = await store.listDrafts(DEMO_ORG_KEY, round.id);
    expect(drafts.map((d) => [d.kind, d.status, d.attachment?.name])).toEqual([
      ["rfq", "draft", "RFQ_2026-12-17_V0003-AlNoor.xlsx"],
      ["rfq", "draft", "RFQ_2026-12-17_V0001-Coolbreeze.xlsx"],
      ["rfq", "draft", "RFQ_2026-12-17_V0002-GulfLighting.xlsx"],
    ]);
    expect((await store.listRfqs(DEMO_ORG_KEY, round.id)).every((r) => r.status === "draft" && !r.sentAt)).toBe(true);

    // An edit, then approval sends each in its own new thread.
    await expect(mail.editDraft(DEMO_ORG_KEY, drafts[1].id, { to: "not-an-email" })).rejects.toThrow(/isn't an email address/);
    await mail.editDraft(DEMO_ORG_KEY, drafts[1].id, { subject: "Prices please: Coolbreeze" });
    for (const d of drafts) await mail.approveAndSend(DEMO_ORG_KEY, d.id, "u1");
    await expect(mail.approveAndSend(DEMO_ORG_KEY, drafts[0].id, "u1")).rejects.toThrow(/sent already/);
    const sentRfqs = await store.listRfqs(DEMO_ORG_KEY, round.id);
    expect(sentRfqs.map((r) => [r.vendorNo, r.status, r.sentVia, Boolean(r.threadId)])).toEqual([
      ["V0003", "sent", "email", true],
      ["V0001", "sent", "email", true],
      ["V0002", "sent", "email", true],
    ]);

    // The suppliers answered in the threads: two sheets are read straight away; Al Noor's body waits for a person.
    synced = await mail.syncMail(DEMO_ORG_KEY, round.id);
    expect(synced).toMatchObject({ sheets: 2, aiRead: 1 });
    let quotes = await store.quotesForRound(DEMO_ORG_KEY, round.id);
    const id = (v: string) => rfqs.find((r) => r.vendorNo === v)!.id;
    expect(quotes.filter((q) => q.rfqId === id("V0001"))).toHaveLength(6);
    expect(quotes.filter((q) => q.rfqId === id("V0002"))).toHaveLength(5);
    expect(quotes.filter((q) => q.rfqId === id("V0003"))).toHaveLength(0);
    view = await mail.mailView(DEMO_ORG_KEY, (await store.getRound(DEMO_ORG_KEY, round.id))!);
    const alNoor = view.suppliers.find((s) => s.vendorNo === "V0003")!.threads[0];
    expect(alNoor).toMatchObject({ inRound: true });
    const reply = alNoor.messages.find((m) => !m.outgoing)!;
    expect(reply.ai).toMatchObject({ status: "read", model: "demo" });
    expect(reply.ai!.quotes).toHaveLength(6);
    expect(reply.ai!.quotes[0]).toMatchObject({ currency: "USD", moq: expect.any(Number), source: "ai" });
    const cool = view.suppliers.find((s) => s.vendorNo === "V0001")!.threads.find((t) => t.inRound)!;
    expect(cool.subject).toBe("Prices please: Coolbreeze");
    expect(cool.messages.find((m) => !m.outgoing)!.results).toEqual([{ file: "RFQ_2026-12-17_V0001-Coolbreeze_prices.csv", priced: 6, lines: 6, unmatched: 0 }]);

    // A person uses Al Noor's prices.
    expect(await mail.useEmailPrices(DEMO_ORG_KEY, reply.messageId, "u1")).toBe(6);
    await expect(mail.useEmailPrices(DEMO_ORG_KEY, reply.messageId, "u1")).rejects.toThrow(/in already/);
    quotes = await store.quotesForRound(DEMO_ORG_KEY, round.id);
    expect(quotes.filter((q) => q.rfqId === id("V0003")).every((q) => q.source === "ai")).toBe(true);

    // Gulf priced 5 of 6: a follow-up goes in its thread, replying to its last message.
    expect(await mail.draftFollowUps(DEMO_ORG_KEY, round.id, sender)).toEqual({ drafted: 1 });
    drafts = await store.listDrafts(DEMO_ORG_KEY, round.id);
    const follow = drafts.find((d) => d.kind === "follow_up")!;
    expect(follow).toMatchObject({ supplierId: rfqs.find((r) => r.vendorNo === "V0002")!.supplierId, threadId: sentRfqs.find((r) => r.vendorNo === "V0002")!.threadId });
    expect(follow.inReplyTo).toMatch(/@mock\.sawwi>$/);
    expect(follow.body).toMatch(/AC-18K/);
    await mail.discardDraft(DEMO_ORG_KEY, follow.id);

    // Orders: confirm, draft the order emails (in the RFQ threads), approve one; an order changed since its draft is refused.
    await orders.confirm(DEMO_ORG_KEY, round.id, undefined, "u1");
    expect((await mail.draftOrders(DEMO_ORG_KEY, round.id, sender)).drafted).toBeGreaterThan(1);
    drafts = (await store.listDrafts(DEMO_ORG_KEY, round.id)).filter((d) => d.kind === "order");
    const first = drafts[0];
    expect(first.threadId).toBe(sentRfqs.find((r) => r.id === first.rfqId)!.threadId);
    expect(first.attachment).toMatchObject({ kind: "po", name: expect.stringMatching(/^PO_2026-12-17_V\d+-\w+_(RUH|JED)\.xlsx$/) });
    await mail.approveAndSend(DEMO_ORG_KEY, first.id, "u1");
    expect((await store.getConfirmation(DEMO_ORG_KEY, first.confirmationId!))!.sentVia).toBe("email");
    const second = drafts[1];
    const v = await orders.allocationView(DEMO_ORG_KEY, (await store.getRound(DEMO_ORG_KEY, round.id))!);
    const line = v.groups.find((g) => g.confirmation?.id === second.confirmationId)!.lines[0];
    await orders.chooseSupplier(DEMO_ORG_KEY, round.id, line.lineNo, null, "Not today", "u1");
    await expect(mail.approveAndSend(DEMO_ORG_KEY, second.id, "u1")).rejects.toThrow(/changed since it was drafted/);

    // A reply to the supplier's message, in its thread.
    const r = await mail.draftReply(DEMO_ORG_KEY, reply.messageId, sender);
    expect(r).toMatchObject({ kind: "reply", to: ["orders@alnoor.example"], threadId: alNoor.threadId, inReplyTo: reply.rfcId });

    await wipeOrgData(DEMO_ORG_KEY);
    expect(await store.listDrafts(DEMO_ORG_KEY, round.id)).toEqual([]);
    resetDemoErpWrites();
  });

  it("a workspace with Gmail: a real-shaped connection (any Sandbox/Production mode), the AI reader once per message, and its guard", async () => {
    const org = "so-mail-org";
    process.env.SAWWI_GOOGLE_CLIENT_ID = "id";
    process.env.SAWWI_GOOGLE_CLIENT_SECRET = "secret";
    const box = mockGmail({
      address: "buyer@client.example",
      responder: (s) => (s.to.includes("buy@redsea.example") ? [{ from: "buy@redsea.example", fromName: "Red Sea", text: `WIDGET-1 Widget: 9.50 SAR each, all available.` }] : []),
    });
    const deps = { fetch: box.fetch, sleep: async () => {} };
    // Saved the way "Connect with Gmail" saves it, as a Sandbox connection in a Production workspace.
    const creds = { ...DEMO_GMAIL_CREDENTIALS, email: "buyer@client.example" };
    const saved = await connStore.insertConnection({ orgKey: org, provider: "gmail", accountLabel: "buyer@client.example", secretEnc: encryptSecret(creds, `sawwi:${org}:gmail`), createdBy: null, environment: "sandbox" });
    await connStore.setWorkspaceMode(org, "production", null);
    expect(await mail.mailSource(org)).toMatchObject({ connectionId: saved.id, demo: false });

    const round = await store.createRound(org, {
      roundDate: "2026-12-17",
      demandFile: "f.xlsx",
      demand: { lines: [], rows: 0, skipped: 0, columns: { item: "Item", qty: "Qty", location: null, onHand: null, description: null } },
      result: { lines: [{ key: "W|RUH", itemNo: "WIDGET-1", code: "WIDGET-1", description: "Widget", location: "RUH", matchedBy: "item", needed: 10, inStock: 0, invoiced: 0, openPo: 0, orderedToday: 0, toOrder: 10, demandRows: 1, pos: [], invoices: [] }], unlocated: { openPo: 0, invoiced: 0 }, tooOld: { poLines: 0, invoiceLines: 0 }, unusedSupplyLines: 0, defaultLocation: "", sources: {} } as never,
      createdBy: null,
    });
    await pricing.saveSupplier(org, { vendorNo: "V-1", name: "Red Sea Trading", emails: "buy@redsea.example" });
    await pricing.askForPrices(org, round.id);
    await mail.draftPriceRequests(org, round.id, { name: "", workspace: "Client", userId: null });
    const [d] = await store.listDrafts(org, round.id);
    expect(box.sent).toHaveLength(0);
    await mail.approveAndSend(org, d.id, "u1", { deps });
    expect(box.sent).toHaveLength(1);
    expect(box.sent[0].attachments[0].filename).toBe("RFQ_2026-12-17_V-1-RedSea.xlsx");

    // The reply names the item but has no sheet: the AI reads it once, with the request's lines.
    let calls = 0;
    const fake: MailReader = async (body, lines, code) => {
      calls++;
      expect(body).toContain("Widget");
      return { prices: { is_price_reply: true, lines: [{ ref: `${code}-001`, unit_price: 9.5, currency: "SAR", qty_available: null, moq: null, valid_until: "" }], notes: "" }, model: "claude-sonnet-5-5", usage: { model: "claude-sonnet-5-5", inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 } };
    };
    const res = await mail.syncMail(org, round.id, { deps, reader: fake });
    expect(res).toMatchObject({ newMessages: 2, aiRead: 1 });
    await mail.syncMail(org, round.id, { deps, reader: fake });
    expect(calls).toBe(1);
    const view = await mail.mailView(org, (await store.getRound(org, round.id))!);
    const incoming = view.suppliers[0].threads[0].messages.find((m) => !m.outgoing)!;
    expect(incoming.ai).toMatchObject({ status: "read", quotes: [{ lineNo: 1, unitPrice: 9.5 }] });
    // Nothing counts until a person uses it.
    expect(await store.quotesForRound(org, round.id)).toEqual([]);
    expect(mail.ownText("Our price 9.50\n\nOn Tue, 17 Dec 2026 buyer wrote:\n> Please price WIDGET-1")).toBe("Our price 9.50");
  });
});
