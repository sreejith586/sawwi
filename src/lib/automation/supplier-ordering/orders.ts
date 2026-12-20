import { currentTarget } from "@/lib/automation/purchase-invoices/service";
import { liveDeps, openConnection } from "@/lib/connectors/service";
import { ConnectorError, type ConnectorDeps } from "@/lib/connectors/types";
import { isDemoOrg } from "@/lib/demo/demo";
import { EmailError, sendEmail, type OutgoingEmail, type SendResult } from "@/lib/email/send";
import { poEmail } from "@/lib/email/templates";
import { allocate, allocationTotals, orderGroups, poRef, type Allocation, type Bidder, type OrderGroup, type Override } from "./allocate";
import { allocationWorkbook, bcWorkbook, orderWorkbook, ordersWorkbook, type OrderDoc } from "./excel";
import { fileName } from "./files";
import type { Sender } from "./pricing";
import { getSettings, OrderingError } from "./service";
import * as store from "./store";
import type { Confirmation, Rfq, Round } from "./store";

// Supplier ordering, steps 3 and 4 (D-109 §3.5–3.6, D-113): the allocation (lowest price in the
// workspace's currency, splits, the team's choices), confirmations per supplier × location with a
// hash of their lines, each supplier's order sheet (download or email), and the Business Central
// PO workbook. Nothing is written to the ERP: the workbook is imported there (pushing is Phase 5).

export type GroupView = OrderGroup & {
  vendorNo: string;
  name: string;
  shortName: string;
  emails: string[];
  poRef: string | null;
  fileName: string;
  /** `undoable`: its "Sent it myself" can still be undone (D-117). */
  confirmation: (Confirmation & { current: boolean; undoable: boolean }) | null;
};

export type AllocationView = {
  currency: string;
  rates: Record<string, number>;
  /** Currencies quoted that have no rate yet. */
  missingRates: string[];
  suppliers: { rfqId: string; vendorNo: string; name: string; shortName: string }[];
  allocations: Allocation[];
  groups: GroupView[];
  /** Confirmations whose lines no longer match the allocation (a choice or a price changed since). */
  stale: Confirmation[];
  totals: ReturnType<typeof allocationTotals>;
  /** Lines nobody is ordering today: they stay in the sleeping orders and come back tomorrow. */
  carried: { line: Allocation["line"]; qty: number; why: string }[];
  bcExportedAt: string | null;
};

async function roundOrFail(orgKey: string, roundId: string): Promise<Round> {
  const round = await store.getRound(orgKey, roundId);
  if (!round?.rfq) throw new OrderingError(round ? "Ask for prices first." : "That round no longer exists.");
  return round;
}

