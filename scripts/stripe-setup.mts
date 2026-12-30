// Prepares a Stripe account for Sawwi: a price for each plan and period, Sawwi's own billing page
// settings, and the webhook. Run it yourself with your own key; CI and the app never run it.
//
//   STRIPE_SECRET_KEY=sk_... SITE_URL=https://sawwiapp.ai pnpm dlx tsx scripts/stripe-setup.mts            # only shows what it would do
//   STRIPE_SECRET_KEY=sk_... SITE_URL=https://sawwiapp.ai pnpm dlx tsx scripts/stripe-setup.mts --apply    # does it
//
// Safe to run again: it only adds what's missing. When a price in src/lib/saas/plans.ts changed, it
// makes a new Stripe price and moves our name to it; running subscriptions keep the old price.
// The Stripe account may be shared with another product, so it only touches things named sawwi_*,
// the prices in STRIPE_PRICE_STARTER / STRIPE_PRICE_GROWTH (set those to reuse what's there), and
// the webhook at SITE_URL. --no-webhook leaves the webhook out.
import Stripe from "stripe";
import { setupStripe } from "@/lib/stripe/setup";

const key = process.env.STRIPE_SECRET_KEY;
const site = (process.env.SITE_URL ?? "").replace(/\/$/, "");
const apply = process.argv.includes("--apply");
if (!key || !/^https?:\/\//.test(site)) {
  console.error("Set STRIPE_SECRET_KEY and SITE_URL (the public address of the app).");
  process.exit(1);
}
console.log(`${key.includes("_live_") ? "LIVE Stripe account" : "Stripe test mode"}. ${apply ? "Making changes." : "Showing only; add --apply to do it."}`);
await setupStripe(new Stripe(key), { site, apply, webhook: !process.argv.includes("--no-webhook"), log: console.log });
console.log("Done.");
