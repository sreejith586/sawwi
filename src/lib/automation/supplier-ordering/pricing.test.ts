import { randomBytes } from "node:crypto";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { demoConnectionId } from "@/lib/connectors/mock";
import { startPull, stepPull } from "@/lib/connectors/open-pos";
import { DEMO_ORG_KEY } from "@/lib/demo/demo";
import { wipeOrgData } from "@/lib/demo/store";
import type { OutgoingEmail } from "@/lib/email/send";
import { parseUpload } from "@/lib/files/parse";
import type { NeedLine } from "./netting";
import * as pricing from "./pricing";
import { dateCell, lineRef, parseRef, parseReply, price, quoteNotes, quotesFromReply, rfqCode, rfqLines, type RfqLine } from "./rfq";
import * as service from "./service";
import * as store from "./store";

// Supplier ordering, Phase 2 (D-112): price-request lines, the sheet, reading replies back, typed-in
// prices, email, and the demo end to end. Email is a fake sender; nothing reaches Resend or an ERP.

beforeAll(() => {
  process.env.SAWWI_CONNECTOR_KEY = randomBytes(32).toString("base64");
  // The rounds are dated 17 Dec 2026, and a round takes the user's date only within a day of now:
  // pin the clock (Date only, still ticking) so the tests don't depend on the day they run.
  vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-17T10:00:00Z"));
});
afterAll(() => {
  vi.useRealTimers();
});

const need = (n: Partial<NeedLine>): NeedLine => ({ key: "k", itemNo: "A", code: "A", description: "Widget", location: "RUH", matchedBy: "item", needed: 10, inStock: 0, invoiced: 0, openPo: 0, orderedToday: 0, toOrder: 10, demandRows: 1, pos: [], invoices: [], ...n });
const LINES: RfqLine[] = [
  { no: 1, key: "a|RUH", itemNo: "A", gtin: "6281000000011", description: "Widget", location: "RUH", qty: 10 },
  { no: 2, key: "a|JED", itemNo: "A", gtin: "6281000000011", description: "Widget", location: "JED", qty: 4 },
  { no: 3, key: "b|RUH", itemNo: "B", gtin: "", description: "Gadget", location: "RUH", qty: 7 },
];

describe("price-request lines", () => {
  it("ask for what's left to order on ERP items, and list the rest as left out", () => {
    const s = rfqLines([need({ key: "1" }), need({ key: "2", itemNo: "B", toOrder: 0 }), need({ key: "3", itemNo: "X", code: "X", matchedBy: "none", toOrder: 6 })], new Map([["A", "6281"]]), "t");
    expect(s.lines).toEqual([{ no: 1, key: "1", itemNo: "A", gtin: "6281", description: "Widget", location: "RUH", qty: 10 }]);
    expect(s.leftOut).toEqual([{ code: "X", location: "RUH", qty: 6 }]);
  });

  it("line refs carry the request's code and read back", () => {
    let i = 0;
    const code = rfqCode(() => [0, 0.1, 0.5, 0.9, 0.99][i++]);
    expect(code).toMatch(/^[A-Z2-9]{5}$/);
    expect(lineRef("K7Q2M", 3)).toBe("K7Q2M-003");
    expect(parseRef(" k7q2m-003 ")).toEqual({ code: "K7Q2M", no: 3 });
    expect(parseRef("PO-1001")).toBeUndefined();
  });

  it("reads prices and dates the way suppliers write them", () => {
    expect(price("SAR 1,250.50")).toBe(1250.5);
    expect(price("")).toBeUndefined();
    expect(price("n/a")).toBeUndefined();
    expect(dateCell("2026-12-31")).toBe("2026-12-31");
    expect(dateCell("31/12/2026")).toBe("2026-12-31");
    expect(dateCell("next week")).toBeNull();
  });
});

