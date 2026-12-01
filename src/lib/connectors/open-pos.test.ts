import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { wipeOrgData } from "@/lib/demo/store";
import * as runStore from "@/lib/runs/store";
import { buildRunView } from "@/lib/runs/view";
import { bcOpenPurchaseOrders, businessCentral } from "./business-central";
import { DEMO_BC_CREDENTIALS, mockBusinessCentral } from "./mock/business-central";
import { DEMO_NS_CREDENTIALS, mockNetSuite } from "./mock/netsuite";
import { DEMO_QBO_CREDENTIALS, mockQuickBooks } from "./mock/quickbooks";
import { DEMO_XERO_CREDENTIALS, mockXero } from "./mock/xero";
import { netsuite } from "./netsuite";
import { csvChunks, ingestIntoRun, openPoSources, startPull, stepPull } from "./open-pos";
import * as pulls from "./open-pos-store";
import { quickbooks } from "./quickbooks";
import { addConnection } from "./service";
import * as store from "./store";
import type { ConnectorDeps, FetchLike, OpenPoLine } from "./types";
import { xero } from "./xero";

// "Pull open POs" (D-103), against the in-process mocks: nothing calls a real ERP.

const deps = (fetch: FetchLike): ConnectorDeps => ({ fetch, sleep: async () => {} });
const bcDeps = (pageSize = 1, log?: { method: string; url: string }[]) => deps(mockBusinessCentral({ pageSize, log }));
const ORG = "open-po-org";

async function drain(reader: { pages: (c: never, cursor: string | undefined, d: ConnectorDeps) => AsyncGenerator<{ lines: OpenPoLine[]; next?: string }> }, creds: unknown, d: ConnectorDeps) {
  const pages: { lines: OpenPoLine[]; next?: string }[] = [];
  for await (const p of reader.pages(creds as never, undefined, d)) pages.push(p);
  return pages;
}

beforeAll(() => {
  process.env.SAWWI_CONNECTOR_KEY = randomBytes(32).toString("base64");
});

describe("open purchase order readers", () => {
  it("Business Central: every order with something left to invoice, page by page, and resumes from a cursor", async () => {
    const creds = businessCentral.parseCredentials({ ...DEMO_BC_CREDENTIALS });
    const log: { method: string; url: string }[] = [];
    const pages = await drain(bcOpenPurchaseOrders, creds, bcDeps(1, log));
    expect(pages.length).toBe(4);
    expect(pages.slice(0, -1).every((p) => p.next)).toBe(true);
    expect(pages.at(-1)!.next).toBeUndefined();
    const lines = pages.flatMap((p) => p.lines);
    expect(lines.map((l) => `${l.orderNumber}/${l.itemNumber} ${l.quantity}·${l.received}·${l.invoiced}`)).toEqual([
      "PO-7001/AC-18K 20·18·18",
      "PO-7002/LED-40 500·500·0",
      "PO-7003/FAN-1200 120·100·100",
      "PO-7004/AC-18K 10·0·0",
    ]);
    expect(lines[0]).toMatchObject({ vendorNumber: "V0001", unitPrice: 1200, orderDate: "2026-10-01" });
    // Reads only, on the API host, and asks for small pages.
    expect(log.every((r) => r.method === "GET" || r.url.includes("oauth2"))).toBe(true);

    // Resuming from the second page's cursor reads only what's left.
    const rest: OpenPoLine[] = [];
    for await (const p of bcOpenPurchaseOrders.pages(creds, pages[1].next, bcDeps(1))) rest.push(...p.lines);
    expect(rest.map((l) => l.orderNumber)).toEqual(["PO-7003", "PO-7004"]);
  });

  it("QuickBooks, Xero and NetSuite: open orders only, the fully billed one left out", async () => {
    const qbo = (await drain(quickbooks.openPurchaseOrders!, quickbooks.parseCredentials({ ...DEMO_QBO_CREDENTIALS }), deps(mockQuickBooks()))).flatMap((p) => p.lines);
    const x = (await drain(xero.openPurchaseOrders!, xero.parseCredentials({ ...DEMO_XERO_CREDENTIALS }), deps(mockXero()))).flatMap((p) => p.lines);
    const ns = (await drain(netsuite.openPurchaseOrders!, netsuite.parseCredentials({ ...DEMO_NS_CREDENTIALS }), deps(mockNetSuite()))).flatMap((p) => p.lines);
    for (const lines of [qbo, x, ns]) {
      expect(lines.map((l) => `${l.orderNumber}/${l.itemNumber} ${l.quantity} @ ${l.unitPrice}`)).toEqual(["PO-7702/MON-270 12 @ 610"]);
      expect(lines[0].vendorNumber).toBe("V-201");
    }
    // QuickBooks and Xero don't track receipts per PO line; NetSuite does.
    expect([qbo[0].received, x[0].received]).toEqual([null, null]);
    expect(ns[0]).toMatchObject({ received: 10, invoiced: 10 });
  });
});

