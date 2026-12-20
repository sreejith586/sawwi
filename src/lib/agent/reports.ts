import { randomUUID } from "node:crypto";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { putFile, readStoredFile } from "@/lib/files/storage";

// Files the chat agent makes on request (D-122): a report or answer as an Excel workbook, a CSV or a
// PDF, from the figures its read tools returned. The agent supplies the title, an optional summary
// and tables; this module only lays them out. Stored per workspace and user under agent-reports/,
// served only to the person who asked (/api/agent/files/…), and cleared after 7 days.

export type ReportFormat = "xlsx" | "csv" | "pdf";
export type Cell = string | number | boolean | null;
export type ReportTable = { name: string; columns: string[]; rows: Cell[][] };
export type ReportSpec = { format: ReportFormat; title: string; summary?: string; tables: ReportTable[] };

export class ReportError extends Error {}

export const REPORT_PREFIX = "agent-reports/";
export const REPORT_DAYS = 7;
const MAX_TABLES = 10;
const MAX_COLUMNS = 40;
const MAX_CELLS = 100_000;

const MIME: Record<ReportFormat, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv; charset=utf-8",
  pdf: "application/pdf",
};
export const mimeOf = (ext: string) => MIME[ext as ReportFormat] ?? "application/octet-stream";

const clean = (s: unknown, max: number) => String(s ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max);

/** Checks and tidies what the agent sent: sizes, names, cell types. */
export function cleanSpec(input: unknown): ReportSpec {
  const i = (input ?? {}) as Record<string, unknown>;
  const format = i.format === "xlsx" || i.format === "csv" || i.format === "pdf" ? i.format : null;
  if (!format) throw new ReportError("Say which format: xlsx, csv or pdf.");
  const title = clean(i.title, 120);
  if (!title) throw new ReportError("Give the file a title.");
  const raw = Array.isArray(i.tables) ? i.tables : [];
  if (raw.length > MAX_TABLES) throw new ReportError(`At most ${MAX_TABLES} tables in one file.`);
  let cells = 0;
  const tables = raw.map((t, n) => {
    const tt = (t ?? {}) as Record<string, unknown>;
    const columns = (Array.isArray(tt.columns) ? tt.columns : []).map((c) => clean(c, 80)).slice(0, MAX_COLUMNS);
    if (!columns.length) throw new ReportError(`Table ${n + 1} has no columns.`);
    const rows = (Array.isArray(tt.rows) ? tt.rows : []).map((r) =>
      columns.map((_, k) => {
        const v = Array.isArray(r) ? r[k] : undefined;
        return typeof v === "number" && Number.isFinite(v) ? v : typeof v === "boolean" ? v : v == null ? null : clean(v, 2000);
      }),
    );
    cells += rows.length * columns.length;
    return { name: clean(tt.name, 60) || `Table ${n + 1}`, columns, rows };
  });
  if (cells > MAX_CELLS) throw new ReportError(`That's too much for one file (${cells.toLocaleString("en-US")} cells; the most is ${MAX_CELLS.toLocaleString("en-US")}).`);
  const summary = clean(i.summary, 6000) || undefined;
  if (!tables.length && !summary) throw new ReportError("Give it a summary or at least one table.");
  if (format === "csv" && !tables.length) throw new ReportError("A CSV needs a table.");
  return { format, title, summary, tables };
}

/** A safe file name from the title: letters, digits, dashes. */
export const fileNameOf = (title: string, ext: ReportFormat) => `${title.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "report"}.${ext}`;