describe("a returned sheet", () => {
  it("matches by line ref, then item no. with location, then barcode; skips rows with no price", () => {
    const reply = parseReply({
      headers: ["Line ref", "Item No.", "Barcode", "Location", "Unit Price", "Currency", "Qty you can supply", "MOQ", "Price valid until", "Remarks"],
      rows: [
        ["ABCDE-001", "", "", "", "12.5", "", "", "", "2026-12-31", ""],
        ["", "A", "", "Jeddah", "13", "usd", "2", "", "", "short"],
        ["", "", "", "", "", "", "", "", "", ""],
        ["", "Z-9", "", "", "5", "", "", "", "", ""],
      ],
    });
    expect(reply.codes).toEqual(["ABCDE"]);
    // "Jeddah" isn't JED: the item is asked at two locations, so it doesn't match on item alone.
    let r = quotesFromReply(reply, LINES, { code: "ABCDE", currency: "SAR", file: "f.xlsx" });
    expect(r.quotes.map((q) => [q.lineNo, q.unitPrice, q.currency, q.validUntil])).toEqual([[1, 12.5, "SAR", "2026-12-31"]]);
    expect(r.unmatched).toBe(2);
    const byCode = parseReply({ headers: ["Item No.", "Location", "Price"], rows: [["A", "JED", "13"], ["b", "", "8"], ["", "", ""]] });
    r = quotesFromReply(byCode, LINES, { code: "ABCDE", currency: "SAR", file: "f.xlsx" });
    expect(r.quotes.map((q) => [q.lineNo, q.unitPrice])).toEqual([[2, 13], [3, 8]]);
    const byGtin = parseReply({ headers: ["Barcode", "Location", "Price", "Qty available", "MOQ"], rows: [["6281000000011", "RUH", "11", "6", "12"], ["6281000000011", "JED", "", "", ""]] });
    r = quotesFromReply(byGtin, LINES, { code: "ABCDE", currency: "SAR", file: "f.xlsx" });
    expect(r.quotes).toMatchObject([{ lineNo: 1, unitPrice: 11, qty: 6, moq: 12, source: "sheet" }]);
    expect(r.noPrice).toBe(1);
  });

  it("says what's missing when it can't be read", () => {
    expect(() => parseReply({ headers: ["Item No.", "Qty"], rows: [] })).toThrow(/No unit price column/);
    expect(() => parseReply({ headers: ["Description", "Price"], rows: [] })).toThrow(/line ref, item no\. or barcode/);
  });

  it("flags part quantities, another currency, minimums above the need and expired prices", () => {
    const notes = quoteNotes(
      [{ supplier: "Gulf", quotes: [{ lineNo: 1, unitPrice: 1, currency: "USD", qty: 5, moq: 20, validUntil: "2026-12-01", remarks: "", source: "sheet", file: null }] }],
      LINES,
      { asOf: "2026-12-17", currency: "SAR" },
    );
    expect(notes.map((n) => n.kind)).toEqual(["part", "moq", "expired", "currency"]);
  });
});

