import { randomBytes } from "node:crypto";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getDb } from "@/lib/db";
import { bcOpenPurchaseOrders, bcOpenSalesOrders, businessCentral } from "@/lib/connectors/business-central";
import { demoConnectionId } from "@/lib/connectors/mock";
import { DEMO_BC_CREDENTIALS, mockBusinessCentral } from "@/lib/connectors/mock/business-central";
import { startPull, stepPull } from "@/lib/connectors/open-pos";
import { addConnection } from "@/lib/connectors/service";
import * as connStore from "@/lib/connectors/store";
import type { OpenPoLine, OpenSoLine } from "@/lib/connectors/types";
import { DEMO_ORG_KEY } from "@/lib/demo/demo";
import { wipeOrgData } from "@/lib/demo/store";
import { DemandParseError, parseDemand } from "./demand";
import { fileName, shortName } from "./files";
import { locationCode, net, resolveItem, totals, type NettingSettings, type SupplyInvoice, type SupplyPo } from "./netting";
import { demandFromSalesOrders, salesOrderSources } from "./sales-orders";
import * as service from "./service";
import * as store from "./store";

// Supplier ordering, Phase 1 (D-110): reading the demand file, the netting rule, file names, and
// the demo flow end to end against the mock Business Central. Nothing calls a real ERP.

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

const SETTINGS: NettingSettings = { cutoffDays: 30, countStock: true, defaultLocation: "", salesMinAgeDays: 0, currency: "SAR", fxRates: { USD: 3.75 }, locations: [{ code: "RUH", names: ["Riyadh"] }, { code: "JED", names: ["Jeddah"] }] };
const po = (p: Partial<SupplyPo>): SupplyPo => ({ orderNumber: "PO-1", orderDate: "2026-12-10", vendorNumber: "V1", vendorName: "Vendor One", itemNumber: "A", description: "", quantity: 10, received: 0, invoiced: 0, location: "RUH", ...p });
const inv = (i: Partial<SupplyInvoice>): SupplyInvoice => ({ invoiceId: "c1", invoiceNumber: "INV-1", supplierName: "Vendor One", vendorNo: "V1", invoiceDate: "2026-12-15", itemNo: "A", description: "", qty: 4, ...i });
const demand = (code: string, location: string, qty: number, onHand: number | null = null) => ({ code, description: "", location, qty, onHand, rows: 1 });

describe("the demand file", () => {
  it("finds the columns by name, merges an item's lines per location, and keeps stock once", () => {
    const d = parseDemand({
      headers: ["Order No", "Item Code", "Description", "Warehouse", "Pending Qty", "Qty On Hand"],
      rows: [
        ["SO-1", "A-1", "Widget", "Riyadh", "5", "3"],
        ["SO-2", "a-1", "Widget", "riyadh", "1,200", "3"],
        ["SO-3", "A-1", "Widget", "Jeddah", "2", "0"],
        ["SO-4", "", "No item", "Riyadh", "2", ""],
        ["SO-5", "B-2", "Zero", "Riyadh", "0", ""],
        ["", "", "", "", "", ""],
      ],
    });
    expect(d.columns).toMatchObject({ item: "Item Code", qty: "Pending Qty", location: "Warehouse", onHand: "Qty On Hand" });
    expect(d.lines).toEqual([
      { code: "A-1", description: "Widget", location: "Riyadh", qty: 1205, onHand: 3, rows: 2 },
      { code: "A-1", description: "Widget", location: "Jeddah", qty: 2, onHand: 0, rows: 1 },
    ]);
    expect(d.skipped).toBe(2);
  });

  it("says what's missing when it can't read the file", () => {
    expect(() => parseDemand({ headers: ["Order", "Qty"], rows: [["1", "2"]] })).toThrow(DemandParseError);
    expect(() => parseDemand({ headers: ["SKU", "Name"], rows: [["A", "x"]] })).toThrow(/quantity column/);
  });
});

