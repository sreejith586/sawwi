"use server";

import { refresh } from "next/cache";
import { CaptureError } from "@/lib/automation/purchase-invoices/service";
import * as mail from "@/lib/automation/supplier-ordering/mail";
import { OrderingError } from "@/lib/automation/supplier-ordering/service";
import { ConnectorError } from "@/lib/connectors/types";
import * as inbox from "@/lib/inbox/inbox";
import { InboxError } from "@/lib/inbox/mailbox";
import { canRun, getCurrentSession } from "@/lib/saas/session";

// The Inbox (D-121). Every action works on the signed-in user's own mailbox (D-115); sending stays
// in Approve and send (actions/supplier-ordering.ts). Viewers can't pull, send on or write.

type Fail = { error?: string };
const known = (error: unknown) => error instanceof InboxError || error instanceof OrderingError || error instanceof ConnectorError || error instanceof CaptureError;
const message = (error: unknown) => (known(error) ? (error as Error).message : "Something went wrong. Try again.");

async function editor() {
  const session = await getCurrentSession();
  return session && canRun(session.access) ? session : undefined;
}

async function run<T>(fn: (orgKey: string, userId: string, s: NonNullable<Awaited<ReturnType<typeof editor>>>) => Promise<T>): Promise<{ result?: T } & Fail> {
  const session = await editor();
  if (!session) return { error: "Viewers can't change this." };
  try {
    const result = await fn(session.org.key, session.user.id, session);
    refresh();
    return { result };
  } catch (error) {
    if (!known(error)) console.error("Inbox action failed", error);
    return { error: message(error) };
  }
}

export const pullInboxAction = async () => run((orgKey, userId) => inbox.pullMailbox(orgKey, userId, "manual"));
export const retryMissAction = async (item: string) => run((orgKey, userId) => inbox.retryMiss(orgKey, userId, item));
export const retryAllMissesAction = async () => run((orgKey, userId) => inbox.retryAllMisses(orgKey, userId));
export const sendToAction = async (messageId: string, destination: string, attachment: string) => run((orgKey, userId) => inbox.sendTo(orgKey, userId, messageId, destination, attachment));
export const findEmailsAction = async (q: { from?: string; subject?: string; text?: string; after?: string; before?: string }) => run((orgKey, userId) => inbox.findEmails(orgKey, userId, q));
export const pullThisInAction = async (threadId: string, as: inbox.PullInAs) => run((orgKey, userId) => inbox.pullThisIn(orgKey, userId, threadId, as));
export const addSenderToSupplierAction = async (supplierId: string, email: string) => run((orgKey) => inbox.addSenderToSupplier(orgKey, supplierId, email));
export const addSenderToRulesAction = async (kind: "courier" | "marketplace" | "contact", who: string) => run((orgKey) => inbox.addSenderToRules(orgKey, kind, who).then(() => undefined));
export const dismissThreadAction = async (threadId: string) => run((orgKey, userId) => inbox.setThread(orgKey, userId, threadId, { dismiss: true }));
export const keepThreadAction = async (threadId: string, as: inbox.PullInAs) => run((orgKey, userId) => inbox.setThread(orgKey, userId, threadId, { keep: as }));
export const saveInboxRulesAction = async (rules: Record<string, string | boolean>) => run((orgKey) => inbox.saveRules(orgKey, rules).then(() => undefined));
export const newEmailAction = async (to: { supplierId?: string; address?: string }, subject: string) =>
  run((orgKey, userId, s) => mail.draftNewEmail(orgKey, to, subject, { name: s.user.name, workspace: s.org.name, userId }).then((d) => d.id));
