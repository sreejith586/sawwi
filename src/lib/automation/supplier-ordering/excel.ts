import ExcelJS from "exceljs";
import { workbook } from "@/lib/excel/sheet";
import type { Allocation, Flag, OrderLine } from "./allocate";
import type { NettingResult } from "./netting";
import { lineRef, SHEET_COLUMNS, type Quote, type RfqLine } from "./rfq";

// Step 1's Excel download (D-109 "Excel at every step"): the netted needs as the page shows them,
// plus the open PO and invoice lines behind "open PO" and "invoiced", through the shared workbook().

const MATCHED: Record<string, string> = { item: "Item no.", gtin: "Barcode", none: "Not found in the ERP" };

export async function needsWorkbook(result: NettingResult): Promise<ArrayBuffer> {
  const needs = result.lines.map((l) => ({
    itemNo: l.itemNo,
    code: l.code,
    description: l.description,
    location: l.location || "(none)",
    needed: l.needed,
    inStock: l.inStock,
    invoiced: l.invoiced,
    openPo: l.openPo,
    orderedToday: l.orderedToday,
    toOrder: l.toOrder,
    matchedBy: MATCHED[l.matchedBy],
  }));
  const pos = result.lines.flatMap((l) => l.pos.map((p) => ({ itemNo: l.itemNo, location: l.location, ...p })));
  const invoices = result.lines.flatMap((l) => l.invoices.map((i) => ({ itemNo: l.itemNo, location: l.location, ...i, against: i.against ?? "" })));
  return workbook([
    {
      sheetName: "Needs",
      columns: [
        { header: "Item No.", key: "itemNo", type: "text" },
        { header: "Code in file", key: "code", type: "text" },
        { header: "Description", key: "description" },
        { header: "Location", key: "location", type: "text" },
        { header: "Needed", key: "needed", type: "number" },
        { header: "In stock", key: "inStock", type: "number" },
        { header: "Invoiced, on the way", key: "invoiced", type: "number" },
        { header: "Open PO, not invoiced", key: "openPo", type: "number" },
        { header: "Ordered today", key: "orderedToday", type: "number" },
        { header: "To order", key: "toOrder", type: "number" },
        { header: "Matched by", key: "matchedBy" },
      ],
      rows: needs,
    },
    {
      sheetName: "Open PO lines",
      columns: [
        { header: "Item No.", key: "itemNo", type: "text" },
        { header: "Location", key: "location", type: "text" },
        { header: "Order No.", key: "orderNumber", type: "text" },
        { header: "Order date", key: "orderDate", type: "date" },
        { header: "Vendor", key: "vendorName" },
        { header: "Still to receive", key: "toReceive", type: "number" },
        { header: "Of which invoiced", key: "invoiced", type: "number" },
        { header: "Open PO, not invoiced", key: "openPo", type: "number" },
      ],
      rows: pos,
    },
    {
      sheetName: "Invoice lines",
      columns: [
        { header: "Item No.", key: "itemNo", type: "text" },
        { header: "Location", key: "location", type: "text" },
        { header: "Supplier", key: "supplierName" },
        { header: "Invoice No.", key: "invoiceNumber", type: "text" },
        { header: "Invoice date", key: "invoiceDate", type: "date" },
        { header: "Quantity", key: "qty", type: "number" },
        { header: "Against order", key: "against", type: "text" },
      ],
      rows: invoices,
    },
  ]);
}

// ─── Step 2: price requests and prices (D-112) ─────────────────────────────

/**
 * One supplier's price-request sheet: our columns, then theirs shaded yellow to fill in. The
 * header is row 1, so the returned sheet reads back as a plain table; the line refs carry this
 * supplier's code, so Sawwi knows whose reply it is whatever the file is called.
 */
