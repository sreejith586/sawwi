import { randomUUID } from "node:crypto";
import { getDb, type Db, type Params } from "@/lib/db";
import type { OpenPoLine } from "./types";

// All SQL for open purchase order pulls (D-103). A pull reads an ERP's open PO lines page by page
// over several requests; each page's lines and the cursor to the next are saved in one transaction,
// so a pull stopped anywhere resumes where it left off. The newest finished pull per connection is
// what the app shows; older ones are deleted when a new one finishes.

type Row = Record<string, string | number | boolean | null>;

export type PullStatus = "running" | "done" | "failed";

export type OpenPoPull = {
  id: string;
  orgKey: string;
  connectionId: string;
  status: PullStatus;
  /** Whether a first page has been read; until then the connector starts from the beginning. */
  started: boolean;
  cursor: string | null;
  lines: number;
  error: string | null;
  startedAt: string;
  updatedAt: string;
  finishedAt: string | null;
};

const toPull = (r: Row): OpenPoPull => ({
  id: String(r.id),
  orgKey: String(r.org_key),
  connectionId: String(r.connection_id),
  status: r.status as PullStatus,
  started: r.started === true,
  cursor: r.cursor === null ? null : String(r.cursor),
  lines: Number(r.lines),
  error: r.error === null ? null : String(r.error),
  startedAt: String(r.started_at),
  updatedAt: String(r.updated_at),
  finishedAt: r.finished_at === null ? null : String(r.finished_at),
});

const now = () => new Date().toISOString();

async function deleteLines(db: Db, pullIds: string[]) {
  for (const id of pullIds) await db.run("DELETE FROM open_po_lines WHERE pull_id = ?", id);
}

/** A new pull. Any other pull still running for this connection is dropped: only one at a time. */
export async function createPull(orgKey: string, connectionId: string, startedBy: string | null): Promise<OpenPoPull> {
  const id = randomUUID();
  await getDb().tx(async (db) => {
    const running = await db.all<Row>("SELECT id FROM open_po_pulls WHERE org_key = ? AND connection_id = ? AND status = 'running'", orgKey, connectionId);
    await deleteLines(db, running.map((r) => String(r.id)));
    await db.run("DELETE FROM open_po_pulls WHERE org_key = ? AND connection_id = ? AND status = 'running'", orgKey, connectionId);
    const t = now();
    await db.run("INSERT INTO open_po_pulls (id, org_key, connection_id, status, started_by, started_at, updated_at) VALUES (?, ?, ?, 'running', ?, ?, ?)", id, orgKey, connectionId, startedBy, t, t);
  });
  return (await getPull(orgKey, id))!;
}

export async function getPull(orgKey: string, id: string): Promise<OpenPoPull | undefined> {
  const r = await getDb().get<Row>("SELECT * FROM open_po_pulls WHERE id = ? AND org_key = ?", id, orgKey);
  return r ? toPull(r) : undefined;
}

/** The newest finished pull, of one connection or of any. */
export async function latestDone(orgKey: string, connectionId?: string): Promise<OpenPoPull | undefined> {
  const r = connectionId
    ? await getDb().get<Row>("SELECT * FROM open_po_pulls WHERE org_key = ? AND connection_id = ? AND status = 'done' ORDER BY finished_at DESC LIMIT 1", orgKey, connectionId)
    : await getDb().get<Row>("SELECT * FROM open_po_pulls WHERE org_key = ? AND status = 'done' ORDER BY finished_at DESC LIMIT 1", orgKey);
  return r ? toPull(r) : undefined;
}

/** Takes the pull for one step; false if another request is reading it right now. */
export async function claim(orgKey: string, id: string, leaseMs: number): Promise<boolean> {
  const t = now();
  const until = new Date(Date.now() + leaseMs).toISOString();
  const { changes } = await getDb().run(
    "UPDATE open_po_pulls SET lease_until = ? WHERE id = ? AND org_key = ? AND status = 'running' AND (lease_until IS NULL OR lease_until < ?)",
    until,
    id,
    orgKey,
    t,
  );
  return changes === 1;
}