describe("a pull, step by step", () => {
  it("reads over several short steps, saves as it goes, and keeps only the newest finished pull", async () => {
    const conn = await addConnection(ORG, "business-central", { ...DEMO_BC_CREDENTIALS }, null, bcDeps());
    expect((await openPoSources(ORG)).map((s) => s.connectionId)).toEqual([conn.id]);

    let pull = await startPull(ORG, conn.id, null);
    const counts: number[] = [];
    // A zero budget reads one page per step, like a very slow ERP would.
    while (pull.status === "running") {
      pull = await stepPull(ORG, pull.id, { budgetMs: 0, deps: bcDeps() });
      counts.push(pull.lines);
    }
    expect(pull.status).toBe("done");
    expect(counts).toEqual([1, 2, 3, 4]);

    const summary = await pulls.summarise(pull.id);
    expect(summary).toMatchObject({ lines: 4, orders: 4, vendors: 2, toInvoice: 1, toReceive: 3 });
    expect(summary.openValue.reduce((s, v) => s + v.amount, 0)).toBe(2 * 1200 + 500 * 22 + 20 * 160 + 10 * 1200);

    expect((await pulls.queryLines(pull.id, { filter: "to_invoice" })).lines.map((l) => l.orderNumber)).toEqual(["PO-7002"]);
    expect((await pulls.queryLines(pull.id, { q: "ac-18" })).total).toBe(2);
    expect((await pulls.queryLines(pull.id, { q: "100%" })).total).toBe(0); // % is a character, not a wildcard
    const paged = await pulls.queryLines(pull.id, { offset: 3, limit: 2 });
    expect([paged.total, paged.lines.map((l) => l.orderNumber)]).toEqual([4, ["PO-7004"]]);

    let csv = "";
    for await (const c of csvChunks(pull.id)) csv += c;
    expect(csv.split("\r\n")[0]).toBe("PO number,PO date,Vendor no.,Supplier,Expected delivery date,SKU,Description,Qty ordered,Qty received,Qty invoiced,PO unit price (excl. VAT),Line amount (excl. VAT),Currency,Status");
    expect(csv.split("\r\n")).toHaveLength(6); // header, 4 lines, and the final line break

    // Pulling again replaces the old pull once the new one finishes.
    let again = await startPull(ORG, conn.id, null);
    while (again.status === "running") again = await stepPull(ORG, again.id, { deps: bcDeps(50) });
    expect(again.lines).toBe(4);
    expect(await pulls.getPull(ORG, pull.id)).toBeUndefined();
    expect((await pulls.queryLines(pull.id, {})).total).toBe(0);
    expect((await pulls.latestDone(ORG, conn.id))?.id).toBe(again.id);

    // Logged in the connection's sync history.
    expect((await store.listSyncs(ORG)).filter((s) => s.report === "open_purchase_orders" && s.status === "ok")).toHaveLength(2);
  });

  it("only one step reads a pull at a time, and another workspace can't touch it", async () => {
    const conn = (await store.listConnections(ORG))[0];
    const pull = await startPull(ORG, conn.id, null);
    expect(await pulls.claim(ORG, pull.id, 60_000)).toBe(true);
    // Held by the claim above: the step hands the pull back untouched.
    expect((await stepPull(ORG, pull.id, { deps: bcDeps() })).lines).toBe(0);
    await pulls.release(ORG, pull.id);
    await expect(stepPull("someone-else", pull.id, { deps: bcDeps() })).rejects.toThrow(/no longer exists/);
    await expect(startPull("someone-else", conn.id, null)).rejects.toThrow(/can't list open purchase orders/);
  });

  it("a failed pull says why, drops what it read and leaves the last good pull in place", async () => {
    const conn = (await store.listConnections(ORG))[0];
    const good = await pulls.latestDone(ORG, conn.id);
    const pull = await startPull(ORG, conn.id, null);
    // First page fine, then Business Central keeps refusing.
    let calls = 0;
    const flaky = mockBusinessCentral({ pageSize: 1 });
    const failing = deps(async (url, init) => (url.includes("skiptoken") ? (calls++, { ok: false, status: 403, headers: { get: () => null }, json: async () => ({}) }) : flaky(url, init)));
    let p = await stepPull(ORG, pull.id, { budgetMs: 0, deps: failing });
    while (p.status === "running") p = await stepPull(ORG, pull.id, { budgetMs: 0, deps: failing });
    expect(calls).toBeGreaterThan(0);
    expect(p.status).toBe("failed");
    expect(p.error).toMatch(/permission set/);
    expect((await pulls.queryLines(pull.id, {})).total).toBe(0);
    expect((await pulls.latestDone(ORG, conn.id))?.id).toBe(good?.id);
    expect((await store.getConnection(ORG, conn.id))?.status).toBe("needs_attention");
  });
});

describe("wiping a workspace", () => {
  it("removes its pulls and every line, so nothing is left behind (the demo's nightly reset)", async () => {
    const conn = await addConnection("open-po-wipe", "business-central", { ...DEMO_BC_CREDENTIALS }, null, bcDeps());
    let pull = await startPull("open-po-wipe", conn.id, null);
    while (pull.status === "running") pull = await stepPull("open-po-wipe", pull.id, { deps: bcDeps(50) });
    expect((await pulls.queryLines(pull.id, {})).total).toBe(4);
    const removed = await wipeOrgData("open-po-wipe");
    expect(removed).toMatchObject({ open_po_pulls: 1, open_po_lines: 4 });
    expect((await pulls.queryLines(pull.id, {})).total).toBe(0);
  });
});

describe("into a reconciliation", () => {
  it("fills a three-way match run's PO slot; every column maps by name", async () => {
    const conn = await addConnection("open-po-run", "business-central", { ...DEMO_BC_CREDENTIALS }, null, bcDeps());
    let pull = await startPull("open-po-run", conn.id, null);
    while (pull.status === "running") pull = await stepPull("open-po-run", pull.id, { deps: bcDeps(50) });
    const run = await runStore.createRun("open-po-run", "p2p-three-way-match");
    expect(await ingestIntoRun(run, "po", pull.id, { countries: ["AE"] })).toEqual({ rows: 4 });
    const view = (await buildRunView(run.id))!;
    const slot = view.slots.find((s) => s.key === "po")!;
    expect(slot.file?.rowCount).toBe(4);
    const mapped = Object.fromEntries((slot.file?.fields ?? []).map((x) => [x.key, x.column]));
    expect(mapped).toMatchObject({ po_no: "PO number", supplier: "Supplier", sku: "SKU", qty_ordered: "Qty ordered", po_price: "PO unit price (excl. VAT)" });
    // Another workspace's pull can't be used.
    const other = await runStore.createRun("open-po-other", "p2p-three-way-match");
    await expect(ingestIntoRun(other, "po", pull.id, { countries: ["AE"] })).rejects.toThrow(/no longer exists/);
  });
});
