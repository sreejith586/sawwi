import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CalendarIcon } from "@/components/icons";
import { DueList } from "@/components/schedules/due-list";
import { buttonClass, EmptyState, LoadingState, PageHeader, SectionHeader } from "@/components/ui";
import { canRun, getCurrentSession } from "@/lib/saas/session";
import { dueSchedules, scheduleRows } from "@/lib/schedules/view";
import { SchedulesTable } from "./schedules-table";

export const metadata: Metadata = { title: "Schedules" };

async function Schedules() {
  const session = await getCurrentSession();
  if (!session) return null;
  const orgKey = session.org.key;
  const rows = await scheduleRows(orgKey);
  const due = await dueSchedules(orgKey);
  const canEdit = canRun(session.access);

  if (rows.length === 0) {
    return (
      <EmptyState
        icon={<CalendarIcon className="size-5" />}
        title="No schedules yet"
        description={
          <>
            Open a template and choose &quot;Remind us every week or month&quot;. When it&apos;s due it shows up here and on Home, ready for that
            period&apos;s files, and your saved column mappings are reused.
          </>
        }
        action={
          <Link href="/templates" className={buttonClass("primary")}>
            Browse templates
          </Link>
        }
      />
    );
  }

  return (
    <div className="space-y-10">
      <section>
        <SectionHeader title="Due now" count={due.length} />
        {due.length ? (
          <DueList rows={due} canStart={canEdit} />
        ) : (
          <EmptyState compact title="Nothing due" description="You&apos;re up to date." />
        )}
      </section>
      <section>
        <SectionHeader title="All schedules" count={rows.length} />
        <SchedulesTable rows={rows} canEdit={canEdit} />
      </section>
    </div>
  );
}

export default function SchedulesPage() {
  return (
    <div>
      <PageHeader
        title="Schedules"
        description={
          <>
            Recurring reconciliations. Each one comes due weekly or monthly; start it, upload that period&apos;s files and Sawwi reuses the column
            mappings it saved last time. Dates are in UTC.
          </>
        }
      />
      <Suspense fallback={<LoadingState label="Loading schedules…" />}>
        <Schedules />
      </Suspense>
    </div>
  );
}