export async function release(orgKey: string, id: string) {
  await getDb().run("UPDATE open_po_pulls SET lease_until = NULL WHERE id = ? AND org_key = ?", id, orgKey);
}

// org_key on every line too, so a workspace wipe (and the demo's nightly reset) removes them.
const COLUMNS = "pull_id, org_key, seq, order_number, order_date, vendor_number, vendor_name, expected_date, item_number, description, quantity, received, invoiced, unit_price, line_amount, currency, status, location";
const INSERT_BATCH = 500;

/** Saves one page and the cursor to the next, together. Without a next page the pull is finished. */
export async function savePage(orgKey: string, pull: OpenPoPull, lines: OpenPoLine[], next: string | undefined): Promise<OpenPoPull> {
  await getDb().tx(async (db) => {
    for (let i = 0; i < lines.length; i += INSERT_BATCH) {
      const batch = lines.slice(i, i + INSERT_BATCH);
      const params: Params = [];
      batch.forEach((l, j) => {
        params.push(pull.id, orgKey, pull.lines + i + j, l.orderNumber, l.orderDate, l.vendorNumber, l.vendorName, l.expectedDate, l.itemNumber, l.description, l.quantity, l.received, l.invoiced, l.unitPrice, l.lineAmount, l.currency, l.status, l.location ?? "");
      });
      const row = `(${Array(18).fill("?").join(", ")})`;
      await db.run(`INSERT INTO open_po_lines (${COLUMNS}) VALUES ${batch.map(() => row).join(", ")}`, ...params);
    }
    const t = now();
    if (next === undefined) {
      await db.run("UPDATE open_po_pulls SET status = 'done', cursor = NULL, started = TRUE, lines = lines + ?, lease_until = NULL, updated_at = ?, finished_at = ? WHERE id = ? AND org_key = ?", lines.length, t, t, pull.id, orgKey);
      // Only the newest finished pull per connection is kept.
      const old = await db.all<Row>("SELECT id FROM open_po_pulls WHERE org_key = ? AND connection_id = ? AND status <> 'running' AND id <> ?", orgKey, pull.connectionId, pull.id);
      await deleteLines(db, old.map((r) => String(r.id)));
      await db.run("DELETE FROM open_po_pulls WHERE org_key = ? AND connection_id = ? AND status <> 'running' AND id <> ?", orgKey, pull.connectionId, pull.id);
    } else {
      await db.run("UPDATE open_po_pulls SET cursor = ?, started = TRUE, lines = lines + ?, updated_at = ? WHERE id = ? AND org_key = ?", next, lines.length, t, pull.id, orgKey);
    }
  });
  return (await getPull(orgKey, pull.id))!;
}

/** Marks a pull failed and drops what it read; the previous finished pull stays. */
export async function failPull(orgKey: string, id: string, error: string): Promise<OpenPoPull | undefined> {
  await getDb().tx(async (db) => {
    await deleteLines(db, [id]);
    await db.run("UPDATE open_po_pulls SET status = 'failed', cursor = NULL, lines = 0, error = ?, lease_until = NULL, updated_at = ? WHERE id = ? AND org_key = ?", error.slice(0, 500), now(), id, orgKey);
  });
  return getPull(orgKey, id);
}

// ─── Reading a pull ────────────────────────────────────────────────────────

/** "to_invoice": received and not invoiced yet (GRNI). "to_receive": still to come in. */
export type LineFilter = "all" | "to_invoice" | "to_receive";

const FILTER_SQL: Record<LineFilter, string> = {
  all: "",
  to_invoice: " AND received IS NOT NULL AND received - COALESCE(invoiced, 0) > 0.000001",
  to_receive: " AND received IS NOT NULL AND quantity - received > 0.000001",
};

const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

function where(pullId: string, q: string, filter: LineFilter): { sql: string; params: Params } {
  const params: Params = [pullId];
  let sql = "pull_id = ?" + FILTER_SQL[filter];
  const term = q.trim().slice(0, 100);
  if (term) {
    const like = `%${likeEscape(term.toLowerCase())}%`;
    sql += " AND (LOWER(order_number) LIKE ? OR LOWER(vendor_number) LIKE ? OR LOWER(vendor_name) LIKE ? OR LOWER(item_number) LIKE ? OR LOWER(description) LIKE ?)";
    params.push(like, like, like, like, like);
  }
  return { sql, params };
}