describe("the netting rule", () => {
  it("to order = needed − in stock − invoiced − open PO, per item and location", () => {
    const r = net({
      asOf: "2026-12-17",
      demand: [demand("A", "Riyadh", 30, 5), demand("A", "Jeddah", 8)],
      items: [],
      pos: [po({ quantity: 20, received: 6 }), po({ orderNumber: "PO-2", location: "JED", quantity: 3 })],
      invoices: [],
      settings: SETTINGS,
    });
    const ruh = r.lines.find((l) => l.location === "RUH")!;
    expect(ruh).toMatchObject({ needed: 30, inStock: 5, invoiced: 0, openPo: 14, toOrder: 11 });
    expect(r.lines.find((l) => l.location === "JED")).toMatchObject({ needed: 8, openPo: 3, toOrder: 5 });
  });

  it("an invoice for goods on an open PO counts once, as invoiced; the rest of it counts on its own at the default location", () => {
    const r = net({
      asOf: "2026-12-17",
      demand: [demand("A", "RUH", 50)],
      items: [],
      pos: [po({ quantity: 10 })],
      invoices: [inv({ qty: 15 })],
      settings: { ...SETTINGS, defaultLocation: "RUH" },
    });
    expect(r.lines[0]).toMatchObject({ invoiced: 15, openPo: 0, toOrder: 35 });
    expect(r.lines[0].invoices).toEqual([
      { invoiceNumber: "INV-1", supplierName: "Vendor One", invoiceDate: "2026-12-15", qty: 10, against: "PO-1" },
      { invoiceNumber: "INV-1", supplierName: "Vendor One", invoiceDate: "2026-12-15", qty: 5, against: null },
    ]);
    // Another vendor's invoice doesn't use up this vendor's order.
    const other = net({ asOf: "2026-12-17", demand: [demand("A", "RUH", 50)], items: [], pos: [po({ quantity: 10 })], invoices: [inv({ vendorNo: "V2", qty: 4 })], settings: { ...SETTINGS, defaultLocation: "RUH" } });
    expect(other.lines[0]).toMatchObject({ invoiced: 4, openPo: 10, toOrder: 36 });
  });

  it("leaves out orders and invoices older than the cut-off, and supply with no location unless there's a default", () => {
    const r = net({
      asOf: "2026-12-17",
      demand: [demand("A", "RUH", 10), demand("A", "JED", 10)],
      items: [],
      pos: [po({ orderDate: "2026-10-01" }), po({ orderNumber: "PO-9", location: "", quantity: 4 })],
      invoices: [inv({ invoiceDate: "2026-09-01" })],
      settings: SETTINGS,
    });
    expect(r.tooOld).toEqual({ poLines: 1, invoiceLines: 1 });
    expect(r.unlocated).toEqual({ openPo: 4, invoiced: 0 });
    expect(totals(r.lines).toOrder).toBe(20);
    // With a single location in the demand, that one is the default.
    const one = net({ asOf: "2026-12-17", demand: [demand("A", "RUH", 10)], items: [], pos: [po({ location: "", quantity: 4 })], invoices: [], settings: SETTINGS });
    expect(one.lines[0]).toMatchObject({ openPo: 4, toOrder: 6 });
  });

  it("stock is taken off only when the setting is on", () => {
    const r = net({ asOf: "2026-12-17", demand: [demand("A", "RUH", 10, 4)], items: [], pos: [], invoices: [], settings: { ...SETTINGS, countStock: false } });
    expect(r.lines[0]).toMatchObject({ inStock: 0, toOrder: 10 });
  });

  it("matches the file's codes to ERP items by item no., then barcode, and location names to codes", () => {
    const items = [{ number: "FAN-1200", name: "Ceiling fan", gtin: "6291100010013" }];
    expect(resolveItem("fan-1200", items)).toEqual({ itemNo: "FAN-1200", name: "Ceiling fan", matchedBy: "item" });
    expect(resolveItem("6291100010013", items)).toMatchObject({ itemNo: "FAN-1200", matchedBy: "gtin" });
    expect(resolveItem("FAN-12", items)).toMatchObject({ itemNo: "FAN-12", matchedBy: "none" });
    expect(locationCode(" riyadh ", SETTINGS.locations)).toBe("RUH");
    expect(locationCode("jed", SETTINGS.locations)).toBe("JED");
    expect(locationCode("Dammam", SETTINGS.locations)).toBe("Dammam");
  });
});