async function xlsx(spec: ReportSpec): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Sawwi";
  const used = new Set<string>();
  const sheetName = (n: string) => {
    const base = n.replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 28) || "Sheet";
    let name = base;
    for (let k = 2; used.has(name.toLowerCase()); k++) name = `${base.slice(0, 26)} ${k}`;
    used.add(name.toLowerCase());
    return name;
  };
  if (spec.summary || !spec.tables.length) {
    const ws = wb.addWorksheet(sheetName("Summary"));
    ws.getColumn(1).width = 100;
    ws.addRow([spec.title]).font = { bold: true, size: 14 };
    ws.addRow([]);
    for (const line of (spec.summary ?? "").split("\n")) ws.addRow([line]).alignment = { wrapText: true, vertical: "top" };
  }
  for (const t of spec.tables) {
    const ws = wb.addWorksheet(sheetName(t.name), { views: [{ state: "frozen", ySplit: 1 }] });
    const head = ws.addRow(t.columns);
    head.font = { bold: true };
    head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEFF3F1" } };
    for (const r of t.rows) ws.addRow(r);
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: t.columns.length } };
    t.columns.forEach((c, k) => {
      const longest = Math.max(c.length, ...t.rows.slice(0, 500).map((r) => String(r[k] ?? "").length));
      ws.getColumn(k + 1).width = Math.min(60, Math.max(8, longest + 2));
      if (t.rows.some((r) => typeof r[k] === "number" && !Number.isInteger(r[k]))) ws.getColumn(k + 1).numFmt = "#,##0.00";
    });
  }
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

function csv(spec: ReportSpec): Uint8Array {
  // One table: a plain CSV. Several: each under its name, a blank line between.
  const parts = spec.tables.map((t) => (spec.tables.length > 1 ? `${Papa.unparse([[t.name]])}\n` : "") + Papa.unparse({ fields: t.columns, data: t.rows.map((r) => r.map((v) => (v == null ? "" : v))) }));
  // A byte-order mark, so Excel opens Arabic and other non-Latin text correctly.
  return new TextEncoder().encode(`﻿${parts.join("\n\n")}\n`);
}

/** pdf-lib's standard fonts cover Latin text only: anything else is shown as "?" (use Excel or CSV for Arabic). */
const latin = (font: PDFFont, s: string) => [...s].map((ch) => { try { font.encodeText(ch); return ch; } catch { return "?"; } }).join("");

async function pdf(spec: ReportSpec): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(spec.title);
  doc.setCreator("Sawwi");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 842, H = 595, M = 36; // A4 landscape: tables fit better.
  let page: PDFPage = doc.addPage([W, H]);
  let y = H - M;
  const newPage = () => { page = doc.addPage([W, H]); y = H - M; };
  const ensure = (h: number) => { if (y - h < M) newPage(); };
  const wrap = (text: string, f: PDFFont, size: number, width: number) => {
    const out: string[] = [];
    // Split lines before encoding: a line break isn't a glyph, so encoding first would print it as "?".
    for (const para of text.split("\n").map((t) => latin(f, t))) {
      let line = "";
      for (const word of para.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (f.widthOfTextAtSize(next, size) > width && line) { out.push(line); line = word; } else line = next;
      }
      out.push(line);
    }
    return out;
  };
  const fit = (text: string, f: PDFFont, size: number, width: number) => {
    let s = latin(f, text);
    while (s && f.widthOfTextAtSize(s, size) > width) s = s.slice(0, -2) + "…";
    return s;
  };
  page.drawText(fit(spec.title, bold, 16, W - 2 * M), { x: M, y: y - 16, size: 16, font: bold });
  y -= 30;
  page.drawText(`Made by Sawwi on ${new Date().toISOString().slice(0, 10)}`, { x: M, y: y - 9, size: 9, font, color: rgb(0.45, 0.45, 0.45) });
  y -= 22;
  if (spec.summary) for (const line of wrap(spec.summary, font, 10, W - 2 * M)) { ensure(14); page.drawText(line, { x: M, y: y - 10, size: 10, font }); y -= 14; }
  for (const t of spec.tables) {
    y -= 12;
    ensure(40);
    page.drawText(fit(t.name, bold, 12, W - 2 * M), { x: M, y: y - 12, size: 12, font: bold });
    y -= 20;
    // Columns as wide as their contents (header and the first rows), shrunk together to fit the page;
    // the font gets smaller first, down to 6 pt, so numbers are cut as rarely as possible.
    const show = (v: Cell) => (typeof v === "number" ? v.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 }) : v == null ? "" : String(v));
    const sample = t.rows.slice(0, 200);
    const natural = (sz: number) => t.columns.map((c, k) => Math.min(220, Math.max(Math.min(bold.widthOfTextAtSize(latin(bold, c), sz), 70), ...sample.map((r) => font.widthOfTextAtSize(latin(font, show(r[k])), sz))) + 8));
    const avail = W - 2 * M;
    let size = 8.5;
    while (size > 6 && natural(size).reduce((a, b) => a + b, 0) > avail) size -= 0.5;
    const nat = natural(size);
    const total = nat.reduce((a, b) => a + b, 0);
    const widths = nat.map((w) => (total > avail ? (w * avail) / total : w));
    const lefts = widths.map((_, k) => M + widths.slice(0, k).reduce((a, b) => a + b, 0));
    const rowW = Math.min(avail, total);
    const row = (cells: Cell[], f: PDFFont, shade: boolean) => {
      ensure(14);
      if (shade) page.drawRectangle({ x: M, y: y - 12, width: rowW, height: 14, color: rgb(0.94, 0.95, 0.95) });
      cells.forEach((v, k) => {
        const text = fit(show(v), f, size, widths[k] - 6);
        const x = typeof v === "number" ? lefts[k] + widths[k] - 3 - f.widthOfTextAtSize(text, size) : lefts[k] + 3;
        page.drawText(text, { x, y: y - 9, size, font: f });
      });
      y -= 14;
    };
    row(t.columns, bold, true);
    t.rows.forEach((r) => { if (y - 14 < M) { newPage(); row(t.columns, bold, true); } row(r, font, false); });
  }
  return doc.save();
}

