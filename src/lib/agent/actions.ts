import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import { AssistError, confirmMatch, findInvoice } from "@/lib/automation/purchase-invoices/assist";
import { reviewDraft } from "@/lib/automation/purchase-invoices/draft";
import * as invoices from "@/lib/automation/purchase-invoices/service";
import * as cod from "@/lib/automation/cod/service";
import * as settlements from "@/lib/automation/settlements/service";
import * as mail from "@/lib/automation/supplier-ordering/mail";
import * as ordering from "@/lib/automation/supplier-ordering/orders";
import * as pricing from "@/lib/automation/supplier-ordering/pricing";
import { OrderingError } from "@/lib/automation/supplier-ordering/service";
import * as orderingStore from "@/lib/automation/supplier-ordering/store";
import type { Round } from "@/lib/automation/supplier-ordering/store";

// Actions the chat agent proposes and the user confirms with a click (D-96). The agent never runs
// these itself: approving, confirming a PO/GRN match, pushing to the ERP, spending on AI reading
// and deleting each need a person to sign off. A proposal is stored with the exact invoices (and,
// for a push, the content hash each was shown with), and only its proposer can confirm it, once,
// within 30 minutes. The table is also the audit trail of what the agent asked for and what ran.

export type InvoiceActionKind = "approve" | "confirm_match" | "push" | "read_with_ai" | "retry_failed" | "delete";
/** Supplier ordering (D-118): anything that reaches a supplier or signs off orders. */
export type OrderingActionKind = "send_drafts" | "email_price_requests" | "email_orders" | "confirm_orders" | "create_in_business_central";
/** COD remittances and marketplace settlements (D-118): approve, or push to Business Central. */
export type PostingActionKind = "cod_approve" | "cod_push" | "settlement_approve" | "settlement_push";
/** The Inbox (D-121): send drafts written in the user's own Inbox, outside any supplier-ordering round. */
export type InboxActionKind = "inbox_send";
export type ActionKind = InvoiceActionKind | OrderingActionKind | PostingActionKind | InboxActionKind;
/** One thing the card lists: an invoice, or for supplier ordering a draft, price request or order. `href` is its page. */
export type ActionInvoice = { id: string; label: string; total: string; hash: string; note?: string; href?: string };
export type AgentAction = {
  id: string;
  kind: ActionKind;
  title: string;
  /** What happens, in one sentence the card shows above the list. */
  effect: string;
  /** The items, whatever they are (the name is kept for actions stored before D-118). */
  invoices: ActionInvoice[];
  /** Supplier-ordering actions: the round they act on. */
  roundId?: string;
  status: "pending" | "done" | "cancelled";
  results?: { label: string; ok: boolean; message: string }[];
  createdAt: string;
};

export const ACTION_TTL_MS = 30 * 60_000;

const TITLES: Record<InvoiceActionKind, [string, string]> = {
  approve: ["Approve", "Each is approved as it stands, including the purchase order and GRN lines shown on its page where they're still to be confirmed. Any later edit withdraws the approval."],
  confirm_match: ["Confirm the PO and GRN match", "You confirm the purchase order and GRN lines shown on each invoice's page."],
  push: ["Push to Business Central", "Each is sent to Business Central: against its purchase order where matched, otherwise as an unposted draft invoice. Nothing is posted."],
  read_with_ai: ["Read with AI", "Each PDF not read by AI before is read by Claude (a few cents each); earlier readings are reused at no cost."],
  retry_failed: ["Retry reading", "Each failed PDF is read again (with AI where it's on: a few cents each)."],
  delete: ["Delete", "Each draft and its PDF are deleted. This can't be undone."],
};

