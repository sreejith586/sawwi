import type Anthropic from "@anthropic-ai/sdk";
import { codeLine, findInvoice, linkGrn, linkPo, matchAgain, setPostTo } from "@/lib/automation/purchase-invoices/assist";
import * as invoices from "@/lib/automation/purchase-invoices/service";
import type { CaptureView } from "@/lib/automation/purchase-invoices/service";
import { aiReadingsSince } from "@/lib/automation/purchase-invoices/store";
import { dailyCapFor } from "@/lib/saas/limits";
import { propose, type AgentAction, type InvoiceActionKind } from "./actions";
import { INBOX_EDITS, INBOX_TOOLS, isInboxTool, runInboxTool } from "./inbox-tools";
import { makeReport } from "./reports";
import { REPORTS } from "@/lib/reports/catalog";
import { parseReportQuery, storeReportFile } from "@/lib/reports/run";
import { isOrderingTool, ORDERING_EDITS, ORDERING_TOOLS, runOrderingTool } from "./ordering-tools";
import { isPostingTool, POSTING_EDITS, POSTING_TOOLS, runPostingTool } from "./posting-tools";

// The chat agent's tools (D-96). Three kinds:
// - read: look things up, give links. Run at once.
// - edit: change one invoice's draft (link a GRN or PO, code a line, PO or standalone). Run at once:
//   nothing leaves Sawwi, and the edit withdraws any approval, as an edit on the page does.
// - act: approve, confirm a match, push, AI reading, retry, delete. Never run by the agent: each
//   becomes a proposal the user confirms with a click (actions.ts).
// Every tool works only in the signed-in workspace, and viewers get the read tools only.

export type ToolContext = {
  orgKey: string;
  userId: string;
  canEdit: boolean;
  aiAvailable: boolean;
  /** Who's chatting, for drafts written in their name (supplier ordering, D-118). */
  userName?: string;
  workspaceName?: string;
};
export type ToolOutcome = { result: unknown; proposal?: AgentAction; changed?: boolean; summary: string };

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object" as const, properties, required, additionalProperties: false });
const invoiceRef = { type: "string", description: "The invoice number as printed (e.g. 4292, INV/2026/05737), its file name, or its id." };
const invoiceRefs = { type: "array", items: invoiceRef, minItems: 1, maxItems: 50 };
const STATUS = ["all", "to_review", "failed", "approved", "in_erp"];

const INVOICE_TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: "workspace_overview",
    description: "Counts of purchase invoices by status, the ERP they push to, failed reads, and AI reading use today. Start here when asked what needs attention.",
    input_schema: obj({}),
  },
  {
    name: "list_invoices",
    description:
      "Purchase invoices in this workspace with supplier, number, date, total, status, how they post (PO or standalone), matched PO and GRN, and the first thing blocking each. Filter by status and/or a search on supplier, invoice number or file name.",
    input_schema: obj({
      status: { type: "string", enum: STATUS, description: "to_review = read but not approved; failed = couldn't read or couldn't push; in_erp = sent." },
      search: { type: "string", description: "Part of a supplier name, invoice number or file name." },
    }),
  },
  {
    name: "get_invoice",
    description: "One invoice in full: header, totals, checks, every blocker and warning, and its lines with item code, ERP item, quantity, price, PO line and GRN.",
    input_schema: obj({ invoice: invoiceRef }, ["invoice"]),
  },
  {
    name: "download_link",
    description: "A link to download invoices as Excel (Invoices and Lines sheets) or CSV: chosen invoices, or a whole status tab.",
    input_schema: obj({ invoices: invoiceRefs, status: { type: "string", enum: STATUS }, format: { type: "string", enum: ["xlsx", "csv"] } }, ["format"]),
  },
  {
    name: "link_grn",
    description: "Edit: match an invoice against a goods receipt (GRN) number from Business Central, and its purchase order. Withdraws any approval.",
    input_schema: obj({ invoice: invoiceRef, grn: { type: "string" } }, ["invoice", "grn"]),
  },
  {
    name: "link_po",
    description: "Edit: match an invoice against a purchase order number from Business Central. Withdraws any approval.",
    input_schema: obj({ invoice: invoiceRef, po: { type: "string" } }, ["invoice", "po"]),
  },
  {
    name: "match_again",
    description: "Edit: search the vendor's recent GRNs and open purchase orders again for an invoice, replacing its current suggestion. Withdraws any approval.",
    input_schema: obj({ invoice: invoiceRef }, ["invoice"]),
  },
  {
    name: "code_line",
    description: "Edit: set one invoice line's Business Central item or G/L account (by its number). Withdraws any approval.",
    input_schema: obj({ invoice: invoiceRef, line: { type: "integer", minimum: 1 }, type: { type: "string", enum: ["item", "account"] }, number: { type: "string" } }, ["invoice", "line", "type", "number"]),
  },
  {
    name: "set_post_to",
    description: "Edit: post an invoice against its purchase order (order) or as a standalone purchase invoice (invoice). Withdraws any approval.",
    input_schema: obj({ invoice: invoiceRef, post_to: { type: "string", enum: ["order", "invoice"] } }, ["invoice", "post_to"]),
  },
  {
    name: "propose_action",
    description:
      "Ask the user to confirm an action on invoices; you can't run these yourself. approve: sign off invoices with nothing blocking. confirm_match: sign off the suggested PO and GRN lines. push: send approved invoices to Business Central. read_with_ai: have Claude read the PDFs again (costs a few cents each, earlier readings reused free). retry_failed: read failed PDFs again. delete: remove drafts. The user sees a card with every invoice and a Confirm button; say what it will do and wait for them.",
    input_schema: obj({ action: { type: "string", enum: ["approve", "confirm_match", "push", "read_with_ai", "retry_failed", "delete"] }, invoices: invoiceRefs }, ["action", "invoices"]),
  },
];

