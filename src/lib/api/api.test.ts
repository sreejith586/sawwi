import { beforeAll, describe, expect, it } from "vitest";
import { seedDemoActivity } from "@/lib/dashboard/demo-activity";
import { getDb } from "@/lib/db";
import { DEMO_ORG_KEY } from "@/lib/demo/demo";
import { setSetting } from "@/lib/saas/store";
import { AREA_KEYS, exampleOf, RATE_LIMIT, RESOURCES, type Area, type Field } from "./catalog";
import { ardManifest } from "@/lib/seo/ard";
import { createKey, deleteKey, KEY_PREFIX, listKeys, MAX_KEYS, readKeyForm } from "./keys";
import { openApi } from "./openapi";
import { serveApi } from "./serve";

const DAY = 86_400_000;
type Body = { data: Record<string, unknown>[]; next_cursor: string | null; error?: { code: string; message: string } };

async function org(key: string, plan = "growth", status = "active") {
  await getDb().run("INSERT INTO orgs (id, key, name, plan, status, trial_ends_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", `id-${key}`, key, `Shop ${key}`, plan, status, new Date(Date.now() + 10 * DAY).toISOString(), new Date().toISOString());
}
const makeKey = async (orgKey: string, areas: Area[] = AREA_KEYS, expiresAt: string | null = null) => (await createKey(orgKey, { name: "Test", areas, expiresAt, createdBy: "a@example.com" }))!;
async function call(key: string | null, address: string) {
  const [path] = address.split("?");
  const res = await serveApi(new Request(`https://sawwi.test/api/v1/${address}`, { headers: key ? { authorization: `Bearer ${key}` } : {} }), path.split("/").filter(Boolean));
  return { status: res.status, headers: res.headers, body: (await res.json()) as Body };
}

/** Every value has the type, and the set of values, that the catalog promises. */
function check(fields: Field[], value: unknown, at: string) {
  const o = value as Record<string, unknown>;
  expect(Object.keys(o), at).toEqual(fields.map((x) => x.name));
  for (const x of fields) {
    const v = o[x.name];
    const here = `${at}.${x.name}`;
    if (v === null) {
      expect(x.nullable, `${here} is null`).toBe(true);
      continue;
    }
    if (x.type === "array") (v as unknown[]).forEach((row) => check(x.fields!, row, here));
    else if (x.type === "object") check(x.fields!, v, here);
    else if (x.type === "integer[]") expect((v as unknown[]).every(Number.isInteger), here).toBe(true);
    else if (x.type === "integer") expect(Number.isInteger(v), here).toBe(true);
    else if (x.type === "number") expect(typeof v, here).toBe("number");
    else expect(typeof v, here).toBe("string");
    if (x.type === "date") expect(v, here).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    if (x.type === "datetime") expect(v, here).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);
    if (x.values) expect(x.values, here).toContain(v);
  }
}

let mine = "";
let theirs = "";
beforeAll(async () => {
  await org("mine");
  await org("theirs");
  // The demo store's sample history, handed to an ordinary workspace.
  expect((await seedDemoActivity(DEMO_ORG_KEY)).added).toBe(true);
  for (const t of ["runs", "purchase_invoices", "settlement_journals", "cod_remittances", "ordering_rounds", "ordering_rfqs", "ordering_confirmations"]) await getDb().run(`UPDATE ${t} SET org_key = 'mine' WHERE org_key = ?`, DEMO_ORG_KEY);
  mine = await makeKey("mine");
  theirs = await makeKey("theirs");
});

const listOf = async (path: string) => {
  if (path !== "exceptions") return path;
  const runs = (await call(mine, "reconciliations?status=done")).body.data;
  return `exceptions?reconciliation_id=${runs.find((r) => Number(r.exceptions) > 1)!.id as string}`;
};