const money = (n: number | null, ccy: string) => (n === null ? "—" : `${ccy} ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim());

/** Stores a proposal for the user to confirm; checks every invoice exists and can take the action. */
export async function propose(orgKey: string, userId: string, kind: InvoiceActionKind, refs: string[]): Promise<AgentAction> {
  if (!refs.length) throw new AssistError("Name at least one invoice.");
  if (refs.length > 50) throw new AssistError("At most 50 invoices in one action.");
  const views = await invoices.listViews(orgKey);
  const erp = Boolean(await invoices.currentTarget(orgKey));
  const list: ActionInvoice[] = [];
  for (const ref of [...new Set(refs)]) {
    const c = await findInvoice(orgKey, ref);
    const v = views.find((x) => x.id === c.id)!;
    const label = `${c.draft.invoiceNumber || c.fileName} · ${c.draft.vendorName || c.draft.supplierName || "unknown supplier"}`;
    const why = refusal(kind, v, erp);
    if (why) throw new AssistError(`${label}: ${why}`);
    const note = kind === "approve" && needsMatchConfirmed(v) ? `Also confirms the match to ${orders(v)}` : undefined;
    list.push({ id: c.id, label, total: money(c.draft.total, c.draft.currency), hash: v.hash, note });
  }
  const [title, effect] = TITLES[kind];
  const action: AgentAction = { id: randomUUID(), kind, title: `${title} ${list.length} invoice${list.length === 1 ? "" : "s"}`, effect, invoices: list, status: "pending", createdAt: new Date().toISOString() };
  await getDb().run(
    "INSERT INTO agent_actions (id, org_key, user_id, kind, args_json, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)",
    action.id, orgKey, userId, kind, JSON.stringify({ title: action.title, effect, invoices: list }), action.createdAt,
  );
  return action;
}

const needsMatchConfirmed = (v: invoices.CaptureView) => v.draft.postTo === "order" && !v.draft.poConfirmed && v.draft.lines.some((l) => l.po);
const orders = (v: invoices.CaptureView) => [...new Set(v.draft.lines.flatMap((l) => (l.po ? [l.po.orderNumber] : [])))].join(", ");

/** What would still block approval once a suggested match is confirmed, as the approve card does. */
function blockersAfterConfirming(v: invoices.CaptureView, erp: boolean): string[] {
  if (!needsMatchConfirmed(v)) return v.review.blockers;
  const confirmed = reviewDraft({ ...v.draft, poConfirmed: true }, { erp }).blockers;
  // Keep what the server adds on top of the draft's own checks (e.g. a twin already pushed).
  const own = new Set(reviewDraft(v.draft, { erp }).blockers);
  return [...v.review.blockers.filter((b) => !own.has(b)), ...confirmed];
}

/** Why an invoice can't take this action now, said up front so the card never offers what would fail. */
function refusal(kind: InvoiceActionKind, v: invoices.CaptureView, erp: boolean): string | undefined {
  const sent = v.status === "pushed" || v.status === "pushing";
  switch (kind) {
    case "approve":
      if (v.status === "approved") return "it's already approved.";
      if (sent) return "it was already sent to the ERP.";
      if (v.status === "failed") return "it hasn't been read yet.";
      {
        const left = blockersAfterConfirming(v, erp);
        return left[0] ? `not yet: ${left[0]}` : undefined;
      }
    case "confirm_match":
      if (sent) return "it was already sent to the ERP.";
      return v.draft.postTo === "order" && v.draft.lines.some((l) => l.po) ? undefined : "it isn't matched to a purchase order.";
    case "push":
      if (v.status !== "approved") return "only approved invoices can be pushed; approve it first.";
      return v.review.blockers[0];
    case "read_with_ai":
      if (sent) return "it was already sent to the ERP.";
      return v.status === "failed" ? "it failed to read; retry it instead." : undefined;
    case "retry_failed":
      return v.status === "failed" ? undefined : "it was read already.";
    case "delete":
      return sent ? "it was sent to the ERP and stays as the record." : undefined;
  }
}

type Row = { id: string; org_key: string; user_id: string; kind: ActionKind; args_json: string; status: string; result_json: string | null; created_at: string };

const toAction = (r: Row): AgentAction => {
  const a = JSON.parse(r.args_json) as Pick<AgentAction, "title" | "effect" | "invoices" | "roundId">;
  return { id: r.id, kind: r.kind, ...a, status: r.status as AgentAction["status"], results: r.result_json ? JSON.parse(r.result_json) : undefined, createdAt: r.created_at };
};

export async function getAction(orgKey: string, id: string): Promise<AgentAction | undefined> {
  const r = await getDb().get<Row>("SELECT * FROM agent_actions WHERE org_key = ? AND id = ?", orgKey, id);
  return r && toAction(r);
}

/**
 * Runs or cancels a proposal: only its proposer, once, while it's fresh. Claimed first, so a double
 * click runs it once. Each invoice is checked again by the service (approval, hash, blockers).
 */
export type DecideOptions = { countries?: string[]; sender?: pricing.Sender };

export async function decide(orgKey: string, userId: string, id: string, decision: "confirm" | "cancel", opts: DecideOptions = {}): Promise<AgentAction> {
  const r = await getDb().get<Row>("SELECT * FROM agent_actions WHERE org_key = ? AND id = ?", orgKey, id);
  if (!r) throw new Error("That action no longer exists.");
  if (r.user_id !== userId) throw new Error("Only the person who asked for this action can confirm it.");
  if (r.status !== "pending") return toAction(r);
  const fresh = Date.now() - Date.parse(r.created_at) < ACTION_TTL_MS;
  const next = decision === "cancel" || !fresh ? "cancelled" : "running";
  const claimed = await getDb().run("UPDATE agent_actions SET status = ?, decided_at = ? WHERE id = ? AND status = 'pending'", next, new Date().toISOString(), id);
  if (claimed.changes !== 1) return (await getAction(orgKey, id))!;
  if (next === "cancelled") {
    if (!fresh && decision === "confirm") {
      await getDb().run("UPDATE agent_actions SET result_json = ? WHERE id = ?", JSON.stringify([{ label: "Expired", ok: false, message: "This was proposed more than 30 minutes ago. Ask again." }]), id);
    }
    return (await getAction(orgKey, id))!;
  }
  const action = toAction(r);
  const label = new Map(action.invoices.map((i) => [i.id, i.label]));
  let results: { label: string; ok: boolean; message: string }[];
  try {
    results = await run(orgKey, userId, action, opts);
  } catch (error) {
    results = [{ label: action.title, ok: false, message: error instanceof Error ? error.message : "It didn't run. Try again." }];
  }
  results = results.map((x) => ({ ...x, label: label.get(x.label) ?? x.label }));
  await getDb().run("UPDATE agent_actions SET status = 'done', result_json = ? WHERE id = ?", JSON.stringify(results), id);
  return (await getAction(orgKey, id))!;
}

async function run(orgKey: string, userId: string, a: AgentAction, opts: DecideOptions): Promise<{ label: string; ok: boolean; message: string }[]> {
  if (isOrderingKind(a.kind)) return runOrdering(orgKey, userId, a, opts);
  if (isPostingKind(a.kind)) return runPosting(orgKey, userId, a);
  if (a.kind === "inbox_send") return runInboxSend(orgKey, userId, a);
  const ids = a.invoices.map((i) => i.id);
  const bulk = (rs: invoices.BulkResult[], ok: string) => rs.map((x) => ({ label: x.id, ok: x.ok, message: x.message ?? (x.ok ? ok : "Not done.") }));
  switch (a.kind) {
    case "approve": {
      // A suggested PO/GRN match the card showed is confirmed first, then the invoice is approved.
      const notes = new Map<string, string>();
      for (const i of a.invoices.filter((x) => x.note)) {
        try {
          await confirmMatch(orgKey, i.id);
        } catch (error) {
          notes.set(i.id, error instanceof Error ? error.message : "The match couldn't be confirmed.");
        }
      }
      const done = await invoices.approveMany(orgKey, ids.filter((id) => !notes.has(id)), userId);
      return [...bulk(done, "Approved."), ...[...notes].map(([id, message]) => ({ label: id, ok: false, message }))];
    }
    case "push":
      // Each with the hash it was shown with: anything changed since is refused, not pushed.
      return bulk(await invoices.pushMany(orgKey, a.invoices.map((i) => ({ id: i.id, hash: i.hash })), userId), "Pushed.");
    case "read_with_ai":
      return bulk(await invoices.rereadMany(orgKey, ids, opts), "Read.");
    case "retry_failed":
      return bulk(await invoices.retryMany(orgKey, ids, opts), "Read.");
    case "confirm_match":
      return Promise.all(
        ids.map(async (id) => {
          try {
            const v = await confirmMatch(orgKey, id);
            return { label: id, ok: true, message: v.review.blockers.length ? `Confirmed. Still to fix: ${v.review.blockers[0]}` : "Confirmed; ready to approve." };
          } catch (error) {
            return { label: id, ok: false, message: error instanceof Error ? error.message : "Not confirmed." };
          }
        }),
      );
    case "delete":
      return Promise.all(
        ids.map(async (id) => {
          const ok = await invoices.discard(orgKey, id);
          return { label: id, ok, message: ok ? "Deleted." : "It can't be deleted now." };
        }),
      );
  }
}

// ─── Supplier ordering (D-118) ─────────────────────────────────────────────

const ORDERING_KINDS = new Set<ActionKind>(["send_drafts", "email_price_requests", "email_orders", "confirm_orders", "create_in_business_central"]);
export const isOrderingKind = (k: ActionKind): k is OrderingActionKind => ORDERING_KINDS.has(k);

const ORDERING_TITLES: Record<OrderingActionKind, [(n: number) => string, string]> = {
  send_drafts: [(n) => `Send ${n} email${n === 1 ? "" : "s"} from your Gmail`, "Each draft goes from your own Gmail as written, with its sheet attached, in the supplier's thread where there is one. Anything changed since this card was made is refused."],
  email_price_requests: [(n) => `Email ${n} price request${n === 1 ? "" : "s"}`, "Each supplier gets their price-request sheet by email from Sawwi, with replies coming to you."],
  email_orders: [(n) => `Email ${n} order${n === 1 ? "" : "s"}`, "Each supplier gets their confirmed order sheet by email from Sawwi, with replies coming to you."],
  create_in_business_central: [(n) => `Create ${n} purchase order${n === 1 ? "" : "s"} in Business Central`, "Each confirmed order is created in Business Central as an unreleased purchase order, with Sawwi's reference on a comment line. Each is created once; an order changed since this card was made is refused."],
  confirm_orders: [(n) => `Confirm ${n} order${n === 1 ? "" : "s"}`, "Each order is confirmed as shown, one per supplier and location, ready to send and download for Business Central. A later change to its lines withdraws the confirmation."],
};

const ccyMoney = (n: number, ccy: string) => `${ccy} ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const roundPage = (round: Round, step: "prices" | "pick" | "orders") => `/automation/supplier-ordering?round=${round.id}&step=${step}`;

/** Stores a supplier-ordering proposal; checks every item exists and can take the action now. */
export async function proposeOrdering(orgKey: string, userId: string, kind: OrderingActionKind, round: Round, refs: { drafts?: string[]; rfqIds?: string[] }): Promise<AgentAction> {
  if (!round.rfq) throw new OrderingError("Prices haven't been asked for in this round yet.");
  const rfqs = await orderingStore.listRfqs(orgKey, round.id);
  const name = new Map(rfqs.map((r) => [r.id, r.name]));
  let items: ActionInvoice[] = [];
  switch (kind) {
    case "send_drafts": {
      const ids = [...new Set(refs.drafts ?? [])];
      if (!ids.length) throw new OrderingError("Name the drafts to send (their ids from ordering_mail).");
      if (!(await mail.mailSource(orgKey, userId))) throw new OrderingError(mail.NO_MAILBOX);
      for (const id of ids) {
        const d = await orderingStore.getDraft(orgKey, id);
        if (!d || d.roundId !== round.id) throw new OrderingError(`There's no draft ${id} in this round.`);
        if (d.status !== "draft" && d.status !== "failed") throw new OrderingError(`"${d.subject}" was ${d.status} already.`);
        items.push({ id: d.id, label: `${name.get(d.rfqId ?? "") ?? "Supplier"}: ${d.subject}`, total: d.to.join(", "), hash: d.updatedAt, note: d.attachment ? `Attaches ${d.attachment.name}` : undefined, href: roundPage(round, d.kind === "order" ? "orders" : "prices") });
      }
      break;
    }
    case "email_price_requests": {
      const chosen = refs.rfqIds?.length ? rfqs.filter((r) => refs.rfqIds!.includes(r.id)) : rfqs.filter((r) => r.status === "draft");
      if (!chosen.length) throw new OrderingError("Every price request in this round was sent already.");
      const none = chosen.find((r) => !r.emails.length);
      if (none) throw new OrderingError(`${none.name} has no email address on file. Add one under Suppliers, or leave them out.`);
      items = chosen.map((r) => ({ id: r.id, label: r.name, total: r.emails.join(", "), hash: r.updatedAt, note: r.sentAt ? "Already sent once: this sends it again." : undefined, href: roundPage(round, "prices") }));
      break;
    }
    case "create_in_business_central": {
      // Business Central's own check first, as the page's confirm step does; refused orders are named, not offered.
      const view = await ordering.allocationView(orgKey, round);
      const ids = view.groups.filter((g) => g.confirmation?.current && (!refs.rfqIds?.length || refs.rfqIds.includes(g.rfqId))).map((g) => g.confirmation!.id);
      if (!ids.length) throw new OrderingError("There's no confirmed order to create. Confirm the orders first.");
      const preview = await ordering.previewErpPush(orgKey, round.id, ids);
      const todo = preview.orders.filter((o) => !o.created && o.problems.length === 0);
      const done = preview.orders.filter((o) => o.created).map((o) => `${o.poRef} is already ${o.created!.poNumber ?? "created"}`);
      const refused = preview.orders.filter((o) => !o.created && o.problems.length).map((o) => `${o.poRef} · ${o.supplier}: ${o.problems[0]}`);
      if (!todo.length) throw new OrderingError(["Nothing to create.", ...done, ...refused].join(" "));
      items = todo.map((o) => ({ id: o.confirmationId, label: `${o.poRef} · ${o.supplier} · ${o.location || "no location"}`, total: ccyMoney(o.value, o.currency), hash: o.hash, note: `${o.lines.length} line${o.lines.length === 1 ? "" : "s"} into ${preview.company}`, href: roundPage(round, "orders") }));
      if (refused.length || done.length) items[0].note = `${items[0].note}. Left out: ${[...refused, ...done].join("; ")}`;
      break;
    }
    case "email_orders":
    case "confirm_orders": {
      const view = await ordering.allocationView(orgKey, round);
      const groups = view.groups.filter((g) => !refs.rfqIds?.length || refs.rfqIds.includes(g.rfqId));
      if (kind === "confirm_orders") {
        const todo = groups.filter((g) => !g.confirmation?.current);
        if (!todo.length) throw new OrderingError("Those orders are confirmed already.");
        const blocked = todo.find((g) => g.lines.some((l) => view.allocations.find((a) => a.line.no === l.lineNo)?.flags.includes("no_rate")));
        if (blocked) throw new OrderingError(`Set an exchange rate for ${blocked.currency} first: ${blocked.name}'s prices can't be compared without it.`);
        items = todo.map((g) => ({ id: g.key, label: `${g.name} · ${g.location || "no location"}`, total: ccyMoney(g.value, g.currency), hash: g.hash, note: `${g.lines.length} line${g.lines.length === 1 ? "" : "s"}, ${g.units} units${g.confirmation ? "; changed since it was confirmed" : ""}`, href: roundPage(round, "orders") }));
      } else {
        const ready = groups.filter((g) => g.confirmation?.current);
        if (!ready.length) throw new OrderingError("There's no confirmed order to email. Confirm the orders first.");
        const none = ready.find((g) => !g.emails.length);
        if (none) throw new OrderingError(`${none.name} has no email address on file. Add one under Suppliers, or leave them out.`);
        items = ready.map((g) => ({ id: g.confirmation!.id, label: `${g.poRef} · ${g.name} · ${g.location || "no location"}`, total: ccyMoney(g.value, g.currency), hash: g.hash, note: g.confirmation!.sentAt ? "Already sent once: this sends it again." : undefined, href: roundPage(round, "orders") }));
      }
      break;
    }
  }
  if (items.length > 50) throw new OrderingError("At most 50 in one action.");
  const [title, effect] = ORDERING_TITLES[kind];
  const action: AgentAction = { id: randomUUID(), kind, title: title(items.length), effect, invoices: items, roundId: round.id, status: "pending", createdAt: new Date().toISOString() };
  await getDb().run(
    "INSERT INTO agent_actions (id, org_key, user_id, kind, args_json, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)",
    action.id, orgKey, userId, kind, JSON.stringify({ title: action.title, effect, invoices: items, roundId: round.id }), action.createdAt,
  );
  return action;
}

const failText = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);