const cellSchema = { type: ["string", "number", "boolean", "null"] };
/** Files on request (D-122): a report or answer as Excel, CSV or PDF, from what the read tools returned. */
const FILE_TOOL: Anthropic.Beta.BetaTool = {
  name: "make_file",
  description:
    "Make a downloadable file when the user asks for a report, list or answer as Excel (xlsx), CSV or PDF. Fill it only with figures and names your other tools returned in this conversation: never invent, round or add up a figure yourself unless the user asked for a total, and say so in the summary if you did. Give a title, an optional summary (plain text) and tables (a name, column headings, rows of cells; numbers as numbers). Several tables become sheets in Excel; CSV takes tables only. PDFs show Latin text only: use Excel or CSV when names or text are in Arabic. Returns a download link: put it in your answer as a markdown link, e.g. [Download the report](/api/agent/files/…). The link works for this user for 7 days.",
  input_schema: {
    type: "object",
    properties: {
      format: { type: "string", enum: ["xlsx", "csv", "pdf"] },
      title: { type: "string" },
      summary: { type: "string" },
      tables: {
        type: "array",
        maxItems: 10,
        items: { type: "object", properties: { name: { type: "string" }, columns: { type: "array", items: { type: "string" }, maxItems: 40 }, rows: { type: "array", items: { type: "array", items: cellSchema } } }, required: ["name", "columns", "rows"], additionalProperties: false },
      },
    },
    required: ["format", "title"],
    additionalProperties: false,
  },
};

/** The Reports section's catalogue (D-125): standard reports the agent can list and make for the user. */
const REPORT_TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: "list_reports",
    description: "The standard reports in the Reports section: id, title, what each covers, what's in the file and the filters it takes. Use before make_report, or when the user asks which reports there are.",
    input_schema: obj({}),
  },
  {
    name: "make_report",
    description:
      "Make one of the standard reports (ids from list_reports) for a period, as Excel (xlsx), CSV or PDF, from Sawwi's own records: prefer it to make_file whenever a standard report fits. Period: range 7d, 30d, 90d, 12m or all, or from/to as YYYY-MM-DD. Filters only where the report takes them (exact names, e.g. a supplier or courier). Returns a download link for this user, kept 7 days: put it in your answer as a markdown link. PDFs show Latin text only.",
    input_schema: obj(
      {
        report: { type: "string", description: "The report's id, e.g. invoice-register." },
        format: { type: "string", enum: ["xlsx", "csv", "pdf"] },
        range: { type: "string", enum: ["7d", "30d", "90d", "12m", "all"] },
        from: { type: "string", description: "First day, YYYY-MM-DD (with to, instead of range)." },
        to: { type: "string", description: "Last day, YYYY-MM-DD." },
        template: { type: "string" },
        status: { type: "string" },
        supplier: { type: "string" },
        courier: { type: "string" },
        issue: { type: "string" },
        marketplace: { type: "string" },
      },
      ["report", "format"],
    ),
  },
];

/** Every tool the agent has: purchase invoices, supplier ordering, COD remittances and settlements (D-118), then the Inbox (D-121). Byte-stable, so the list is read from cache. */
export const TOOLS: Anthropic.Beta.BetaTool[] = [...INVOICE_TOOLS, ...ORDERING_TOOLS, ...POSTING_TOOLS, ...INBOX_TOOLS, FILE_TOOL, ...REPORT_TOOLS];

const EDITS = new Set(["link_grn", "link_po", "match_again", "code_line", "set_post_to", "propose_action", ...ORDERING_EDITS, ...POSTING_EDITS, ...INBOX_EDITS]);
const TAB: Record<string, invoices.ExportScope> = { all: "all", to_review: "open", failed: "failed", approved: "approved", in_erp: "pushed" };

