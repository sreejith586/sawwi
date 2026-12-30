"use server";

import { refresh } from "next/cache";
import { ConnectorError } from "@/lib/connectors/types";
import { isDemoOrg } from "@/lib/demo/demo";
import { canRun, getCurrentSession, runBlocker } from "@/lib/saas/session";
import * as mail from "@/lib/automation/supplier-ordering/mail";
import * as orders from "@/lib/automation/supplier-ordering/orders";
import * as pricing from "@/lib/automation/supplier-ordering/pricing";
import * as service from "@/lib/automation/supplier-ordering/service";
import * as store from "@/lib/automation/supplier-ordering/store";

// Supplier ordering (D-110). Starting a round goes through runBlocker(); working it out again and
// settings need edit rights. Viewers look and download only.

type Fail = { error: string };

const message = (error: unknown) => (error instanceof service.OrderingError || error instanceof ConnectorError ? error.message : "Something went wrong. Try again.");

async function canEdit(): Promise<string | undefined> {
  const session = await getCurrentSession();
  return session && canRun(session.access) ? session.org.key : undefined;
}

export async function loadSampleDemandAction(clientDate: string): Promise<{ roundId?: string } & Partial<Fail>> {
  const blocked = await runBlocker("automation");
  if (blocked) return { error: blocked.message };
  const session = (await getCurrentSession())!;
  if (!isDemoOrg(session.org.key)) return { error: "The sample is for the demo store. Upload your own sleeping orders file here." };
  try {
    const round = await service.captureSample(session.org.key, session.user.id, clientDate);
    refresh();
    return { roundId: round.id };
  } catch (error) {
    return { error: message(error) };
  }
}

export async function pullSalesOrdersAction(connectionId: string, clientDate: string): Promise<{ roundId?: string } & Partial<Fail>> {
  const blocked = await runBlocker("automation");
  if (blocked) return { error: blocked.message };
  const session = (await getCurrentSession())!;
  try {
    const round = await service.pullSalesOrders(session.org.key, session.user.id, connectionId, clientDate);
    refresh();
    return { roundId: round.id };
  } catch (error) {
    if (!(error instanceof service.OrderingError || error instanceof ConnectorError)) console.error("Pull open sales orders failed", error);
    return { error: message(error) };
  }
}

export async function recomputeRoundAction(roundId: string): Promise<Partial<Fail>> {
  const orgKey = await canEdit();
  if (!orgKey) return { error: "Viewers can't change this." };
  try {
    await service.recompute(orgKey, roundId);
    refresh();
    return {};
  } catch (error) {
    return { error: message(error) };
  }
}

export async function updateOrderingSettingsAction(input: service.SettingsInput, roundId?: string): Promise<Partial<Fail>> {
  const orgKey = await canEdit();
  if (!orgKey) return { error: "Viewers can't change this." };
  try {
    await service.updateSettings(orgKey, input, roundId);
    refresh();
    return {};
  } catch (error) {
    return { error: message(error) };
  }
}

// ─── Step 2: suppliers, price requests and prices (D-112) ──────────────────

async function editor() {
  const session = await getCurrentSession();
  return session && canRun(session.access) ? session : undefined;
}

async function run(fn: (orgKey: string) => Promise<unknown>): Promise<Partial<Fail>> {
  const session = await editor();
  if (!session) return { error: "Viewers can't change this." };
  try {
    await fn(session.org.key);
    refresh();
    return {};
  } catch (error) {
    if (!(error instanceof service.OrderingError)) console.error("Supplier ordering action failed", error);
    return { error: message(error) };
  }
}

export async function saveSupplierAction(input: pricing.SupplierInput): Promise<Partial<Fail>> {
  return run((orgKey) => pricing.saveSupplier(orgKey, input));
}

export async function removeSupplierAction(id: string): Promise<Partial<Fail>> {
  return run((orgKey) => store.removeSupplier(orgKey, id));
}

export async function askForPricesAction(roundId: string): Promise<Partial<Fail>> {
  const blocked = await runBlocker("work");
  if (blocked) return { error: blocked.message };
  return run((orgKey) => pricing.askForPrices(orgKey, roundId));
}

export async function addSupplierToRoundAction(roundId: string, supplierId: string): Promise<Partial<Fail>> {
  return run((orgKey) => pricing.addSupplierToRound(orgKey, roundId, supplierId));
}

