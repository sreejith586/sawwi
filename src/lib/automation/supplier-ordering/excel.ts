import ExcelJS from "exceljs";
import { workbook } from "@/lib/excel/sheet";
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
        source: r.quote ? (r.quote.source === "sheet" ? "Returned sheet" : "Typed in") : "Not priced",
        file: r.quote?.file ?? "",
      })),
    },
  ]);
}
