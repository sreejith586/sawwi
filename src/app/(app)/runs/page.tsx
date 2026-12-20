import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PlusIcon, RunsIcon } from "@/components/icons";
import { buttonClass, EmptyState, LoadingState, PageHeader } from "@/components/ui";
import { getProfile } from "@/lib/profile/session";
import { orgKeyFor } from "@/lib/runs/access";
import { listRuns } from "@/lib/runs/store";
import { runRows } from "@/lib/tables/run-rows";
import { RunsTable } from "./runs-table";

export const metadata: Metadata = { title: "Reconciliations" };

async function History() {
  const profile = await getProfile();
  if (!profile) return null;
  const rows = await runRows(await listRuns(orgKeyFor(profile)));
  if (rows.length === 0) {
    return (
      <EmptyState
        icon={<RunsIcon className="size-5" />}
        title="No reconciliations yet"
        description="Pick a template, upload two files and Sawwi does the matching."
        action={
          <Link href="/templates" className={buttonClass("primary")}>
            Browse templates
          </Link>
        }
      />
    );
  }
  return (
    <RunsTable rows={rows} />
  );
}

export default function RunsPage() {
  return (
    <div>
      <PageHeader
        title="Reconciliations"
        description="Every reconciliation you&apos;ve started, newest first."
        actions={
          <Link href="/templates" className={buttonClass("primary")}>
            <PlusIcon className="size-4" />
            New reconciliation
          </Link>
        }
      />
      <Suspense fallback={<LoadingState label="Loading reconciliations…" />}>
        <History />
      </Suspense>
    </div>
  );
}
