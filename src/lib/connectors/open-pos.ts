import Papa from "papaparse";
import { isDemoOrg } from "@/lib/demo/demo";
import { ingestFiles, type RunContext } from "@/lib/runs/engine";
import type { Run } from "@/lib/runs/types";
import { num } from "./format";
import { DEMO_SOURCES, demoConnectionId, demoSourceFor, demoSourceOffers } from "./mock";
import { loadSandbox, sandboxPath, SANDBOX_CONNECTION_ID } from "./mock/sandbox";
import { connectorById } from "./registry";
import { liveDeps, openConnection } from "./service";
import * as connections from "./store";
import * as store from "./open-pos-store";
import { ConnectorError, ModeMismatchError, type ConnectorDeps, type OpenPoLine } from "./types";

// "Pull open POs" (D-103): every open purchase order line of an ERP connection, however many,
// read page by page over several short requests (each well inside a function's time limit) and
// saved as it comes. The browser drives it: start, then step until done, showing the count. The
// three-way match workspace lists and downloads the result; a reconciliation's PO slot takes it
// as its file.

/** More than this and the pull stops: a workspace with more open PO lines needs a narrower tool. */
export const MAX_OPEN_PO_LINES = 200_000;
/** How long one step reads before it hands back, leaving room for the last page to finish. */
export const STEP_BUDGET_MS = 20_000;
/** A step holds the pull this long at most, so a crashed step doesn't block it for good. */
const LEASE_MS = 90_000;
export const OPEN_PO_REPORT = "open_purchase_orders";

export type OpenPoSource = { connectionId: string; label: string };

const canReadOpenPos = (provider: string) => Boolean(connectorById(provider)?.openPurchaseOrders);

/** Connections whose ERP can list open purchase orders. The demo store has its built-in ones. */
export async function openPoSources(orgKey: string): Promise<OpenPoSource[]> {
  if (isDemoOrg(orgKey)) {
    return DEMO_SOURCES.filter((d) => canReadOpenPos(d.provider) && demoSourceOffers(d, "purchase_order_lines")).map((d) => ({
      connectionId: demoConnectionId(d.id),
      label: `${connectorById(d.provider)!.label}: ${d.accountLabel}`,
    }));
  }
  const real = (await connections.activeConnections(orgKey))
    .filter((c) => canReadOpenPos(c.provider))
    .map((c) => ({ connectionId: c.id, label: `${connectorById(c.provider)!.label}: ${c.accountLabel}` }));
  // The local mock sandbox (D-94), when a developer has one configured; never in production.
  const sandbox = sandboxPath() && (await connections.getWorkspaceMode(orgKey)) === "sandbox" ? await loadSandbox() : undefined;
  return sandbox ? [...real, { connectionId: SANDBOX_CONNECTION_ID, label: `Business Central: ${sandbox.file.company} (mock sandbox, local)` }] : real;
}

export async function startPull(orgKey: string, connectionId: string, userId: string | null): Promise<store.OpenPoPull> {
  if (!(await openPoSources(orgKey)).some((s) => s.connectionId === connectionId)) throw new ConnectorError("That connection can't list open purchase orders.");
  return store.createPull(orgKey, connectionId, userId);
}

const today = () => new Date().toISOString().slice(0, 10);

async function logSync(orgKey: string, connectionId: string, rows: number, error: string | null, run?: { runId: string; slotKey: string }) {
  if (demoSourceFor(connectionId) || connectionId === SANDBOX_CONNECTION_ID) return;
  await connections.recordSync({ orgKey, connectionId, report: OPEN_PO_REPORT, from: today(), to: today(), runId: run?.runId ?? null, slotKey: run?.slotKey ?? null, rows, status: error ? "failed" : "ok", error });
}

/**
 * Reads pages for up to `budgetMs`, saving each, and returns the pull: still running (call again),
 * done, or failed with a message for the user. If another request holds the pull, returns it as is.
 */
