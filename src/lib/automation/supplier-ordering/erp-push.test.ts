import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { bcPurchaseOrderLink } from "@/lib/connectors/business-central";
import { demoConnectionId, resetDemoErpWrites } from "@/lib/connectors/mock";
import { DEMO_BC_CREDENTIALS, mockBusinessCentral } from "@/lib/connectors/mock/business-central";
import { startPull, stepPull } from "@/lib/connectors/open-pos";
import { addConnection } from "@/lib/connectors/service";
import { DEMO_ORG_KEY } from "@/lib/demo/demo";
import { wipeOrgData } from "@/lib/demo/store";
import * as orders from "./orders";
import * as pricing from "./pricing";
import * as service from "./service";
import * as store from "./store";

// Supplier ordering, Phase 5 (D-116): creating the confirmed orders in Business Central. A preview
// that writes nothing and lists what BC would refuse; a push only of what was shown, at most once
// per order (claim, then our ref looked for before creating); a read-only connection told so; and
// the created orders counted once in the netting. Only the mock Business Central is written to.

beforeAll(() => {
  process.env.SAWWI_CONNECTOR_KEY = randomBytes(32).toString("base64");
  // The rounds are dated 17 Dec 2026, and a round takes the user's date only within a day of now:
  // pin the clock (Date only) so the tests don't depend on the day they run.
  vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-17T10:00:00Z"));
});
afterAll(() => {
  vi.useRealTimers();
});

async function pull(org: string, connectionId: string) {
  let p = await startPull(org, connectionId, null);
  while (p.status === "running") p = await stepPull(org, p.id);
  expect(p.status).toBe("done");
}