const toLine = (r: Row): OpenPoLine => ({
  orderNumber: String(r.order_number),
  orderDate: String(r.order_date),
  vendorNumber: String(r.vendor_number),
  vendorName: String(r.vendor_name),
  expectedDate: String(r.expected_date),
  itemNumber: String(r.item_number),
  description: String(r.description),
  quantity: Number(r.quantity),
  received: r.received === null ? null : Number(r.received),
  invoiced: r.invoiced === null ? null : Number(r.invoiced),
  unitPrice: Number(r.unit_price),
  lineAmount: Number(r.line_amount),
  currency: String(r.currency),
  status: String(r.status),
  location: r.location === null || r.location === undefined ? "" : String(r.location),
});

/** One page of a pull's lines, oldest order first, with how many match in all. */
export async function queryLines(pullId: string, opts: { q?: string; filter?: LineFilter; offset?: number; limit?: number }): Promise<{ lines: OpenPoLine[]; total: number }> {
  const { sql, params } = where(pullId, opts.q ?? "", opts.filter ?? "all");
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  const offset = Math.max(opts.offset ?? 0, 0);
  const total = Number((await getDb().get<Row>(`SELECT COUNT(*) AS n FROM open_po_lines WHERE ${sql}`, ...params))?.n ?? 0);
  const rows = await getDb().all<Row>(`SELECT * FROM open_po_lines WHERE ${sql} ORDER BY order_date, order_number, seq LIMIT ? OFFSET ?`, ...params, limit, offset);
  return { lines: rows.map(toLine), total };
}

/** Every line of a pull, in chunks, for a download or a run slot. */
export async function* allLines(pullId: string, chunk = 5000): AsyncGenerator<OpenPoLine[]> {
  for (let after = -1; ; ) {
    const rows = await getDb().all<Row>("SELECT * FROM open_po_lines WHERE pull_id = ? AND seq > ? ORDER BY seq LIMIT ?", pullId, after, chunk);
    if (rows.length === 0) return;
    yield rows.map(toLine);
    after = Number(rows[rows.length - 1].seq);
  }
}

export type PullSummary = {
  lines: number;
  orders: number;
  vendors: number;
  /** Lines with goods received and not invoiced; null where the ERP doesn't track receipts. */
  toInvoice: number | null;
  toReceive: number | null;
  /** Value still to invoice ((ordered − invoiced) × price) per currency. */
  openValue: { currency: string; amount: number }[];
};

export async function summarise(pullId: string): Promise<PullSummary> {
  const db = getDb();
  const head = await db.get<Row>(
    `SELECT COUNT(*) AS lines, COUNT(DISTINCT order_number) AS orders, COUNT(DISTINCT vendor_number) AS vendors, COUNT(received) AS tracked,
       SUM(CASE WHEN received IS NOT NULL AND received - COALESCE(invoiced, 0) > 0.000001 THEN 1 ELSE 0 END) AS to_invoice,
       SUM(CASE WHEN received IS NOT NULL AND quantity - received > 0.000001 THEN 1 ELSE 0 END) AS to_receive
     FROM open_po_lines WHERE pull_id = ?`,
    pullId,
  );
  const value = await db.all<Row>("SELECT currency, SUM((quantity - COALESCE(invoiced, 0)) * unit_price) AS amount FROM open_po_lines WHERE pull_id = ? GROUP BY currency ORDER BY currency", pullId);
  const tracked = Number(head?.tracked ?? 0) > 0;
  return {
    lines: Number(head?.lines ?? 0),
    orders: Number(head?.orders ?? 0),
    vendors: Number(head?.vendors ?? 0),
    toInvoice: tracked ? Number(head?.to_invoice ?? 0) : null,
    toReceive: tracked ? Number(head?.to_receive ?? 0) : null,
    openValue: value.map((r) => ({ currency: String(r.currency), amount: Math.round(Number(r.amount ?? 0) * 100) / 100 })),
  };
}
