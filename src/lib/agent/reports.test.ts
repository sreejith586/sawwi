import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanSpec, fileNameOf, makeReport, readReport } from "./reports";
import { runTool, TOOLS } from "./tools";

// Files the chat agent makes on request (D-122): checked input, an Excel workbook with a sheet per
// table, a CSV Excel opens in Arabic, a PDF; stored for the person who asked only.

let dir = "";
const before = process.env.SAWWI_DATA_DIR;
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "sawwi-reports-"));
  process.env.SAWWI_DATA_DIR = dir;
});
afterAll(() => {
  process.env.SAWWI_DATA_DIR = before;
  rmSync(dir, { recursive: true, force: true });
});

const tables = [
  { name: "Open invoices", columns: ["Invoice", "Supplier", "Total"], rows: [["CAS-55188", "Coolbreeze", 12250.5], ["GLS-2342", "مؤسسة الخليج", 980]] },
  { name: "Notes", columns: ["Note"], rows: [["Two need a PO match"]] },
];

describe("files the agent makes", () => {
  it("checks what it's given", () => {
    expect(() => cleanSpec({ format: "docx", title: "x", tables })).toThrow(/xlsx, csv or pdf/);
    expect(() => cleanSpec({ format: "pdf", title: "", tables })).toThrow(/title/);
    expect(() => cleanSpec({ format: "csv", title: "x", summary: "only words" })).toThrow(/CSV needs a table/);
    expect(() => cleanSpec({ format: "xlsx", title: "x", tables: [{ name: "Big", columns: ["a", "b"], rows: Array.from({ length: 60_000 }, () => [1, 2]) }] })).toThrow(/too much/);
    // Short rows are padded, objects become text, non-finite numbers are dropped.
    expect(cleanSpec({ format: "xlsx", title: " Report ", tables: [{ name: "", columns: ["a", "b"], rows: [[Infinity], [{ x: 1 }, true]] }] })).toEqual({ format: "xlsx", title: "Report", summary: undefined, tables: [{ name: "Table 1", columns: ["a", "b"], rows: [["Infinity", null], ["[object Object]", true]] }] });
    expect(fileNameOf("Open invoices: Dec / 2026", "xlsx")).toBe("Open-invoices-Dec-2026.xlsx");
  });

  it("makes an Excel workbook, a CSV and a PDF, each only for the person who asked", async () => {
    const x = await makeReport("org-r", "u1", { format: "xlsx", title: "Open invoices", summary: "Two suppliers.\nTotals as Sawwi read them.", tables });
    expect(x.href).toMatch(/^\/api\/agent\/files\/[0-9a-f-]{36}\.xlsx\?name=Open-invoices\.xlsx$/);
    const file = x.href.split("/").pop()!.split("?")[0];
    const got = await readReport("org-r", "u1", file);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(got!.body.buffer.slice(got!.body.byteOffset, got!.body.byteOffset + got!.body.byteLength) as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Summary", "Open invoices", "Notes"]);
    const ws = wb.getWorksheet("Open invoices")!;
    expect(ws.getRow(1).values).toEqual([undefined, "Invoice", "Supplier", "Total"]);
    expect(ws.getRow(2).getCell(3).value).toBe(12250.5);
    expect(ws.getRow(3).getCell(2).value).toBe("مؤسسة الخليج");
    // Nobody else can fetch it: another user, another workspace, or a made-up name.
    expect(await readReport("org-r", "u2", file)).toBeUndefined();
    expect(await readReport("org-other", "u1", file)).toBeUndefined();
    expect(await readReport("org-r", "u1", "../../etc/passwd")).toBeUndefined();

    const c = await makeReport("org-r", "u1", { format: "csv", title: "Open invoices", tables: tables.slice(0, 1) });
    const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode((await readReport("org-r", "u1", c.href.split("/").pop()!.split("?")[0]))!.body);
    expect(text).toBe("﻿Invoice,Supplier,Total\r\nCAS-55188,Coolbreeze,12250.5\r\nGLS-2342,مؤسسة الخليج,980\n");

    const p = await makeReport("org-r", "u1", { format: "pdf", title: "Open invoices", summary: "Two suppliers.", tables: [{ ...tables[0], rows: Array.from({ length: 120 }, (_, i) => [`INV-${i}`, "مؤسسة", i * 10.5]) }] });
    const pdf = (await readReport("org-r", "u1", p.href.split("/").pop()!.split("?")[0]))!.body;
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe("%PDF-");
    expect((await PDFDocument.load(pdf)).getPageCount()).toBeGreaterThan(1);
  });

  it("is one of the agent's tools, open to viewers too (it changes nothing)", async () => {
    expect(TOOLS.some((t) => t.name === "make_file")).toBe(true);
    const out = await runTool({ orgKey: "org-r", userId: "u1", canEdit: false, aiAvailable: true }, "make_file", { format: "csv", title: "Lines", tables: [{ name: "Lines", columns: ["Item"], rows: [["LED-40"]] }] });
    expect(out.result).toMatchObject({ download: expect.stringMatching(/^\/api\/agent\/files\/.+\.csv\?name=Lines\.csv$/), file: "Lines.csv", format: "csv", kept_for_days: 7 });
  });
});
