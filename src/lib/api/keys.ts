import { createHash, randomBytes, randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import { isArea, RATE_LIMIT, type Area } from "./catalog";

// API keys (D-131). A key belongs to the workspace, not to the person who made it. Only its hash and last four
// characters are stored, so it can be shown once. Every query for the Settings page is scoped by workspace key.

export const MAX_KEYS = 20;
export const KEY_PREFIX = "sawwi_";

export type ApiKey = { id: string; name: string; lastFour: string; areas: Area[]; createdBy: string | null; createdAt: string; expiresAt: string | null; lastUsedAt: string | null };

type Row = Record<string, string | number | null>;
const text = (v: string | number | null) => (v === null ? null : String(v));
const toKey = (r: Row): ApiKey => ({
  id: String(r.id),
  name: String(r.name),
  lastFour: String(r.last_four),
  areas: (JSON.parse(String(r.areas_json)) as unknown[]).filter(isArea),
  createdBy: text(r.created_by),
  createdAt: String(r.created_at),
  expiresAt: text(r.expires_at),
  lastUsedAt: text(r.last_used_at),
});

const hashOf = (key: string) => createHash("sha256").update(key).digest("hex");

export async function listKeys(orgKey: string): Promise<ApiKey[]> {
  return (await getDb().all<Row>("SELECT * FROM api_keys WHERE org_key = ? ORDER BY created_at DESC, id", orgKey)).map(toKey);
}

/** Makes a key and returns it. This is the only time it can be read. Undefined when the workspace has too many. */
export async function createKey(orgKey: string, x: { name: string; areas: Area[]; expiresAt: string | null; createdBy: string }): Promise<string | undefined> {
  const key = KEY_PREFIX + randomBytes(32).toString("base64url");
  return getDb().tx(async (t) => {
    // One at a time per workspace, so two quick clicks can't pass the limit.
    await t.get("SELECT id FROM orgs WHERE key = ? FOR UPDATE", orgKey);
    const n = Number((await t.get<Row>("SELECT COUNT(*) AS n FROM api_keys WHERE org_key = ?", orgKey))?.n ?? 0);
    if (n >= MAX_KEYS) return undefined;
    await t.run(
      "INSERT INTO api_keys (id, org_key, name, key_hash, last_four, areas_json, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      randomUUID(), orgKey, x.name, hashOf(key), key.slice(-4), JSON.stringify(x.areas), x.createdBy, new Date().toISOString(), x.expiresAt,
    );
    return key;
  });
}

export async function deleteKey(orgKey: string, id: string): Promise<boolean> {
  return (await getDb().run("DELETE FROM api_keys WHERE org_key = ? AND id = ?", orgKey, id)).changes > 0;
}

export type KeyUse = { orgKey: string; key: ApiKey; expired: boolean; limited: boolean; remaining: number; reset: number };

/** Looks a key up and counts the call, in one statement, so calls at the same moment are all counted. */
export async function countCall(key: string, now = new Date()): Promise<KeyUse | undefined> {
  const minute = `${now.toISOString().slice(0, 16)}:00.000Z`;
  const r = await getDb().get<Row>(
    `UPDATE api_keys SET window_calls = CASE WHEN window_start = ? THEN window_calls + 1 ELSE 1 END, window_start = ?, last_used_at = ? WHERE key_hash = ? RETURNING *`,
    minute, minute, now.toISOString(), hashOf(key),
  );
  if (!r) return undefined;
  const calls = Number(r.window_calls);
  const k = toKey(r);
  return { orgKey: String(r.org_key), key: k, expired: k.expiresAt !== null && k.expiresAt <= now.toISOString(), limited: calls > RATE_LIMIT, remaining: Math.max(0, RATE_LIMIT - calls), reset: 60 - now.getUTCSeconds() };
}

// ─── The form in Settings ───────────────────────────────────────────────────────────────

export const EXPIRY_DAYS = ["", "30", "90", "365"] as const;

export function readKeyForm(form: FormData, now = new Date()): { name: string; areas: Area[]; expiresAt: string | null } | { error: string } {
  const name = String(form.get("name") ?? "").replace(/\s+/g, " ").trim();
  if (!name) return { error: "Give the key a name, such as the system that will use it." };
  if (name.length > 60) return { error: "Use a name of at most 60 characters." };
  const areas = [...new Set(form.getAll("areas"))].filter(isArea);
  if (!areas.length) return { error: "Choose what the key can read." };
  const days = String(form.get("expires") ?? "");
  if (!(EXPIRY_DAYS as readonly string[]).includes(days)) return { error: "Choose when the key stops working." };
  return { name, areas, expiresAt: days ? new Date(now.getTime() + Number(days) * 86_400_000).toISOString() : null };
}