export async function removeRfqAction(rfqId: string): Promise<Partial<Fail>> {
  return run((orgKey) => pricing.removeRfq(orgKey, rfqId));
}

export async function markRfqSentAction(rfqId: string): Promise<Partial<Fail>> {
  return run((orgKey) => pricing.markSent(orgKey, rfqId));
}

export async function emailRfqsAction(roundId: string, rfqIds?: string[]): Promise<{ sent?: string[]; noEmail?: string[] } & Partial<Fail>> {
  const session = await editor();
  if (!session) return { error: "Viewers can't change this." };
  try {
    const r = await pricing.emailRfqs(session.org.key, roundId, { name: session.user.name, email: session.user.email, workspace: session.org.name }, rfqIds);
    refresh();
    return r;
  } catch (error) {
    if (!(error instanceof service.OrderingError)) console.error("Emailing price requests failed", error);
    return { error: message(error) };
  }
}

export async function saveQuotesAction(rfqId: string, rows: pricing.QuoteInput[]): Promise<Partial<Fail>> {
  return run((orgKey) => pricing.saveQuotes(orgKey, rfqId, rows));
}

export async function loadSampleRepliesAction(roundId: string): Promise<Partial<Fail>> {
  return run((orgKey) => pricing.loadSampleReplies(orgKey, roundId));
}

// ─── Steps 3 and 4: pick suppliers, confirm, send (D-113) ──────────────────

export async function chooseSupplierAction(roundId: string, lineNo: number, rfqId: string | null | undefined, reason: string): Promise<Partial<Fail>> {
  const session = await editor();
  return run((orgKey) => orders.chooseSupplier(orgKey, roundId, lineNo, rfqId, reason, session?.user.id ?? null));
}

export async function moveSupplierLinesAction(roundId: string, fromRfqId: string, toRfqId: string, reason: string): Promise<{ moved?: number; notPriced?: number } & Partial<Fail>> {
  const session = await editor();
  if (!session) return { error: "Viewers can't change this." };
  try {
    const r = await orders.moveSupplierLines(session.org.key, roundId, fromRfqId, toRfqId, reason, session.user.id);
    refresh();
    return r;
  } catch (error) {
    return { error: message(error) };
  }
}

export async function updateFxRatesAction(rates: Record<string, string>): Promise<Partial<Fail>> {
  return run((orgKey) => service.updateSettings(orgKey, { fxRates: rates }));
}

export async function confirmOrdersAction(roundId: string, keys?: string[]): Promise<Partial<Fail>> {
  const blocked = await runBlocker("work");
  if (blocked) return { error: blocked.message };
  const session = await editor();
  return run((orgKey) => orders.confirm(orgKey, roundId, keys, session?.user.id ?? null));
}

export async function withdrawOrderAction(confirmationId: string): Promise<Partial<Fail>> {
  return run((orgKey) => orders.withdraw(orgKey, confirmationId));
}

export async function markOrderSentAction(confirmationId: string): Promise<Partial<Fail>> {
  return run((orgKey) => orders.markOrderSent(orgKey, confirmationId));
}

export async function emailOrdersAction(roundId: string, ids?: string[]): Promise<{ sent?: string[]; noEmail?: string[] } & Partial<Fail>> {
  const session = await editor();
  if (!session) return { error: "Viewers can't change this." };
  try {
    const r = await orders.emailOrders(session.org.key, roundId, { name: session.user.name, email: session.user.email, workspace: session.org.name }, ids);
    refresh();
    return r;
  } catch (error) {
    if (!(error instanceof service.OrderingError)) console.error("Emailing orders failed", error);
    return { error: message(error) };
  }
}

// ─── Supplier mail (D-114): nothing is sent without a person approving that draft ─

const drafter = (session: NonNullable<Awaited<ReturnType<typeof editor>>>) => ({ name: session.user.name, workspace: session.org.name, userId: session.user.id });

export async function syncMailAction(roundId: string): Promise<{ result?: mail.SyncResult } & Partial<Fail>> {
  const session = await editor();
  if (!session) return { error: "Viewers can't change this." };
  try {
    const result = await mail.syncMail(session.org.key, roundId, session.user.id);
    refresh();
    return { result };
  } catch (error) {
    if (!(error instanceof service.OrderingError || error instanceof ConnectorError)) console.error("Checking supplier mail failed", error);
    return { error: message(error) };
  }
}

