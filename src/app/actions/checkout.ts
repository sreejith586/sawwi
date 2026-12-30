"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type Stripe from "stripe";
import { isPeriod, planById } from "@/lib/saas/plans";
import { canManageTeam, getCurrentSession } from "@/lib/saas/session";
import { hasSubscription, purchase, sessionParams } from "@/lib/stripe/checkout";
import { appOrigin, changeSubscription, ensureCustomer, getStripe, portalConfiguration } from "@/lib/stripe/server";

/**
 * Creates an embedded Checkout Session for a plan and returns its client secret.
 * Offers card (which includes Apple Pay / Google Pay) and Link, Stripe's one-click wallet.
 * The price comes from Stripe by our own name for it, never from the client.
 */
export type CheckoutResult = { clientSecret?: string; error?: string };

export async function createCheckoutSession(plan: string, period: string): Promise<CheckoutResult> {
  if (!isPeriod(period)) return { error: "Choose monthly or yearly." };
  const p = await purchase(plan, period);
  if ("blocked" in p) return { error: p.blocked };
  if (hasSubscription(p.session.org)) return { error: "This workspace already has a subscription. Switch plans in Plan & billing." };

  try {
    const stripe = getStripe()!;
    const customer = await ensureCustomer(p.session.org, p.session.user);
    // Close payment forms left open in other tabs, so nobody pays twice.
    const open = await stripe.checkout.sessions.list({ customer, status: "open", limit: 20 });
    await Promise.all(open.data.map((s) => stripe.checkout.sessions.expire(s.id).catch(() => undefined)));
    const checkout = await stripe.checkout.sessions.create(sessionParams(p, customer, appOrigin(await headers())));
    return checkout.client_secret ? { clientSecret: checkout.client_secret } : { error: "Stripe didn't return a checkout session. Try again." };
  } catch (error) {
    console.error("Stripe checkout session failed", error);
    return { error: "We couldn't reach the payment provider. Try again in a moment." };
  }
}

/** Switches a workspace that already pays by card to another plan or period. */
export async function switchPlan(plan: string, period: string): Promise<{ error?: string; done?: string }> {
  if (!isPeriod(period)) return { error: "Choose monthly or yearly." };
  const p = await purchase(plan, period);
  if ("blocked" in p) return { error: p.blocked };
  if (!hasSubscription(p.session.org)) return { error: "This workspace has no card subscription to change." };
  try {
    await changeSubscription(p.session.org.stripeSubscriptionId!, p.offer);
  } catch (error) {
    console.error("Changing the subscription failed", error);
    const e = error as Partial<Stripe.errors.StripeError>;
    if (e.type === "StripeCardError") return { error: "Your card was declined, so nothing was changed. Update it in Manage billing and try again." };
    return { error: "We couldn't confirm the change with the payment provider. Reload this page to see your plan before trying again." };
  }
  refresh();
  return { done: `You're on ${planById(plan).name}, billed ${period === "year" ? "yearly" : "monthly"}.` };
}

/** Stripe's hosted billing page: update the card, download invoices, cancel. */
export async function openBillingPortal() {
  const session = await getCurrentSession();
  if (!session || !canManageTeam(session.access)) redirect("/settings/billing");
  const stripe = getStripe();
  if (!stripe || !session.org.stripeCustomerId) redirect("/settings/billing");
  const configuration = await portalConfiguration();
  const portal = await stripe.billingPortal.sessions.create({
    customer: session.org.stripeCustomerId,
    return_url: `${appOrigin(await headers())}/settings/billing`,
    ...(configuration ? { configuration } : {}),
  });
  redirect(portal.url);
}
