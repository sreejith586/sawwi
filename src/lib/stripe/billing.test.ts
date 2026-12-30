import Stripe from "stripe";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/lib/db";
import { queueBillingNotices, stageFor } from "@/lib/email/billing";
import { renderEmail } from "@/lib/email/templates";
import { effectivePlan, entitlement, planById, priceText, tooSmall } from "@/lib/saas/plans";
import type { CurrentSession } from "@/lib/saas/session";
import * as store from "@/lib/saas/store";
import { addPeriod, paidUntilAfter } from "@/lib/saas/transfer";
import { startMockStripe, type MockStripe } from "./fixtures/mock-stripe";
import { setupStripe } from "./setup";

// Billing end to end against a stand-in for Stripe (D-127): checkout, the webhook, switching plans,
// failed renewals, bank transfer, the emails and the setup script.

let who: CurrentSession | undefined;
vi.mock("@/lib/saas/session", () => ({ getCurrentSession: async () => who, canManageTeam: (a: string) => a === "owner" || a === "admin" }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "localhost:3000" }) }));
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("next/server", async (original) => ({ ...(await original<object>()), after: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));

const DAY = 86_400_000;
let mock: MockStripe;

beforeAll(async () => {
  mock = await startMockStripe();
  vi.stubEnv("STRIPE_API_BASE", mock.url);
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_mock");
  vi.stubEnv("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "pk_test_mock");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_mock");
  vi.stubEnv("SAWWI_SUPERADMIN_EMAILS", "boss@example.com");
  vi.stubEnv("STRIPE_PRICE_STARTER", "");
  vi.stubEnv("STRIPE_PRICE_GROWTH", "");
  for (const [plan, amount] of [["starter", 39_900], ["growth", 99_900]] as const) {
    for (const interval of ["month", "year"]) {
      const name = `sawwi_${plan}_${interval}`;
      mock.addPrice({ currency: "aed", unit_amount: interval === "year" ? amount * 10 : amount, recurring: { interval }, lookup_key: name, metadata: { sawwi_key: name } });
    }
  }
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await mock.stop();
});
beforeEach(() => store.setSetting("paywallEnabled", true));

let n = 0;
async function workspace(trialDays: number) {
  const org = await store.createOrg(`Billing Co ${++n}`, trialDays);
  const user = await store.createUser(`owner${n}@example.com`, "Owner Person", "x");
  await store.addMembership(org.id, user.id, "owner");
  const signIn = async () => void (who = { user, org: (await store.getOrg(org.id))!, access: "owner", role: "owner", isSuperadmin: false });
  await signIn();
  return { org, user, signIn, now: async () => (await store.getOrg(org.id))! };
}
const actions = () => import("@/app/actions/checkout");
const sessionOf = (secret: string) => secret.replace("_secret_mock", "");

async function webhook(type: string, object: object) {
  const { POST } = await import("@/app/api/stripe/webhook/route");
  const payload = JSON.stringify({ id: "evt", object: "event", type, data: { object } });
  const signature = new Stripe("sk_test_mock").webhooks.generateTestHeaderString({ payload, secret: "whsec_mock" });
  return POST(new Request("http://localhost/api/stripe/webhook", { method: "POST", body: payload, headers: { "stripe-signature": signature } }));
}

/** A workspace on Starter, paid monthly by card. */
async function subscribed(trialDays = -1) {
  const w = await workspace(trialDays);
  const { clientSecret } = await (await actions()).createCheckoutSession("starter", "month");
  const sub = mock.pay(sessionOf(clientSecret!));
  expect((await webhook("customer.subscription.created", sub)).status).toBe(200);
  await w.signIn();
  return { ...w, sub };
}
const emailsFor = async (like: string) => (await getDb().all<{ key: string }>("SELECT key FROM jobs WHERE kind = 'send_email' AND key LIKE ?", like)).map((j) => j.key);

describe("checkout", () => {
  it("sells a year at ten months, and closes forms left open in other tabs", async () => {
    const w = await workspace(-1);
    const { createCheckoutSession } = await actions();
    const first = sessionOf((await createCheckoutSession("growth", "month")).clientSecret!);
    await w.signIn(); // the next request
    const second = sessionOf((await createCheckoutSession("growth", "year")).clientSecret!);
    expect(mock.db.sessions.get(first)!.status).toBe("expired");
    const s = mock.db.sessions.get(second)!;
    expect(mock.db.prices.get(s.line_items[0].price)).toMatchObject({ unit_amount: 999_000, lookup_key: "sawwi_growth_year" });
    expect(s.subscription_data.trial_end).toBeUndefined();
    expect([...mock.db.customers.values()].filter((c) => c.metadata.orgId === w.org.id)).toHaveLength(1);

    await webhook("customer.subscription.created", mock.pay(second));
    expect(await w.now()).toMatchObject({ plan: "growth", billingPeriod: "year", subscriptionStatus: "active" });
    await w.signIn();
    expect((await createCheckoutSession("growth", "year")).error).toMatch(/already has a subscription/);
  });

  it("keeps the trial days left when a plan is picked during the trial", async () => {
    const w = await workspace(10);
    const { clientSecret } = await (await actions()).createCheckoutSession("starter", "month");
    const s = mock.db.sessions.get(sessionOf(clientSecret!))!;
    expect(Number(s.subscription_data.trial_end)).toBe(Math.floor(new Date(w.org.trialEndsAt).getTime() / 1000));
    await webhook("customer.subscription.created", mock.pay(s.id));
    expect(await w.now()).toMatchObject({ plan: "starter", subscriptionStatus: "trialing" });
  });

  it("charges at once when the trial has under two days left, which Stripe can't defer", async () => {
    await workspace(1);
    const { clientSecret } = await (await actions()).createCheckoutSession("starter", "month");
    expect(mock.db.sessions.get(sessionOf(clientSecret!))!.subscription_data.trial_end).toBeUndefined();
  });

  it("refuses a plan too small for the team, viewers, and everything while the paywall is off", async () => {
    const w = await workspace(10);
    for (let i = 0; i < 3; i++) await store.addMembership(w.org.id, (await store.createUser(`m${n}-${i}@example.com`, "Mate", "x")).id, "editor");
    const { createCheckoutSession } = await actions();
    expect((await createCheckoutSession("starter", "month")).error).toBe("Starter includes 3 teammates and you have 4, counting pending invites. Remove 1 first.");
    expect((await createCheckoutSession("growth", "month")).clientSecret).toBeDefined();
    expect((await createCheckoutSession("enterprise", "month")).error).toMatch(/can't be bought online/);
    who = { ...who!, access: "viewer", role: "viewer" };
    expect((await createCheckoutSession("growth", "month")).error).toMatch(/owners and admins/);
    who = { ...who!, access: "owner", role: "owner" };
    await store.setSetting("paywallEnabled", false);
    expect((await createCheckoutSession("growth", "month")).error).toMatch(/aren't open yet/);
  });
});

describe("a running subscription", () => {
  it("switches plan and period on the same subscription", async () => {
    const w = await subscribed();
    const { switchPlan } = await actions();
    expect(await switchPlan("growth", "year")).toEqual({ done: "You're on Growth, billed yearly." });
    expect(await w.now()).toMatchObject({ plan: "growth", billingPeriod: "year", stripeSubscriptionId: w.sub.id });
    expect(mock.writes.at(-1)!.input).toMatchObject({ proration_behavior: "always_invoice", payment_behavior: "error_if_incomplete" });
  });

  it("changes nothing when the card is declined", async () => {
    const w = await subscribed();
    mock.declineNext();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await (await actions()).switchPlan("growth", "month")).error).toMatch(/card was declined, so nothing was changed/);
    err.mockRestore();
    expect((await w.now()).plan).toBe("starter");
  });

  it("shows a cancellation, takes it back, and drops to Free when it ends", async () => {
    const w = await subscribed();
    // Stripe's billing page writes a cancellation in either of two fields.
    const end = w.sub.items.data[0].current_period_end;
    for (const cancel of [{ cancel_at_period_end: true }, { cancel_at: end }]) {
      Object.assign(w.sub, cancel);
      await webhook("customer.subscription.updated", w.sub);
      expect(await w.now()).toMatchObject({ plan: "starter", cancelAt: new Date(end * 1000).toISOString() });
      await w.signIn();
      expect((await (await actions()).switchPlan("starter", "month")).error).toBeUndefined();
      expect((await w.now()).cancelAt).toBeUndefined();
    }
    w.sub.status = "canceled";
    await webhook("customer.subscription.deleted", w.sub);
    expect(await w.now()).toMatchObject({ plan: "free", subscriptionStatus: "canceled" });
  });

  it("keeps the plan for two weeks after a failed renewal, emails once, then moves to Free until it's paid", async () => {
    const w = await subscribed();
    const due = Math.floor(Date.now() / 1000) - 3600;
    Object.assign(w.sub, { status: "past_due" });
    Object.assign(w.sub.items.data[0], { current_period_start: due, current_period_end: due + 30 * 86_400 });
    await webhook("invoice.payment_failed", { parent: { subscription_details: { subscription: w.sub.id } } });
    await webhook("customer.subscription.updated", w.sub);
    const org = await w.now();
    expect(org.pastDueSince).toBe(new Date(due * 1000).toISOString());
    expect(effectivePlan(org, due * 1000 + 13 * DAY).id).toBe("starter");
    expect(effectivePlan(org, due * 1000 + 14 * DAY).id).toBe("free");
    expect(entitlement(await store.billingState(org), true, "schedule", due * 1000 + 15 * DAY)).toMatchObject({ ok: false, plan: "free" });
    expect(await emailsFor(`email:payment-failed:${w.sub.id}:%`)).toHaveLength(1);

    w.sub.status = "active";
    await webhook("customer.subscription.updated", w.sub);
    expect(effectivePlan(await w.now(), due * 1000 + 20 * DAY).id).toBe("starter");
  });

  it("isn't ended by late events about an older or never-paid subscription", async () => {
    const w = await subscribed(10);
    const old = { ...w.sub, id: "sub_old", status: "canceled" };
    mock.db.subscriptions.set(old.id, old);
    await webhook("customer.subscription.deleted", old);
    mock.db.subscriptions.set("sub_try", { ...w.sub, id: "sub_try", status: "incomplete_expired" });
    await webhook("customer.subscription.updated", { id: "sub_try" });
    expect(await w.now()).toMatchObject({ plan: "starter", stripeSubscriptionId: w.sub.id });
  });

  it("doesn't end a bank transfer plan when the old card subscription is mentioned again", async () => {
    const w = await subscribed();
    w.sub.status = "canceled";
    await webhook("customer.subscription.deleted", w.sub);
    await store.setOrgPlan(w.org.id, "growth", { period: "year", until: new Date(Date.now() + 300 * DAY).toISOString() });
    await webhook("customer.subscription.updated", w.sub);
    expect(await w.now()).toMatchObject({ plan: "growth", billingPeriod: "year" });
  });

  it("ignores another product's subscriptions in the shared Stripe account", async () => {
    const before = await store.listOrgsForAdmin();
    mock.db.subscriptions.set("sub_other", {
      id: "sub_other", object: "subscription", customer: "cus_other", status: "active", metadata: { group_id: "g1" }, cancel_at: null, cancel_at_period_end: false,
      items: { data: [{ id: "si", price: { id: "price_x", lookup_key: "procupal_team_month", metadata: {} }, current_period_start: 1, current_period_end: 2 }] },
    });
    expect((await webhook("customer.subscription.updated", { id: "sub_other" })).status).toBe(200);
    expect(await store.listOrgsForAdmin()).toEqual(before);
  });

  it("fails loudly, and leaves the plan alone, when someone pays a price it doesn't know", async () => {
    const w = await subscribed();
    w.sub.items.data[0].price = { id: "price_mystery", metadata: {}, lookup_key: null };
    await expect(webhook("customer.subscription.updated", w.sub)).rejects.toThrow(/no Sawwi plan price/);
    expect((await w.now()).plan).toBe("starter");
  });
});

describe("bank transfer", () => {
  it("records the period asked for and tells the superadmin", async () => {
    const w = await workspace(5);
    const { requestPlan } = await import("@/app/actions/billing");
    expect(await requestPlan("growth", "year")).toEqual({});
    const req = (await store.openRequestForOrg(w.org.id))!;
    expect(req).toMatchObject({ plan: "growth", period: "year" });
    expect(await emailsFor(`email:plan-request:${req.id}:%`)).toEqual([`email:plan-request:${req.id}:boss@example.com`]);
    expect((await requestPlan("growth")).error).toBe("Choose monthly or yearly.");
    expect((await requestPlan("free")).error).toBeDefined();
    expect(await requestPlan("enterprise")).toEqual({});
  });

  it("runs for the time paid, adds a renewal to it, and stops two weeks after it ran out", async () => {
    const w = await workspace(-1);
    const now = new Date("2027-01-31T08:00:00Z");
    const until = paidUntilAfter(w.org, "starter", "month", now);
    expect(until).toBe("2027-02-28T08:00:00.000Z");
    await store.setOrgPlan(w.org.id, "starter", { period: "month", until });
    const org = await w.now();
    expect(paidUntilAfter(org, "starter", "year", new Date("2027-02-20T00:00:00Z"))).toBe("2028-02-28T08:00:00.000Z");
    expect(paidUntilAfter(org, "growth", "month", new Date("2027-02-20T00:00:00Z"))).toBe("2027-03-20T00:00:00.000Z");
    expect(effectivePlan(org, Date.parse(until) + 13 * DAY).id).toBe("starter");
    expect(effectivePlan(org, Date.parse(until) + 15 * DAY).id).toBe("free");
    expect(addPeriod(new Date("2028-02-29T00:00:00Z"), "year").toISOString()).toBe("2029-02-28T00:00:00.000Z");
  });

  it("is dropped when they pay by card after all", async () => {
    const w = await workspace(-1);
    const { requestPlan } = await import("@/app/actions/billing");
    await requestPlan("growth", "year");
    const { clientSecret } = await (await actions()).createCheckoutSession("starter", "month");
    await webhook("customer.subscription.created", mock.pay(sessionOf(clientSecret!)));
    expect(await store.openRequestForOrg(w.org.id)).toBeUndefined();
  });

  it("isn't open to a workspace that already pays by card", async () => {
    await subscribed();
    const { requestPlan } = await import("@/app/actions/billing");
    expect((await requestPlan("growth", "month")).error).toMatch(/pays by card/);
  });
});

describe("billing emails", () => {
  it("picks the notice by time left", () => {
    const now = Date.parse("2027-01-10T00:00:00Z");
    const at = (days: number) => new Date(now + days * DAY).toISOString();
    expect([8, 6, 1, 0.5, 0, -1, -3].map((d) => stageFor(at(d), now))).toEqual([undefined, "week", "day", "day", "ended", "ended", undefined]);
  });

  it("sends each notice once per person, and none while the paywall is off", async () => {
    const w = await workspace(30);
    const at = (days: number) => new Date(Date.parse(w.org.trialEndsAt) + days * DAY);
    const like = `email:trial:${w.org.id}:%`;
    await store.setSetting("paywallEnabled", false);
    await queueBillingNotices(at(-5));
    expect(await emailsFor(like)).toEqual([]);
    await store.setSetting("paywallEnabled", true);
    for (const d of [-20, -5, -4, -0.5, 0.1, 1, 9]) await queueBillingNotices(at(d));
    expect((await emailsFor(like)).map((k) => k.split(":").at(-2)).sort()).toEqual(["day", "ended", "week"]);
  });

  it("renders every billing email", () => {
    const d = { name: "Sara Ali", workspace: "Test LLC", plan: "Growth", endsAt: "2027-01-10T00:00:00Z", until: "2027-01-24T00:00:00Z", stage: "week", price: "AED 9,990 / year", requester: "Sara", requesterEmail: "s@example.com" };
    expect(renderEmail("trial", d).subject).toBe("Your Sawwi trial ends on 10 January 2027");
    expect(renderEmail("trial", { ...d, stage: "ended" }).text).toContain("Free plan now");
    expect(renderEmail("transfer", d).text).toContain("paid until 10 January 2027");
    expect(renderEmail("payment_failed", d).text).toContain("by 24 January 2027");
    expect(renderEmail("plan_request", d).text).toContain("AED 9,990 / year");
  });
});

describe("prices", () => {
  it("shows both periods, and leaves plans without a price as they are", () => {
    expect(planById("starter").price).toBe("AED 399 / month");
    expect(priceText(planById("growth"), "year")).toBe("AED 9,990 / year");
    expect(priceText(planById("enterprise"), "year")).toBe("Talk to us");
    expect(tooSmall(planById("enterprise"), 500)).toBeUndefined();
  });
});

describe("scripts/stripe-setup.mts", () => {
  const run = async (m: MockStripe, apply: boolean) => {
    const lines: string[] = [];
    const at = new URL(m.url);
    const stripe = new Stripe("sk_test_mock", { host: at.hostname, port: Number(at.port), protocol: "http" });
    await setupStripe(stripe, { site: "https://sawwi.test", apply, webhook: true, log: (l) => lines.push(l) });
    return lines.join("\n");
  };

  it("shows first, then adds what's missing, reuses a price made by hand, and does nothing the second time", async () => {
    const m = await startMockStripe();
    m.db.products.set("prod_hand", { id: "prod_hand" });
    const hand: { id: string; lookup_key?: string } = m.addPrice({ product: "prod_hand", currency: "aed", unit_amount: 39_900, recurring: { interval: "month", interval_count: 1 } });
    const other = m.addPrice({ product: "prod_other", currency: "aed", unit_amount: 34_900, recurring: { interval: "month" }, lookup_key: "procupal_team_month" });
    const untouched = structuredClone(other);
    vi.stubEnv("STRIPE_PRICE_STARTER", hand.id);

    expect(await run(m, false)).toContain("+ price sawwi_growth_year: AED 9990");
    expect(m.writes).toEqual([]);
    const out = await run(m, true);
    expect(out).toContain("STRIPE_WEBHOOK_SECRET, then redeploy: whsec_mock");
    expect(hand.lookup_key).toBe("sawwi_starter_month");
    expect(Object.fromEntries([...m.db.prices.values()].filter((p) => p.lookup_key?.startsWith("sawwi_")).map((p) => [p.lookup_key, p.unit_amount]))).toEqual({
      sawwi_starter_month: 39_900, sawwi_starter_year: 399_000, sawwi_growth_month: 99_900, sawwi_growth_year: 999_000,
    });
    expect(other).toEqual(untouched);
    const before = m.writes.length;
    expect(await run(m, true)).not.toContain("+ ");
    expect(m.writes).toHaveLength(before);
    await m.stop();
    vi.stubEnv("STRIPE_PRICE_STARTER", "");
  });
});