export async function stepPull(orgKey: string, pullId: string, opts: { budgetMs?: number; deps?: ConnectorDeps } = {}): Promise<store.OpenPoPull> {
  let pull = await store.getPull(orgKey, pullId);
  if (!pull) throw new ConnectorError("That pull no longer exists. Start it again.");
  if (pull.status !== "running" || !(await store.claim(orgKey, pullId, LEASE_MS))) return pull;
  const started = Date.now();
  const budget = opts.budgetMs ?? STEP_BUDGET_MS;
  let demo = false;
  try {
    const c = await openConnection(orgKey, pull.connectionId, opts.deps ?? liveDeps);
    demo = c.demo || pull.connectionId === SANDBOX_CONNECTION_ID;
    const reader = c.connector.openPurchaseOrders;
    if (!reader) throw new ConnectorError(`${c.connector.label} can't list open purchase orders.`);
    let read = false;
    for await (const page of reader.pages(c.credentials, pull.started ? (pull.cursor ?? undefined) : undefined, c.deps)) {
      read = true;
      if (pull.lines + page.lines.length > MAX_OPEN_PO_LINES) {
        throw new ConnectorError(`More than ${MAX_OPEN_PO_LINES.toLocaleString("en")} open purchase order lines, so Sawwi stopped reading. Close fully received and invoiced orders in the ERP, or ask us about a larger limit.`);
      }
      pull = await store.savePage(orgKey, pull, page.lines, page.next);
      if (pull.status === "done" || Date.now() - started >= budget) break;
    }
    // A reader that ends without a page has nothing more to give.
    if (!read && pull.status === "running") pull = await store.savePage(orgKey, pull, [], undefined);
    if (pull.status === "running") {
      await store.release(orgKey, pullId);
    } else {
      if (!demo) await connections.setConnectionStatus(orgKey, pull.connectionId, "connected", null, new Date().toISOString());
      await logSync(orgKey, pull.connectionId, pull.lines, null);
    }
    return (await store.getPull(orgKey, pullId))!;
  } catch (error) {
    const message = error instanceof ConnectorError ? error.message : "Reading the open purchase orders failed. Try again.";
    if (!(error instanceof ConnectorError)) console.error("open purchase order pull failed", error);
    // Auth, scope or provider problems: flag the connection so Settings shows it.
    else if (!demo && !(error instanceof ModeMismatchError) && !/no longer exists/.test(message)) await connections.setConnectionStatus(orgKey, pull.connectionId, "needs_attention", message).catch(() => undefined);
    await logSync(orgKey, pull.connectionId, 0, message).catch(() => undefined);
    return (await store.failPull(orgKey, pullId, message))!;
  }
}

/** The finished pull, or why it can't be used. */
export async function donePull(orgKey: string, pullId: string): Promise<store.OpenPoPull> {
  const pull = await store.getPull(orgKey, pullId);
  if (!pull) throw new ConnectorError("That pull no longer exists. Pull the open purchase orders again.");
  if (pull.status !== "done") throw new ConnectorError(pull.error ?? "The pull hasn't finished yet.");
  return pull;
}

// ─── As a file ─────────────────────────────────────────────────────────────

/** The same columns as the ERPs' "Purchase order lines" report, so a PO slot maps them with no questions. */
export const OPEN_PO_COLUMNS = ["PO number", "PO date", "Vendor no.", "Supplier", "Expected delivery date", "SKU", "Description", "Qty ordered", "Qty received", "Qty invoiced", "PO unit price (excl. VAT)", "Line amount (excl. VAT)", "Currency", "Status"];

const cells = (l: OpenPoLine) => [
  l.orderNumber, l.orderDate, l.vendorNumber, l.vendorName, l.expectedDate, l.itemNumber, l.description,
  num(l.quantity), l.received === null ? "" : num(l.received), l.invoiced === null ? "" : num(l.invoiced), num(l.unitPrice), num(l.lineAmount), l.currency, l.status,
];

/** The pull as CSV text, a chunk at a time: the header first, then rows. */
export async function* csvChunks(pullId: string): AsyncGenerator<string> {
  yield Papa.unparse([OPEN_PO_COLUMNS]) + "\r\n";
  for await (const lines of store.allLines(pullId)) yield Papa.unparse(lines.map(cells), { header: false }) + "\r\n";
}

export const csvFileName = () => `open-purchase-orders-${today()}.csv`;

/** Puts a finished pull into a run's slot as its file, like an upload. */
export async function ingestIntoRun(run: Run, slotKey: string, pullId: string, ctx: RunContext): Promise<{ rows: number }> {
  const pull = await donePull(run.orgKey, pullId);
  if (pull.lines === 0) throw new ConnectorError("That connection has no open purchase orders.");
  let csv = "";
  for await (const chunk of csvChunks(pull.id)) csv += chunk;
  await ingestFiles(run, slotKey, [{ name: csvFileName(), data: new TextEncoder().encode(csv) }], ctx);
  await logSync(run.orgKey, pull.connectionId, pull.lines, null, { runId: run.id, slotKey });
  return { rows: pull.lines };
}
