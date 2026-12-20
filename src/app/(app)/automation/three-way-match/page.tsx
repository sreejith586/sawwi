import type { Metadata } from "next";
import { AUTOMATION_ICONS } from "@/components/shell/nav";
import { connection } from "next/server";
import { Suspense } from "react";
import { currentTarget, listViews } from "@/lib/automation/purchase-invoices/service";
import { threeWay } from "@/lib/automation/purchase-invoices/three-way";
import { openPoSources } from "@/lib/connectors/open-pos";
import { latestDone, summarise } from "@/lib/connectors/open-pos-store";
import { canRun, getCurrentSession } from "@/lib/saas/session";
import { Board, type MatchRow } from "./board";
import { OpenPos, type LatestPull } from "./open-pos";
import { LoadingState, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Three-way match" };

// The three-way match workspace (D-101): the purchase invoices Sawwi read, each against its
// purchase order and goods receipt. Invoices come in through Purchase invoices; this page is the
// match view across all of them, with the exceptions first.

async function Workspace() {
  await connection();
  const session = await getCurrentSession();
  if (!session) return null;
  const orgKey = session.org.key;
  const [views, target, sources, done] = await Promise.all([listViews(orgKey), currentTarget(orgKey), openPoSources(orgKey), latestDone(orgKey)]);
  // The newest pull from a connection that's still here (D-103).
  const source = done && sources.find((s) => s.connectionId === done.connectionId);
  const latest: LatestPull | null = done && source ? { id: done.id, lines: done.lines, finishedAt: done.finishedAt ?? done.updatedAt, source: source.label, summary: await summarise(done.id) } : null;
  const rows: MatchRow[] = views
    .filter((v) => v.status !== "failed")
    .map((v) => ({
      id: v.id,
      fileName: v.fileName,
      status: v.status,
      draft: v.draft,
      result: threeWay(v.draft, { erp: Boolean(target), pushedToOrder: v.status === "pushed" && v.erp?.mode === "order" }),
      createdAt: v.createdAt,
    }));
  return (
    <>
      <Board rows={rows} target={target?.label ?? null} canEdit={canRun(session.access)} />
      <div className="mt-6">
        <OpenPos sources={sources} defaultConnectionId={target?.connectionId} latest={latest} canEdit={canRun(session.access)} />
      </div>
    </>
  );
}

export default function ThreeWayMatchPage() {
  const Icon = AUTOMATION_ICONS["three-way-match"]!;
  return (
    <div>
      <PageHeader
        back={{ href: "/automation", label: "Automation" }}
        icon={<Icon className="size-5" />}
        title="Three-way match"
        description={
          <>
          Pay only for what you ordered, at the PO price, and actually received. Every supplier invoice Sawwi reads is matched line by line to the vendor&apos;s
          open purchase order lines in Business Central and the goods receipts (GRNs) on them. Exceptions come first: lines on no order, billed above the
          quantity received, or at a different price.
          </>
        }
      />
      <Suspense fallback={<LoadingState label="Loading invoices…" />}>
        <Workspace />
      </Suspense>
    </div>
  );
}
