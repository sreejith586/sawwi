import type Stripe from "stripe";
import { isDemoOrg } from "@/lib/demo/demo";
import { planById, tooSmall, type Period } from "@/lib/saas/plans";
import { canManageTeam, getCurrentSession, type CurrentSession } from "@/lib/saas/session";
import { getSettings, memberCount, type Org } from "@/lib/saas/store";
import { isLive, isPaidPlan } from "./plans";
import { offerFor, type Offer } from "./server";

export type Purchase = { session: CurrentSession; offer: Offer };

/** Whether this user can buy this plan by card right now, or why not (shared by the page and the actions). */
export async function purchase(plan: string, period: Period): Promise<Purchase | { blocked: string }> {
  const session = await getCurrentSession();
  if (!session) return { blocked: "Log in to subscribe." };
  if (!canManageTeam(session.access)) return { blocked: "Only workspace owners and admins can change the plan." };
  if (isDemoOrg(session.org.key)) return { blocked: "The live demo has no plan to pay for. Create your own workspace first." };
  if (!isPaidPlan(plan)) return { blocked: "This plan can't be bought online. Talk to us instead." };
  if (!(await getSettings()).paywallEnabled) return { blocked: "Paid plans aren't open yet. Sawwi is free during early access." };
  const small = tooSmall(planById(plan), await memberCount(session.org));
  if (small) return { blocked: small };
  const offer = await offerFor(plan, period);
  if (!offer) return { blocked: "Card payments aren't set up for this plan yet." };
  return { session, offer };
}

export const hasSubscription = (org: Org) => Boolean(org.stripeSubscriptionId) && isLive(org.subscriptionStatus);

/** Stripe needs the trial to end at least 48 hours from now; the hour is for people who take their time paying. */
const MIN_TRIAL_MS = 49 * 3_600_000;

/** Someone who picks a plan during the trial keeps the days they have left: the first charge comes after it. */
export function trialEndFor(org: Pick<Org, "plan" | "trialEndsAt">, now = Date.now()): Date | undefined {
  const end = new Date(org.trialEndsAt);
  return org.plan === "trial" && end.getTime() - now > MIN_TRIAL_MS ? end : undefined;
}

export function sessionParams(p: Purchase, customer: string, origin: string, now = Date.now()): Stripe.Checkout.SessionCreateParams {
  const { session, offer } = p;
  const metadata = { orgId: session.org.id, plan: offer.plan, period: offer.period, userId: session.user.id };
  const trialEnd = trialEndFor(session.org, now);
  return {
    ui_mode: "embedded_page",
    mode: "subscription",
    customer,
    client_reference_id: session.org.id,
    line_items: [{ price: offer.priceId, quantity: 1 }],
    // A filter on the payment methods enabled in the Stripe Dashboard: Link must be on there too.
    allowed_payment_method_types: ["card", "link"],
    billing_address_collection: "auto",
    customer_update: { address: "auto", name: "auto" },
    allow_promotion_codes: true,
    metadata,
    subscription_data: { metadata, ...(trialEnd ? { trial_end: Math.floor(trialEnd.getTime() / 1000) } : {}) },
    return_url: `${origin}/checkout/return?session_id={CHECKOUT_SESSION_ID}`,
  };
}