describe("file names", () => {
  it("carry the step, the date, the round and the supplier's code and short name", () => {
    expect(shortName("Al Noor Trading LLC")).toBe("AlNoor");
    expect(shortName("Red Sea Cosmetics Co.")).toBe("RedSeaCosmetics");
    expect(fileName("Needs", { date: "2026-12-17" })).toBe("Needs_2026-12-17.xlsx");
    expect(fileName("Needs", { date: "2026-12-17", seq: 2 })).toBe("Needs_2026-12-17_R2.xlsx");
    expect(fileName("RFQ", { date: "2026-12-17", supplier: { vendorNo: "V-10021", name: "Al Noor Trading" } })).toBe("RFQ_2026-12-17_V-10021-AlNoor.xlsx");
    expect(fileName("PO", { date: "2026-12-17", seq: 2, supplier: { vendorNo: "V-10021", name: "Al Noor Trading" }, location: "Riyadh" })).toBe("PO_2026-12-17_R2_V-10021-AlNoor_Riyadh.xlsx");
  });
});

describe("Business Central open PO lines carry their location", () => {
  it("reads location codes for the lines' locationId when the pull starts", async () => {
    const creds = businessCentral.parseCredentials({ ...DEMO_BC_CREDENTIALS });
    const lines: OpenPoLine[] = [];
    for await (const p of bcOpenPurchaseOrders.pages(creds, undefined, { fetch: mockBusinessCentral({ pageSize: 1 }), sleep: async () => {} })) lines.push(...p.lines);
    expect(lines.map((l) => [l.orderNumber, l.location])).toEqual([
      ["PO-7001", "RUH"],
      ["PO-7002", "RUH"],
      ["PO-7003", "JED"],
      ["PO-7004", "RUH"],
    ]);
  });
});

describe("the demo flow", () => {
  it("sample demand, netted against the mock Business Central's open POs, with an Excel download; a new file replaces the day's", async () => {
    await wipeOrgData(DEMO_ORG_KEY);
    let pull = await startPull(DEMO_ORG_KEY, demoConnectionId("business-central"), null);
    while (pull.status === "running") pull = await stepPull(DEMO_ORG_KEY, pull.id);
    expect(pull.status).toBe("done");

    const round = await service.captureSample(DEMO_ORG_KEY, null, "2026-12-17");
    const line = (item: string, loc: string) => round.result.lines.find((l) => l.itemNo === item && l.location === loc);
    expect(round.result.sources.pull?.lines).toBe(4);
    expect(line("FAN-1200", "JED")).toMatchObject({ needed: 45, inStock: 5, openPo: 20, toOrder: 20, matchedBy: "item", demandRows: 2 });
    expect(line("AC-18K", "RUH")).toMatchObject({ needed: 18, inStock: 1, openPo: 12, toOrder: 5 });
    expect(line("LED-40", "RUH")).toMatchObject({ needed: 80, inStock: 30, openPo: 0, toOrder: 50 });
    expect(line("SPK-900", "RUH")).toMatchObject({ matchedBy: "none", toOrder: 6 });
    expect(totals(round.result.lines)).toMatchObject({ lines: 7, needed: 231, toOrder: 153 });

    // Settings change the numbers: a 10-day cut-off leaves October's orders out.
    await service.updateSettings(DEMO_ORG_KEY, { cutoffDays: 10 }, round.id);
    const again = (await store.getRound(DEMO_ORG_KEY, round.id))!;
    expect(again.result.tooOld.poLines).toBe(4);
    expect(again.result.lines.find((l) => l.itemNo === "FAN-1200" && l.location === "JED")).toMatchObject({ openPo: 0, toOrder: 40 });

    const out = (await service.exportNeeds(DEMO_ORG_KEY, round.id))!;
    expect(out.name).toBe("Needs_2026-12-17.xlsx");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(out.data);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Needs", "Open PO lines", "Invoice lines"]);
    expect(wb.getWorksheet("Needs")!.rowCount).toBe(8);

    // A second file the same day replaces the open round rather than adding one.
    const second = await service.captureSample(DEMO_ORG_KEY, null, "2026-12-17");
    expect(second.id).toBe(round.id);
    expect(await store.listRounds(DEMO_ORG_KEY)).toHaveLength(1);

    // Another workspace can't read it; the demo's reset clears it.
    expect(await store.getRound("someone-else", round.id)).toBeUndefined();
    await wipeOrgData(DEMO_ORG_KEY);
    expect(await store.latestRound(DEMO_ORG_KEY)).toBeUndefined();
    expect(Number((await getDb().get<{ n: number }>("SELECT COUNT(*) AS n FROM ordering_settings WHERE org_key = ?", DEMO_ORG_KEY))?.n)).toBe(0);
  });

  it("refuses a file it can't read, with the reason", async () => {
    await expect(service.captureDemand("so-org", null, { name: "x.csv", bytes: new TextEncoder().encode("Order,Customer\n1,A\n") })).rejects.toThrow(/x\.csv: No item column/);
    await expect(service.captureDemand("so-org", null, { name: "x.pdf", bytes: new TextEncoder().encode("hello") })).rejects.toThrow();
  });

  it("takes the user's date for the round within a day of now, else today in UTC", () => {
    const now = Date.parse("2026-12-17T22:00:00Z");
    expect(service.roundDate("2026-12-18", now)).toBe("2026-12-18");
    expect(service.roundDate("2026-12-25", now)).toBe("2026-12-17");
    expect(service.roundDate("nonsense", now)).toBe("2026-12-17");
  });
});