async function runOrdering(orgKey: string, userId: string, a: AgentAction, opts: DecideOptions) {
  const round = a.roundId ? await orderingStore.getRound(orgKey, a.roundId) : undefined;
  if (!round) throw new OrderingError("That round no longer exists.");
  const out: { label: string; ok: boolean; message: string }[] = [];
  switch (a.kind as OrderingActionKind) {
    case "send_drafts": {
      for (const i of a.invoices) {
        const d = await orderingStore.getDraft(orgKey, i.id);
        if (!d || d.updatedAt !== i.hash) {
          out.push({ label: i.id, ok: false, message: "It changed since the card was made. Look at it again and ask me to send it." });
          continue;
        }
        try {
          await mail.approveAndSend(orgKey, i.id, userId);
          out.push({ label: i.id, ok: true, message: "Sent." });
        } catch (error) {
          out.push({ label: i.id, ok: false, message: failText(error, "Not sent.") });
        }
      }
      // Replies often come straight back: look for them now, as the page does.
      if (out.some((x) => x.ok)) await mail.syncMail(orgKey, round.id, userId).catch(() => undefined);
      return out;
    }
    case "email_price_requests":
    case "email_orders": {
      if (!opts.sender) throw new OrderingError("Sawwi couldn't tell who's sending. Try again from the page.");
      const fresh = a.kind === "email_price_requests" ? await orderingStore.listRfqs(orgKey, round.id) : [];
      const ok = a.invoices.filter((i) => a.kind !== "email_price_requests" || fresh.find((r) => r.id === i.id)?.updatedAt === i.hash);
      for (const i of a.invoices.filter((x) => !ok.includes(x))) out.push({ label: i.id, ok: false, message: "It changed since the card was made. Ask me again." });
      if (!ok.length) return out;
      try {
        const r = a.kind === "email_price_requests" ? await pricing.emailRfqs(orgKey, round.id, opts.sender, ok.map((i) => i.id)) : await ordering.emailOrders(orgKey, round.id, opts.sender, ok.map((i) => i.id));
        for (const i of ok) {
          const noEmail = r.noEmail.some((n) => i.label.includes(n));
          out.push({ label: i.id, ok: !noEmail, message: noEmail ? "No email address on file." : "Emailed." });
        }
      } catch (error) {
        out.push({ label: a.title, ok: false, message: failText(error, "The emails didn't go out.") });
      }
      return out;
    }
    case "create_in_business_central": {
      // Each with the hash it was shown with; pushToErp claims each and never creates one twice.
      const rs = await ordering.pushToErp(orgKey, round.id, a.invoices.map((i) => ({ confirmationId: i.id, hash: i.hash })), userId);
      return rs.map((r) => ({
        label: r.confirmationId,
        ok: r.status === "created" || r.status === "found" || r.status === "already",
        message: r.status === "created" ? `Created as ${r.poNumber}.` : r.status === "found" || r.status === "already" ? `Already in Business Central as ${r.poNumber ?? "a purchase order"}.` : (r.error ?? "Not created."),
      }));
    }
    case "confirm_orders": {
      // Each with the lines it was shown with: an order changed since is refused, not confirmed.
      const view = await ordering.allocationView(orgKey, round);
      const keys: string[] = [];
      for (const i of a.invoices) {
        const g = view.groups.find((x) => x.key === i.id);
        if (!g || g.hash !== i.hash) out.push({ label: i.id, ok: false, message: "Its lines changed since the card was made. Look again and ask me to confirm it." });
        else keys.push(g.key);
      }
      if (keys.length) {
        try {
          await ordering.confirm(orgKey, round.id, keys, userId);
          for (const k of keys) out.push({ label: k, ok: true, message: "Confirmed." });
        } catch (error) {
          for (const k of keys) out.push({ label: k, ok: false, message: failText(error, "Not confirmed.") });
        }
      }
      return out;
    }
  }
  return out;
}

