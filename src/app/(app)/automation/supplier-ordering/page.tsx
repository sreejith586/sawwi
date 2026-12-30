import type { Metadata } from "next";
import { AUTOMATION_ICONS } from "@/components/shell/nav";
import { connection } from "next/server";
import { Suspense } from "react";
import { getRound, latestRound, listRounds } from "@/lib/automation/supplier-ordering/store";
import { CUTOFF_CHOICES, getSettings, invoiceSupply, latestPull } from "@/lib/automation/supplier-ordering/service";
import { salesOrderSources } from "@/lib/automation/supplier-ordering/sales-orders";
import { mailView } from "@/lib/automation/supplier-ordering/mail";
import { allocationView } from "@/lib/automation/supplier-ordering/orders";
import { listSuppliers, pricingView, vendorOptions } from "@/lib/automation/supplier-ordering/pricing";
import { currentTarget } from "@/lib/automation/purchase-invoices/service";
import { isDemoOrg } from "@/lib/demo/demo";
import { canRun, getCurrentSession } from "@/lib/saas/session";
import { OrderingWorkspace } from "./workspace";
import { AutomationPlanNote } from "@/components/billing/plan-note";
import { LoadingState, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Supplier ordering" };
export const maxDuration = 60;

// Supplier ordering (D-109). Step 1, "What to order" (D-110, D-111): the day's demand netted against
// open purchase orders and supplier invoices, per item and location. Step 2, "Ask for prices"
// (D-112, ?step=prices): price requests to suppliers and their replies. Steps 3 "Pick suppliers"
// (?step=pick) and 4 "Send orders" (?step=orders) (D-113): allocation, confirmations, order
// sheets and the Business Central workbook.

async function Workspace({ searchParams }: { searchParams: Promise<{ round?: string; step?: string }> }) {
  await connection();
  const session = await getCurrentSession();
  if (!session) return null;
  const orgKey = session.org.key;
  const { round: roundId, step } = await searchParams;
  const [round, rounds, settings, { sources, pull }, invoices, target, salesSources] = await Promise.all([
    roundId ? getRound(orgKey, roundId) : latestRound(orgKey),
    listRounds(orgKey),
    getSettings(orgKey),
    latestPull(orgKey),
    invoiceSupply(orgKey),
    currentTarget(orgKey),
    salesOrderSources(orgKey),
  ]);
  const [suppliers, vendors] = await Promise.all([listSuppliers(orgKey), vendorOptions(orgKey).catch(() => [])]);
  const shown = round?.rfq && (step === "prices" || step === "pick" || step === "orders") ? step : "needs";
  const view = round?.rfq ? await pricingView(orgKey, round) : undefined;
  const allocation = round?.rfq && (shown === "pick" || shown === "orders") ? await allocationView(orgKey, round) : undefined;
  const mail = round?.rfq && (shown === "prices" || shown === "orders") ? await mailView(orgKey, round, session.user.id) : undefined;
  return (
    <>
      <AutomationPlanNote org={session.org} />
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
        step={shown}
        allocation={allocation}
        mail={mail}
        suppliers={suppliers}
        vendors={vendors}
        pricing={view}
      />
    </>
  );
}

export default function SupplierOrderingPage({ searchParams }: { searchParams: Promise<{ round?: string; step?: string }> }) {
  const Icon = AUTOMATION_ICONS["supplier-ordering"]!;
  return (
    <div>
      <PageHeader
        back={{ href: "/automation", label: "Automation" }}
        icon={<Icon className="size-5" />}
        title="Supplier ordering"
        description={
          <>
          Pull today&apos;s open sales orders from Business Central, or upload the sleeping orders file. Sawwi takes off what is already in stock, invoiced by suppliers and on open purchase orders in Business Central,
          and shows what is left to order, item by item and location by location. Then ask your suppliers for prices on it. Nothing is written to the ERP until you confirm it in step 4.
          </>
        }
      />
      <Suspense fallback={<LoadingState label="Loading today’s order…" />}>
        <Workspace searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