export async function allocationView(orgKey: string, round: Round): Promise<AllocationView> {
  const [rfqs, quotes, settings, confirmations, mail] = await Promise.all([
    store.listRfqs(orgKey, round.id),
    store.quotesForRound(orgKey, round.id),
    getSettings(orgKey),
    store.listConfirmations(orgKey, round.id),
    store.incomingMail(orgKey, round.id),
  ]);
  const lines = round.rfq?.lines ?? [];
  const bidders: Bidder[] = rfqs.map((r) => ({ rfqId: r.id, vendorNo: r.vendorNo, name: r.name, shortName: r.shortName, currency: r.currency, quotes: quotes.filter((q) => q.rfqId === r.id) }));
  const allocations = allocate(lines, bidders, { asOf: round.roundDate, currency: settings.currency, rates: settings.fxRates, overrides: round.overrides });
  const byId = new Map<string, Rfq>(rfqs.map((r) => [r.id, r]));
  const confirmed = new Map(confirmations.map((c) => [`${c.rfqId}|${c.location}`, c]));
  const groups: GroupView[] = orderGroups(allocations)
    .map((g) => {
      const r = byId.get(g.rfqId)!;
      const c = confirmed.get(g.key);
      return {
        ...g,
        vendorNo: r.vendorNo,
        name: r.name,
        shortName: r.shortName,
        emails: r.emails,
        poRef: c?.poRef ?? null,
        fileName: fileName("PO", { date: round.roundDate, seq: round.seq, supplier: { vendorNo: r.vendorNo, name: r.name, short: r.shortName }, location: g.location || "NoLocation" }),
        confirmation: c ? { ...c, current: c.hash === g.hash, undoable: undoOrderSentBlock(c, mail.filter((m) => m.supplierId === r.supplierId).map((m) => m.sentAt)) === null } : null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.location.localeCompare(b.location));
  const keys = new Set(groups.map((g) => g.key));
  const stale = confirmations.filter((c) => !keys.has(`${c.rfqId}|${c.location}`) || groups.find((g) => g.key === `${c.rfqId}|${c.location}`)?.hash !== c.hash);
  const quoted = new Set(quotes.map((q) => q.currency).filter((c) => c && c !== settings.currency));
  const carried = allocations
    .filter((a) => a.short > 0)
    .map((a) => ({ line: a.line, qty: a.short, why: a.flags.includes("not_ordered") ? "Not ordered today (chosen)" : a.flags.includes("no_price") ? "Nobody priced it" : a.picks.length ? "Suppliers can't supply all of it" : "No usable price" }));
  return {
    currency: settings.currency,
    rates: settings.fxRates,
    missingRates: [...quoted].filter((c) => !settings.fxRates[c]).sort(),
    suppliers: rfqs.map((r) => ({ rfqId: r.id, vendorNo: r.vendorNo, name: r.name, shortName: r.shortName })),
    allocations,
    groups,
    stale,
    totals: allocationTotals(allocations, groups),
    carried,
    bcExportedAt: round.bcExportedAt,
  };
}

// ─── The team's choices ────────────────────────────────────────────────────

/** Sends a line to one supplier (rfqId), takes it out of today's order (null), or back to the lowest price (undefined). */
export async function chooseSupplier(orgKey: string, roundId: string, lineNo: number, rfqId: string | null | undefined, reason: string, by: string | null): Promise<void> {
  const round = await roundOrFail(orgKey, roundId);
  if (!round.rfq!.lines.some((l) => l.no === lineNo)) throw new OrderingError("That line isn't in this round.");
  if (rfqId && !(await store.listRfqs(orgKey, roundId)).some((r) => r.id === rfqId)) throw new OrderingError("That supplier isn't in this round.");
  const rest = round.overrides.filter((o) => o.lineNo !== lineNo);
  const next: Override[] = rfqId === undefined ? rest : [...rest, { lineNo, rfqId, reason: reason.trim().slice(0, 200) || (rfqId ? "Chosen by hand" : "Not today"), by, at: new Date().toISOString() }];
  await store.saveOverrides(orgKey, roundId, next.sort((a, b) => a.lineNo - b.lineNo));
}

/** "All of X's lines to Y": every line X wins now goes to Y where Y priced it. Returns how many moved and how many Y didn't price. */
export async function moveSupplierLines(orgKey: string, roundId: string, fromRfqId: string, toRfqId: string, reason: string, by: string | null): Promise<{ moved: number; notPriced: number }> {
  const round = await roundOrFail(orgKey, roundId);
  const view = await allocationView(orgKey, round);
  if (!view.suppliers.some((s) => s.rfqId === toRfqId)) throw new OrderingError("That supplier isn't in this round.");
  const theirs = view.allocations.filter((a) => a.picks.some((p) => p.rfqId === fromRfqId));
  const movable = theirs.filter((a) => a.offers.some((o) => o.rfqId === toRfqId));
  const at = new Date().toISOString();
  const moved = new Set(movable.map((a) => a.line.no));
  const why = reason.trim().slice(0, 200) || `Moved from ${view.suppliers.find((s) => s.rfqId === fromRfqId)?.name ?? "another supplier"}`;
  await store.saveOverrides(orgKey, roundId, [...round.overrides.filter((o) => !moved.has(o.lineNo)), ...movable.map((a) => ({ lineNo: a.line.no, rfqId: toRfqId, reason: why, by, at }))].sort((a, b) => a.lineNo - b.lineNo));
  return { moved: movable.length, notPriced: theirs.length - movable.length };
}

// ─── Confirmations ─────────────────────────────────────────────────────────

/** Confirms these supplier × location orders (all, without keys). Each keeps a hash of its lines; a later change withdraws it. */
export async function confirm(orgKey: string, roundId: string, keys: string[] | undefined, by: string | null): Promise<number> {
  const round = await roundOrFail(orgKey, roundId);
  const view = await allocationView(orgKey, round);
  const chosen = view.groups.filter((g) => !keys || keys.includes(g.key));
  if (chosen.length === 0) throw new OrderingError("There's nothing to confirm.");
  const blocked = chosen.find((g) => g.lines.some((l) => view.allocations.find((a) => a.line.no === l.lineNo)?.flags.includes("no_rate")));
  if (blocked) throw new OrderingError(`Set an exchange rate for ${blocked.currency} first: ${blocked.name}'s prices can't be compared without it.`);
  // Confirmations no longer in the allocation (their supplier lost every line there) go.
  for (const c of view.stale) if (!view.groups.some((g) => g.key === `${c.rfqId}|${c.location}`)) await store.removeConfirmation(orgKey, c.id);
  const inErp = chosen.find((g) => g.confirmation?.erp?.status === "created" && !g.confirmation.current);
  if (inErp) throw new OrderingError(`${inErp.poRef} is already in Business Central as ${inErp.confirmation!.erp!.poNumber}. Change that order in Business Central; Sawwi won't create it again.`);
  const used = new Set(view.groups.map((g) => g.poRef).filter(Boolean));
  let n = 0;
  for (const g of chosen) {
    let ref = g.poRef;
    for (let i = 1; !ref; i++) {
      const candidate = poRef(round.roundDate, round.seq, i);
      if (!used.has(candidate)) ref = candidate;
    }
    used.add(ref);
    await store.saveConfirmation(orgKey, { roundId, rfqId: g.rfqId, location: g.location, poRef: ref, hash: g.hash, lines: g.lines, currency: g.currency, value: g.value, valueLocal: g.valueLocal, confirmedBy: by });
    n++;
  }
  return n;
}

export async function withdraw(orgKey: string, confirmationId: string) {
  const c = await store.getConfirmation(orgKey, confirmationId);
  if (!c) throw new OrderingError("That confirmation no longer exists.");
  if (c.erp?.status === "created" || c.erp?.status === "pushing") throw new OrderingError(`${c.poRef} is in Business Central${c.erp.poNumber ? ` as ${c.erp.poNumber}` : ""}. Cancel it there.`);
  await store.removeConfirmation(orgKey, confirmationId);
}

/** The confirmations still matching the allocation, as order documents. */
async function currentOrders(orgKey: string, round: Round): Promise<{ view: AllocationView; orders: (OrderDoc & { id: string; fileName: string; emails: string[]; valueLocal: number })[] }> {
  const view = await allocationView(orgKey, round);
  const orders = view.groups
    .filter((g) => g.confirmation?.current)
    .map((g) => ({ id: g.confirmation!.id, poRef: g.poRef!, vendorNo: g.vendorNo, supplier: g.name, location: g.location, roundDate: round.roundDate, currency: g.currency, lines: g.lines, value: g.value, valueLocal: g.valueLocal, fileName: g.fileName, emails: g.emails }))
    .sort((a, b) => a.poRef.localeCompare(b.poRef));
  return { view, orders };
}

// ─── Downloads and email ───────────────────────────────────────────────────

type Out = { name: string; data: ArrayBuffer } | undefined;

export async function exportAllocation(orgKey: string, roundId: string): Promise<Out> {
  const round = await store.getRound(orgKey, roundId);
  if (!round?.rfq) return undefined;
  const view = await allocationView(orgKey, round);
  return { name: fileName("Allocation", { date: round.roundDate, seq: round.seq }), data: await allocationWorkbook(view.allocations, view.suppliers, view.currency) };
}

export async function exportOrder(orgKey: string, confirmationId: string): Promise<Out> {
  const c = await store.getConfirmation(orgKey, confirmationId);
  const round = c && (await store.getRound(orgKey, c.roundId));
  if (!c || !round) return undefined;
  const { orders } = await currentOrders(orgKey, round);
  const o = orders.find((x) => x.id === c.id);
  if (!o) return undefined;
  return { name: o.fileName, data: await orderWorkbook(o) };
}

export async function exportOrders(orgKey: string, roundId: string): Promise<Out> {
  const round = await store.getRound(orgKey, roundId);
  if (!round?.rfq) return undefined;
  const { view, orders } = await currentOrders(orgKey, round);
  return { name: fileName("Orders", { date: round.roundDate, seq: round.seq }), data: await ordersWorkbook(orders, view.currency, (o) => (o as (typeof orders)[number]).valueLocal) };
}

/** The Business Central PO workbook, of the confirmed orders only. Downloading it starts the "until BC has them" clock for "ordered today". */
export async function exportBc(orgKey: string, roundId: string): Promise<Out> {
  const round = await store.getRound(orgKey, roundId);
  if (!round?.rfq) return undefined;
  const { view, orders } = await currentOrders(orgKey, round);
  if (orders.length === 0) throw new OrderingError("Confirm at least one order first.");
  await store.markBcExported(orgKey, roundId);
  return { name: fileName("BC-PO", { date: round.roundDate, seq: round.seq }), data: await bcWorkbook(orders, view.currency, round.id) };
}

/** Why an order's "Sent it myself" can't be undone, or null when it can (D-117): only a hand-made mark, before the supplier replies. */
export function undoOrderSentBlock(c: Pick<Confirmation, "sentAt" | "sentVia">, supplierReplies: string[]): string | null {
  if (!c.sentAt) return "It isn't marked as sent.";
  if (c.sentVia !== "download") return "Sawwi emailed this order, so it can't be marked unsent.";
  if (supplierReplies.some((at) => at >= c.sentAt!)) return "The supplier has replied since, so it stays sent.";
  return null;
}

/** Puts an order marked "Sent it myself" by mistake back to not sent. Nothing else about it changes. */
export async function undoOrderSent(orgKey: string, confirmationId: string) {
  const c = await store.getConfirmation(orgKey, confirmationId);
  if (!c) throw new OrderingError("That confirmation no longer exists.");
  const rfq = await store.getRfq(orgKey, c.rfqId);
  const replies = (await store.incomingMail(orgKey, c.roundId)).filter((m) => rfq && m.supplierId === rfq.supplierId).map((m) => m.sentAt);
  const blocked = undoOrderSentBlock(c, replies);
  if (blocked) throw new OrderingError(blocked);
  if (!(await store.unmarkConfirmationSent(orgKey, confirmationId))) throw new OrderingError("It changed meanwhile: look again.");
}

export async function markOrderSent(orgKey: string, confirmationId: string) {
  if (!(await store.getConfirmation(orgKey, confirmationId))) throw new OrderingError("That confirmation no longer exists.");
  await store.markConfirmationSent(orgKey, confirmationId, "download");
}

/** Emails each confirmed order to its supplier with its sheet attached (all not yet sent, without a list), as price requests are (D-112). */
export async function emailOrders(orgKey: string, roundId: string, sender: Sender, ids?: string[], send: (e: OutgoingEmail) => Promise<SendResult> = sendEmail): Promise<{ sent: string[]; noEmail: string[] }> {
  if (isDemoOrg(orgKey)) throw new OrderingError("The live demo doesn't send email. Download the order sheets instead, or sign up to email your suppliers.");
  const round = await roundOrFail(orgKey, roundId);
  const { orders } = await currentOrders(orgKey, round);
  const confirmations = await store.listConfirmations(orgKey, roundId);
  const unsent = new Set(confirmations.filter((c) => !c.sentAt).map((c) => c.id));
  const chosen = orders.filter((o) => (ids ? ids.includes(o.id) : unsent.has(o.id)));
  const sent: string[] = [];
  const noEmail: string[] = [];
  for (const o of chosen) {
    if (o.emails.length === 0) {
      noEmail.push(`${o.supplier} (${o.poRef})`);
      continue;
    }
    const body = poEmail({ supplier: o.supplier, workspace: sender.workspace, sender: sender.name ? `${sender.name} <${sender.email}>` : sender.email, poRef: o.poRef, location: o.location, lines: o.lines.length, value: o.value, currency: o.currency, fileName: o.fileName });
    const c = confirmations.find((x) => x.id === o.id)!;
    try {
      await send({ to: o.emails, replyTo: sender.email, ...body, attachments: [{ filename: o.fileName, content: Buffer.from(await orderWorkbook(o)).toString("base64") }], idempotencyKey: `po:${o.id}:${c.hash}:${c.sentAt ?? ""}` });
    } catch (error) {
      if (error instanceof EmailError) throw new OrderingError(`The order to ${o.supplier} didn't go out (${error.message}).${sent.length ? ` ${sent.join(", ")} got theirs.` : ""}`);
      throw error;
    }
    await store.markConfirmationSent(orgKey, o.id, "email");
    sent.push(`${o.supplier} (${o.poRef})`);
  }
  return { sent, noEmail };
}

// ─── Creating the orders in Business Central (D-116) ───────────────────────
//
// Only when a person asks: "Create in Business Central" on an order or for all confirmed ones
// shows what would be created, in which company, and anything Business Central would refuse
// (unknown vendor, item, location or currency); then a second click creates the orders shown,
// each only if its lines still hash the same as when shown. One order is created at most once:
// it's claimed first, an order already carrying its ref in Business Central is taken as created,
// and a created one is never created again. The BC-PO workbook stays the way without write access.

async function poWriter(orgKey: string, deps?: ConnectorDeps) {
  const target = await currentTarget(orgKey);
  if (!target) throw new OrderingError("Choose the Business Central company first (Purchase invoices → Settings → Post to), or download the Business Central file and import it.");
  const c = await openConnection(orgKey, target.connectionId, deps ?? liveDeps);
  if (!c.connector.purchaseOrders) throw new OrderingError(`${c.connector.label} can't create purchase orders from Sawwi. Download the Business Central file and import it.`);
  return { ...c, target, w: c.connector.purchaseOrders };
}

export type PushOrder = {
  confirmationId: string;
  hash: string;
  poRef: string;
  vendorNo: string;
  supplier: string;
  location: string;
  currency: string;
  lines: { itemNo: string; description: string; qty: number; unitPrice: number }[];
  value: number;
  problems: string[];
  /** Already created: shown, not created again. */
  created: { poNumber: string | null; link: string | null } | null;
};

export type PushPreview = { target: string; company: string; orders: PushOrder[] };

const erpOrder = (round: Round, g: GroupView) => ({
  vendorNumber: g.vendorNo,
  orderDate: round.roundDate,
  currency: g.currency,
  reference: g.poRef!,
  locationCode: g.location,
  lines: g.lines.map((l) => ({ itemNumber: l.itemNo, quantity: l.qty, directUnitCost: l.unitPrice })),
});

/** What "Create in Business Central" would create: the confirmed orders (all, or these), each checked against Business Central first. Writes nothing. */
export async function previewErpPush(orgKey: string, roundId: string, confirmationIds?: string[], deps?: ConnectorDeps): Promise<PushPreview> {
  const round = await roundOrFail(orgKey, roundId);
  const view = await allocationView(orgKey, round);
  const groups = view.groups.filter((g) => g.confirmation?.current && (!confirmationIds || confirmationIds.includes(g.confirmation.id)));
  if (groups.length === 0) throw new OrderingError("Confirm the orders first.");
  const { w, credentials, deps: d, target } = await poWriter(orgKey, deps);
  const pending = groups.filter((g) => g.confirmation!.erp?.status !== "created");
  const checked = pending.length ? await w.check(credentials, pending.map((g) => erpOrder(round, g)), d) : { company: "", lcy: "", problems: [] as string[][] };
  const orders: PushOrder[] = groups.map((g) => {
    const c = g.confirmation!;
    const i = pending.indexOf(g);
    const problems = i >= 0 ? [...checked.problems[i]] : [];
    if (g.currency.includes("/")) problems.push("Its lines are in more than one currency; a purchase order has one.");
    return {
      confirmationId: c.id,
      hash: c.hash,
      poRef: g.poRef!,
      vendorNo: g.vendorNo,
      supplier: g.name,
      location: g.location,
      currency: g.currency,
      lines: g.lines.map((l) => ({ itemNo: l.itemNo, description: l.description, qty: l.qty, unitPrice: l.unitPrice })),
      value: g.value,
      problems,
      created: c.erp?.status === "created" ? { poNumber: c.erp.poNumber, link: c.erp.link } : null,
    };
  });
  return { target: target.label, company: checked.company || target.label, orders };
}

export type PushResult = { confirmationId: string; poRef: string; status: "created" | "found" | "already" | "failed" | "skipped"; poNumber?: string; error?: string };

/**
 * Creates the orders a person approved in the preview: each only if its lines still hash as shown,
 * nothing in it is refused by Business Central's check, and it isn't created already.
 */
export async function pushToErp(orgKey: string, roundId: string, approved: { confirmationId: string; hash: string }[], by: string | null, deps?: ConnectorDeps): Promise<PushResult[]> {
  if (approved.length === 0) throw new OrderingError("Choose the orders to create.");
  const round = await roundOrFail(orgKey, roundId);
  const view = await allocationView(orgKey, round);
  const { w, credentials, deps: d, demo, target } = await poWriter(orgKey, deps);
  const results: PushResult[] = [];
  const todo: GroupView[] = [];
  for (const a of approved.slice(0, 200)) {
    const g = view.groups.find((x) => x.confirmation?.id === a.confirmationId);
    const c = g?.confirmation;
    if (!g || !c) {
      results.push({ confirmationId: a.confirmationId, poRef: "", status: "skipped", error: "That order is no longer confirmed." });
      continue;
    }
    if (c.erp?.status === "created") {
      results.push({ confirmationId: c.id, poRef: c.poRef, status: "already", poNumber: c.erp.poNumber ?? undefined });
      continue;
    }
    if (!c.current || c.hash !== a.hash) {
      results.push({ confirmationId: c.id, poRef: c.poRef, status: "skipped", error: "It changed since you looked: confirm it again and check it before creating." });
      continue;
    }
    todo.push(g);
  }
  if (todo.length === 0) return results;
  const checked = await w.check(credentials, todo.map((g) => erpOrder(round, g)), d);
  for (const [i, g] of todo.entries()) {
    const c = g.confirmation!;
    const problems = [...checked.problems[i], ...(g.currency.includes("/") ? ["Its lines are in more than one currency."] : [])];
    if (problems.length) {
      results.push({ confirmationId: c.id, poRef: c.poRef, status: "skipped", error: problems.join(" ") });
      continue;
    }
    if (!(await store.claimErpPush(orgKey, c.id, target.connectionId, by))) {
      results.push({ confirmationId: c.id, poRef: c.poRef, status: "skipped", error: "It's being created already." });
      continue;
    }
    const po = erpOrder(round, g);
    try {
      // A previous attempt may have created it and lost the answer: look for our ref first.
      const found = await w.findByReference(credentials, po, d);
      if (found) {
        await store.finishErpPush(orgKey, c.id, { status: "created", poId: found.id, poNumber: found.number, company: checked.company, link: null });
        results.push({ confirmationId: c.id, poRef: c.poRef, status: "found", poNumber: found.number });
        continue;
      }
      const made = await w.create(credentials, po, d);
      await store.finishErpPush(orgKey, c.id, { status: "created", poId: made.id, poNumber: made.number, company: made.company, link: demo ? null : made.link });
      results.push({ confirmationId: c.id, poRef: c.poRef, status: "created", poNumber: made.number });
    } catch (error) {
      const message = error instanceof ConnectorError || error instanceof OrderingError ? error.message : "Business Central didn't take it. Try again, or download the Business Central file.";
      if (!(error instanceof ConnectorError || error instanceof OrderingError)) console.error("Creating a purchase order in Business Central failed", error);
      await store.finishErpPush(orgKey, c.id, { status: "failed", error: message });
      results.push({ confirmationId: c.id, poRef: c.poRef, status: "failed", error: message });
    }
  }
  return results;
}
