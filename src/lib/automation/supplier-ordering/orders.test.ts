import { randomBytes } from "node:crypto";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { demoConnectionId } from "@/lib/connectors/mock";
import { startPull, stepPull } from "@/lib/connectors/open-pos";
import { DEMO_ORG_KEY } from "@/lib/demo/demo";
import { wipeOrgData } from "@/lib/demo/store";
import type { OutgoingEmail } from "@/lib/email/send";
import { allocate, groupHash, orderGroups, poRef, toLocal, type Bidder } from "./allocate";
import * as orders from "./orders";
import * as pricing from "./pricing";
import type { Quote, RfqLine } from "./rfq";
import * as service from "./service";
import * as store from "./store";

// Supplier ordering, Phase 3 (D-113): the allocation rules, orders per supplier × location, the
// hash that withdraws a changed confirmation, "ordered today", and the demo end to end through
// the Business Central workbook. Email is a fake sender; nothing reaches Resend or an ERP.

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

const line = (no: number, qty: number, location = "RUH", itemNo = `I${no}`): RfqLine => ({ no, key: `${itemNo}|${location}`, itemNo, gtin: "", description: `Item ${no}`, location, qty });
const q = (lineNo: number, unitPrice: number, more: Partial<Quote> = {}): Quote => ({ lineNo, unitPrice, currency: "SAR", qty: null, moq: null, validUntil: null, remarks: "", source: "sheet", file: null, ...more });
const bidder = (id: string, quotes: Quote[]): Bidder => ({ rfqId: id, vendorNo: id.toUpperCase(), name: id, shortName: id, currency: "SAR", quotes });
const OPTS = { asOf: "2026-12-17", currency: "SAR", rates: { USD: 3.75 } };

describe("the allocation", () => {
  it("the lowest price in SAR wins, after converting other currencies", () => {
    expect(toLocal(10, "USD", "SAR", { USD: 3.75 })).toBe(37.5);
    expect(toLocal(10, "EUR", "SAR", { USD: 3.75 })).toBeNull();
    const [a] = allocate([line(1, 10)], [bidder("a", [q(1, 40)]), bidder("b", [q(1, 10, { currency: "USD" })])], OPTS);
    expect(a.picks).toEqual([{ rfqId: "b", qty: 10, unitPrice: 10, currency: "USD", unitLocal: 37.5, reason: "lowest" }]);
    expect(a.flags).toEqual([]);
  });

  it("splits to the next cheapest when the cheapest can't supply all of it; what's left is short", () => {
    const [a] = allocate([line(1, 50)], [bidder("a", [q(1, 5, { qty: 20 })]), bidder("b", [q(1, 6, { qty: 10 })])], OPTS);
    expect(a.picks.map((p) => [p.rfqId, p.qty, p.reason])).toEqual([
      ["a", 20, "lowest"],
      ["b", 10, "split"],
    ]);
    expect(a).toMatchObject({ ordered: 30, short: 20 });
    expect(a.flags).toEqual(["split", "short"]);
  });

  it("skips expired prices, minimums above the need and currencies with no rate, and flags them", () => {
    const [a, b, c] = allocate(
      [line(1, 10), line(2, 10), line(3, 10)],
      [bidder("a", [q(1, 1, { validUntil: "2026-12-01" }), q(2, 1, { moq: 50 }), q(3, 1, { currency: "EUR" })]), bidder("b", [q(1, 9), q(2, 9)])],
      OPTS,
    );
    expect(a.picks[0].rfqId).toBe("b");
    expect(b.picks[0].rfqId).toBe("b");
    expect(b.flags).toContain("moq");
    expect(c.picks).toEqual([]);
    expect(c.flags).toEqual(["no_rate", "short"]);
    expect(allocate([line(1, 10)], [], OPTS)[0].flags).toEqual(["no_price", "short"]);
  });

  it("a tie goes to the supplier already winning more lines (fewer POs), and is flagged", () => {
    const all = allocate([line(1, 1), line(2, 1)], [bidder("a", [q(1, 5), q(2, 5)]), bidder("b", [q(1, 4), q(2, 5)])], OPTS);
    expect(all[1].picks[0].rfqId).toBe("b");
    expect(all[1].flags).toEqual(["tie"]);
  });

  it("a person's choice wins: all of it to that supplier (ordering its minimum), or nothing today", () => {
    const quotes = [bidder("a", [q(1, 5), q(2, 5)]), bidder("b", [q(1, 9, { moq: 30 }), q(2, 9)])];
    const at = "t";
    const [one, two] = allocate([line(1, 20), line(2, 20)], quotes, { ...OPTS, overrides: [{ lineNo: 1, rfqId: "b", reason: "Faster", by: null, at }, { lineNo: 2, rfqId: null, reason: "Not today", by: null, at }] });
    expect(one.picks).toMatchObject([{ rfqId: "b", qty: 30, reason: "manual" }]);
    expect(one.flags).toEqual(["manual", "moq"]);
    expect(two).toMatchObject({ picks: [], short: 20 });
    expect(two.flags).toEqual(["manual", "not_ordered"]);
  });

  it("orders group per supplier × location; the hash changes with any line", () => {
    const all = allocate([line(1, 5, "RUH"), line(2, 5, "JED"), line(3, 5, "RUH")], [bidder("a", [q(1, 1), q(2, 1), q(3, 1)])], OPTS);
    const groups = orderGroups(all);
    expect(groups.map((g) => [g.rfqId, g.location, g.lines.length, g.value])).toEqual([
      ["a", "RUH", 2, 10],
      ["a", "JED", 1, 5],
    ]);
    expect(groupHash("a", "RUH", groups[0].lines)).toBe(groups[0].hash);
    expect(groupHash("a", "RUH", [{ ...groups[0].lines[0], qty: 6 }, groups[0].lines[1]])).not.toBe(groups[0].hash);
    expect(poRef("2026-12-17", 2, 3)).toBe("SW261217-2-03");
  });
});

