import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import { isEnvironment, type Environment } from "./environment";

// All SQL for connections (D-28). The encrypted secret never leaves this module except
// to the service that decrypts it for a pull; listing functions don't return it.

type Row = Record<string, string | number | null>;

export type ConnectionStatus = "connected" | "needs_attention";

export type Connection = {
  id: string;
  orgKey: string;
  provider: string;
  accountLabel: string;
  status: ConnectionStatus;
  lastError: string | null;
  lastSyncAt: string | null;
  createdAt: string;
  /** Sandbox or production (D-104). */
  environment: Environment;
  /** Set for a personal mailbox (D-115): only this user reads and sends through it. Null for the workspace's connections. */
  ownerUserId: string | null;
};

const toConnection = (r: Row): Connection => ({
  id: String(r.id),
  orgKey: String(r.org_key),
  provider: String(r.provider),
  accountLabel: String(r.account_label),
  status: r.status as ConnectionStatus,
  lastError: r.last_error === null ? null : String(r.last_error),
  lastSyncAt: r.last_sync_at === null ? null : String(r.last_sync_at),
  createdAt: String(r.created_at),
  environment: r.environment === "sandbox" ? "sandbox" : "production",
  ownerUserId: r.owner_user_id ? String(r.owner_user_id) : null,
});

export async function insertConnection(c: { orgKey: string; provider: string; accountLabel: string; secretEnc: string; createdBy: string | null; environment?: Environment; ownerUserId?: string | null }): Promise<Connection> {
  const id = randomUUID();
  await getDb().run(
    "INSERT INTO connections (id, org_key, provider, account_label, secret_enc, status, created_by, created_at, environment, owner_user_id) VALUES (?, ?, ?, ?, ?, 'connected', ?, ?, ?, ?)",
    id, c.orgKey, c.provider, c.accountLabel, c.secretEnc, c.createdBy, new Date().toISOString(), c.environment ?? "production", c.ownerUserId ?? null,
  );
  return (await getConnection(c.orgKey, id))!;
}

export async function getConnection(orgKey: string, id: string): Promise<Connection | undefined> {
  const r = (await getDb().get("SELECT * FROM connections WHERE id = ? AND org_key = ?", id, orgKey)) as Row | undefined;
  return r ? toConnection(r) : undefined;
}

export async function getConnectionSecret(orgKey: string, id: string): Promise<string | undefined> {
  const r = (await getDb().get("SELECT secret_enc FROM connections WHERE id = ? AND org_key = ?", id, orgKey)) as Row | undefined;
  return r ? String(r.secret_enc) : undefined;
}

export async function listConnections(orgKey: string): Promise<Connection[]> {
  return ((await getDb().all("SELECT * FROM connections WHERE org_key = ? ORDER BY created_at", orgKey)) as Row[]).map(toConnection);
}

/** The workspace's connections usable in its current mode (D-104): sandbox ones in Sandbox mode, production ones otherwise. */
export async function activeConnections(orgKey: string): Promise<Connection[]> {
  const mode = await getWorkspaceMode(orgKey);
  return (await listConnections(orgKey)).filter((c) => c.environment === mode);
}

export async function setConnectionEnvironment(orgKey: string, id: string, environment: Environment) {
  await getDb().run("UPDATE connections SET environment = ? WHERE id = ? AND org_key = ?", environment, id, orgKey);
}

/** Sandbox or Production for the whole workspace (D-104). Production unless switched. */
export async function getWorkspaceMode(orgKey: string): Promise<Environment> {
  const r = (await getDb().get("SELECT mode FROM workspace_modes WHERE org_key = ?", orgKey)) as Row | undefined;
  return isEnvironment(r?.mode) ? r.mode : "production";
}

export async function setWorkspaceMode(orgKey: string, mode: Environment, changedBy: string | null) {
  await getDb().run(
    "INSERT INTO workspace_modes (org_key, mode, changed_by, changed_at) VALUES (?, ?, ?, ?) ON CONFLICT (org_key) DO UPDATE SET mode = excluded.mode, changed_by = excluded.changed_by, changed_at = excluded.changed_at",
    orgKey, mode, changedBy, new Date().toISOString(),
  );
}

/** Stores rotated OAuth tokens (D-81). */
export async function updateConnectionSecret(orgKey: string, id: string, secretEnc: string) {
  await getDb().run("UPDATE connections SET secret_enc = ? WHERE id = ? AND org_key = ?", secretEnc, id, orgKey);
}

/** Every personal mailbox of this provider in every workspace (D-121): the auto pull visits each. */
export async function allPersonalConnections(provider: string): Promise<{ id: string; orgKey: string; ownerUserId: string }[]> {
  const rows = (await getDb().all("SELECT id, org_key, owner_user_id FROM connections WHERE provider = ? AND owner_user_id IS NOT NULL", provider)) as Row[];
  return rows.map((r) => ({ id: String(r.id), orgKey: String(r.org_key), ownerUserId: String(r.owner_user_id) }));
}