const statusOf = (v: CaptureView) =>
  v.status === "failed" ? "failed (not read)" : v.status === "approved" && v.failure?.stage === "push" ? "approved, last push failed" : v.status === "pushed" ? "in ERP" : v.status.replace("_", " ");

const row = (v: CaptureView) => {
  const d = v.draft;
  const pos = [...new Set(d.lines.flatMap((l) => (l.po ? [l.po.orderNumber] : [])))];
  const grns = [...new Set(d.lines.flatMap((l) => (l.grn ? [l.grn.number] : [])))];
  return {
    id: v.id,
    number: d.invoiceNumber || v.fileName,
    supplier: d.vendorName || d.supplierName,
    vendor_no: d.vendorNo || null,
    date: d.invoiceDate,
    total: d.total,
    currency: d.currency,
    lines: d.lines.length,
    status: statusOf(v),
    post_to: d.postTo === "order" ? "purchase order" : "standalone invoice",
    po: pos,
    grn: grns,
    match_confirmed: d.postTo === "order" ? Boolean(d.poConfirmed) : null,
    blocked_by: v.status === "pushed" ? null : (v.review.blockers[0] ?? null),
    blockers: v.status === "pushed" ? 0 : v.review.blockers.length,
    warnings: v.review.warnings.length,
    read_by: v.status === "failed" ? null : v.source.ai?.used === "ai" ? "AI" : v.source.method,
    page: `/automation/purchase-invoices/${v.id}`,
  };
};

const detail = (v: CaptureView) => ({
  ...row(v),
  file: v.fileName,
  supplier_trn: v.draft.supplierTrn,
  due_date: v.draft.dueDate,
  net: v.draft.subtotal,
  vat: v.draft.vat,
  checks: v.review.checks.map((c) => `${c.ok ? "OK" : "FAILS"}: ${c.detail}`),
  all_blockers: v.review.blockers,
  all_warnings: v.review.warnings.slice(0, 30),
  failure: v.failure?.message ?? null,
  erp_document: v.erp?.number ?? null,
  lines: v.draft.lines.slice(0, 150).map((l, i) => ({
    line: i + 1,
    code: l.sku,
    description: l.description.slice(0, 80),
    erp: l.erpNo ? `${l.erpType === "account" ? "G/L " : ""}${l.erpNo}` : null,
    qty: l.qty,
    price: l.unitPrice,
    net: l.net,
    po: l.po ? `${l.po.orderNumber} (${l.po.open} open at ${l.po.poPrice})` : null,
    grn: l.grn ? `${l.grn.number} (${l.grn.quantity} received)` : null,
  })),
});