export async function rfqWorkbook(opts: { code: string; supplier: string; vendorNo: string; roundDate: string; currency: string; lines: RfqLine[] }): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Sawwi";
  const ws = wb.addWorksheet("Price request");
  const headers = [...SHEET_COLUMNS.ours, ...SHEET_COLUMNS.theirs];
  ws.columns = headers.map((h) => ({ header: h, width: h === "Description" ? 40 : h === "Remarks" ? 30 : 16 }));
  for (const l of opts.lines) ws.addRow([lineRef(opts.code, l.no), l.itemNo, l.gtin, l.description, l.location, l.qty, null, opts.currency, null, null, null, null]);
  const ours = SHEET_COLUMNS.ours.length;
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: "FF101828" } };
  header.eachCell((cell, col) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: col > ours ? "FFFDE68A" : "FFF2F4F7" } };
  });
  for (let r = 2; r <= opts.lines.length + 1; r++)
    for (let c = ours + 1; c <= headers.length; c++) ws.getCell(r, c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEF9C3" } };
  for (const c of [1, 2, 3, 5]) ws.getColumn(c).numFmt = "@";
  ws.getColumn(ours + 5).numFmt = "dd-mmm-yyyy";
  ws.views = [{ state: "frozen", ySplit: 1 }];
  // The request's details go in cell notes, not a second sheet: reading a file back takes the sheet with the most rows.
  ws.getCell(1, 1).note = `Price request ${opts.code} for ${opts.supplier} (${opts.vendorNo}), ${opts.roundDate}. Keep the Line ref column as it is.`;
  ws.getCell(1, ours + 1).note = "Fill in the yellow columns: your unit price, currency, how many you can supply, your minimum order and until when the price holds.";
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

export type PriceRow = { supplier: string; vendorNo: string; ref: string; line: RfqLine; quote: Quote | null };

/** Every reply's prices in one sheet, a row per supplier and line asked (blank price = not priced). */
export async function pricesWorkbook(rows: PriceRow[]): Promise<ArrayBuffer> {
  return workbook([
    {
      sheetName: "Prices",
      columns: [
        { header: "Supplier", key: "supplier" },
        { header: "Vendor No.", key: "vendorNo", type: "text" },
        { header: "Line ref", key: "ref", type: "text" },
        { header: "Item No.", key: "itemNo", type: "text" },
        { header: "Description", key: "description" },
        { header: "Location", key: "location", type: "text" },
        { header: "Qty asked", key: "asked", type: "number" },
        { header: "Unit price", key: "price", type: "number", numFmt: "#,##0.00##" },
        { header: "Currency", key: "currency", type: "text" },
        { header: "Qty they can supply", key: "qty", type: "number" },
        { header: "MOQ", key: "moq", type: "number" },
        { header: "Valid until", key: "validUntil", type: "date" },
        { header: "Remarks", key: "remarks" },
        { header: "Source", key: "source" },
        { header: "File", key: "file" },
      ],
      rows: rows.map((r) => ({
        supplier: r.supplier,
        vendorNo: r.vendorNo,
        ref: r.ref,
        itemNo: r.line.itemNo,
        description: r.line.description,
        location: r.line.location,
        asked: r.line.qty,
        price: r.quote?.unitPrice ?? "",
        currency: r.quote?.currency ?? "",
        qty: r.quote ? (r.quote.qty ?? r.line.qty) : "",
        moq: r.quote?.moq ?? "",
        validUntil: r.quote?.validUntil ?? "",
        remarks: r.quote?.remarks ?? "",
        source: r.quote ? (r.quote.source === "sheet" ? "Returned sheet" : r.quote.source === "ai" ? "Email (AI-read, checked)" : "Typed in") : "Not priced",
        file: r.quote?.file ?? "",
      })),
    },
  ]);
}

// ─── Steps 3 and 4: allocation, orders and the Business Central workbook (D-113) ─

const FLAG_TEXT: Record<Flag, string> = {
  tie: "Tie",
  split: "Split",
  short: "Short",
  moq: "Minimum above need",
  expired: "Expired price",
  no_price: "No price",
  no_rate: "No exchange rate",
  manual: "Chosen by hand",
  not_ordered: "Not ordered today",
};

export type SupplierRef = { rfqId: string; vendorNo: string; name: string };

/** Prices side by side (in the workspace's currency) and who each line went to, with the reason. */
export async function allocationWorkbook(allocations: Allocation[], suppliers: SupplierRef[], currency: string): Promise<ArrayBuffer> {
  const name = new Map(suppliers.map((s) => [s.rfqId, s.name]));
  const vendor = new Map(suppliers.map((s) => [s.rfqId, s.vendorNo]));
  const rows = allocations.flatMap((a): Record<string, unknown>[] => {
    const base = { lineNo: a.line.no, itemNo: a.line.itemNo, description: a.line.description, location: a.line.location, needed: a.line.qty, flags: a.flags.map((f) => FLAG_TEXT[f]).join(", "), reason: a.override?.reason ?? "" };
    if (a.picks.length === 0) return [{ ...base, supplier: "", vendorNo: "", qty: "", unitPrice: "", currency: "", unitLocal: "", valueLocal: "", why: a.flags.includes("not_ordered") ? "Not ordered today" : "Nobody to order from" }];
    return a.picks.map((p) => ({
      ...base,
      supplier: name.get(p.rfqId) ?? "",
      vendorNo: vendor.get(p.rfqId) ?? "",
      qty: p.qty,
      unitPrice: p.unitPrice,
      currency: p.currency,
      unitLocal: p.unitLocal,
      valueLocal: Math.round(p.qty * p.unitLocal * 100) / 100,
      why: p.reason === "lowest" ? "Lowest price" : p.reason === "split" ? "Next cheapest (split)" : "Chosen by hand",
    }));
  });
  const side = allocations.map((a) => {
    const row: Record<string, unknown> = { lineNo: a.line.no, itemNo: a.line.itemNo, description: a.line.description, location: a.line.location, needed: a.line.qty };
    for (const s of suppliers) {
      const o = a.offers.find((x) => x.rfqId === s.rfqId);
      row[s.rfqId] = o ? (o.unitLocal ?? `${o.unitPrice} ${o.currency} (no rate)`) : "";
    }
    row.lowest = a.lowest ? (name.get(a.lowest) ?? "") : "";
    return row;
  });
  return workbook([
    {
      sheetName: "Allocation",
      columns: [
        { header: "Line", key: "lineNo", type: "integer" },
        { header: "Item No.", key: "itemNo", type: "text" },
        { header: "Description", key: "description" },
        { header: "Location", key: "location", type: "text" },
        { header: "Needed", key: "needed", type: "number" },
        { header: "Supplier", key: "supplier" },
        { header: "Vendor No.", key: "vendorNo", type: "text" },
        { header: "Qty ordered", key: "qty", type: "number" },
        { header: "Unit price", key: "unitPrice", type: "number", numFmt: "#,##0.00##" },
        { header: "Currency", key: "currency", type: "text" },
        { header: `Unit price (${currency})`, key: "unitLocal", type: "number", numFmt: "#,##0.00##" },
        { header: `Value (${currency})`, key: "valueLocal", type: "money" },
        { header: "Why", key: "why" },
        { header: "Flags", key: "flags" },
        { header: "Reason given", key: "reason" },
      ],
      rows,
    },
    {
      sheetName: `Prices in ${currency}`,
      columns: [
        { header: "Line", key: "lineNo", type: "integer" },
        { header: "Item No.", key: "itemNo", type: "text" },
        { header: "Description", key: "description" },
        { header: "Location", key: "location", type: "text" },
        { header: "Needed", key: "needed", type: "number" },
        ...suppliers.map((s) => ({ header: `${s.name} (${s.vendorNo})`, key: s.rfqId, type: "number" as const, numFmt: "#,##0.00##" })),
        { header: "Lowest", key: "lowest" },
      ],
      rows: side,
    },
  ]);
}

export type OrderDoc = { poRef: string; vendorNo: string; supplier: string; location: string; roundDate: string; currency: string; lines: OrderLine[]; value: number };

const orderLineColumns = [
  { header: "Line", key: "n", type: "integer" as const },
  { header: "Item No.", key: "itemNo", type: "text" as const },
  { header: "Barcode", key: "gtin", type: "text" as const },
  { header: "Description", key: "description" },
  { header: "Quantity", key: "qty", type: "number" as const },
  { header: "Unit price", key: "unitPrice", type: "number" as const, numFmt: "#,##0.00##" },
  { header: "Currency", key: "currency", type: "text" as const },
  { header: "Value", key: "value", type: "money" as const },
];
const orderRows = (o: OrderDoc) => o.lines.map((l, i) => ({ n: i + 1, itemNo: l.itemNo, gtin: l.gtin, description: l.description, qty: l.qty, unitPrice: l.unitPrice, currency: l.currency, value: Math.round(l.qty * l.unitPrice * 100) / 100 }));

/** One supplier's order sheet: what they're asked to deliver to one location, at their prices. */
export async function orderWorkbook(o: OrderDoc): Promise<ArrayBuffer> {
  return workbook([
    {
      sheetName: "Order",
      columns: [{ header: "Our PO ref", key: "poRef", type: "text" }, { header: "Supplier", key: "supplier" }, { header: "Vendor No.", key: "vendorNo", type: "text" }, { header: "Deliver to", key: "location", type: "text" }, { header: "Order date", key: "date", type: "date" }, ...orderLineColumns],
      rows: orderRows(o).map((r) => ({ poRef: o.poRef, supplier: o.supplier, vendorNo: o.vendorNo, location: o.location, date: o.roundDate, ...r })),
    },
  ]);
}

/** Every confirmed order of the round: one row per order, and every line. */
export async function ordersWorkbook(orders: OrderDoc[], currency: string, valueLocal: (o: OrderDoc) => number): Promise<ArrayBuffer> {
  return workbook([
    {
      sheetName: "Orders",
      columns: [
        { header: "Our PO ref", key: "poRef", type: "text" },
        { header: "Supplier", key: "supplier" },
        { header: "Vendor No.", key: "vendorNo", type: "text" },
        { header: "Location", key: "location", type: "text" },
        { header: "Lines", key: "lines", type: "integer" },
        { header: "Units", key: "units", type: "number" },
        { header: "Value", key: "value", type: "money" },
        { header: "Currency", key: "currency", type: "text" },
        { header: `Value (${currency})`, key: "valueLocal", type: "money" },
      ],
      rows: orders.map((o) => ({ poRef: o.poRef, supplier: o.supplier, vendorNo: o.vendorNo, location: o.location, lines: o.lines.length, units: o.lines.reduce((n, l) => n + l.qty, 0), value: o.value, currency: o.currency, valueLocal: valueLocal(o) })),
    },
    {
      sheetName: "Lines",
      columns: [{ header: "Our PO ref", key: "poRef", type: "text" }, { header: "Vendor No.", key: "vendorNo", type: "text" }, { header: "Location", key: "location", type: "text" }, ...orderLineColumns],
      rows: orders.flatMap((o) => orderRows(o).map((r) => ({ poRef: o.poRef, vendorNo: o.vendorNo, location: o.location, ...r }))),
    },
  ]);
}

/**
 * The Business Central import (D-109 §5): Purchase Headers and Purchase Lines, columns named for
 * BC's Purchase Header (38) and Purchase Line (39) fields, to fit a configuration package. The
 * workspace's own currency is BC's blank Currency Code.
 */
export async function bcWorkbook(orders: OrderDoc[], localCurrency: string, roundId: string): Promise<ArrayBuffer> {
  return workbook([
    {
      sheetName: "Purchase Headers",
      columns: [
        { header: "Document Type", key: "type", type: "text" },
        { header: "No.", key: "no", type: "text" },
        { header: "Buy-from Vendor No.", key: "vendorNo", type: "text" },
        { header: "Location Code", key: "location", type: "text" },
        { header: "Order Date", key: "date", type: "date" },
        { header: "Expected Receipt Date", key: "expected", type: "date" },
        { header: "Currency Code", key: "currency", type: "text" },
        { header: "Your Reference", key: "ref", type: "text" },
        { header: "Sawwi Round", key: "round", type: "text" },
      ],
      rows: orders.map((o) => ({ type: "Order", no: o.poRef, vendorNo: o.vendorNo, location: o.location, date: o.roundDate, expected: "", currency: o.currency === localCurrency ? "" : o.currency, ref: o.poRef, round: roundId })),
    },
    {
      sheetName: "Purchase Lines",
      columns: [
        { header: "Document Type", key: "type", type: "text" },
        { header: "Document No.", key: "no", type: "text" },
        { header: "Line No.", key: "lineNo", type: "integer" },
        { header: "Type", key: "lineType", type: "text" },
        { header: "No.", key: "itemNo", type: "text" },
        { header: "Description", key: "description" },
        { header: "Location Code", key: "location", type: "text" },
        { header: "Quantity", key: "qty", type: "number" },
        { header: "Unit of Measure Code", key: "uom", type: "text" },
        { header: "Direct Unit Cost", key: "cost", type: "number", numFmt: "#,##0.00###" },
      ],
      rows: orders.flatMap((o) => o.lines.map((l, i) => ({ type: "Order", no: o.poRef, lineNo: (i + 1) * 10000, lineType: "Item", itemNo: l.itemNo, description: l.description, location: o.location, qty: l.qty, uom: "", cost: l.unitPrice }))),
    },
  ]);
}
