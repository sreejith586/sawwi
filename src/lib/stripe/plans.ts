import type { Period, PlanId } from "@/lib/saas/plans";

// Which Stripe price sells which Sawwi plan (pure). Prices are found in Stripe by lookup key
// (`sawwi_starter_month`), made by scripts/stripe-setup.mts, so no ids are copied around (D-127).
// The Stripe account is shared with another product: only keys starting with `sawwi_` are ours.

export type PaidPlan = Extract<PlanId, "starter" | "growth">;
export const PAID_PLANS: PaidPlan[] = ["starter", "growth"];
export const isPaidPlan = (p: unknown): p is PaidPlan => PAID_PLANS.includes(p as PaidPlan);

type Env = Record<string, string | undefined>;

export const lookupKey = (plan: PaidPlan, period: Period) => `sawwi_${plan}_${period}`;

const LEGACY_ENV: Record<PaidPlan, string> = { starter: "STRIPE_PRICE_STARTER", growth: "STRIPE_PRICE_GROWTH" };

/**
 * The monthly Price ID set by hand before lookup keys existed. Still used when Stripe has no price
 * with our key, and to recognise subscriptions bought with it. Only a real Price ID (`price_…`)
 * counts: an amount such as "399" pasted into the variable made every checkout fail (D-100).
 */
export function legacyPriceId(plan: PaidPlan, env: Env = process.env): string | undefined {
  const value = env[LEGACY_ENV[plan]]?.trim();
  if (!value) return undefined;
  if (!/^price_[A-Za-z0-9]+$/.test(value)) {
    console.error(`${LEGACY_ENV[plan]} must be a Stripe Price ID (price_…). It isn't, so it's ignored.`);
    return undefined;
  }
  return value;
}

export type PriceLike = { id: string; lookup_key?: string | null; metadata?: Record<string, string> | null; recurring?: { interval: string } | null };

/**
 * The plan and period a Stripe price sells. The metadata stays on a price after its lookup key has
 * moved to a newer one, so people who subscribed at an older price are still recognised.
 */
export function planOfPrice(price: PriceLike | undefined, env: Env = process.env): { plan: PaidPlan; period: Period } | undefined {
  if (!price) return undefined;
  const m = /^sawwi_(starter|growth)_(month|year)$/.exec(price.metadata?.sawwi_key ?? price.lookup_key ?? "");
  if (m) return { plan: m[1] as PaidPlan, period: m[2] as Period };
  const plan = PAID_PLANS.find((p) => legacyPriceId(p, env) === price.id);
  return plan && { plan, period: price.recurring?.interval === "year" ? "year" : "month" };
}

/**
 * Statuses that keep the paid plan. past_due keeps it while Stripe retries the card, for two weeks
 * at most (effectivePlan). Anything else that was once paid drops to Free (D-99).
 */
const LIVE = new Set(["active", "trialing", "past_due"]);
export const isLive = (status: string | undefined) => status !== undefined && LIVE.has(status);

/** A first payment that hasn't gone through: nothing was bought, so the workspace's plan stays as it is. */
export const neverPaid = (status: string) => status === "incomplete" || status === "incomplete_expired";

export const SUBSCRIPTION_LABELS: Record<string, string> = {
  active: "Active",
  trialing: "Trialing",
  past_due: "Payment failed, retrying",
  unpaid: "Unpaid",
  canceled: "Canceled",
  incomplete: "Awaiting payment",
  incomplete_expired: "Expired",
  paused: "Paused",
};
