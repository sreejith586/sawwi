import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { renderReport } from "@/lib/agent/reports";
import { runTool } from "@/lib/agent/tools";
import { latestRound } from "@/lib/automation/supplier-ordering/store";
import { DEMO_ORG_KEY } from "@/lib/demo/demo";
import { buildReport, REPORTS, reportById } from "@/lib/reports/catalog";
import { parseReportQuery, reportSpec } from "@/lib/reports/run";
import { hasDemoActivity, seedDemoActivity } from "./demo-activity";
import { loadRecords } from "./load";
import { buildDashboard, groupSum, mainCurrency, type Chart, type Section } from "./metrics";
import { bucketOf, buckets, grainFor, inRange, parseDateRange } from "./range";
import { codRec, parcelIssue, runRec, settlementRec, type Records } from "./records";

// The Dashboard and Reports (D-125): the period, the figures from each store, the drill-downs and the
// report files. Pure parts with hand-made records; the rest against the demo store's sample history.

const NOW = Date.parse("2026-12-20T12:00:00Z");
let dir = "";
const before = process.env.SAWWI_DATA_DIR;
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "sawwi-dashboard-"));
  process.env.SAWWI_DATA_DIR = dir;
});
afterAll(() => {
  process.env.SAWWI_DATA_DIR = before;
  rmSync(dir, { recursive: true, force: true });
});

const empty = (): Records => ({ runs: [], invoices: [], cod: [], settlements: [], rounds: [], orderingCurrency: "AED", inbox: { connected: false, address: "", mail: [], routes: [], misses: [] } });
const section = (s: Section[], id: string) => s.find((x) => x.id === id)!;
const chart = (s: Section, id: string) => s.charts.find((c) => c.id === id)!;
const items = (c: Chart) => ("items" in c ? c.items : "points" in c ? c.points : []);

describe("the period", () => {
  it("reads presets, custom dates and nonsense", () => {
    expect(parseDateRange({ range: "7d" }, NOW)).toMatchObject({ preset: "7d", from: "2026-12-14", to: "2026-12-20" });
    expect(parseDateRange({}, NOW)).toMatchObject({ preset: "30d", from: "2026-11-21" });
    expect(parseDateRange({ range: "all" }, NOW)).toMatchObject({ preset: "all", from: null });
    // From after to: swapped. A broken date falls back to today.
    expect(parseDateRange({ range: "custom", from: "2026-12-10", to: "2026-11-01" }, NOW)).toMatchObject({ preset: "custom", from: "2026-11-01", to: "2026-12-10" });
    expect(parseDateRange({ range: "custom", from: "2026-02-31x", to: "nope" }, NOW)).toMatchObject({ from: null, to: "2026-12-20" });
    expect(inRange(parseDateRange({ range: "7d" }, NOW), "2026-12-13T23:59:00Z")).toBe(false);
  });

  it("groups days by day, week (from Monday) or month by the period's length", () => {
    const q = parseDateRange({ range: "90d" }, NOW);
    expect(grainFor(parseDateRange({ range: "30d" }, NOW))).toBe("day");
    expect(grainFor(q)).toBe("week");
    expect(grainFor(parseDateRange({ range: "12m" }, NOW))).toBe("month");
    expect(bucketOf("2026-12-20", "week")).toBe("2026-12-14");
    const weeks = buckets(q, "week");
    expect(weeks[0]).toBe(bucketOf(q.from!, "week"));
    expect(weeks.at(-1)).toBe("2026-12-14");
    expect(buckets(parseDateRange({ range: "all" }, NOW), "month", "2026-10-03")).toEqual(["2026-10-01", "2026-11-01", "2026-12-01"]);
  });
});

