import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetDemoErpWrites } from "@/lib/connectors/mock";
import { DEMO_ORG_KEY } from "@/lib/demo/demo";
import type { Draft, DraftLine, GrnLink, PoLink } from "./draft";
import * as service from "./service";
import { lineMatch, threeWay } from "./three-way";

// The three-way match workspace (D-101): invoice lines against PO lines and GRNs. Invented numbers.

const po = (over: Partial<PoLink> = {}): PoLink => ({ orderNumber: "PO-1", orderId: "o1", lineId: "l1", receipts: ["GRN-1"], open: 10, poPrice: 20, ...over });
const grn = (over: Partial<GrnLink> = {}): GrnLink => ({ number: "GRN-1", orderNumber: "PO-1", postingDate: "2026-11-01", quantity: 10, ...over });
const line = (over: Partial<DraftLine> = {}): DraftLine => ({ description: "LED panel", sku: "", qty: 10, unitPrice: 20, net: 200, vatRate: 5, vat: 10, erpType: "item", erpNo: "LED-40", po: po(), grn: grn(), ...over });
const draft = (lines: DraftLine[], over: Partial<Draft> = {}): Draft => ({
  supplierName: "Gulf", supplierTrn: "", invoiceNumber: "INV-1", invoiceDate: "2026-11-02", dueDate: "", currency: "AED", poNumber: "", subtotal: null, vat: null, total: null,
  vendorNo: "V1", vendorName: "Gulf", lines, ...over,
});

describe("one line against its PO line and GRN", () => {
  it("passes a line that agrees, and a partial invoice of a receipt", () => {
    expect(lineMatch(line())).toEqual({ match: "matched", note: "PO-1 · GRN GRN-1" });
    expect(lineMatch(line({ qty: 4 }))).toEqual({ match: "matched", note: "PO-1 · GRN GRN-1 (4 of 10 received)" });
    // Rounding inside the tolerance isn't a variance.
    expect(lineMatch(line({ unitPrice: 20.05 })).match).toBe("matched");
  });

  it("flags each problem, worst first", () => {
    expect(lineMatch(line({ erpNo: "" })).match).toBe("uncoded");
    expect(lineMatch(line({ po: null })).match).toBe("no_po");
    expect(lineMatch(line({ grn: grn({ orderNumber: "PO-9" }) }))).toMatchObject({ match: "grn_order", note: "GRN GRN-1 is for PO-9, not PO-1." });
    expect(lineMatch(line({ qty: 12, po: po({ open: 10 }), grn: grn({ quantity: 12 }) }))).toMatchObject({ match: "qty_over", note: "12 invoiced, 10 received and not invoiced on PO-1." });
    expect(lineMatch(line({ unitPrice: 22 }))).toMatchObject({ match: "price", note: "Price 22 vs 20 on PO-1 (+10.0%)." });
    expect(lineMatch(line({ qty: 10, po: po({ open: 15 }), grn: grn({ quantity: 8 }) }))).toMatchObject({ match: "grn_qty", note: "10 invoiced, only 8 received on GRN GRN-1." });
  });
});

describe("a whole invoice", () => {
  it("is not checked without Business Central, a vendor or stock lines", () => {
    expect(threeWay(draft([line()]), { erp: false }).match).toBe("not_checked");
    expect(threeWay(draft([line()], { vendorNo: "" }), { erp: true }).reason).toMatch(/No Business Central vendor/);
    expect(threeWay(draft([line({ erpType: "account", erpNo: "5410", po: null, grn: null })]), { erp: true }).reason).toMatch(/No stock lines/);
    expect(threeWay(draft([line({ erpNo: "", po: null })]), { erp: true }).reason).toMatch(/No line is matched to a Business Central item/);
  });

  it("is on no PO when no stock line is", () => {
    expect(threeWay(draft([line({ po: null, grn: null }), line({ erpNo: "", po: null })]), { erp: true }).match).toBe("no_po");
  });

  it("needs confirming until the user confirms, or it was pushed against the order", () => {
    const d = draft([line(), line({ erpType: "account", erpNo: "5410", po: null, grn: null })]);
    expect(threeWay(d, { erp: true })).toMatchObject({ match: "to_confirm", matchedLines: 1, stockLines: 1, orders: ["PO-1"], grns: ["GRN-1"] });
    expect(threeWay({ ...d, poConfirmed: true }, { erp: true }).match).toBe("matched");
    expect(threeWay(d, { erp: true, pushedToOrder: true }).match).toBe("matched");
  });

  it("has exceptions when any stock line is off, with the price variance in money", () => {
    const t = threeWay(draft([line({ unitPrice: 22, qty: 5 }), line({ po: null, grn: null })], { poConfirmed: true }), { erp: true });
    expect(t).toMatchObject({ match: "exceptions", reason: "2 of 2 stock lines to look at.", matchedLines: 0, priceVariance: 10 });
    expect(t.lines.map((x) => x.match)).toEqual(["price", "no_po"]);
  });
});

describe("in the demo store, against the mock Business Central", () => {
  const env = process.env as Record<string, string | undefined>;
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), "sawwi-3wm-"));
    env.SAWWI_DATA_DIR = dir;
    resetDemoErpWrites();
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("GLS-2360 prints PO-7002 and bills 300 of the 500 received: matched", async () => {
    const { capture: c } = await service.captureSample(DEMO_ORG_KEY, "user-1", "gulf-lighting-gls-2360", { countries: ["AE"] });
    const t = threeWay(c.draft, { erp: Boolean(await service.currentTarget(DEMO_ORG_KEY)) });
    expect(t).toMatchObject({ match: "matched", orders: ["PO-7002"], grns: ["PRC-8002"], matchedLines: 1, stockLines: 1, priceVariance: 0 });
  });
});
