import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { getRound, latestRound, listRounds } from "@/lib/automation/supplier-ordering/store";
import { CUTOFF_CHOICES, getSettings, invoiceSupply, latestPull } from "@/lib/automation/supplier-ordering/service";
import { salesOrderSources } from "@/lib/automation/supplier-ordering/sales-orders";
import { currentTarget } from "@/lib/automation/purchase-invoices/service";
import { isDemoOrg } from "@/lib/demo/demo";
import { canRun, getCurrentSession } from "@/lib/saas/session";
import { OrderingWorkspace } from "./workspace";

export const metadata: Metadata = { title: "Supplier ordering" };
export const maxDuration = 60;

// Supplier ordering (D-109, D-110). Phase 1: step 1, "What to order": the day's demand netted
// against open purchase orders and supplier invoices, per item and location. Steps 2–4 follow.

async function Workspace({ searchParams }: { searchParams: Promise<{ round?: string }> }) {
  await connection();
  const session = await getCurrentSession();
  if (!session) return null;
  const orgKey = session.org.key;
  const { round: roundId } = await searchParams;
  const [round, rounds, settings, { sources, pull }, invoices, target, salesSources] = await Promise.all([
    roundId ? getRound(orgKey, roundId) : latestRound(orgKey),
    listRounds(orgKey),
    getSettings(orgKey),
    latestPull(orgKey),
    invoiceSupply(orgKey),
    currentTarget(orgKey),
    salesOrderSources(orgKey),
  ]);
  return (
    <OrderingWorkspace
      round={round ?? null}
      rounds={rounds}
      settings={settings}
      cutoffChoices={CUTOFF_CHOICES}
      pull={pull}
      sources={sources}
      salesSources={salesSources}
      defaultConnectionId={target?.connectionId}
      invoices={{ invoices: invoices.invoices, lines: invoices.lines.length }}
      canEdit={canRun(session.access)}
      demo={isDemoOrg(orgKey)}
    />
  );
}

export default function SupplierOrderingPage({ searchParams }: { searchParams: Promise<{ round?: string }> }) {
  return (
    <div>
      <Link href="/automation" className="text-sm text-muted hover:text-foreground">
        ← Automation
      </Link>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">Supplier ordering</h1>
      <p className="mt-1 max-w-2xl text-sm text-muted">
        Pull today&apos;s open sales orders from Business Central, or upload the sleeping orders file. Sawwi takes off what is already in stock, invoiced by suppliers and on open purchase orders in Business Central,
        and shows what is left to order, item by item and location by location. Nothing is written to the ERP.
      </p>
      <Suspense fallback={<p className="mt-6 text-muted">Loading today&apos;s order…</p>}>
        <Workspace searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