// ─── COD remittances and settlements (D-118) ───────────────────────────────

const POSTING_KINDS = new Set<ActionKind>(["cod_approve", "cod_push", "settlement_approve", "settlement_push"]);
export const isPostingKind = (k: ActionKind): k is PostingActionKind => POSTING_KINDS.has(k);

type PostingItem = { id: string; label: string; page: string; status: string; total: string; blockers: string[]; hash: string; approvedHash?: string | null };

/** Stores an approve or push card for COD remittances or settlements, refusing up front what would fail. */
export async function proposePosting(orgKey: string, userId: string, kind: PostingActionKind, items: (PostingItem & { raw: { approvedHash: string | null } })[]): Promise<AgentAction> {
  if (!items.length) throw new AssistError("Name at least one.");
  if (items.length > 50) throw new AssistError("At most 50 in one action.");
  const push = kind.endsWith("_push");
  const target = kind.startsWith("cod") ? await cod.currentCodTarget(orgKey) : await settlements.currentJournalTarget(orgKey);
  for (const i of items) {
    const sent = i.status === "pushed" || i.status === "pushing";
    const why = sent
      ? "it was already sent to the ERP."
      : push
        ? !target
          ? "there's no Business Central connection to push to; download it as CSV instead."
          : i.status !== "approved" || i.raw.approvedHash !== i.hash
            ? "only approved ones can be pushed; approve it first."
            : i.blockers[0]
        : i.status === "approved" && i.raw.approvedHash === i.hash
          ? "it's already approved."
          : i.blockers[0] && `not yet: ${i.blockers[0]}`;
    if (why) throw new AssistError(`${i.label}: ${why}`);
  }
  const noun = kind.startsWith("cod") ? "COD remittance" : "settlement";
  const n = items.length;
  const title = `${push ? "Push" : "Approve"} ${n} ${noun}${n === 1 ? "" : "s"}${push ? " to Business Central" : ""}`;
  const effect = push
    ? kind.startsWith("cod")
      ? "Each is sent to Business Central as customer payments and a fee journal, in the batches set in Settings. Anything changed since it was approved is refused."
      : "Each is sent to Business Central as journal lines in the batch set in Settings. Anything changed since it was approved is refused."
    : "Each is approved as it stands. Any later edit or settings change withdraws the approval.";
  const list: ActionInvoice[] = items.map((i) => ({ id: i.id, label: i.label, total: i.total, hash: i.hash, href: i.page }));
  const action: AgentAction = { id: randomUUID(), kind, title, effect, invoices: list, status: "pending", createdAt: new Date().toISOString() };
  await getDb().run(
    "INSERT INTO agent_actions (id, org_key, user_id, kind, args_json, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)",
    action.id, orgKey, userId, kind, JSON.stringify({ title, effect, invoices: list }), action.createdAt,
  );
  return action;
}

