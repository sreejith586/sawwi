import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { RangeFilter } from "@/components/dashboard/range-filter";
import { DashboardIcon, ReportsIcon } from "@/components/icons";
import { buttonClass, cardClass, LoadingState, PageHeader } from "@/components/ui";
import { loadRecords, type Area } from "@/lib/dashboard/load";
import { parseDateRange, rangeQuery } from "@/lib/dashboard/range";
import type { Records } from "@/lib/dashboard/records";
import { REPORTS } from "@/lib/reports/catalog";
import { getCurrentSession } from "@/lib/saas/session";

export const metadata: Metadata = { title: "Reports" };

// Reports (D-125): the catalogue of standard reports, each for the chosen period and filters, as Excel,
// CSV or PDF. Each card is a plain GET form to /api/reports/{id}: the format button submits it and the
// browser downloads the file. Read-only, so every member can download, viewers included.

type Params = Promise<{ range?: string; from?: string; to?: string }>;

/** How many records each area has in the period, so a card can say what the file will hold. */
const inPeriod = (r: Records): Record<Area, string> => ({
  runs: `${r.runs.length} reconciliation run${r.runs.length === 1 ? "" : "s"}`,
  invoices: `${r.invoices.length} invoice${r.invoices.length === 1 ? "" : "s"}`,
  ordering: `${r.rounds.length} ordering round${r.rounds.length === 1 ? "" : "s"}`,
  cod: `${r.cod.length} remittance batch${r.cod.length === 1 ? "" : "es"}`,
  settlements: `${r.settlements.length} settlement${r.settlements.length === 1 ? "" : "s"}`,
  inbox: r.inbox.connected ? `${r.inbox.mail.length} email${r.inbox.mail.length === 1 ? "" : "s"} in your Inbox` : "Your Gmail isn't connected",
});
const hasAny = (r: Records, a: Area) => (a === "runs" ? r.runs : a === "invoices" ? r.invoices : a === "ordering" ? r.rounds : a === "cod" ? r.cod : a === "settlements" ? r.settlements : r.inbox.mail).length > 0;

async function Catalogue({ searchParams }: { searchParams: Params }) {
  await connection();
  const session = await getCurrentSession();
  if (!session) return null;
  const range = parseDateRange(await searchParams);
  const records = await loadRecords(session.org.key, session.user.id, range);
  const counts = inPeriod(records);
  const keep = rangeQuery(range);
  const groups = [...new Set(REPORTS.map((r) => r.group))];
  return (
    <div className="space-y-8">
      <RangeFilter range={range} basePath="/reports" />
      {groups.map((g) => (
        <section key={g}>
          <h2 className="mb-3 text-[15px] font-semibold tracking-tight">{g}</h2>
          <div className="grid gap-3 lg:grid-cols-2">
            {REPORTS.filter((r) => r.group === g).map((r) => {
              const empty = !hasAny(records, r.area);
              return (
                <form key={r.id} method="get" action={`/api/reports/${r.id}`} className={`${cardClass} flex flex-col p-4 sm:p-5`}>
                  {Object.entries(keep).map(([k, v]) => (
                    <input key={k} type="hidden" name={k} value={v} />
                  ))}
                  <div className="flex items-start gap-3">
                    <span className="hidden size-9 shrink-0 place-items-center rounded-lg border border-border bg-surface-muted text-muted sm:grid">
                      <ReportsIcon className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="font-semibold tracking-tight">{r.title}</h3>
                      <p className="mt-0.5 text-sm text-pretty text-muted">{r.description}</p>
                      <ul className="mt-2 list-disc space-y-0.5 pl-4 text-xs text-muted">
                        {r.contents.map((c) => (
                          <li key={c}>{c}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  {r.filters.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {r.filters.map((f) => {
                        const options = f.options(records);
                        return (
                          <label key={f.key} className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
                            {f.label}
                            <select name={f.key} defaultValue="" className="h-8 max-w-[14rem] rounded-md border border-border bg-surface px-2 text-[13px] text-foreground">
                              <option value="">All</option>
                              {options.map((o) => (
                                <option key={o} value={o}>
                                  {o}
                                </option>
                              ))}
                            </select>
                          </label>
                        );
                      })}
                    </div>
                  )}
                  <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-4">
                    <p className="text-xs text-muted">
                      {counts[r.area]} · {range.label.toLowerCase()}
                    </p>
                    <div className="flex gap-1.5" role="group" aria-label={`Download ${r.title}`}>
                      {(["xlsx", "csv", "pdf"] as const).map((f) => (
                        <button key={f} type="submit" name="format" value={f} className={buttonClass(f === "xlsx" ? "primary" : "secondary", "sm")} title={empty ? "Nothing in this period: the file will only have headings." : undefined}>
                          {f === "xlsx" ? "Excel" : f.toUpperCase()}
                        </button>
                      ))}
                    </div>
                  </div>
                </form>
              );
            })}
          </div>
        </section>
      ))}
      <p className="text-xs text-muted">
        Files are made when you click, from the same records as the Dashboard; nothing is stored. Excel and CSV keep Arabic text; PDFs show Latin text only and the first 2,000 rows of each table. Dates are in UTC. The assistant can make these too: ask it for a report.
      </p>
    </div>
  );
}

export default function ReportsPage({ searchParams }: { searchParams: Params }) {
  return (
    <div>
      <PageHeader
        icon={<ReportsIcon className="size-5" />}
        title="Reports"
        description="Standard reports for any period, ready to share: download each as Excel, CSV or PDF."
        actions={
          <Link href="/dashboard" className={buttonClass("secondary")}>
            <DashboardIcon className="size-4" />
            Dashboard
          </Link>
        }
      />
      <Suspense fallback={<LoadingState label="Loading reports…" rows={6} />}>
        <Catalogue searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
