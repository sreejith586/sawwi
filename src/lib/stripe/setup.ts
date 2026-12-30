import type Stripe from "stripe";
import { PERIODS, planById, priceFor } from "@/lib/saas/plans";
import { legacyPriceId, lookupKey, PAID_PLANS } from "./plans";

// What a Stripe account needs for Sawwi. Run by scripts/stripe-setup.mts, never by the app.
// The account may be shared with another product: this only touches things named sawwi_*, the
// prices in STRIPE_PRICE_STARTER / STRIPE_PRICE_GROWTH, and the webhook at `site`.

const EVENTS: Stripe.WebhookEndpointCreateParams.EnabledEvent[] = [
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
  "invoice.paid",
  "invoice.payment_failed",
];

export type SetupOptions = { site: string; apply: boolean; webhook: boolean; log: (line: string) => void };

export async function setupStripe(stripe: Stripe, { site, apply, webhook, log }: SetupOptions) {
  /** Says what's missing, and makes it only with --apply. */
  async function make(what: string, fn: () => Promise<unknown>) {
    log(`+ ${what}`);
    if (apply) await fn();
  }

  for (const planId of PAID_PLANS) {
    const plan = planById(planId);
    const legacyId = legacyPriceId(planId);
    const legacy = legacyId ? await stripe.prices.retrieve(legacyId) : undefined;
    let productId = legacy ? (typeof legacy.product === "string" ? legacy.product : legacy.product.id) : `sawwi_${planId}`;

    if (!legacy) {
      const found = await stripe.products.retrieve(productId).catch((e: { code?: string }) => {
        if (e.code !== "resource_missing") throw e;
      });
      if (!found) await make(`product Sawwi ${plan.name}`, async () => (productId = (await stripe.products.create({ id: productId, name: `Sawwi ${plan.name}` })).id));
    }

    for (const period of PERIODS) {
      const name = lookupKey(planId, period);
      const amount = priceFor(plan.monthly!, period) * 100;
      const { data } = await stripe.prices.list({ lookup_keys: [name], active: true, limit: 1 });
      const now = data[0];
      if (now?.unit_amount === amount && now.currency === "aed") {
        log(`  price ${name} is there: AED ${amount / 100}`);
        continue;
      }
      const named = { lookup_key: name, transfer_lookup_key: true, metadata: { sawwi_key: name } };
      const reuse = !now && legacy?.active && legacy.unit_amount === amount && legacy.currency === "aed" && legacy.recurring?.interval === period && legacy.recurring.interval_count === 1;
      if (reuse) await make(`name the existing price ${legacy.id} ${name}`, () => stripe.prices.update(legacy.id, named));
      else {
        await make(`price ${name}: AED ${amount / 100}${now ? ` (was ${(now.unit_amount ?? 0) / 100} ${now.currency})` : ""}`, () =>
          stripe.prices.create({ product: productId, currency: "aed", unit_amount: amount, recurring: { interval: period }, ...named }),
        );
      }
    }
  }

  const portals = await stripe.billingPortal.configurations.list({ active: true, limit: 100 });
  if (portals.data.some((c) => c.metadata?.sawwi === "1")) log("  billing page settings are there");
  else {
    await make("Sawwi's billing page: card, invoices and cancelling", () =>
      stripe.billingPortal.configurations.create({
        metadata: { sawwi: "1" },
        features: {
          invoice_history: { enabled: true },
          payment_method_update: { enabled: true },
          customer_update: { enabled: true, allowed_updates: ["name", "email", "address", "tax_id"] },
          subscription_cancel: { enabled: true, mode: "at_period_end" },
        },
      }),
    );
  }

  if (webhook) {
    const url = `${site}/api/stripe/webhook`;
    const hook = (await stripe.webhookEndpoints.list({ limit: 100 })).data.find((h) => h.url === url);
    if (!hook) {
      await make(`webhook ${url}`, async () => {
        const made = await stripe.webhookEndpoints.create({ url, enabled_events: EVENTS });
        log(`  Put this in Vercel as STRIPE_WEBHOOK_SECRET, then redeploy: ${made.secret}`);
      });
    } else {
      const missing = hook.enabled_events.includes("*") ? [] : EVENTS.filter((e) => !hook.enabled_events.includes(e));
      if (missing.length === 0) log("  webhook is there");
      else await make(`webhook events: ${missing.join(", ")}`, () => stripe.webhookEndpoints.update(hook.id, { enabled_events: [...(hook.enabled_events as typeof EVENTS), ...missing] }));
    }
  }
}
