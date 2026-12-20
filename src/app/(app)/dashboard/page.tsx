import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { loadDemoActivity } from "@/app/actions/dashboard";
import { KpiTile, SectionBlock } from "@/components/dashboard/charts";
import { RangeFilter } from "@/components/dashboard/range-filter";
import { CashIcon, CartIcon, DashboardIcon, InboxIcon, InvoiceIcon, ReportsIcon, RunsIcon, StoreIcon } from "@/components/icons";
import { buttonClass, LoadingState, PageHeader } from "@/components/ui";
import { hasDemoActivity } from "@/lib/dashboard/demo-activity";
import { loadRecords } from "@/lib/dashboard/load";
import { buildDashboard } from "@/lib/dashboard/metrics";
import { parseDateRange, rangeQuery } from "@/lib/dashboard/range";
import { isDemoOrg } from "@/lib/demo/demo";
import { getCurrentSession } from "@/lib/saas/session";

export const metadata: Metadata = { title: "Dashboard" };

// The Dashboard (D-125): the workspace's key figures for a period, one section per area, each as KPI
// tiles and charts that drill down to a breakdown and the records behind it. Read-only, so every member
// sees it, viewers included. Figures are computed on the server from the stores (lib/dashboard).

type Params = Promise<{ range?: string; from?: string; to?: string }>;

const ICONS: Record<string, React.ReactNode> = {
  reconciliations: <RunsIcon className="size-4" />,
  "purchase-invoices": <InvoiceIcon className="size-4" />,
  "supplier-ordering": <CartIcon className="size-4" />,
  cod: <CashIcon className="size-4" />,
  settlements: <StoreIcon className="size-4" />,
  inbox: <InboxIcon className="size-4" />,
};

async function DashboardBody({ searchParams }: { searchParams: Params }) {
  await connection();
  const session = await getCurrentSession();
  if (!session) return null;
  const range = parseDateRange(await searchParams);
  const orgKey = session.org.key;
  const [records, demoSeeded] = await Promise.all([loadRecords(orgKey, session.user.id, range), isDemoOrg(orgKey) ? hasDemoActivity(orgKey) : Promise.resolve(true)]);
  const data = buildDashboard(range, records);
  return (
    <div className="space-y-10">
      <div className="space-y-4">
        <RangeFilter range={range} basePath="/dashboard" />
        {!demoSeeded && (
          <form action={loadDemoActivity} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand/25 bg-brand-soft/60 px-4 py-3 text-sm">
            <p>
              <span className="font-medium">This is the demo workspace.</span> <span className="text-muted">Fill it with 90 days of sample activity to see every chart and report with numbers in it. It&apos;s cleared with the rest of the demo at midnight UTC.</span>
            </p>
            <button type="submit" className={buttonClass("primary", "sm")}>
              Load sample activity
            </button>
          </form>
        )}
        {data.glance.length > 0 && (
          <div>
            <p className="mb-2 text-xs font-medium tracking-wide text-muted uppercase">At a glance · {range.label}</p>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              {data.glance.map((k) => (
                <KpiTile key={k.section} kpi={k} href={`#${k.section}`} />
              ))}
            </div>
          </div>
        )}
      </div>
      {data.sections.map((s) => (
        <SectionBlock key={s.id} section={s} icon={ICONS[s.id]} />
      ))}
      <p className="text-xs text-muted">
        Days are in UTC. Money figures add up one currency per area, the one most of its records are in; a note says when records in other currencies are left out. Click a tile, bar, slice or point for its breakdown and records.{" "}
        <Link href={`/reports?${new URLSearchParams(rangeQuery(range))}`} className="text-brand underline underline-offset-2">
          Download the figures as reports
        </Link>
        .
      </p>
    </div>
  );
}

export default function DashboardPage({ searchParams }: { searchParams: Params }) {
  return (
    <div>
      <PageHeader
        icon={<DashboardIcon className="size-5" />}
        title="Dashboard"
        description="Your workspace at a glance: reconciliations, purchase invoices, supplier ordering, COD remittances, marketplace settlements and your Inbox. Click any figure to see what's behind it."
        actions={
          <Link href="/reports" className={buttonClass("secondary")}>
            <ReportsIcon className="size-4" />
            Reports
          </Link>
        }
      />
      <Suspense fallback={<LoadingState label="Loading the dashboard…" rows={6} />}>
        <DashboardBody searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
