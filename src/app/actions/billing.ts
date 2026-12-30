"use server";

import { refresh } from "next/cache";
import { isDemoOrg } from "@/lib/demo/demo";
import { queuePlanRequest } from "@/lib/email/billing";
import { sendSoon } from "@/lib/email/queue";
import { isPeriod, planById, tooSmall } from "@/lib/saas/plans";
import { canManageTeam, getCurrentSession } from "@/lib/saas/session";
import { createUpgradeRequest, memberCount } from "@/lib/saas/store";
import { hasSubscription } from "@/lib/stripe/checkout";
import { isPaidPlan } from "@/lib/stripe/plans";

/** Asks for Enterprise, or for an invoice to pay a plan by bank transfer. A superadmin switches it on. */
export async function requestPlan(plan: string, period?: string): Promise<{ error?: string }> {
  const session = await getCurrentSession();
  if (!session || !canManageTeam(session.access)) return { error: "Only workspace owners and admins can change the plan." };
  if (isDemoOrg(session.org.key)) return { error: "The live demo has no plan to change." };
  // Free needs no request: a trial lands on it when it ends, and a cancelled subscription drops to it (D-99).
  if (plan === "free") return { error: "There's nothing to request: workspaces move to Free when a trial ends or a subscription is cancelled." };
  if (plan !== "enterprise" && !isPaidPlan(plan)) return { error: "Unknown plan." };
  if (isPaidPlan(plan)) {
    if (!isPeriod(period)) return { error: "Choose monthly or yearly." };
    if (hasSubscription(session.org)) return { error: "This workspace pays by card. Cancel the card subscription in Manage billing first." };
    const small = tooSmall(planById(plan), await memberCount(session.org));
    if (small) return { error: small };
  }
  const request = await createUpgradeRequest(session.org.id, session.user.id, plan, isPaidPlan(plan) && isPeriod(period) ? period : undefined);
  sendSoon(await queuePlanRequest(request, session.org, session.user));
  refresh();
  return {};
}
