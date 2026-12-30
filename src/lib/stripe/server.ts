import Stripe from "stripe";
import { queuePaymentFailed } from "@/lib/email/billing";
import { PERIODS, type Period } from "@/lib/saas/plans";
import * as store from "@/lib/saas/store";
import { isLive, legacyPriceId, lookupKey, neverPaid, PAID_PLANS, planOfPrice, type PaidPlan } from "./plans";

// Server-only Stripe access. Secret keys never reach the browser: the client only gets
// the publishable key and a Checkout Session client secret.

let client: Stripe | undefined;

export function getStripe(): Stripe | undefined {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return undefined;
  // STRIPE_API_BASE is for tests only: a stand-in for Stripe (fixtures/mock-stripe.ts).
  const base = process.env.STRIPE_API_BASE ? new URL(process.env.STRIPE_API_BASE) : undefined;
  client ??= new Stripe(key, {
    appInfo: { name: "Sawwi" },
    ...(base ? { host: base.hostname, port: Number(base.port), protocol: base.protocol === "http:" ? ("http" as const) : ("https" as const) } : {}),
  });
  return client;
}

// ─── What can be bought ──────────────────────────────────────────────────

/** A price as Stripe charges it. `amount` is in the currency's minor unit. */
export type Offer = { plan: PaidPlan; period: Period; priceId: string; amount: number; currency: string };

const OFFERS_TTL = 5 * 60_000;
let offers: { at: number; list: Offer[] } | undefined;

/**
 * The plans and periods that can be paid by card right now: keys are set and Stripe has the price.
 * Kept for five minutes. Whatever is missing is left out, and the plan falls back to a request.
 */
export async function cardOffers(now = Date.now()): Promise<Offer[]> {
  const stripe = getStripe();
  if (!stripe || !process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY) return [];
  if (offers && now - offers.at < OFFERS_TTL) return offers.list;
  try {
    const wanted = PAID_PLANS.flatMap((plan) => PERIODS.map((period) => ({ plan, period, key: lookupKey(plan, period) })));
    const { data } = await stripe.prices.list({ lookup_keys: wanted.map((w) => w.key), active: true, limit: 10 });
    const list: Offer[] = [];
    for (const { plan, period, key } of wanted) {
      let price = data.find((p) => p.lookup_key === key);
      const legacy = period === "month" && !price ? legacyPriceId(plan) : undefined;
      if (legacy) price = await stripe.prices.retrieve(legacy).catch(() => undefined);
      if (price?.active && price.unit_amount !== null) list.push({ plan, period, priceId: price.id, amount: price.unit_amount, currency: price.currency });
    }
    offers = { at: now, list };
    return list;
  } catch (error) {
    console.error("Couldn't read prices from Stripe", error);
    return offers?.list ?? [];
  }
}

export async function offerFor(plan: PaidPlan, period: Period): Promise<Offer | undefined> {
  return (await cardOffers()).find((o) => o.plan === plan && o.period === period);
}

// ─── Customers and subscriptions ─────────────────────────────────────────

/** One Stripe Customer per workspace, created on first checkout. */
export async function ensureCustomer(org: store.Org, user: store.User): Promise<string> {
  if (org.stripeCustomerId) return org.stripeCustomerId;
  const stripe = getStripe()!;
  const customer = await stripe.customers.create({
    email: user.email,
    name: org.name,
    metadata: { orgId: org.id, orgKey: org.key },
  });
  return store.setStripeCustomer(org.id, customer.id);
}

const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

/**
 * Re-reads a subscription from Stripe and applies it to its workspace. Safe to call repeatedly and
 * in any order. Another product's subscriptions (shared Stripe account) match no workspace and are ignored.
 */
export async function syncSubscription(subscriptionId: string): Promise<store.Org | undefined> {
  const stripe = getStripe();
  if (!stripe) return undefined;
  const sub = await stripe.subscriptions.retrieve(subscriptionId);
  const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const org = (sub.metadata.orgId && await store.getOrg(sub.metadata.orgId)) || await store.getOrgByStripeCustomer(customerId);
  if (!org) return undefined;
  if (neverPaid(sub.status)) return org;
  const live = isLive(sub.status);
  // Only the subscription the workspace runs on can end its plan: a late event about an older one
  // must not end the card or bank transfer plan that replaced it.
  if (!live && !(org.stripeSubscriptionId === sub.id && isLive(org.subscriptionStatus))) return org;

  const item = sub.items.data[0];
  const sold = planOfPrice(item?.price);
  // Someone is paying for something we can't name: say so, so Stripe retries, instead of taking their plan away.
  if (live && !sold) throw new Error(`Subscription ${sub.id} has no Sawwi plan price (${item?.price.id ?? "no items"}).`);

  // A failed renewal has already moved to the new period, so its start is when payment was due.
  const pastDueSince = sub.status === "past_due" ? iso(item!.current_period_start) : undefined;
  await store.applySubscription(org.id, {
    id: sub.id,
    status: sub.status,
    plan: live ? sold!.plan : "free",
    period: live ? sold!.period : undefined,
    currentPeriodEnd: item ? iso(item.current_period_end) : undefined,
    cancelAt: live ? (sub.cancel_at ? iso(sub.cancel_at) : sub.cancel_at_period_end && item ? iso(item.current_period_end) : undefined) : undefined,
    pastDueSince,
  });
  if (!org.stripeCustomerId) await store.setStripeCustomer(org.id, customerId);
  const updated = await store.getOrg(org.id);
  if (updated && pastDueSince) await queuePaymentFailed(updated);
  return updated;
}

/**
 * Moves a running subscription to another plan or period. Stripe charges or credits the difference
 * at once, and refuses the whole change when the card is declined.
 */
export async function changeSubscription(subscriptionId: string, offer: Offer): Promise<store.Org | undefined> {
  const stripe = getStripe()!;
  const sub = await stripe.subscriptions.retrieve(subscriptionId);
  const item = sub.items.data[0];
  if (!item) throw new Error(`Subscription ${sub.id} has no items.`);
  // Picking a plan again also takes back a cancellation. Stripe keeps those in one of two fields.
  const keep = sub.cancel_at && !sub.cancel_at_period_end ? { cancel_at: "" as const } : { cancel_at_period_end: false };
  await stripe.subscriptions.update(sub.id, {
    items: [{ id: item.id, price: offer.priceId, quantity: 1 }],
    proration_behavior: "always_invoice",
    payment_behavior: "error_if_incomplete",
    metadata: { ...sub.metadata, plan: offer.plan },
    ...keep,
  });
  return syncSubscription(sub.id);
}

/**
 * Sawwi's own billing page settings in the shared Stripe account (made by scripts/stripe-setup.mts):
 * cards, invoices and cancelling. Plans are changed in Sawwi. Undefined: the account's default page.
 */
export async function portalConfiguration(): Promise<string | undefined> {
  const { data } = await getStripe()!.billingPortal.configurations.list({ active: true, limit: 100 });
  return data.find((c) => c.metadata?.sawwi === "1")?.id;
}

/** Where Stripe should send people back to. Prefers an explicit app URL over request headers. */
export function appOrigin(headers: Headers): string {
  const configured = process.env.APP_URL?.replace(/\/$/, "");
  if (configured) return configured;
  const host = headers.get("x-forwarded-host") ?? headers.get("host") ?? "localhost:3000";
  const proto = headers.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}