describe("creating purchase orders in Business Central", () => {
  it("the demo: preview, create each confirmed order once with its ref and locations, and count them once in the netting", async () => {
    await wipeOrgData(DEMO_ORG_KEY);
    resetDemoErpWrites();
    await pull(DEMO_ORG_KEY, demoConnectionId("business-central"));
    const round = await service.captureSample(DEMO_ORG_KEY, null, "2026-12-17");
    await pricing.askForPrices(DEMO_ORG_KEY, round.id);
    await pricing.loadSampleReplies(DEMO_ORG_KEY, round.id);

    // Nothing to create before confirming.
    await expect(orders.previewErpPush(DEMO_ORG_KEY, round.id)).rejects.toThrow(/Confirm the orders first/);
    await orders.confirm(DEMO_ORG_KEY, round.id, undefined, "u1");

    // The preview names the company and every order, and writes nothing.
    const preview = await orders.previewErpPush(DEMO_ORG_KEY, round.id);
    expect(preview.company).toBe("Sawwi Demo Trading LLC");
    expect(preview.orders.map((o) => [o.poRef, o.vendorNo, o.location, o.currency, o.problems])).toEqual([
      ["SW261217-1-01", "V0001", "JED", "SAR", []],
      ["SW261217-1-02", "V0001", "RUH", "SAR", []],
      ["SW261217-1-03", "V0002", "RUH", "SAR", []],
    ]);
    expect(preview.orders.every((o) => o.created === null)).toBe(true);

    // Created, each with its PO number; the first gets its own button's worth first.
    const first = await orders.pushToErp(DEMO_ORG_KEY, round.id, [preview.orders[0]], "u1");
    expect(first).toMatchObject([{ poRef: "SW261217-1-01", status: "created", poNumber: "PO-7101" }]);
    const rest = await orders.pushToErp(DEMO_ORG_KEY, round.id, preview.orders, "u1");
    expect(rest.map((r) => [r.poRef, r.status, r.poNumber])).toEqual([
      ["SW261217-1-01", "already", "PO-7101"],
      ["SW261217-1-02", "created", "PO-7102"],
      ["SW261217-1-03", "created", "PO-7103"],
    ]);
    const confs = await store.listConfirmations(DEMO_ORG_KEY, round.id);
    expect(confs.map((c) => [c.poRef, c.erp?.status, c.erp?.poNumber, c.erp?.pushedBy, c.erp?.link])).toEqual([
      ["SW261217-1-01", "created", "PO-7101", "u1", null],
      ["SW261217-1-02", "created", "PO-7102", "u1", null],
      ["SW261217-1-03", "created", "PO-7103", "u1", null],
    ]);
    // A created order can't be withdrawn, or confirmed differently, in Sawwi.
    await expect(orders.withdraw(DEMO_ORG_KEY, confs[0].id)).rejects.toThrow(/in Business Central as PO-7101/);

    // After an open PO pull, the created orders are open POs, and the next round counts them once.
    vi.setSystemTime(new Date(Date.now() + 60_000));
    await pull(DEMO_ORG_KEY, demoConnectionId("business-central"));
    const second = await service.captureSample(DEMO_ORG_KEY, null, "2026-12-17");
    const fanJed = second.result.lines.find((l) => l.itemNo === "FAN-1200" && l.location === "JED")!;
    expect(fanJed).toMatchObject({ orderedToday: 0, toOrder: 0 });
    expect(fanJed.pos.map((p) => p.orderNumber)).toContain("PO-7101");
    expect(fanJed.openPo).toBe(40);
    await wipeOrgData(DEMO_ORG_KEY);
    resetDemoErpWrites();
  });

  it("before a pull, a created order counts as ordered today in the day's next round", async () => {
    await wipeOrgData(DEMO_ORG_KEY);
    resetDemoErpWrites();
    await pull(DEMO_ORG_KEY, demoConnectionId("business-central"));
    const round = await service.captureSample(DEMO_ORG_KEY, null, "2026-12-17");
    await pricing.askForPrices(DEMO_ORG_KEY, round.id);
    await pricing.loadSampleReplies(DEMO_ORG_KEY, round.id);
    await orders.confirm(DEMO_ORG_KEY, round.id, undefined, "u1");
    await orders.pushToErp(DEMO_ORG_KEY, round.id, (await orders.previewErpPush(DEMO_ORG_KEY, round.id)).orders, "u1");
    const second = await service.captureSample(DEMO_ORG_KEY, null, "2026-12-17");
    expect(second.result.lines.find((l) => l.itemNo === "FAN-1200" && l.location === "JED")).toMatchObject({ orderedToday: 20, openPo: 20, toOrder: 0 });
    await wipeOrgData(DEMO_ORG_KEY);
    resetDemoErpWrites();
  });

  it("a workspace: problems shown before creating, a changed order refused, a lost answer found by its ref, a read-only app told so", async () => {
    const writes = new Map<string, Record<string, unknown>[]>();
    const log: { method: string; url: string; body?: string }[] = [];
    const bc = mockBusinessCentral({ pageSize: 50, writes, log });
    const deps = { fetch: bc, sleep: async () => {} };
    const org = "so-erp-org";
    const conn = await addConnection(org, "business-central", { ...DEMO_BC_CREDENTIALS }, null, deps);
    const round = await store.createRound(org, {
      roundDate: "2026-12-17",
      demandFile: "f.xlsx",
      demand: { lines: [], rows: 0, skipped: 0, columns: { item: "Item", qty: "Qty", location: null, onHand: null, description: null } },
      result: {
        lines: [
          { key: "A|RUH", itemNo: "AC-18K", code: "AC-18K", description: "Split AC", location: "RUH", matchedBy: "item", needed: 4, inStock: 0, invoiced: 0, openPo: 0, orderedToday: 0, toOrder: 4, demandRows: 1, pos: [], invoices: [] },
          { key: "Z|DXB", itemNo: "ZZ-1", code: "ZZ-1", description: "Unknown item", location: "DXB", matchedBy: "item", needed: 2, inStock: 0, invoiced: 0, openPo: 0, orderedToday: 0, toOrder: 2, demandRows: 1, pos: [], invoices: [] },
        ],
        unlocated: { openPo: 0, invoiced: 0 },
        tooOld: { poLines: 0, invoiceLines: 0 },
        unusedSupplyLines: 0,
        defaultLocation: "",
        sources: {},
      } as never,
      createdBy: null,
    });
    await pricing.saveSupplier(org, { vendorNo: "V0001", name: "Coolbreeze Air Systems Co.", currency: "USD" });
    const { rfqs } = await pricing.askForPrices(org, round.id);
    await pricing.saveQuotes(org, rfqs[0].id, [
      { lineNo: 1, unitPrice: "300", currency: "USD" },
      { lineNo: 2, unitPrice: "5", currency: "USD" },
    ]);
    await orders.confirm(org, round.id, undefined, "u1");

    // BC would refuse the unknown item and location: shown before anything is created, and skipped.
    const preview = await orders.previewErpPush(org, round.id, undefined, deps);
    const bad = preview.orders.find((o) => o.location === "DXB")!;
    expect(bad.problems).toEqual(["Location DXB isn't in Business Central.", "Item ZZ-1 isn't in Business Central."]);
    const good = preview.orders.find((o) => o.location === "RUH")!;
    expect(good).toMatchObject({ currency: "USD", problems: [] });
    const writesBefore = log.filter((l) => l.method === "POST" && l.url.includes("/purchaseOrders")).length;
    const res = await orders.pushToErp(org, round.id, [bad, good], "u1", deps);
    expect(res.map((r) => [r.poRef, r.status])).toEqual([
      [bad.poRef, "skipped"],
      [good.poRef, "created"],
    ]);
    // Header with the USD currency (the company's own is AED), a Comment line with our ref, the item line at RUH.
    const posts = log.filter((l) => l.method === "POST" && l.url.includes("/purchaseOrders")).slice(writesBefore);
    expect(JSON.parse(posts[0].body!)).toEqual({ vendorNumber: "V0001", orderDate: "2026-12-17", currencyCode: "USD" });
    expect(JSON.parse(posts[1].body!)).toEqual({ lineType: "Comment", description: `Sawwi ref ${good.poRef}` });
    expect(JSON.parse(posts[2].body!)).toMatchObject({ lineType: "Item", lineObjectNumber: "AC-18K", quantity: 4, directUnitCost: 300, locationId: expect.any(String) });
    const created = (await store.listConfirmations(org, round.id)).find((c) => c.poRef === good.poRef)!;
    expect(created.erp).toMatchObject({ status: "created", connectionId: conn.id, poNumber: "PO-7101" });
    expect(created.erp!.link).toBe(bcPurchaseOrderLink({ ...DEMO_BC_CREDENTIALS } as never, "Sawwi Demo Trading LLC", "PO-7101"));

    // A lost answer: the order is in BC but Sawwi recorded a failure. Trying again finds it by its ref instead of creating a second.
    await store.finishErpPush(org, created.id, { status: "failed", error: "Timed out" });
    const again = await orders.pushToErp(org, round.id, [good], "u1", deps);
    expect(again).toMatchObject([{ status: "found", poNumber: "PO-7101" }]);
    expect((writes.get([...writes.keys()].find((k) => k.endsWith("/purchaseOrders"))!) ?? []).length).toBe(1);

    // Changed since it was shown: refused.
    const stale = await orders.pushToErp(org, round.id, [{ confirmationId: bad.confirmationId, hash: "not-the-hash" }], "u1", deps);
    expect(stale[0]).toMatchObject({ status: "skipped", error: expect.stringMatching(/changed since you looked/) });

    // A read-only app: the push fails with what to do, the half-made order is gone, and the workbook still downloads.
    const org2 = "so-erp-readonly";
    const ro = { fetch: mockBusinessCentral({ pageSize: 50, readOnly: true }), sleep: async () => {} };
    await addConnection(org2, "business-central", { ...DEMO_BC_CREDENTIALS }, null, ro);
    const r2 = await store.createRound(org2, { roundDate: "2026-12-17", demandFile: "f", demand: round.demand, result: { ...round.result, lines: [round.result.lines[0]] } as never, createdBy: null });
    await pricing.saveSupplier(org2, { vendorNo: "V0001", name: "Coolbreeze", currency: "USD" });
    const { rfqs: rf2 } = await pricing.askForPrices(org2, r2.id);
    await pricing.saveQuotes(org2, rf2[0].id, [{ lineNo: 1, unitPrice: "300", currency: "USD" }]);
    await orders.confirm(org2, r2.id, undefined, "u1");
    const p2 = await orders.previewErpPush(org2, r2.id, undefined, ro);
    const out = await orders.pushToErp(org2, r2.id, p2.orders, "u1", ro);
    expect(out[0]).toMatchObject({ status: "failed", error: expect.stringMatching(/can only read[\s\S]*D365 PURCH DOC, EDIT[\s\S]*download the Business Central file/) });
    expect((await store.listConfirmations(org2, r2.id))[0].erp).toMatchObject({ status: "failed" });
    expect((await orders.exportBc(org2, r2.id))!.name).toBe("BC-PO_2026-12-17.xlsx");
  });
});
