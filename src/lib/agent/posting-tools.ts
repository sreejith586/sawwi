import type Anthropic from "@anthropic-ai/sdk";
import * as cod from "@/lib/automation/cod/service";
import type { RemittanceView } from "@/lib/automation/cod/service";
import * as settlements from "@/lib/automation/settlements/service";
import type { JournalView } from "@/lib/automation/settlements/service";
import { AssistError } from "@/lib/automation/purchase-invoices/assist";
import { proposePosting, type PostingActionKind } from "./actions";
import type { ToolContext, ToolOutcome } from "./tools";

// The chat agent's tools for the two journal automations (D-118): COD remittances from couriers
// (D-74) and marketplace settlements (D-70). Read and link at once; approve and push only as a card
// the user confirms, like invoices.

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object" as const, properties, required, additionalProperties: false });
const KIND = { type: "string", enum: ["cod", "settlement"], description: "cod = courier COD remittances; settlement = marketplace settlement journals." };
const ref = { type: "string", description: "The batch or settlement id as shown (e.g. a courier batch no. or settlement id), its file name, or its id." };
const STATUS = ["all", "to_review", "approved", "in_erp"];

export const POSTING_TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: "postings_list",
    description: "COD remittances or marketplace settlements in this workspace: batch, courier or marketplace, date, amounts, status and the first thing blocking each, with page links. Filter by status or a search.",
    input_schema: obj({ kind: KIND, status: { type: "string", enum: STATUS }, search: { type: "string" } }, ["kind"]),
  },
  {
    name: "postings_get",
    description: "One COD remittance (parcels, matched invoices, payments, fee journal, checks) or one settlement (categories, journal lines, checks) in full, with every blocker and warning.",
    input_schema: obj({ kind: KIND, item: ref }, ["kind", "item"]),
  },
  {
    name: "postings_download_link",
    description: "A CSV link for chosen COD remittances or settlements, or every approved one.",
    input_schema: obj({ kind: KIND, items: { type: "array", items: ref, maxItems: 100 } }, ["kind"]),
  },
  {
    name: "postings_propose",
    description: "Ask the user to confirm approving or pushing COD remittances or settlements to Business Central; you can't do these yourself. The user sees a card and a Confirm button; say what it will do and wait.",
    input_schema: obj({ kind: KIND, action: { type: "string", enum: ["approve", "push"] }, items: { type: "array", items: ref, minItems: 1, maxItems: 50 } }, ["kind", "action", "items"]),
  },
];

export const POSTING_EDITS = new Set(["postings_propose"]);
export const isPostingTool = (name: string) => name.startsWith("postings_");