describe("what the API gives out", () => {
  it.each(RESOURCES.map((r) => [r.path, r] as const))("%s has exactly the documented fields", async (path, r) => {
    const { status, body } = await call(mine, await listOf(path));
    expect(status, JSON.stringify(body.error)).toBe(200);
    expect(body.data.length).toBeGreaterThan(0);
    for (const row of body.data) check(r.fields, row, path);
    if (r.one) expect((await call(mine, `${path}/${body.data[0].id as string}`)).body.data).toEqual(body.data[0]);
  });

  it.each(RESOURCES.map((r) => r.path))("%s of one workspace can't be read with another's key", async (path) => {
    const address = await listOf(path);
    const own = (await call(mine, address)).body.data;
    const other = await call(theirs, address);
    if (path === "exceptions") {
      expect(other.status).toBe(400);
      // The same answer as for an id that doesn't exist, so nobody can find out which ids do.
      expect(other.body).toEqual((await call(theirs, "exceptions?reconciliation_id=nothing")).body);
    } else {
      expect(other.body).toEqual({ data: [], next_cursor: null });
      const one = await call(theirs, `${path}/${own[0].id as string}`);
      expect(one.status).toBe(404);
      expect(one.body).toEqual((await call(theirs, `${path}/nothing`)).body);
    }
  });

  it.each(RESOURCES.map((r) => r.path))("%s comes in pages without gaps or repeats", async (path) => {
    const address = await listOf(path);
    const all = (await call(mine, `${address}${address.includes("?") ? "&" : "?"}limit=100`)).body.data.slice(0, 7);
    const seen: unknown[] = [];
    let cursor: string | null = null;
    do {
      const { body }: { body: Body } = await call(mine, `${address}${address.includes("?") ? "&" : "?"}limit=2${cursor ? `&cursor=${cursor}` : ""}`);
      expect(body.data.length).toBeLessThanOrEqual(2);
      seen.push(...body.data);
      cursor = body.next_cursor;
    } while (cursor && seen.length < all.length);
    expect(seen.slice(0, all.length)).toEqual(all);
  });

  it("leaves out people, file names and storage", async () => {
    await getDb().run("UPDATE purchase_invoices SET created_by = 'secret@person.example', approved_by = 'secret@person.example', stored_path = 'secret-path', file_name = 'secret-file.pdf' WHERE org_key = 'mine'");
    const text = JSON.stringify((await call(mine, "purchase-invoices?limit=100")).body);
    expect(text).not.toContain("secret");
  });

  it("filters", async () => {
    const approved = (await call(mine, "purchase-invoices?status=pushed&limit=100")).body.data;
    expect(approved.length).toBeGreaterThan(0);
    expect(approved.every((x) => x.status === "pushed")).toBe(true);
    const vendor = (approved[0].supplier as { vendor_no: string }).vendor_no;
    expect((await call(mine, `purchase-invoices?vendor_no=${vendor}`)).body.data.every((x) => (x.supplier as { vendor_no: string }).vendor_no === vendor)).toBe(true);
    const all = (await call(mine, "settlements?limit=100")).body.data;
    const middle = String(all[Math.floor(all.length / 2)].created_at);
    const from = (await call(mine, `settlements?limit=100&from=${middle}`)).body.data;
    expect(from.length).toBe(all.filter((x) => String(x.created_at) >= middle).length);
    expect((await call(mine, `settlements?limit=100&to=${middle.slice(0, 10)}`)).body.data.length).toBe(all.filter((x) => String(x.created_at).slice(0, 10) <= middle.slice(0, 10)).length);
    expect((await call(mine, "reconciliations?updated_since=2099-01-01")).body.data).toEqual([]);
  });

  it("starts exceptions over when the reconciliation is run again", async () => {
    const address = await listOf("exceptions");
    const id = address.split("=")[1];
    const cursor = (await call(mine, `${address}&limit=1`)).body.next_cursor;
    await getDb().run("UPDATE run_results SET created_at = ? WHERE run_id = ?", "2026-12-30T00:00:00.000Z", id);
    const again = await call(mine, `${address}&cursor=${cursor}`);
    expect([again.status, again.body.error?.message]).toEqual([400, expect.stringContaining("run again")]);
  });
});

