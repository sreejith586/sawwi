import { workbook } from "@/lib/excel/sheet";
import type { NettingResult } from "./netting";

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