async function runPosting(orgKey: string, userId: string, a: AgentAction) {
  const bulk = (rs: { id: string; ok: boolean; message?: string }[], ok: string) => rs.map((x) => ({ label: x.id, ok: x.ok, message: x.message ?? (x.ok ? ok : "Not done.") }));
  const items = a.invoices.map((i) => ({ id: i.id, hash: i.hash }));
  switch (a.kind as PostingActionKind) {
    case "cod_approve":
      return bulk(await cod.approveMany(orgKey, items.map((i) => i.id), userId), "Approved.");
    case "cod_push":
      return bulk(await cod.pushMany(orgKey, items, userId), "Pushed.");
    case "settlement_approve":
      return bulk(await settlements.approveMany(orgKey, items.map((i) => i.id), userId), "Approved.");
    case "settlement_push":
      return bulk(await settlements.pushMany(orgKey, items, userId), "Pushed.");
  }
}

// ─── The Inbox (D-121) ─────────────────────────────────────────────────────

/** A card to send drafts from the user's own Inbox (replies in a thread, new emails), each from their Gmail as written. */
export async function proposeInboxSend(orgKey: string, userId: string, draftIds: string[]): Promise<AgentAction> {
  const ids = [...new Set(draftIds)];
  if (!ids.length) throw new OrderingError("Name the drafts to send (their ids from inbox_thread or inbox_threads).");
  if (ids.length > 20) throw new OrderingError("At most 20 emails in one card.");
  if (!(await mail.mailSource(orgKey, userId))) throw new OrderingError(mail.NO_MAILBOX);
  const items: ActionInvoice[] = [];
  for (const id of ids) {
    const d = await orderingStore.getDraft(orgKey, id);
    if (!d) throw new OrderingError(`There's no draft ${id}.`);
    if (d.createdBy && d.createdBy !== userId) throw new OrderingError(`"${d.subject}" is a teammate's draft; they send it from their own Inbox.`);
    if (d.status !== "draft" && d.status !== "failed") throw new OrderingError(`"${d.subject}" was ${d.status} already.`);
    items.push({ id: d.id, label: d.subject, total: d.to.join(", "), hash: d.updatedAt, note: d.author === "ai" ? "Written by AI, checked against Sawwi's facts" : undefined, href: d.threadId ? `/inbox?thread=${encodeURIComponent(d.threadId)}` : "/inbox" });
  }
  const action: AgentAction = { id: randomUUID(), kind: "inbox_send", title: `Send ${items.length} email${items.length === 1 ? "" : "s"} from your Gmail`, effect: "Each draft goes from your own Gmail as written, in its thread where it has one. Anything changed since this card was made is refused.", invoices: items, status: "pending", createdAt: new Date().toISOString() };
  await getDb().run(
    "INSERT INTO agent_actions (id, org_key, user_id, kind, args_json, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)",
    action.id, orgKey, userId, action.kind, JSON.stringify({ title: action.title, effect: action.effect, invoices: items }), action.createdAt,
  );
  return action;
}

async function runInboxSend(orgKey: string, userId: string, a: AgentAction) {
  const out: { label: string; ok: boolean; message: string }[] = [];
  for (const i of a.invoices) {
    const d = await orderingStore.getDraft(orgKey, i.id);
    if (!d || d.updatedAt !== i.hash) {
      out.push({ label: i.id, ok: false, message: "It changed since the card was made. Look at it again and ask me to send it." });
      continue;
    }
    try {
      await mail.approveAndSend(orgKey, i.id, userId);
      out.push({ label: i.id, ok: true, message: "Sent." });
    } catch (error) {
      out.push({ label: i.id, ok: false, message: failText(error, "Not sent.") });
    }
  }
  // Replies often come straight back: pull the Inbox now, as Approve and send does.
  if (out.some((x) => x.ok)) {
    const { pullMailbox } = await import("@/lib/inbox/inbox");
    await pullMailbox(orgKey, userId, "manual").catch(() => undefined);
  }
  return out;
}