describe("demand from Business Central's open sales orders (D-111)", () => {
  const bcDeps = () => ({ fetch: mockBusinessCentral({ pageSize: 1 }), sleep: async () => {} });

  it("reads item lines with something left to ship, with their location", async () => {
    const creds = businessCentral.parseCredentials({ ...DEMO_BC_CREDENTIALS });
    const lines: OpenSoLine[] = [];
    for await (const p of bcOpenSalesOrders.pages(creds, undefined, bcDeps())) lines.push(...p.lines);
    expect(lines.map((l) => [l.orderNumber, l.itemNumber, l.quantity - l.shipped, l.location])).toEqual([
      ["SO-1041", "LED-40", 20, "RUH"],
      ["SO-1043", "CBL-25", 30, "JED"],
    ]);
  });

  it("outstanding = quantity − shipped, merged per item and location; orders newer than the minimum age wait", () => {
    const so = (o: Partial<OpenSoLine>): OpenSoLine => ({ orderNumber: "SO-1", orderDate: "2026-12-10", customerName: "C", status: "Open", itemNumber: "A", description: "Widget", quantity: 10, shipped: 4, location: "RUH", shipmentDate: "", ...o });
    const d = demandFromSalesOrders(
      [so({}), so({ orderNumber: "SO-2", quantity: 5, shipped: 0 }), so({ orderNumber: "SO-3", location: "JED", quantity: 3, shipped: 3 }), so({ orderNumber: "SO-4", orderDate: "2026-12-17", quantity: 9, shipped: 0 })],
      { asOf: "2026-12-17", minAgeDays: 2 },
      { connectionId: "c", label: "Business Central: Test" },
    );
    expect(d.lines).toEqual([{ code: "A", description: "Widget", location: "RUH", qty: 11, onHand: null, rows: 2 }]);
    expect(d.source).toMatchObject({ kind: "erp", orders: 2, lines: 4, tooNew: 1, minAgeDays: 2 });
  });

  it("the demo: pulled from the mock Business Central into the day's round, which it replaces like a file", async () => {
    await wipeOrgData(DEMO_ORG_KEY);
    expect((await salesOrderSources(DEMO_ORG_KEY)).map((s) => s.connectionId)).toEqual([demoConnectionId("business-central")]);
    const fromFile = await service.captureSample(DEMO_ORG_KEY, null, "2026-12-17");
    const round = await service.pullSalesOrders(DEMO_ORG_KEY, null, demoConnectionId("business-central"), "2026-12-17");
    expect(round.id).toBe(fromFile.id);
    expect(round.demand.source).toMatchObject({ orders: 2, lines: 2 });
    expect(round.result.lines.map((l) => [l.itemNo, l.location, l.needed, l.toOrder, l.matchedBy])).toEqual([
      ["CBL-25", "JED", 30, 30, "item"],
      ["LED-40", "RUH", 20, 20, "item"],
    ]);
    await wipeOrgData(DEMO_ORG_KEY);
  });

  it("keeps to the workspace's Sandbox or Production mode (D-104)", async () => {
    const org = "so-mode-org";
    const conn = await addConnection(org, "business-central", { ...DEMO_BC_CREDENTIALS }, null, bcDeps());
    await connStore.setWorkspaceMode(org, conn.environment, null);
    const round = await service.pullSalesOrders(org, null, conn.id, "2026-12-17", bcDeps());
    expect(round.result.lines).toHaveLength(2);
    await connStore.setWorkspaceMode(org, conn.environment === "sandbox" ? "production" : "sandbox", null);
    expect(await salesOrderSources(org)).toEqual([]);
    await expect(service.pullSalesOrders(org, null, conn.id, "2026-12-17", bcDeps())).rejects.toThrow(/can't list open sales orders/);
  });
});