describe("figures from records", () => {
  it("names what's wrong with a COD parcel and adds up a batch", () => {
    const p = { awb: "1", orderRef: "o", collected: 90, fee: 5, vat: 0.25, net: 84.75, invoiceNumber: "SI-1", customerNumber: "C", openAmount: 100, invoiceState: "open" as const, action: "apply" as const };
    expect(parcelIssue(p)).toBe("Short");
    expect(parcelIssue({ ...p, openAmount: 90 })).toBeNull();
    expect(parcelIssue({ ...p, invoiceState: "none", action: null })).toBe("No invoice");
    expect(parcelIssue({ ...p, duplicateOf: "B-1" })).toBe("Already remitted");
    const b = codRec({ id: "c1", createdAt: "2026-12-01T00:00:00Z", status: "ready", draft: { batchId: "B", courier: "Aramex", postingDate: "2026-12-01", currency: "AED", statedNet: null, problems: [], parcels: [p, { ...p, awb: "2", openAmount: 90 }] } });
    expect(b).toMatchObject({ collected: 180, fees: 10, vat: 0.5, net: 169.5 });
    expect(b.parcels[0].gap).toBe(10);
  });

  it("sorts settlement amounts into buckets and takes the stated payout", () => {
    const s = settlementRec({ id: "s1", createdAt: "x", status: "ready", draft: { settlementId: "S", marketplace: "noon", periodStart: "a", periodEnd: "b", postingDate: "b", currency: "AED", statedPayout: 70, rows: 3, orders: 2, categories: [{ key: "Price", amount: 100, rows: 1, bucket: "sales" }, { key: "Fee", amount: -30, rows: 1, bucket: "commission" }, { key: "Total", amount: 70, rows: 1, bucket: "ignore" }, { key: "Odd", amount: -1, rows: 1, bucket: null }] } });
    expect(s.buckets).toEqual({ sales: 100, commission: -30, unclassified: -1 });
    expect(s.payout).toBe(70);
  });

  it("works a run's match rate from its links, leaving skipped links out", () => {
    const r = runRec({
      id: "r",
      templateId: "t",
      template: "T",
      status: "done",
      createdAt: "2026-12-01",
      ranAt: "2026-12-01",
      severityOf: () => "high",
      result: { templateId: "t", asOf: "", links: [{ left: "a", right: "b", leftRows: 100, rightRows: 100, matchedLeft: 90, matchedRight: 90, groups: 90, withinTolerance: 0, dateGaps: 0 }, { left: "a", right: "c", skipped: "no file", leftRows: 50, rightRows: 0, matchedLeft: 0, matchedRight: 0, groups: 0, withinTolerance: 0, dateGaps: 0 }], checks: [{ id: "x", label: "X", description: "", status: "done", count: 2, value: 10 }, { id: "y", label: "Y", description: "", status: "done", count: 0, value: 0 }], exceptions: [], totals: { exceptions: 2, value: 10 } },
    });
    expect(r).toMatchObject({ leftRows: 100, matchedLeft: 90, exceptions: 2, value: 10 });
    expect(r.checks.map((c) => c.id)).toEqual(["x"]);
  });

  it("adds money up in one currency only, and folds small groups into Other", () => {
    const m = mainCurrency([{ c: "AED" }, { c: "AED" }, { c: "SAR" }], (x) => x.c);
    expect(m).toMatchObject({ currency: "AED", others: 1 });
    const g = groupSum(Array.from({ length: 12 }, (_, i) => ({ k: `s${i}`, v: 12 - i })), (x) => x.k, (x) => x.v, 4);
    expect(g.map((x) => x.label)).toEqual(["s0", "s1", "s2", "Other"]);
    expect(g[3].value).toBe(9 + 8 + 7 + 6 + 5 + 4 + 3 + 2 + 1);
  });

  it("says what to do when an area has nothing in the period", () => {
    const d = buildDashboard(parseDateRange({ range: "30d" }, NOW), empty());
    expect(d.sections.map((s) => s.id)).toEqual(["reconciliations", "purchase-invoices", "supplier-ordering", "cod", "settlements", "inbox"]);
    expect(d.sections.every((s) => s.empty && !s.kpis.length)).toBe(true);
    expect(section(d.sections, "inbox").empty?.href).toBe("/settings/connections");
    expect(d.glance).toEqual([]);
  });
});

