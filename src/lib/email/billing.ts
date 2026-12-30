import { isDemoOrg } from "@/lib/demo/demo";
import { GRACE_DAYS, planById, priceText } from "@/lib/saas/plans";
import * as store from "@/lib/saas/store";
import { queueEmail } from "./queue";

// Billing email (D-127): the trial is ending or has ended, a plan paid by transfer is due, a card
// payment failed, and (to superadmins) someone asked for a plan. They go to the people who handle
// the plan, whatever their email settings. Each key names the event and the person, so a message
// is sent once however many sweeps or Stripe events see it.

const DAY = 86_400_000;

type Stage = "week" | "day" | "ended";

/** Which notice is due, if any. An end more than two days ago is old news: nothing is sent. */
export function stageFor(endsAt: string, now: number): Stage | undefined {
  const left = new Date(endsAt).getTime() - now;
  if (left <= -2 * DAY || left > 7 * DAY) return undefined;
  return left <= 0 ? "ended" : left <= DAY ? "day" : "week";
}

export async function queueBillingNotices(now: Date): Promise<{ queued: number }> {
  if (!(await store.getSettings()).paywallEnabled) return { queued: 0 };
  let queued = 0;
  for (const org of await store.orgsEndingBetween(new Date(now.getTime() - 2 * DAY), new Date(now.getTime() + 7 * DAY))) {
    if (isDemoOrg(org.key)) continue;
    const trial = org.plan === "trial";
    const endsAt = trial ? org.trialEndsAt : org.paidUntil!;
    const stage = stageFor(endsAt, now.getTime());
    // A short trial would start with a notice that it's ending: leave the first day alone.
    if (!stage || (trial && now.getTime() - new Date(org.createdAt).getTime() < DAY)) continue;
    for (const person of await store.billingContacts(org)) {
      const isNew = await queueEmail(
        `email:${trial ? "trial" : "transfer"}:${org.id}:${endsAt}:${stage}:${person.userId}`,
        {
          to: person.email,
          template: trial ? "trial" : "transfer",
          data: { name: person.name, workspace: org.name, stage, endsAt, plan: planById(org.plan).name },
        },
        now,
      );
      if (isNew) queued++;
    }
  }
  return { queued };
}

/** One email per failed renewal and person, however many times Stripe retries the card. */
export async function queuePaymentFailed(org: store.Org): Promise<void> {
  if (!org.pastDueSince) return;
  const until = new Date(new Date(org.pastDueSince).getTime() + GRACE_DAYS * DAY).toISOString();
  for (const person of await store.billingContacts(org)) {
    await queueEmail(`email:payment-failed:${org.stripeSubscriptionId}:${org.pastDueSince}:${person.userId}`, {
      to: person.email,
      template: "payment_failed",
      data: { name: person.name, workspace: org.name, plan: planById(org.plan).name, until },
    });
  }
}

/** Tells the superadmins that someone wants a plan they have to switch on. Returns the job keys. */
export async function queuePlanRequest(request: store.UpgradeRequest, org: store.Org, by: store.User): Promise<string[]> {
  const keys: string[] = [];
  const plan = planById(request.plan);
  for (const to of new Set((process.env.SAWWI_SUPERADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean))) {
    const key = `email:plan-request:${request.id}:${to}`;
    await queueEmail(key, {
      to,
      template: "plan_request",
      data: { workspace: org.name, plan: plan.name, price: priceText(plan, request.period ?? "month"), requester: by.name, requesterEmail: by.email },
    });
    keys.push(key);
  }
  return keys;
}