/** Builds the file and stores it for this user; returns the download path to put in the answer. */
export async function makeReport(orgKey: string, userId: string, input: unknown): Promise<{ href: string; fileName: string; format: ReportFormat; bytes: number }> {
  return storeReport(orgKey, userId, cleanSpec(input));
}

/**
 * Lays a report out as its format's bytes. The Reports section (D-125) calls this directly with its
 * own trusted tables, so the agent's cell cap (cleanSpec) doesn't apply there.
 */
export async function renderReport(spec: ReportSpec): Promise<Uint8Array> {
  return spec.format === "xlsx" ? await xlsx(spec) : spec.format === "csv" ? csv(spec) : await pdf(spec);
}

/** Renders and stores a report for this user, as make_file does; returns the download path. */
export async function storeReport(orgKey: string, userId: string, spec: ReportSpec): Promise<{ href: string; fileName: string; format: ReportFormat; bytes: number }> {
  const body = await renderReport(spec);
  const id = randomUUID();
  const fileName = fileNameOf(spec.title, spec.format);
  await putFile(reportKey(orgKey, userId, id, spec.format), body, MIME[spec.format]);
  return { href: `/api/agent/files/${id}.${spec.format}?name=${encodeURIComponent(fileName)}`, fileName, format: spec.format, bytes: body.length };
}

const safe = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, "_");
export const reportKey = (orgKey: string, userId: string, id: string, ext: ReportFormat) => `${REPORT_PREFIX}${safe(orgKey)}/${safe(userId)}/${id}.${ext}`;

/** The stored file, only for the workspace and person it was made for. */
export async function readReport(orgKey: string, userId: string, file: string): Promise<{ body: Uint8Array; ext: ReportFormat } | undefined> {
  const m = /^([0-9a-f-]{36})\.(xlsx|csv|pdf)$/.exec(file);
  if (!m) return undefined;
  const ext = m[2] as ReportFormat;
  const body = await readStoredFile(reportKey(orgKey, userId, m[1], ext));
  return body ? { body, ext } : undefined;
}