export async function draftMailAction(roundId: string, kind: "rfq" | "follow_up" | "order"): Promise<{ drafted?: number; noEmail?: string[] } & Partial<Fail>> {
  const session = await editor();
  if (!session) return { error: "Viewers can't change this." };
  try {
    const who = drafter(session);
    const r = kind === "rfq" ? await mail.draftPriceRequests(session.org.key, roundId, who) : kind === "order" ? await mail.draftOrders(session.org.key, roundId, who) : await mail.draftFollowUps(session.org.key, roundId, who);
    refresh();
    return { drafted: r.drafted, noEmail: "noEmail" in r ? (r.noEmail as string[]) : [] };
  } catch (error) {
    return { error: message(error) };
  }
}

export async function draftReplyAction(messageId: string): Promise<Partial<Fail>> {
  const session = await editor();
  if (!session) return { error: "Viewers can't change this." };
  return run((orgKey) => mail.draftReply(orgKey, messageId, drafter(session)));
}

export async function editDraftAction(id: string, input: { to: string; subject: string; body: string }): Promise<Partial<Fail>> {
  return run((orgKey) => mail.editDraft(orgKey, id, input));
}

export async function discardDraftAction(id: string): Promise<Partial<Fail>> {
  return run((orgKey) => mail.discardDraft(orgKey, id));
}

/** The approval: this click, by this person, is what sends the draft. */
export async function approveDraftAction(id: string): Promise<Partial<Fail>> {
  const blocked = await runBlocker("work");
  if (blocked) return { error: blocked.message };
  const session = await editor();
  if (!session) return { error: "Viewers can't change this." };
  try {
    const d = await store.getDraft(session.org.key, id);
    await mail.approveAndSend(session.org.key, id, session.user.id);
    // Replies often come straight back (the demo's always do): look for them now.
    if (d) await (await import("@/lib/inbox/inbox")).pullMailbox(session.org.key, session.user.id, "manual").catch(() => undefined);
    refresh();
    return {};
  } catch (error) {
    if (!(error instanceof service.OrderingError || error instanceof ConnectorError)) console.error("Sending a draft failed", error);
    return { error: message(error) };
  }
}

export async function applyEmailPricesAction(messageId: string): Promise<Partial<Fail>> {
  const session = await editor();
  return run((orgKey) => mail.useEmailPrices(orgKey, messageId, session?.user.id ?? null));
}

// ─── Undo "Sent it myself" (D-117): only a hand-made mark, before anything has come back ─

export async function undoRfqSentAction(rfqId: string): Promise<Partial<Fail>> {
  return run((orgKey) => pricing.undoSent(orgKey, rfqId));
}

export async function undoOrderSentAction(confirmationId: string): Promise<Partial<Fail>> {
  return run((orgKey) => orders.undoOrderSent(orgKey, confirmationId));
}

// ─── Creating the orders in Business Central (D-116): a preview, then a person's click ─

export async function previewErpPushAction(roundId: string, confirmationIds?: string[]): Promise<{ preview?: orders.PushPreview } & Partial<Fail>> {
  const session = await editor();
  if (!session) return { error: "Viewers can't change this." };
  try {
    return { preview: await orders.previewErpPush(session.org.key, roundId, confirmationIds) };
  } catch (error) {
    if (!(error instanceof service.OrderingError || error instanceof ConnectorError)) console.error("Checking orders against Business Central failed", error);
    return { error: message(error) };
  }
}

/** The approval: these orders, as shown (their hashes), are created in Business Central now. */
export async function pushToErpAction(roundId: string, approved: { confirmationId: string; hash: string }[]): Promise<{ results?: orders.PushResult[] } & Partial<Fail>> {
  const blocked = await runBlocker("work");
  if (blocked) return { error: blocked.message };
  const session = await editor();
  if (!session) return { error: "Viewers can't change this." };
  try {
    const results = await orders.pushToErp(session.org.key, roundId, approved, session.user.id);
    refresh();
    return { results };
  } catch (error) {
    if (!(error instanceof service.OrderingError || error instanceof ConnectorError)) console.error("Creating orders in Business Central failed", error);
    return { error: message(error) };
  }
}

// ─── AI-written drafts (D-120): back to the template, or a rewrite with an instruction ─

export async function restoreTemplateAction(id: string): Promise<Partial<Fail>> {
  return run((orgKey) => mail.useTemplate(orgKey, id));
}

export async function rewriteDraftAction(id: string, instruction: string): Promise<Partial<Fail>> {
  return run((orgKey) => mail.rewriteDraft(orgKey, id, instruction));
}