export async function runTool(ctx: ToolContext, name: string, input: Record<string, unknown>): Promise<ToolOutcome> {
  if (EDITS.has(name) && !ctx.canEdit) return { result: { error: "This user can view but not change anything (viewer role)." }, summary: "Not allowed for viewers" };
  if (isOrderingTool(name)) return runOrderingTool(ctx, name, input);
  if (isPostingTool(name)) return runPostingTool(ctx, name, input);
  if (isInboxTool(name)) return runInboxTool(ctx, name, input);
  if (name === "make_file") {
    const f = await makeReport(ctx.orgKey, ctx.userId, input);
    return { summary: `Made ${f.fileName}`, result: { download: f.href, file: f.fileName, format: f.format, size_kb: Math.max(1, Math.round(f.bytes / 1024)), kept_for_days: 7 } };
  }
  if (name === "list_reports") {
    return { summary: "Listed the reports", result: { reports: REPORTS.map((r) => ({ id: r.id, title: r.title, area: r.group, covers: r.description, contents: r.contents, filters: r.filters.map((f) => f.key) })) } };
  }
  if (name === "make_report") {
    const str = (k: string) => (typeof input[k] === "string" ? (input[k] as string) : undefined);
    const custom = str("from") || str("to");
    const q = parseReportQuery(String(input.report ?? ""), {
      format: str("format"),
      range: custom ? "custom" : str("range"),
      from: str("from"),
      to: str("to"),
      template: str("template"),
      status: str("status"),
      supplier: str("supplier"),
      courier: str("courier"),
      issue: str("issue"),
      marketplace: str("marketplace"),
    });
    const f = await storeReportFile(ctx.orgKey, ctx.userId, q);
    return { summary: `Made ${f.fileName}`, result: { download: f.href, file: f.fileName, report: f.report, period: f.period, tables: f.tables, kept_for_days: 7 } };
  }
  const s = (k: string) => (typeof input[k] === "string" ? (input[k] as string) : "");
  const refs = Array.isArray(input.invoices) ? (input.invoices as unknown[]).filter((x): x is string => typeof x === "string") : [];
  switch (name) {
    case "workspace_overview": {
      const views = await invoices.listViews(ctx.orgKey);
      const by = (f: (v: CaptureView) => boolean) => views.filter(f).length;
      const target = await invoices.currentTarget(ctx.orgKey);
      return {
        summary: "Looked at the workspace",
        result: {
          invoices: views.length,
          to_review: by((v) => v.status === "needs_review" || v.status === "ready"),
          blocked: by((v) => v.status === "needs_review"),
          ready_to_approve: by((v) => v.status === "ready"),
          approved: by((v) => v.status === "approved"),
          in_erp: by((v) => v.status === "pushed"),
          failed_reads: by((v) => v.status === "failed"),
          failed_pushes: by((v) => v.status === "approved" && v.failure?.stage === "push"),
          suggested_matches_to_confirm: by((v) => v.draft.postTo === "order" && !v.draft.poConfirmed && v.status !== "pushed"),
          push_target: target?.label ?? "none (Excel/CSV only)",
          ai_reading: ctx.aiAvailable ? { used_last_24h: await aiReadingsSince(ctx.orgKey, new Date(Date.now() - 86_400_000).toISOString()), daily_cap: await dailyCapFor(ctx.orgKey, "aiReadsPerDay", invoices.aiDailyLimit()) } : "off",
        },
      };
    }
    case "list_invoices": {
      const scope = TAB[s("status") || "all"] ?? "all";
      const q = s("search").toLowerCase();
      const rows = (await invoices.listViews(ctx.orgKey))
        .filter((v) => invoices.inScope(v, scope))
        .filter((v) => !q || [v.draft.invoiceNumber, v.draft.supplierName, v.draft.vendorName, v.fileName].some((x) => x?.toLowerCase().includes(q)))
        .map(row);
      return { summary: `Listed ${rows.length} invoice${rows.length === 1 ? "" : "s"}`, result: { count: rows.length, invoices: rows.slice(0, 100), truncated: rows.length > 100 } };
    }
    case "get_invoice": {
      const c = await findInvoice(ctx.orgKey, s("invoice"));
      const v = (await invoices.getView(ctx.orgKey, c.id))!;
      return { summary: `Opened ${v.draft.invoiceNumber || v.fileName}`, result: detail(v) };
    }
    case "download_link": {
      const format = s("format") === "csv" ? "" : "&format=xlsx";
      if (refs.length) {
        const ids = await Promise.all(refs.map(async (r) => (await findInvoice(ctx.orgKey, r)).id));
        return { summary: "Made a download link", result: { url: `/api/automation/purchase-invoices/export?ids=${ids.join(",")}${format}` } };
      }
      return { summary: "Made a download link", result: { url: `/api/automation/purchase-invoices/export?scope=${TAB[s("status") || "all"] ?? "all"}${format}` } };
    }
    case "link_grn": {
      const v = await linkGrn(ctx.orgKey, s("invoice"), s("grn"));
      return { changed: true, summary: `Linked GRN ${s("grn")} to ${v.draft.invoiceNumber}`, result: row(v) };
    }
    case "link_po": {
      const v = await linkPo(ctx.orgKey, s("invoice"), s("po"));
      return { changed: true, summary: `Linked ${s("po")} to ${v.draft.invoiceNumber}`, result: row(v) };
    }
    case "match_again": {
      const v = await matchAgain(ctx.orgKey, s("invoice"));
      return { changed: true, summary: `Matched ${v.draft.invoiceNumber} again`, result: row(v) };
    }
    case "code_line": {
      const type = s("type") === "account" ? "account" : "item";
      const v = await codeLine(ctx.orgKey, s("invoice"), Number(input.line), type, s("number"));
      return { changed: true, summary: `Set line ${input.line} of ${v.draft.invoiceNumber} to ${s("number")}`, result: row(v) };
    }
    case "set_post_to": {
      const v = await setPostTo(ctx.orgKey, s("invoice"), s("post_to") === "order" ? "order" : "invoice");
      return { changed: true, summary: `${v.draft.invoiceNumber} posts ${s("post_to") === "order" ? "against its PO" : "as a standalone invoice"}`, result: row(v) };
    }
    case "propose_action": {
      const kind = s("action") as InvoiceActionKind;
      if (kind === "read_with_ai" && !ctx.aiAvailable) return { summary: "AI reading is off", result: { error: "AI reading isn't on for this workspace." } };
      const proposal = await propose(ctx.orgKey, ctx.userId, kind, refs);
      return {
        proposal,
        summary: `Asked you to confirm: ${proposal.title}`,
        result: { status: "waiting for the user to click Confirm on the card", action: proposal.title, invoices: proposal.invoices.map((i) => i.label) },
      };
    }
    default:
      return { summary: `Unknown tool ${name}`, result: { error: `There's no tool called ${name}.` } };
  }
}
