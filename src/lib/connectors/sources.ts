import { isDemoOrg } from "@/lib/demo/demo";
import { DEMO_SOURCES, demoConnectionId, demoSourceOffers } from "./mock";
import { availableConnectors, connectorById } from "./registry";
import { activeConnections } from "./store";

/** What the run page needs to offer "Import from a connection": no secrets. */
export type ImportSource = {
  connectionId: string;
  label: string;
  provider: string;
  status: string;
  reports: { id: string; label: string; slots: string[] }[];
  /** Can list every open purchase order, for "Pull open POs" (D-103). */
  openPos: boolean;
};

const reportsOf = (id: string) => connectorById(id)?.reports.map(({ id, label, slots }) => ({ id, label, slots })) ?? [];

/** The demo store has only its built-in sources (D-32); real workspaces only their own connections. */
export async function importSources(orgKey: string): Promise<ImportSource[]> {
  if (isDemoOrg(orgKey)) {
    // Mailboxes (D-114) have no reports to import.
    return DEMO_SOURCES.filter((d) => reportsOf(d.provider).length > 0).map((d) => ({
      connectionId: demoConnectionId(d.id),
      label: `${connectorById(d.provider)!.label}: ${d.accountLabel}`,
      provider: d.provider,
      status: "connected",
      reports: reportsOf(d.provider).filter((r) => demoSourceOffers(d, r.id)),
      openPos: Boolean(connectorById(d.provider)?.openPurchaseOrders) && demoSourceOffers(d, "purchase_order_lines"),
    }));
  }
  return (await activeConnections(orgKey)).flatMap((c) => {
    const connector = availableConnectors().find((x) => x.id === c.provider);
    if (!connector || connector.reports.length === 0) return [];
    return [{ connectionId: c.id, label: `${connector.label}: ${c.accountLabel}`, provider: c.provider, status: c.status, reports: connector.reports.map(({ id, label, slots }) => ({ id, label, slots })), openPos: Boolean(connector.openPurchaseOrders) }];
  });
}
