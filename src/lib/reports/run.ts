import { fileNameOf, mimeOf, renderReport, storeReport, type ReportFormat, type ReportSpec } from "@/lib/agent/reports";
import { loadRecords } from "@/lib/dashboard/load";
import { parseDateRange, type DateRange } from "@/lib/dashboard/range";
import { buildReport, reportById, type FilterKey, type ReportDef, type ReportParams } from "./catalog";

// Runs a report from the catalogue (D-125) for the signed-in workspace and user: loads only the area it
// covers for the period, builds the tables and lays them out with the agent's report writer (D-123).

export class ReportNotFound extends Error {}

/** A PDF is for reading and sharing; past this many rows a table is cut, and the file says so. */
export const PDF_ROWS = 2000;

export type ReportQuery = { id: string; format: ReportFormat; range: DateRange; filters: ReportParams["filters"] };

export function parseReportQuery(id: string, q: URLSearchParams | Record<string, string | undefined>): ReportQuery {
  const get = (k: string) => (q instanceof URLSearchParams ? q.get(k) : q[k]) ?? undefined;
  const f = get("format");
  const format: ReportFormat = f === "csv" || f === "pdf" ? f : "xlsx";
  const filters: ReportParams["filters"] = {};
  for (const k of ["template", "status", "supplier", "courier", "issue", "marketplace"] as FilterKey[]) {
    const v = get(k);
    if (v) filters[k] = v;
  }
  return { id, format, range: parseDateRange({ range: get("range"), from: get("from"), to: get("to") }), filters };
}

export async function reportSpec(orgKey: string, userId: string, q: ReportQuery): Promise<{ def: ReportDef; spec: ReportSpec; rows: number }> {
  const def = reportById(q.id);
  if (!def) throw new ReportNotFound(`There's no report called "${q.id}".`);
  const records = await loadRecords(orgKey, userId, q.range, { areas: [def.area], exceptionRows: def.exceptionRows });
  const built = buildReport(def, records, { range: q.range, filters: q.filters });
  let summary = built.summary;
  let tables = built.tables;
  if (q.format === "pdf" && tables.some((t) => t.rows.length > PDF_ROWS)) {
    tables = tables.map((t) => (t.rows.length > PDF_ROWS ? { ...t, rows: t.rows.slice(0, PDF_ROWS) } : t));
    summary += `\nThis PDF shows the first ${PDF_ROWS.toLocaleString("en-US")} rows of each table; download Excel or CSV for all of them.`;
  }
  const title = `${def.title}, ${q.range.from ? `${q.range.from} to ${q.range.to}` : `to ${q.range.to}`}`;
  return { def, spec: { format: q.format, title, summary, tables }, rows: built.rows };
}

/** The file's bytes, name and type, for a download. */
export async function renderReportFile(orgKey: string, userId: string, q: ReportQuery): Promise<{ body: Uint8Array; fileName: string; mime: string }> {
  const { spec } = await reportSpec(orgKey, userId, q);
  return { body: await renderReport(spec), fileName: fileNameOf(spec.title, q.format), mime: mimeOf(q.format) };
}

/** For the chat agent: the file stored for this user (7 days, like make_file), and a short description. */
export async function storeReportFile(orgKey: string, userId: string, q: ReportQuery) {
  const { def, spec, rows } = await reportSpec(orgKey, userId, q);
  const f = await storeReport(orgKey, userId, spec);
  return { ...f, report: def.title, period: q.range.label, rows, tables: spec.tables.map((t) => ({ name: t.name, rows: t.rows.length })) };
}
