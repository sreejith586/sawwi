import { isDemoOrg } from "@/lib/demo/demo";
import { DEMO_SOURCES, demoConnectionId, demoSourceOffers } from "@/lib/connectors/mock";
import { loadSandbox, sandboxPath, SANDBOX_CONNECTION_ID } from "@/lib/connectors/mock/sandbox";
import { connectorById } from "@/lib/connectors/registry";
import { liveDeps, openConnection } from "@/lib/connectors/service";
import * as connections from "@/lib/connectors/store";
import { ConnectorError, type ConnectorDeps, type OpenSoLine } from "@/lib/connectors/types";
import type { DemandLine, ParsedDemand } from "./demand";
import { daysBefore } from "./netting";

// Supplier ordering's demand straight from the ERP (D-111): the sales order lines not shipped yet
// ("sleeping" orders), read through the workspace's Business Central connection, read-only, in the
// workspace's Sandbox or Production mode (D-104). They become the same item × location demand an
// uploaded file gives, so netting, the dashboard and the Excel work unchanged.

export type SalesOrderSource = { connectionId: string; label: string };

/** More than this and the read stops: a sales order book that size needs a narrower pull. */
export const MAX_SALES_ORDER_LINES = 50_000;
/** One request reads for at most this long (functions run up to 60 s). */
const BUDGET_MS = 45_000;

const canRead = (provider: string) => Boolean(connectorById(provider)?.openSalesOrders);

/** Connections whose ERP can list open sales orders, in the workspace's mode. The demo has its mock Business Central. */
export async function salesOrderSources(orgKey: string): Promise<SalesOrderSource[]> {
  if (isDemoOrg(orgKey)) {
    return DEMO_SOURCES.filter((d) => canRead(d.provider) && demoSourceOffers(d, "sales_order_lines")).map((d) => ({
      connectionId: demoConnectionId(d.id),
      label: `${connectorById(d.provider)!.label}: ${d.accountLabel}`,
    }));
  }
  // activeConnections keeps to the workspace's Sandbox or Production mode (D-104).
  const real = (await connections.activeConnections(orgKey)).filter((c) => canRead(c.provider)).map((c) => ({ connectionId: c.id, label: `${connectorById(c.provider)!.label}: ${c.accountLabel}` }));
  const sandbox = sandboxPath() && (await connections.getWorkspaceMode(orgKey)) === "sandbox" ? await loadSandbox() : undefined;
  return sandbox ? [...real, { connectionId: SANDBOX_CONNECTION_ID, label: `Business Central: ${sandbox.file.company} (mock sandbox, local)` }] : real;
}

/** Every open sales order line of a connection. openConnection refuses the other mode's connections. */
export async function readOpenSalesOrders(orgKey: string, connectionId: string, deps: ConnectorDeps = liveDeps): Promise<OpenSoLine[]> {
  if (!(await salesOrderSources(orgKey)).some((s) => s.connectionId === connectionId)) throw new ConnectorError("That connection can't list open sales orders.");
  const c = await openConnection(orgKey, connectionId, deps);
  const reader = c.connector.openSalesOrders;
  if (!reader) throw new ConnectorError(`${c.connector.label} can't list open sales orders.`);
  const started = Date.now();
  const out: OpenSoLine[] = [];
  for await (const page of reader.pages(c.credentials, undefined, c.deps)) {
    out.push(...page.lines);
    if (out.length > MAX_SALES_ORDER_LINES) throw new ConnectorError(`More than ${MAX_SALES_ORDER_LINES.toLocaleString("en")} open sales order lines, so Sawwi stopped reading. Upload the sleeping orders file instead.`);
    if (page.next && Date.now() - started > BUDGET_MS) throw new ConnectorError("Business Central took too long to list the open sales orders. Try again, or upload the sleeping orders file.");
  }
  return out;
}

export type SalesOrderFilter = { asOf: string; minAgeDays: number };

/** Open sales order lines → demand per item and location: outstanding = quantity − shipped. Orders newer than the minimum age are left out. */
export function demandFromSalesOrders(lines: OpenSoLine[], filter: SalesOrderFilter, source: { connectionId: string; label: string }): ParsedDemand {
  const latest = filter.minAgeDays > 0 ? daysBefore(filter.asOf, filter.minAgeDays) : null;
  const merged = new Map<string, DemandLine>();
  const orders = new Set<string>();
  let tooNew = 0;
  for (const l of lines) {
    const outstanding = l.quantity - l.shipped;
    if (outstanding <= 1e-9 || !l.itemNumber) continue;
    if (latest && l.orderDate && l.orderDate.slice(0, 10) > latest) {
      tooNew++;
      continue;
    }
    orders.add(l.orderNumber);
    const key = `${l.itemNumber.toUpperCase()}\u0000${l.location.toUpperCase()}`;
    const prev = merged.get(key);
    if (prev) {
      prev.qty += outstanding;
      prev.rows++;
    } else {
      merged.set(key, { code: l.itemNumber, description: l.description, location: l.location, qty: outstanding, onHand: null, rows: 1 });
    }
  }
  return {
    lines: [...merged.values()],
    rows: lines.length,
    skipped: tooNew,
    columns: { item: "Item No.", qty: "Quantity − shipped", location: "Location", onHand: null, description: "Description" },
    source: { kind: "erp", connectionId: source.connectionId, label: source.label, orders: orders.size, lines: lines.length, tooNew, minAgeDays: filter.minAgeDays, pulledAt: new Date().toISOString() },
  };
}
