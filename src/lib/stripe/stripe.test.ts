import Stripe from "stripe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { legacyPriceId, planOfPrice } from "./plans";

const env = { STRIPE_PRICE_STARTER: "price_starter", STRIPE_PRICE_GROWTH: "price_growth" };

describe("Stripe price → plan", () => {
  it("reads our name from the price, also after the name moved to a newer price", () => {
    expect(planOfPrice({ id: "price_a", lookup_key: "sawwi_growth_year" }, {})).toEqual({ plan: "growth", period: "year" });
    expect(planOfPrice({ id: "price_b", lookup_key: null, metadata: { sawwi_key: "sawwi_starter_month" } }, {})).toEqual({ plan: "starter", period: "month" });
    expect(planOfPrice({ id: "price_c", lookup_key: "procupal_team_month" }, {})).toBeUndefined();
  });

  it("still recognises the Price IDs set by hand", () => {
    expect(planOfPrice({ id: "price_growth" }, env)).toEqual({ plan: "growth", period: "month" });
    expect(planOfPrice({ id: "price_unknown" }, env)).toBeUndefined();
  });

  it("ignores a price variable that isn't a Stripe Price ID (D-100)", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(legacyPriceId("starter", { STRIPE_PRICE_STARTER: "399" })).toBeUndefined();
    expect(err).toHaveBeenCalledWith(expect.stringContaining("STRIPE_PRICE_STARTER must be a Stripe Price ID"));
    expect(legacyPriceId("starter", { STRIPE_PRICE_STARTER: " price_1AbC " })).toBe("price_1AbC");
    err.mockRestore();
  });
});

describe("webhook route", () => {
  afterEach(() => vi.unstubAllEnvs());

  const post = async (body: string, signature?: string) => {
    vi.resetModules();
    const { POST } = await import("@/app/api/stripe/webhook/route");
    return POST(new Request("http://localhost/api/stripe/webhook", { method: "POST", body, headers: signature ? { "stripe-signature": signature } : {} }));
  };

  it("refuses when Stripe isn't configured", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "");
    expect((await post("{}", "t=1,v1=x")).status).toBe(503);
  });

  it("rejects bad or missing signatures and accepts a correctly signed event", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_dummy");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_test_secret");
    const payload = JSON.stringify({ id: "evt_1", object: "event", type: "customer.created", data: { object: {} } });

    expect((await post(payload)).status).toBe(400);
    expect((await post(payload, "t=1,v1=forged")).status).toBe(400);

    const header = new Stripe("sk_test_dummy").webhooks.generateTestHeaderString({ payload, secret: "whsec_test_secret" });
    const ok = await post(payload, header);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ received: true });
  });
});