describe("what the API refuses", () => {
  it("wrong filters and addresses", async () => {
    for (const bad of ["purchase-invoices?stauts=pushed", "purchase-invoices?status=paid", "purchase-invoices?limit=0", "purchase-invoices?limit=101", "purchase-invoices?cursor=abc", "purchase-invoices?from=2027-02-30", "purchase-invoices?from=yesterday", "purchase-invoices?status=pushed&status=ready", "purchase-invoices?vendor_no=", "exceptions", "purchase-invoices/x?limit=1"])
      expect([bad, (await call(mine, bad)).body.error?.code]).toEqual([bad, "bad_request"]);
    for (const none of ["", "nothing", "purchase-invoices/x/y", "me/x", "exceptions/x"]) expect([none, (await call(mine, none)).status]).toEqual([none, 404]);
  });

  it("missing, wrong, expired and deleted keys", async () => {
    expect((await call(null, "me")).headers.get("www-authenticate")).toBe("Bearer");
    for (const k of [null, "sawwi_wrong", await makeKey("mine", AREA_KEYS, "2020-01-01T00:00:00.000Z")]) expect((await call(k, "me")).status).toBe(401);
    const key = await makeKey("mine");
    expect((await call(key, "me")).status).toBe(200);
    const id = (await listKeys("mine")).find((k) => key.endsWith(k.lastFour))!.id;
    expect(await deleteKey("theirs", id)).toBe(false);
    expect(await deleteKey("mine", id)).toBe(true);
    expect((await call(key, "me")).status).toBe(401);
  });

  it("areas the key wasn't given", async () => {
    const key = await makeKey("mine", ["invoices"]);
    expect((await call(key, "purchase-invoices")).status).toBe(200);
    for (const r of RESOURCES) if (r.area !== "invoices") expect((await call(key, r.path)).status).toBe(403);
    expect((await call(key, "me")).body.data).toEqual({ workspace: { name: "Shop mine" }, key: { name: "Test", areas: ["invoices"], expires_at: null } });
  });

  it("plans without it, once plans are switched on, and suspended workspaces", async () => {
    await org("free", "free");
    await org("starter", "starter");
    await org("trial", "trial");
    await org("stopped", "growth", "suspended");
    const keys = { free: await makeKey("free"), starter: await makeKey("starter"), trial: await makeKey("trial"), stopped: await makeKey("stopped") };
    expect((await call(keys.free, "me")).status).toBe(200);
    expect((await call(keys.stopped, "me")).status).toBe(403);
    await setSetting("paywallEnabled", true);
    expect((await call(keys.free, "me")).status).toBe(402);
    expect((await call(keys.starter, "me")).status).toBe(402);
    expect((await call(keys.trial, "me")).status).toBe(200);
    await setSetting("paywallEnabled", false);
  });

  it("too many calls in a minute", async () => {
    const key = await makeKey("mine");
    const all = await Promise.all(Array.from({ length: RATE_LIMIT + 3 }, () => call(key, "me")));
    const refused = all.filter((r) => r.status === 429);
    // The minute can change halfway, and then the count starts again.
    if (new Set(all.map((r) => Number(r.headers.get("x-ratelimit-reset")) > 30)).size === 1) expect(refused.length).toBe(3);
    for (const r of refused) expect(Number(r.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});

describe("keys", () => {
  it("are stored as a hash, and shown once", async () => {
    const key = await makeKey("theirs");
    expect(key).toMatch(new RegExp(`^${KEY_PREFIX}[\\w-]{43}$`));
    expect(JSON.stringify(await getDb().all("SELECT * FROM api_keys"))).not.toContain(key);
    expect((await listKeys("theirs"))[0].lastFour).toBe(key.slice(-4));
  });

  it("have a limit for each workspace", async () => {
    await org("many");
    const made = await Promise.all(Array.from({ length: MAX_KEYS + 2 }, () => createKey("many", { name: "x", areas: ["orders"], expiresAt: null, createdBy: "a@example.com" })));
    expect(made.filter(Boolean).length).toBe(MAX_KEYS);
  });

  it("need a name and something to read", () => {
    const form = (x: Record<string, string>) => {
      const d = new FormData();
      for (const [k, v] of Object.entries(x)) d.append(k, v);
      return readKeyForm(d, new Date("2026-12-30T10:00:00Z"));
    };
    expect(form({ name: " ", areas: "orders" })).toHaveProperty("error");
    expect(form({ name: "ERP" })).toHaveProperty("error");
    expect(form({ name: "ERP", areas: "everything" })).toHaveProperty("error");
    expect(form({ name: "ERP", areas: "orders", expires: "7" })).toHaveProperty("error");
    expect(form({ name: " My  ERP ", areas: "orders", expires: "30" })).toEqual({ name: "My ERP", areas: ["orders"], expiresAt: "2027-01-29T10:00:00.000Z" });
  });
});

describe("the documentation", () => {
  it("has an example that fits its fields", () => {
    for (const r of RESOURCES) check(r.fields, exampleOf(r.fields), r.path);
  });
  it("describes every address in the OpenAPI file, with every reference in place", () => {
    const doc = openApi("https://sawwi.test");
    for (const r of RESOURCES) expect(doc.paths).toHaveProperty([`/${r.path}`]);
    const text = JSON.stringify(doc);
    for (const [, ref] of text.matchAll(/"\$ref":"#\/([^"]+)"/g)) expect(ref.split("/").reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], doc), ref).toBeTruthy();
  });
  it("is announced to AI agents at its real address", () => {
    const m = ardManifest("https://sawwi.test");
    expect(m.entries.map((e) => e.url)).toEqual(["https://sawwi.test/api/v1/openapi.json"]);
    expect(m.host.documentationUrl).toBe("https://sawwi.test/developers");
  });
});