describe("the dashboard on the demo's sample history", () => {
  it("fills the demo store once, and nowhere else", async () => {
    expect(await seedDemoActivity("org-not-demo", NOW)).toEqual({ added: false });
    expect(await hasDemoActivity(DEMO_ORG_KEY)).toBe(false);
    expect(await seedDemoActivity(DEMO_ORG_KEY, NOW)).toEqual({ added: true });
    expect(await seedDemoActivity(DEMO_ORG_KEY, NOW)).toEqual({ added: false });
  });

  it("writes supplier ordering rounds the ordering page can open", async () => {
    const round = (await latestRound(DEMO_ORG_KEY))!;
    expect(round.demand.lines).toHaveLength(6);
    expect(round.demand.rows).toBe(6);
    expect(round.result.lines.map((l) => l.toOrder)).toEqual(round.demand.lines.map((l) => l.qty));
    expect(round.result.unlocated).toEqual({ openPo: 0, invoiced: 0 });
  });

  it("shows every area with figures, each drilling down to linked records", async () => {
    const range = parseDateRange({ range: "90d" }, NOW);
    const records = await loadRecords(DEMO_ORG_KEY, "u1", range);
    expect(records.runs).toHaveLength(30);
    expect(records.invoices).toHaveLength(48);
    expect(records.cod).toHaveLength(18);
    expect(records.inbox.connected).toBe(true);
    const d = buildDashboard(range, records);
    expect(d.sections.every((s) => !s.empty)).toBe(true);
    expect(d.glance).toHaveLength(6);

    // Purchase invoices: the funnel never grows, and its first step is every invoice.
    const inv = section(d.sections, "purchase-invoices");
    const funnel = items(chart(inv, "invoice-funnel")).map((i) => i.value);
    expect(funnel[0]).toBe(48);
    expect(funnel).toEqual([...funnel].sort((a, b) => b - a));
    const supplier = items(chart(inv, "invoice-suppliers"))[0];
    expect(supplier.drill!.records[0].href).toMatch(/^\/automation\/purchase-invoices\/hist-inv-/);
    expect(supplier.drill!.breakdown.reduce((n, b) => n + b.value, 0)).toBeCloseTo(supplier.value, 1);

    // Reconciliations: the match rate is matched ÷ records over all runs with a result.
    const recon = section(d.sections, "reconciliations");
    const left = records.runs.reduce((n, r) => n + r.leftRows, 0);
    const matched = records.runs.reduce((n, r) => n + r.matchedLeft, 0);
    expect(recon.kpis.find((k) => k.id === "match")!.value).toBe(Math.round((matched / left) * 1000) / 10);
    expect(recon.kpis.find((k) => k.id === "exceptions")!.value).toBe(records.runs.reduce((n, r) => n + r.exceptions, 0));

    // COD: cash collected = net + fee + VAT, by courier.
    const cod = section(d.sections, "cod");
    const stacked = chart(cod, "cod-couriers") as Extract<Chart, { kind: "stacked" }>;
    const cash = stacked.rows.reduce((n, r) => n + r.values.reduce((a, b) => a + b, 0), 0);
    expect(cash).toBeCloseTo(cod.kpis.find((k) => k.id === "collected")!.value!, 1);
    expect(items(chart(cod, "cod-issues")).every((i) => i.drill!.records.every((r) => r.href?.startsWith("/automation/cod/")))).toBe(true);

    // Time charts: one point per week, and they add up to the total.
    const trend = items(chart(section(d.sections, "settlements"), "settlement-trend"));
    expect(trend).toHaveLength(buckets(range, "week").length);
    expect(trend.reduce((n, p) => n + p.value, 0)).toBeCloseTo(section(d.sections, "settlements").kpis.find((k) => k.id === "payout")!.value!, 0);

    // The Inbox links each email to its thread.
    const inbox = section(d.sections, "inbox");
    expect(items(chart(inbox, "inbox-senders"))[0].drill!.records[0].href).toMatch(/^\/inbox\?thread=/);
  });

  it("narrows to the period", async () => {
    const week = await loadRecords(DEMO_ORG_KEY, "u1", parseDateRange({ range: "7d" }, NOW));
    expect(week.invoices.length).toBeLessThan(48);
    expect(week.invoices.every((i) => i.createdAt >= "2026-12-14")).toBe(true);
    expect(week.rounds.every((r) => r.roundDate >= "2026-12-14")).toBe(true);
  });
});