const norm = (s: string) => s.trim().toLowerCase();
const money = (n: number | null, ccy: string) => (n === null ? "—" : `${ccy} ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim());
const statusOf = (s: string) => (s === "pushed" ? "in ERP" : s.replace("_", " "));
const inStatus = (status: string, want: string) => !want || want === "all" || (want === "to_review" ? status === "needs_review" || status === "ready" : want === "approved" ? status === "approved" : status === "pushed");

type Item = { id: string; label: string; page: string; status: string; total: string; blockers: string[]; warnings: string[]; hash: string; raw: RemittanceView | JournalView };

export async function postingItems(orgKey: string, kind: "cod" | "settlement"): Promise<Item[]> {
  if (kind === "cod") {
    const { views } = await cod.listViews(orgKey);
    return views.map((v) => ({ id: v.id, label: `${v.courier} ${v.batchId}`, page: `/automation/cod/${v.id}`, status: v.status, total: money(v.review.totals.net, v.draft.currency), blockers: v.status === "pushed" ? [] : v.review.blockers, warnings: v.review.warnings, hash: v.hash, raw: v }));
  }
  const { views } = await settlements.listViews(orgKey);
  return views.map((v) => ({ id: v.id, label: `${v.marketplace} ${v.settlementId}`, page: `/automation/settlements/${v.id}`, status: v.status, total: money(v.journal.payout, v.draft.currency), blockers: v.status === "pushed" ? [] : v.journal.blockers, warnings: v.journal.warnings, hash: v.hash, raw: v }));
}

export function findPosting(items: Item[], r: string, kind: string): Item {
  const n = norm(r);
  const hit = items.filter((i) => [i.id, i.label, "batchId" in i.raw ? i.raw.batchId : i.raw.settlementId, i.raw.fileName].some((x) => norm(x) === n));
  const loose = hit.length ? hit : items.filter((i) => norm(i.label).includes(n) || norm(i.raw.fileName).includes(n));
  if (loose.length === 1) return loose[0];
  if (loose.length > 1) throw new AssistError(`"${r}" could be ${loose.slice(0, 5).map((i) => i.label).join(" or ")}. Say which.`);
  throw new AssistError(`No ${kind === "cod" ? "COD remittance" : "settlement"} matches "${r}".`);
}

export async function runPostingTool(ctx: ToolContext, name: string, input: Record<string, unknown>): Promise<ToolOutcome> {
  const s = (k: string) => (typeof input[k] === "string" ? (input[k] as string).trim() : "");
  const kind = s("kind") === "settlement" ? "settlement" : "cod";
  const noun = kind === "cod" ? "COD remittance" : "settlement";
  const items = await postingItems(ctx.orgKey, kind);
  const refs = Array.isArray(input.items) ? (input.items as unknown[]).filter((x): x is string => typeof x === "string") : [];
  switch (name) {
    case "postings_list": {
      const q = norm(s("search"));
      const rows = items
        .filter((i) => inStatus(i.status, s("status")))
        .filter((i) => !q || norm(i.label).includes(q) || norm(i.raw.fileName).includes(q))
        .map((i) => ({ id: i.id, name: i.label, file: i.raw.fileName, status: statusOf(i.status), [kind === "cod" ? "net" : "payout"]: i.total, blocked_by: i.blockers[0] ?? null, blockers: i.blockers.length, warnings: i.warnings.length, page: i.page }));
      return { summary: `Listed ${rows.length} ${noun}${rows.length === 1 ? "" : "s"}`, result: { count: rows.length, items: rows.slice(0, 100), truncated: rows.length > 100 } };
    }
    case "postings_get": {
      const i = findPosting(items, s("item"), kind);
      const base = { id: i.id, name: i.label, file: i.raw.fileName, status: statusOf(i.status), page: i.page, blockers: i.blockers, warnings: i.warnings.slice(0, 30), erp: i.raw.erp ?? null };
      if (kind === "cod") {
        const v = i.raw as RemittanceView;
        return {
          summary: `Opened ${i.label}`,
          result: {
            ...base,
            posting_date: v.draft.postingDate,
            currency: v.draft.currency,
            totals: v.review.totals,
            checks: v.review.checks.map((c) => `${c.ok ? "OK" : "FAILS"}: ${c.detail}`),
            parcels: v.draft.parcels.slice(0, 150).map((p) => ({ awb: p.awb, order: p.orderRef, collected: p.collected, fee: p.fee, net: p.net, invoice: p.invoiceNumber || null, invoice_state: p.invoiceState, action: p.action, duplicate_of: p.duplicateOf, flags: v.review.flags[p.awb || p.orderRef] })),
          },
        };
      }
      const v = i.raw as JournalView;
      return {
        summary: `Opened ${i.label}`,
        result: {
          ...base,
          period: `${v.draft.periodStart} to ${v.draft.periodEnd}`,
          posting_date: v.draft.postingDate,
          currency: v.draft.currency,
          stated_payout: v.draft.statedPayout,
          payout: v.journal.payout,
          checks: v.journal.checks.map((c) => `${c.ok ? "OK" : "FAILS"}: ${c.detail}`),
          categories: v.draft.categories.slice(0, 100),
          journal: v.journal.lines.slice(0, 60),
        },
      };
    }
    case "postings_download_link": {
      const base = `/api/automation/${kind === "cod" ? "cod" : "settlements"}/export`;
      if (!refs.length) return { summary: "Made a download link", result: { url: `${base}?approved=1` } };
      return { summary: "Made a download link", result: { url: `${base}?ids=${refs.map((r) => findPosting(items, r, kind).id).join(",")}` } };
    }
    case "postings_propose": {
      const action = (s("action") === "push" ? "push" : "approve") as "approve" | "push";
      const chosen = [...new Map(refs.map((r) => findPosting(items, r, kind)).map((i) => [i.id, i])).values()];
      const proposal = await proposePosting(ctx.orgKey, ctx.userId, `${kind}_${action}` as PostingActionKind, chosen);
      return { proposal, summary: `Asked you to confirm: ${proposal.title}`, result: { status: "waiting for the user to click Confirm on the card", action: proposal.title, items: proposal.invoices.map((x) => x.label) } };
    }
    default:
      return { summary: `Unknown tool ${name}`, result: { error: `There's no tool called ${name}.` } };
  }
}
