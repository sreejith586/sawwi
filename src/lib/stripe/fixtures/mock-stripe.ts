import http from "node:http";
import type { AddressInfo } from "node:net";

// A small in-memory stand-in for the Stripe API, for tests and for trying billing without a Stripe
// account. Never used by the app. Start it, then point STRIPE_API_BASE at its address.
// It covers only the calls Sawwi and scripts/stripe-setup.mts make.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Obj = Record<string, any>;

/** a[b][0][c]=1 → { a: { b: { 0: { c: "1" } } } } */
function parse(body: string): Obj {
  const out: Obj = {};
  for (const [k, v] of new URLSearchParams(body)) {
    const path = k.replace(/\]/g, "").split("[");
    let o = out;
    for (const p of path.slice(0, -1)) o = o[p] ??= {};
    o[path.at(-1)!] = v;
  }
  return out;
}
const values = (o?: Obj): any[] => Object.values(o ?? {});
const list = (data: any[]) => ({ object: "list", data, has_more: false, url: "/" });
const DAY = 86_400;

export async function startMockStripe(port = 0) {
  const db = {
    products: new Map<string, Obj>(), prices: new Map<string, Obj>(), customers: new Map<string, Obj>(), sessions: new Map<string, Obj>(),
    subscriptions: new Map<string, Obj>(), portals: new Map<string, Obj>(), hooks: new Map<string, Obj>(),
  };
  const writes: { path: string; input: Obj }[] = [];
  const state = { decline: false };
  let n = 0;
  const id = (p: string) => `${p}_mock${++n}`;
  const add = (map: Map<string, Obj>, prefix: string, o: Obj) => {
    const made = { ...o, id: o.id ?? id(prefix) };
    map.set(made.id, made);
    return made;
  };
  const addPrice = (o: Obj) => add(db.prices, "price", { object: "price", active: true, metadata: {}, lookup_key: null, ...o, unit_amount: Number(o.unit_amount) });
  const takeKey = (b: Obj) => {
    if (b.transfer_lookup_key) for (const p of db.prices.values()) if (p.lookup_key === b.lookup_key) p.lookup_key = null;
  };

  const routes: [string, RegExp, (input: Obj, id: string) => Obj | undefined][] = [
    ["GET", /^\/v1\/products\/([^/]+)$/, (_, x) => db.products.get(x)],
    ["POST", /^\/v1\/products$/, (b) => add(db.products, "prod", { object: "product", active: true, ...b })],
    ["GET", /^\/v1\/prices$/, (q) => list([...db.prices.values()].filter((p) => p.active && (!q.lookup_keys || values(q.lookup_keys).includes(p.lookup_key))))],
    ["GET", /^\/v1\/prices\/([^/]+)$/, (_, x) => db.prices.get(x)],
    ["POST", /^\/v1\/prices$/, (b) => (takeKey(b), addPrice(b))],
    ["POST", /^\/v1\/prices\/([^/]+)$/, (b, x) => (takeKey(b), Object.assign(db.prices.get(x)!, { lookup_key: b.lookup_key, metadata: b.metadata }))],
    ["GET", /^\/v1\/billing_portal\/configurations$/, () => list([...db.portals.values()])],
    ["POST", /^\/v1\/billing_portal\/configurations$/, (b) => add(db.portals, "bpc", b)],
    ["POST", /^\/v1\/billing_portal\/sessions$/, (b) => ({ id: id("bps"), url: `http://127.0.0.1/portal?configuration=${b.configuration}` })],
    ["GET", /^\/v1\/webhook_endpoints$/, () => list([...db.hooks.values()])],
    ["POST", /^\/v1\/webhook_endpoints$/, (b) => ({ ...add(db.hooks, "we", { ...b, enabled_events: values(b.enabled_events) }), secret: "whsec_mock" })],
    ["POST", /^\/v1\/webhook_endpoints\/([^/]+)$/, (b, x) => Object.assign(db.hooks.get(x)!, { enabled_events: values(b.enabled_events) })],
    ["POST", /^\/v1\/customers$/, (b) => add(db.customers, "cus", { object: "customer", ...b })],
    ["GET", /^\/v1\/checkout\/sessions$/, (q) => list([...db.sessions.values()].filter((s) => s.customer === q.customer && s.status === q.status))],
    ["GET", /^\/v1\/checkout\/sessions\/([^/]+)$/, (_, x) => db.sessions.get(x)],
    ["POST", /^\/v1\/checkout\/sessions$/, (b) => {
      const s = add(db.sessions, "cs_test", { object: "checkout.session", status: "open", subscription: null, ...b });
      return Object.assign(s, { client_secret: `${s.id}_secret_mock` });
    }],
    ["POST", /^\/v1\/checkout\/sessions\/([^/]+)\/expire$/, (_, x) => Object.assign(db.sessions.get(x)!, { status: "expired" })],
    ["GET", /^\/v1\/subscriptions\/([^/]+)$/, (_, x) => db.subscriptions.get(x)],
    ["POST", /^\/v1\/subscriptions\/([^/]+)$/, (b, x) => {
      const sub = db.subscriptions.get(x)!;
      for (const i of values(b.items)) {
        const old = sub.items.data.find((o: Obj) => o.id === i.id);
        if (old) old.price = db.prices.get(i.price);
      }
      if (b.cancel_at_period_end) sub.cancel_at_period_end = b.cancel_at_period_end === "true";
      if (b.cancel_at === "") sub.cancel_at = null;
      return sub;
    }],
  ];

  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const url = new URL(req.url!, "http://127.0.0.1");
      const reply = (code: number, o: Obj) => {
        res.writeHead(code, { "content-type": "application/json", "request-id": id("req") });
        res.end(JSON.stringify(o));
      };
      const input = parse(req.method === "GET" ? url.search : body);
      if (req.method === "POST") writes.push({ path: url.pathname, input });
      if (state.decline && req.method === "POST" && url.pathname.startsWith("/v1/subscriptions/")) {
        state.decline = false;
        return reply(402, { error: { type: "card_error", code: "card_declined", message: "Your card was declined." } });
      }
      for (const [method, re, fn] of routes) {
        const m = method === req.method && re.exec(url.pathname);
        if (!m) continue;
        const out = fn(input, m[1]);
        return out ? reply(200, out) : reply(404, { error: { type: "invalid_request_error", code: "resource_missing", message: "No such object" } });
      }
      reply(404, { error: { type: "invalid_request_error", message: `The mock has no ${req.method} ${url.pathname}` } });
    });
  });
  await new Promise<void>((done) => server.listen(port, "127.0.0.1", done));

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    db,
    /** Every POST it received, in order. */
    writes,
    addPrice,
    declineNext: () => (state.decline = true),
    /** Completes a payment form the way Stripe does, and returns the subscription it started. */
    pay(sessionId: string): Obj {
      const s = db.sessions.get(sessionId)!;
      const price = db.prices.get(values(s.line_items)[0].price)!;
      const start = Math.floor(Date.now() / 1000);
      const trialEnd = Number(s.subscription_data?.trial_end ?? 0);
      const end = trialEnd || start + (price.recurring.interval === "year" ? 365 : 30) * DAY;
      const sub = add(db.subscriptions, "sub", {
        object: "subscription", customer: s.customer, metadata: s.subscription_data?.metadata ?? {}, status: trialEnd ? "trialing" : "active",
        cancel_at_period_end: false, cancel_at: null, items: list([{ id: id("si"), price, quantity: 1, current_period_start: start, current_period_end: end }]),
      });
      Object.assign(s, { status: "complete", subscription: sub.id });
      return sub;
    },
    stop: () => new Promise<void>((done) => server.close(() => done())),
  };
}
export type MockStripe = Awaited<ReturnType<typeof startMockStripe>>;