describe("reports", () => {
  it("builds every report in the catalogue with rows, and applies its filters", async () => {
    const range = parseDateRange({ range: "90d" }, NOW);
    const records = await loadRecords(DEMO_ORG_KEY, "u1", range, { exceptionRows: true });
    for (const def of REPORTS) {
      const r = buildReport(def, records, { range, filters: {} });
      expect(r.rows, def.id).toBeGreaterThan(0);
      expect(r.summary).toContain("Period: Last 90 days");
      for (const t of r.tables) for (const row of t.rows) expect(row).toHaveLength(t.columns.length);
    }
    const reg = reportById("invoice-register")!;
    const all = buildReport(reg, records, { range, filters: {} }).tables[0].rows.length;
    const one = buildReport(reg, records, { range, filters: { supplier: "Gulf Lighting Trading LLC", courier: "ignored: not a filter of this report" } });
    expect(one.tables[0].rows.length).toBeLessThan(all);
    expect(one.tables[0].rows.every((r) => r[1] === "Gulf Lighting Trading LLC")).toBe(true);
    expect(one.summary).not.toContain("ignored");
    // Price comparison: rank 1 is the cheapest quote on its line.
    const quotes = buildReport(reportById("price-comparison")!, records, { range, filters: {} }).tables[0].rows;
    const firstLine = quotes.filter((r) => r[0] === quotes[0][0] && r[1] === quotes[0][1]);
    const cheapest = Math.min(...firstLine.map((r) => Number(r[7])));
    expect(firstLine.find((r) => r[9] === 1)![7]).toBe(cheapest);
    // Exceptions: one row per exception the runs stored.
    const ex = buildReport(reportById("recon-exceptions")!, records, { range, filters: {} });
    expect(ex.tables[0].rows).toHaveLength(records.runs.reduce((n, r) => n + (r.exceptionRows?.length ?? 0), 0));
  });

  it("lays reports out as Excel, CSV and PDF", async () => {
    const q = (format: string) => parseReportQuery("settlement-summary", { format, range: "90d" });
    const xlsx = await reportSpec(DEMO_ORG_KEY, "u1", q("xlsx"));
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await renderReport(xlsx.spec)).buffer as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Summary", "Settlements", "By marketplace"]);
    const csv = new TextDecoder().decode(await renderReport((await reportSpec(DEMO_ORG_KEY, "u1", q("csv"))).spec));
    expect(csv).toContain("Marketplace,Settlement,From,To");
    const pdfBytes = await renderReport((await reportSpec(DEMO_ORG_KEY, "u1", q("pdf"))).spec);
    expect((await PDFDocument.load(pdfBytes)).getPageCount()).toBeGreaterThan(0);
    if (process.env.SAWWI_KEEP_REPORT_PDF) writeFileSync(process.env.SAWWI_KEEP_REPORT_PDF, pdfBytes);
    expect(() => parseReportQuery("nope", {})).not.toThrow();
    await expect(reportSpec(DEMO_ORG_KEY, "u1", parseReportQuery("nope", {}))).rejects.toThrow(/no report/);
  });

  it("lets the assistant list the reports and make one, viewers included", async () => {
    const ctx = { orgKey: DEMO_ORG_KEY, userId: "u1", canEdit: false, aiAvailable: false };
    const list = (await runTool(ctx, "list_reports", {})).result as { reports: { id: string }[] };
    expect(list.reports.map((r) => r.id)).toEqual(REPORTS.map((r) => r.id));
    const made = (await runTool(ctx, "make_report", { report: "cod-exceptions", format: "xlsx", from: "2026-10-01", to: "2026-12-20", courier: "Aramex" })).result as { download: string; period: string; tables: { rows: number }[] };
    expect(made.download).toMatch(/^\/api\/agent\/files\/[0-9a-f-]{36}\.xlsx\?name=/);
    expect(made.period).toMatch(/1 Oct 2026/);
    expect(made.tables[0].rows).toBeGreaterThan(0);
  });
});