describe("suppliers", () => {
  it("cleans what's typed in and makes the short name for file names", () => {
    expect(pricing.cleanSupplier({ vendorNo: " V-10021 ", name: "Al Noor Trading LLC", emails: "a@b.sa; c@d.sa", currency: "sar" })).toEqual({
      vendorNo: "V-10021",
      name: "Al Noor Trading LLC",
      shortName: "AlNoor",
      emails: ["a@b.sa", "c@d.sa"],
      currency: "SAR",
      active: true,
    });
    expect(() => pricing.cleanSupplier({ vendorNo: "V 1", name: "X" })).toThrow(/vendor no/);
    expect(() => pricing.cleanSupplier({ vendorNo: "V1", name: "X", emails: "nope" })).toThrow(/isn't an email/);
  });
});

describe("asking for prices, end to end", () => {
  it("the demo: price requests per supplier, sheets named for them, sample replies, typed-in prices and the Prices Excel", async () => {
    await wipeOrgData(DEMO_ORG_KEY);
    let pull = await startPull(DEMO_ORG_KEY, demoConnectionId("business-central"), null);
    while (pull.status === "running") pull = await stepPull(DEMO_ORG_KEY, pull.id);
    const round = await service.captureSample(DEMO_ORG_KEY, null, "2026-12-17");

    const { round: priced, rfqs } = await pricing.askForPrices(DEMO_ORG_KEY, round.id);
    expect(priced.status).toBe("pricing");
    // Every line to order on an ERP item; SPK-900 isn't one.
    expect(priced.rfq!.lines.map((l) => [l.itemNo, l.location, l.qty])).toEqual(
      round.result.lines.filter((l) => l.toOrder > 0 && l.matchedBy !== "none").map((l) => [l.itemNo, l.location, l.toOrder]),
    );
    expect(priced.rfq!.leftOut).toEqual([{ code: "SPK-900", location: "RUH", qty: 6 }]);
    expect(rfqs.map((r) => [r.vendorNo, r.status])).toEqual([
      ["V0003", "draft"],
      ["V0001", "draft"],
      ["V0002", "draft"],
    ]);
    // Asking again changes nothing; a new file now starts the day's second round.
    expect((await pricing.askForPrices(DEMO_ORG_KEY, round.id)).rfqs.map((r) => r.id)).toEqual(rfqs.map((r) => r.id));
    const second = await service.captureSample(DEMO_ORG_KEY, null, "2026-12-17");
    expect(second.seq).toBe(2);

    // Each supplier's sheet is named for it, and reads back as its own reply.
    const sheet = (await pricing.exportRfq(DEMO_ORG_KEY, rfqs[1].id))!;
    expect(sheet.name).toBe("RFQ_2026-12-17_V0001-Coolbreeze.xlsx");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(sheet.data);
    const ws = wb.worksheets[0];
    expect(ws.getRow(1).values).toEqual([undefined, "Line ref", "Item No.", "Barcode", "Description", "Location", "Quantity", "Unit price", "Currency", "Qty you can supply", "MOQ", "Price valid until", "Remarks"]);
    ws.getCell(2, 7).value = 99.5;
    ws.getCell(3, 7).value = 12;
    const filled = new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
    const res = await pricing.captureReply(DEMO_ORG_KEY, round.id, { name: "prices from coolbreeze.xlsx", bytes: filled });
    expect(res).toMatchObject({ priced: 2, unmatched: 0, replaced: false });
    expect(res.rfq).toMatchObject({ id: rfqs[1].id, status: "replied", replySource: "sheet" });
    // Coolbreeze's sheet on Al Noor's row is refused.
    await expect(pricing.captureReply(DEMO_ORG_KEY, round.id, { name: "x.xlsx", bytes: filled }, rfqs[0].id)).rejects.toThrow(/Coolbreeze Air Systems Co\.'s sheet, not Al Noor Packaging Materials'/);
    expect((await parseUpload("x.xlsx", filled)).rows).toHaveLength(priced.rfq!.lines.length);

    // The demo's sample replies, through the same reading, replace the earlier quotes.
    const samples = await pricing.loadSampleReplies(DEMO_ORG_KEY, round.id);
    expect(samples.map((s) => [s.rfq.vendorNo, s.priced])).toEqual([
      ["V0003", 6],
      ["V0001", 6],
      ["V0002", 5],
    ]);
    const view = await pricing.pricingView(DEMO_ORG_KEY, (await store.getRound(DEMO_ORG_KEY, round.id))!);
    expect(new Set(view.notes.map((n) => n.kind))).toEqual(new Set(["currency", "moq", "part", "expired"]));

    // Typed in: a price for Gulf Lighting's last line, and one taken away from Al Noor.
    await pricing.saveQuotes(DEMO_ORG_KEY, rfqs[2].id, [{ lineNo: 6, unitPrice: "205", qty: "", moq: "", currency: "", validUntil: "2026-12-31" }]);
    await pricing.saveQuotes(DEMO_ORG_KEY, rfqs[0].id, [{ lineNo: 1, unitPrice: "" }]);
    await expect(pricing.saveQuotes(DEMO_ORG_KEY, rfqs[0].id, [{ lineNo: 2, unitPrice: "-1" }])).rejects.toThrow(/above 0/);
    const quotes = await store.quotesForRound(DEMO_ORG_KEY, round.id);
    expect(quotes.find((q) => q.rfqId === rfqs[2].id && q.lineNo === 6)).toMatchObject({ unitPrice: 205, currency: "SAR", source: "manual", validUntil: "2026-12-31" });
    expect(quotes.filter((q) => q.rfqId === rfqs[0].id)).toHaveLength(5);

    const prices = (await pricing.exportPrices(DEMO_ORG_KEY, round.id))!;
    expect(prices.name).toBe("Prices_2026-12-17.xlsx");
    const pw = new ExcelJS.Workbook();
    await pw.xlsx.load(prices.data);
    expect(pw.worksheets[0].rowCount).toBe(1 + 3 * 6);

    // The demo sends no email; the reset clears suppliers, requests and quotes.
    await expect(pricing.emailRfqs(DEMO_ORG_KEY, round.id, { name: "A", email: "a@b.sa", workspace: "Demo" })).rejects.toThrow(/doesn't send email/);
    await wipeOrgData(DEMO_ORG_KEY);
    expect(await store.listSuppliers(DEMO_ORG_KEY)).toEqual([]);
    expect(await store.quotesForRound(DEMO_ORG_KEY, round.id)).toEqual([]);
  });

  it("a workspace: suppliers added by hand, the sheet emailed with replies to the sender, and 'sent myself'", async () => {
    const org = "so-pricing-org";
    const round = await store.createRound(org, {
      roundDate: "2026-12-17",
      demandFile: "f.xlsx",
      demand: { lines: [], rows: 0, skipped: 0, columns: { item: "Item", qty: "Qty", location: null, onHand: null, description: null } },
      result: { lines: [need({ key: "A|RUH" })], unlocated: { openPo: 0, invoiced: 0 }, tooOld: { poLines: 0, invoiceLines: 0 }, unusedSupplyLines: 0, defaultLocation: "", sources: { computedAt: "t", pull: null, invoices: { counted: 0, lines: 0 }, settings: { cutoffDays: 30, countStock: true, defaultLocation: "", locations: [], salesMinAgeDays: 0, currency: "SAR", fxRates: { USD: 3.75 } }, items: false } } as never,
      createdBy: null,
    });
    await expect(pricing.askForPrices(org, round.id)).rejects.toThrow(/Add the suppliers/);
    await pricing.saveSupplier(org, { vendorNo: "V-1", name: "Red Sea Trading Est.", emails: "buy@redsea.example, ops@redsea.example" });
    await pricing.saveSupplier(org, { vendorNo: "V-2", name: "No Mail Co" });
    const off = await pricing.saveSupplier(org, { vendorNo: "V-3", name: "Paused", active: false });
    const { rfqs } = await pricing.askForPrices(org, round.id);
    expect(rfqs.map((r) => r.vendorNo)).toEqual(["V-2", "V-1"]);

    const sent: OutgoingEmail[] = [];
    const r = await pricing.emailRfqs(org, round.id, { name: "Maha", email: "maha@client.example", workspace: "Client" }, undefined, async (e) => {
      sent.push(e);
      return { via: "log" };
    });
    expect(r).toEqual({ sent: ["Red Sea Trading Est."], noEmail: ["No Mail Co"] });
    expect(sent[0]).toMatchObject({ to: ["buy@redsea.example", "ops@redsea.example"], replyTo: "maha@client.example" });
    expect(sent[0].attachments?.[0].filename).toBe("RFQ_2026-12-17_V-1-RedSea.xlsx");
    expect(sent[0].subject).toMatch(/^Price request [A-Z2-9]{5} from Client/);
    await pricing.markSent(org, rfqs[0].id);
    expect((await store.listRfqs(org, round.id)).map((x) => [x.vendorNo, x.status, x.sentVia])).toEqual([
      ["V-2", "sent", "download"],
      ["V-1", "sent", "email"],
    ]);
    // A supplier switched on later joins the round.
    const added = await pricing.addSupplierToRound(org, round.id, off.id);
    expect(added).toMatchObject({ vendorNo: "V-3", status: "draft" });
    // A sheet with no line refs is matched by the vendor no. in its name.
    const csv = new TextEncoder().encode("Item No.,Unit price\nA,9.75\n");
    expect((await pricing.captureReply(org, round.id, { name: "RFQ_2026-12-17_V-1-RedSea.csv", bytes: csv })).rfq.vendorNo).toBe("V-1");
    await expect(pricing.captureReply(org, round.id, { name: "prices.csv", bytes: csv })).rejects.toThrow(/no line refs/);
    // Another workspace can't see any of it.
    expect(await store.getRfq("someone-else", rfqs[0].id)).toBeUndefined();
  });
});