/** The user's own mailbox of this provider in the workspace (D-115), if they connected one. */
export async function personalConnection(orgKey: string, userId: string, provider: string): Promise<Connection | undefined> {
  const r = (await getDb().get("SELECT * FROM connections WHERE org_key = ? AND owner_user_id = ? AND provider = ? ORDER BY created_at DESC LIMIT 1", orgKey, userId, provider)) as Row | undefined;
  return r ? toConnection(r) : undefined;
}

/**
 * Reconnecting the same account through OAuth replaces its tokens instead of adding a duplicate (D-81).
 * A personal mailbox (D-115) is matched within its owner's connections only: a user signing in again
 * replaces their own tokens, never a teammate's.
 */
export async function reconnect(orgKey: string, provider: string, accountLabel: string, secretEnc: string, ownerUserId: string | null = null): Promise<Connection | undefined> {
  const existing = (await listConnections(orgKey)).find((c) => c.provider === provider && (ownerUserId ? c.ownerUserId === ownerUserId : c.accountLabel === accountLabel && !c.ownerUserId));
  if (!existing) return undefined;
  await getDb().run("UPDATE connections SET secret_enc = ?, account_label = ?, status = 'connected', last_error = NULL WHERE id = ? AND org_key = ?", secretEnc, accountLabel, existing.id, orgKey);
  return getConnection(orgKey, existing.id);
}

export async function setConnectionStatus(orgKey: string, id: string, status: ConnectionStatus, error: string | null, syncedAt?: string) {
  await getDb().run("UPDATE connections SET status = ?, last_error = ?, last_sync_at = COALESCE(?, last_sync_at) WHERE id = ? AND org_key = ?", status, error, syncedAt ?? null, id, orgKey);
}

/** Deletes the connection and its secret. Sync history is kept for the audit trail. */
export async function deleteConnection(orgKey: string, id: string) {
  await getDb().run("DELETE FROM connections WHERE id = ? AND org_key = ?", id, orgKey);
  // Vendors, items and accounts cached for purchase invoice capture (D-62) go with it.
  await getDb().run("DELETE FROM erp_master_data WHERE (connection_id = ? OR connection_id LIKE ?) AND org_key = ?", id, `${id}#%`, orgKey);
}

export type SyncRecord = {
  id: number;
  connectionId: string;
  report: string;
  from: string;
  to: string;
  runId: string | null;
  slotKey: string | null;
  rows: number;
  status: "ok" | "failed";
  error: string | null;
  createdAt: string;
};

export async function recordSync(s: Omit<SyncRecord, "id" | "createdAt"> & { orgKey: string }) {
  (await getDb().run(`INSERT INTO connection_syncs (connection_id, org_key, report, window_from, window_to, run_id, slot_key, rows, status, error, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, s.connectionId, s.orgKey, s.report, s.from, s.to, s.runId, s.slotKey, s.rows, s.status, s.error, new Date().toISOString()));
}

export async function listSyncs(orgKey: string, limit = 500): Promise<SyncRecord[]> {
  const rows = (await getDb().all("SELECT * FROM connection_syncs WHERE org_key = ? ORDER BY id DESC LIMIT ?", orgKey, limit)) as Row[];
  return rows.map((r) => ({
    id: Number(r.id),
    connectionId: String(r.connection_id),
    report: String(r.report),
    from: String(r.window_from),
    to: String(r.window_to),
    runId: r.run_id === null ? null : String(r.run_id),
    slotKey: r.slot_key === null ? null : String(r.slot_key),
    rows: Number(r.rows),
    status: r.status as "ok" | "failed",
    error: r.error === null ? null : String(r.error),
    createdAt: String(r.created_at),
  }));
}

// ─── Key rotation (D-40): every workspace's sealed secrets, superadmin only ─────────

export type SealedSecret = { id: string; orgKey: string; provider: string; secretEnc: string };

export async function listAllSealedSecrets(): Promise<SealedSecret[]> {
  const rows = await getDb().all<Row>("SELECT id, org_key, provider, secret_enc FROM connections ORDER BY created_at");
  return rows.map((r) => ({ id: String(r.id), orgKey: String(r.org_key), provider: String(r.provider), secretEnc: String(r.secret_enc) }));
}

/** Replaces a secret only if it hasn't changed since it was read. */
export async function replaceSealedSecret(id: string, previous: string, next: string): Promise<boolean> {
  return (await getDb().run("UPDATE connections SET secret_enc = ? WHERE id = ? AND secret_enc = ?", next, id, previous)).changes === 1;
}
