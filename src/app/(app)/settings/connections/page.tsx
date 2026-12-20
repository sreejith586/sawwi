import type { Metadata } from "next";
import { Suspense } from "react";
import { connectorsEnabled } from "@/lib/connectors/crypto";
import { DEMO_SOURCES } from "@/lib/connectors/mock";
import { availableConnectors, connectorById, CONNECTORS } from "@/lib/connectors/registry";
import { syncRows } from "@/lib/connectors/rows";
import { getWorkspaceMode, listConnections } from "@/lib/connectors/store";
import { isDemoOrg } from "@/lib/demo/demo";
import { getUser } from "@/lib/saas/store";
import { canManageTeam, canRun, getCurrentSession } from "@/lib/saas/session";
import { AddConnection, ConnectionList, ModeSwitch, OAuthResult, PersonalMailbox, SyncHistory } from "./connections-panel";
import { LoadingState } from "@/components/ui";

export const metadata: Metadata = { title: "Connections" };

async function Connections() {
  const session = await getCurrentSession();
  if (!session) return null;
  const orgKey = session.org.key;
  const labels = Object.fromEntries(CONNECTORS.map((c) => [c.id, c.label]));
  if (isDemoOrg(orgKey)) return <DemoConnections labels={labels} history={await syncRows(orgKey)} />;
  const canManage = canManageTeam(session.access);
  const enabled = connectorsEnabled();
  // Only what the browser needs: no secrets ever leave the server.
  const [all, mode] = await Promise.all([listConnections(orgKey), getWorkspaceMode(orgKey)]);
  // Personal mailboxes (D-115) are each user's own: shown under "Your Gmail", not among the workspace's connections.
  const personal = all.filter((c) => c.ownerUserId);
  const mine = personal.find((c) => c.ownerUserId === session.user.id && c.provider === "gmail");
  const gmailOAuth = connectorById("gmail")?.oauth;
  const teammates = canManage
    ? await Promise.all(personal.filter((c) => c.ownerUserId !== session.user.id).map(async (c) => ({ id: c.id, address: c.accountLabel, owner: (await getUser(c.ownerUserId!))?.name || "A former member" })))
    : null;
  const items = all
    .filter((c) => !c.ownerUserId)
    .map(({ id, provider, accountLabel, status, lastError, lastSyncAt, createdAt, environment }) => ({
      id,
      provider,
      // A workspace Gmail from before personal mailboxes, with nobody to hand it to (D-115).
      accountLabel: provider === "gmail" ? `${accountLabel} (not used: connect your own Gmail above, then remove this)` : accountLabel,
      status,
      lastError,
      lastSyncAt,
      createdAt,
      environment,
    }));
  // The current mode's connections first (D-104).
  items.sort((a, b) => Number(b.environment === mode) - Number(a.environment === mode));
  const counts = { production: items.filter((c) => c.environment === "production").length, sandbox: items.filter((c) => c.environment === "sandbox").length };
  const connectors = availableConnectors()
    .filter((c) => !c.mailbox)
    .map(({ id, label, description, fields, oauth }) => ({
    id,
    label,
    description,
    fields,
    ...(oauth ? { oauth: { ready: oauth.app() !== null, envVars: oauth.envVars } } : {}),
  }));

  return (
    <div className="space-y-10">
      <OAuthResult />
      {canRun(session.access) && (
        <section>
          <h2 className="text-[15px] font-semibold tracking-tight">Your Gmail</h2>
          <div className="mt-3">
            <PersonalMailbox
              mailbox={mine ? { id: mine.id, address: mine.accountLabel, status: mine.status, lastError: mine.lastError, createdAt: mine.createdAt } : null}
              ready={Boolean(gmailOAuth?.app()) && enabled}
              envVars={gmailOAuth?.envVars ?? []}
              teammates={teammates}
            />
          </div>
        </section>
      )}
      <ModeSwitch mode={mode} counts={counts} canManage={canManage} />
      <p className="text-sm text-muted">
        Connect a source once and pull its data straight into a reconciliation instead of exporting and uploading a file. Sawwi only reads from your
        systems, and imported data goes through the same column mapping as an upload, so it is remembered next time. Your Gmail feeds your own Inbox:
        Sawwi fetches only email from your suppliers, couriers, marketplaces and payment providers (and your Inbox rules), sends invoices, remittances and
        settlements on to their automations, and sends only the emails you approve, one by one.
      </p>

      <section>
        <h2 className="text-[15px] font-semibold tracking-tight">Your connections</h2>
        <div className="mt-3">
          <ConnectionList items={items} canManage={canManage} labels={labels} mode={mode} />
          <p className="mt-2 text-xs text-muted">
            Sawwi marks each connection Sandbox or Production from what the provider says (e.g. a Business Central environment called Sandbox, a NetSuite
            _SB account). Change it here if it guessed wrong.
          </p>
        </div>
      </section>

      {canManage && (
        <section>
          <h2 className="text-[15px] font-semibold tracking-tight">Add a connection</h2>
          <div className="mt-3">
            {enabled ? (
              <AddConnection connectors={connectors} />
            ) : (
              <p className="rounded-xl border border-dashed border-border p-5 text-sm text-muted">
                Connections are switched off on this server: it needs an encryption key for stored tokens (<code>SAWWI_CONNECTOR_KEYS</code>, see the
                README).
              </p>
            )}
          </div>
          <p className="mt-2 text-xs text-muted">More sources (Amazon SP-API, Odoo, Zoho Books, Salla, Zid, payment gateways, bank feeds) are planned.</p>
        </section>
      )}

      <section>
        <h2 className="text-[15px] font-semibold tracking-tight">Import history</h2>
        <div className="mt-3">
          <SyncHistory rows={await syncRows(orgKey)} />
        </div>
      </section>
    </div>
  );
}

/** The demo store (D-32): its built-in sources, read-only. Visitors can't add real connections here. */
function DemoConnections({ labels, history }: { labels: Record<string, string>; history: Awaited<ReturnType<typeof syncRows>> }) {
  return (
    <div className="space-y-10">
      <p className="text-sm text-muted">
        This live demo has built-in sources with invented data: two Business Central companies (a trading company and the web store&rsquo;s books), a Magento store, a distributor&rsquo;s books in QuickBooks Online, Xero and NetSuite, a Gmail mailbox whose suppliers answer supplier ordering&rsquo;s emails, and demo files for the other side of
        each reconciliation (marketplace, gateway, courier, warehouse, bank). On a reconciliation, click <strong>Fill with demo data</strong>, or use
        “Import from a connection” on a file. In your own workspace you connect your real systems here.
      </p>
      <section>
        <h2 className="text-[15px] font-semibold tracking-tight">Demo sources</h2>
        <ul className="mt-3 divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface shadow-xs">
          {DEMO_SOURCES.map((d) => (
            <li key={d.id} className="px-4 py-3">
              <p className="text-sm font-medium">{d.accountLabel}</p>
              <p className="text-xs text-muted">{labels[d.provider] ?? d.provider} · built into the demo</p>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="text-[15px] font-semibold tracking-tight">Import history</h2>
        <div className="mt-3">
          <SyncHistory rows={history} />
        </div>
      </section>
    </div>
  );
}

export default function ConnectionsPage() {
  return (
    <Suspense fallback={<LoadingState label="Loading connections…" />}>
      <Connections />
    </Suspense>
  );
}