describe("picking suppliers and sending orders, end to end", () => {
  it("the demo: allocation from the sample replies, a choice, confirmations, the hash, order sheets, the BC workbook and 'ordered today'", async () => {
    await wipeOrgData(DEMO_ORG_KEY);
    let pull = await startPull(DEMO_ORG_KEY, demoConnectionId("business-central"), null);
    while (pull.status === "running") pull = await stepPull(DEMO_ORG_KEY, pull.id);
    const round = await service.captureSample(DEMO_ORG_KEY, null, "2026-12-17");
    const { rfqs } = await pricing.askForPrices(DEMO_ORG_KEY, round.id);
    await pricing.loadSampleReplies(DEMO_ORG_KEY, round.id);
    const id = (vendorNo: string) => rfqs.find((r) => r.vendorNo === vendorNo)!.id;

    let view = await orders.allocationView(DEMO_ORG_KEY, (await store.getRound(DEMO_ORG_KEY, round.id))!);
    const led = view.allocations.find((a) => a.line.itemNo === "LED-40" && a.line.location === "RUH")!;
    // Gulf Lighting is cheapest but has 25 of 50: the rest goes to Coolbreeze. Al Noor's minimum is above the need.
    expect(led.picks.map((p) => [p.rfqId, p.qty])).toEqual([
      [id("V0002"), 25],
      [id("V0001"), 25],
    ]);
    expect(led.flags).toEqual(["split", "moq"]);
    // Al Noor's USD prices are compared in SAR at 3.75.
    expect(led.offers.find((o) => o.rfqId === id("V0003"))?.unitLocal).toBeCloseTo(43.35, 1);
    expect(view.groups.map((g) => [g.vendorNo, g.location, g.lines.length])).toEqual([
      ["V0001", "JED", 3],
      ["V0001", "RUH", 3],
      ["V0002", "RUH", 1],
    ]);
    expect(view.totals).toMatchObject({ lines: 6, short: 0, orders: 3 });
    expect(view.missingRates).toEqual([]);

    // A choice: the Riyadh air conditioners from Al Noor instead.
    const ac = view.allocations.find((a) => a.line.itemNo === "AC-18K")!;
    await orders.chooseSupplier(DEMO_ORG_KEY, round.id, ac.line.no, id("V0003"), "Faster delivery", null);
    await orders.confirm(DEMO_ORG_KEY, round.id, undefined, null);
    view = await orders.allocationView(DEMO_ORG_KEY, (await store.getRound(DEMO_ORG_KEY, round.id))!);
    expect(view.groups.map((g) => [g.vendorNo, g.location, g.poRef, g.confirmation?.current])).toEqual([
      ["V0003", "RUH", "SW261217-1-01", true],
      ["V0001", "JED", "SW261217-1-02", true],
      ["V0001", "RUH", "SW261217-1-03", true],
      ["V0002", "RUH", "SW261217-1-04", true],
    ]);
    const alNoor = view.groups[0];
    expect(alNoor.fileName).toBe("PO_2026-12-17_V0003-AlNoor_RUH.xlsx");
    expect(alNoor.currency).toBe("USD");

    // Changing a confirmed line withdraws that confirmation until it's confirmed again.
    await orders.chooseSupplier(DEMO_ORG_KEY, round.id, ac.line.no, undefined, "", null);
    view = await orders.allocationView(DEMO_ORG_KEY, (await store.getRound(DEMO_ORG_KEY, round.id))!);
    expect(view.groups.find((g) => g.vendorNo === "V0001" && g.location === "RUH")?.confirmation?.current).toBe(false);
    expect(view.stale.map((c) => c.poRef).sort()).toEqual(["SW261217-1-01", "SW261217-1-03"]);
    await orders.confirm(DEMO_ORG_KEY, round.id, undefined, null);
    view = await orders.allocationView(DEMO_ORG_KEY, (await store.getRound(DEMO_ORG_KEY, round.id))!);
    expect(view.stale).toEqual([]);
    expect(view.groups.map((g) => [g.vendorNo, g.poRef])).toEqual([
      ["V0001", "SW261217-1-02"],
      ["V0001", "SW261217-1-03"],
      ["V0002", "SW261217-1-04"],
    ]);

    // Downloads: allocation, a supplier's order sheet, all orders, and the BC workbook.
    const alloc = (await orders.exportAllocation(DEMO_ORG_KEY, round.id))!;
    expect(alloc.name).toBe("Allocation_2026-12-17.xlsx");
    const po = (await orders.exportOrder(DEMO_ORG_KEY, view.groups[2].confirmation!.id))!;
    expect(po.name).toBe("PO_2026-12-17_V0002-GulfLighting_RUH.xlsx");
    expect((await orders.exportOrders(DEMO_ORG_KEY, round.id))!.name).toBe("Orders_2026-12-17.xlsx");
    const bc = (await orders.exportBc(DEMO_ORG_KEY, round.id))!;
    expect(bc.name).toBe("BC-PO_2026-12-17.xlsx");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bc.data);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Purchase Headers", "Purchase Lines"]);
    const headers = wb.getWorksheet("Purchase Headers")!;
    expect(headers.getRow(1).values).toEqual([undefined, "Document Type", "No.", "Buy-from Vendor No.", "Location Code", "Order Date", "Expected Receipt Date", "Currency Code", "Your Reference", "Sawwi Round"]);
    expect(headers.rowCount).toBe(4);
    expect(wb.getWorksheet("Purchase Lines")!.rowCount).toBe(1 + 7);
    expect(wb.getWorksheet("Purchase Lines")!.getRow(2).getCell(3).value).toBe(10000);

    // A second round today: what round 1 confirmed counts as "ordered today"...
    const second = await service.captureSample(DEMO_ORG_KEY, null, "2026-12-17");
    expect(second.seq).toBe(2);
    const fan = second.result.lines.find((l) => l.itemNo === "FAN-1200" && l.location === "JED")!;
    expect(fan).toMatchObject({ orderedToday: 20, toOrder: 0 });
    // ...until an open PO pull finishes after the BC workbook was downloaded.
    vi.setSystemTime(new Date(Date.now() + 60_000));
    pull = await startPull(DEMO_ORG_KEY, demoConnectionId("business-central"), null);
    while (pull.status === "running") pull = await stepPull(DEMO_ORG_KEY, pull.id);
    const again = await service.recompute(DEMO_ORG_KEY, second.id);
    expect(again.result.lines.find((l) => l.itemNo === "FAN-1200" && l.location === "JED")!.orderedToday).toBe(0);

    await expect(orders.emailOrders(DEMO_ORG_KEY, round.id, { name: "A", email: "a@b.sa", workspace: "Demo" })).rejects.toThrow(/doesn't send email/);
    await wipeOrgData(DEMO_ORG_KEY);
    expect(await store.listConfirmations(DEMO_ORG_KEY, round.id)).toEqual([]);
  });

  it("a workspace: a quote with no exchange rate blocks confirming until a rate is set; orders are emailed with their sheet", async () => {
    const org = "so-orders-org";
    const round = await store.createRound(org, {
      roundDate: "2026-12-17",
      demandFile: "f.xlsx",
      demand: { lines: [], rows: 0, skipped: 0, columns: { item: "Item", qty: "Qty", location: null, onHand: null, description: null } },
      result: { lines: [{ key: "A|RUH", itemNo: "A", code: "A", description: "Widget", location: "RUH", matchedBy: "item", needed: 10, inStock: 0, invoiced: 0, openPo: 0, orderedToday: 0, toOrder: 10, demandRows: 1, pos: [], invoices: [] }], unlocated: { openPo: 0, invoiced: 0 }, tooOld: { poLines: 0, invoiceLines: 0 }, unusedSupplyLines: 0, defaultLocation: "", sources: {} } as never,
      createdBy: null,
    });
    await pricing.saveSupplier(org, { vendorNo: "V-9", name: "Euro Parts GmbH", emails: "orders@euro.example", currency: "EUR" });
    const { rfqs } = await pricing.askForPrices(org, round.id);
    await pricing.saveQuotes(org, rfqs[0].id, [{ lineNo: 1, unitPrice: "10" }]);
    let view = await orders.allocationView(org, (await store.getRound(org, round.id))!);
    expect(view.missingRates).toEqual(["EUR"]);
    expect(view.allocations[0].flags).toEqual(["no_rate", "short"]);
    await expect(orders.confirm(org, round.id, undefined, null)).rejects.toThrow(/nothing to confirm/);
    await expect(orders.exportBc(org, round.id)).rejects.toThrow(/Confirm at least one/);

    await service.updateSettings(org, { fxRates: { USD: 3.75, EUR: "4.1", XX: 2, GBP: "" } });
    expect((await service.getSettings(org)).fxRates).toEqual({ USD: 3.75, EUR: 4.1 });
    view = await orders.allocationView(org, (await store.getRound(org, round.id))!);
    expect(view.allocations[0].picks[0]).toMatchObject({ unitLocal: 41, qty: 10 });
    await orders.confirm(org, round.id, undefined, "u1");

    const sent: OutgoingEmail[] = [];
    const fake = async (e: OutgoingEmail) => {
      sent.push(e);
      return { via: "log" as const };
    };
    const r = await orders.emailOrders(org, round.id, { name: "Maha", email: "maha@client.example", workspace: "Client" }, undefined, fake);
    expect(r.sent).toEqual(["Euro Parts GmbH (SW261217-1-01)"]);
    expect(sent[0]).toMatchObject({ to: ["orders@euro.example"], replyTo: "maha@client.example", subject: "Purchase order SW261217-1-01 from Client (RUH)" });
    expect(sent[0].attachments?.[0].filename).toBe("PO_2026-12-17_V-9-EuroParts_RUH.xlsx");
    // Sent ones aren't sent again by "Email all"; the BC workbook keeps EUR as the currency code.
    expect((await orders.emailOrders(org, round.id, { name: "Maha", email: "maha@client.example", workspace: "Client" }, undefined, fake)).sent).toEqual([]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await orders.exportBc(org, round.id))!.data);
    expect(wb.getWorksheet("Purchase Headers")!.getRow(2).getCell(7).value).toBe("EUR");
    expect(await store.listConfirmations("someone-else", round.id)).toEqual([]);
  });
});
