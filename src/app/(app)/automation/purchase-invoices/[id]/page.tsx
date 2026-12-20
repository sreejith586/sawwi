import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { currentTarget, matchDataFor, getView, masterData } from "@/lib/automation/purchase-invoices/service";
import { getMasterData } from "@/lib/automation/purchase-invoices/store";
import { llmAvailable } from "@/lib/mapping/llm";
import { EmailSource } from "@/components/email-source";
import { canRun, getCurrentSession } from "@/lib/saas/session";
import { Review } from "./review";
import { BackLink, LoadingState } from "@/components/ui";

/** OCR of a scan plus an AI reading (D-69) can take a while; this covers the server actions on the page too. */
export const maxDuration = 300;

export const metadata: Metadata = { title: "Review purchase invoice" };

async function Workspace({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const session = await getCurrentSession();
  if (!session) notFound();
  const orgKey = session.org.key;
  const view = await getView(orgKey, id);
  if (!view) notFound();
  const target = await currentTarget(orgKey);
  // Cached for an hour (D-62); if Business Central can't be reached, the last copy will do.
  const md = target ? ((await masterData(orgKey, target.connectionId).catch(() => undefined)) ?? (await getMasterData(orgKey, target.connectionId))) : undefined;
  // Open purchase order lines for the side-by-side PO match (D-88). Null: the target can't read orders.
  const match = target && view.status !== "failed" ? await matchDataFor(orgKey, view.draft).catch(() => ({ lines: [], receipts: [] })) : null;
  return (
    <>
      <EmailSource orgKey={orgKey} userId={session.user.id} destination="purchase_invoices" recordId={view.id} />
      <Review
        orderLines={match?.lines ?? null}
        receipts={match?.receipts ?? []}
        key={view.updatedAt}
        view={{
          id: view.id,
          fileName: view.fileName,
          status: view.status,
          draft: view.draft,
          hash: view.hash,
          duplicates: view.duplicates,
          source: view.source,
          erp: view.erp,
          failure: view.failure,
          approvedAt: view.approvedAt,
          serverBlockers: view.review.blockers.filter((b) => b.includes("already pushed")),
          serverWarnings: view.review.warnings.filter((w) => /duplicate|same supplier and invoice/i.test(w)),
        }}
        target={target ?? null}
        master={md ? { company: md.company, vendors: md.vendors, items: md.items, accounts: md.accounts } : null}
        canEdit={canRun(session.access)}
        aiAvailable={llmAvailable(orgKey)}
      />
    </>
  );
}

export default function PurchaseInvoicePage(props: PageProps<"/automation/purchase-invoices/[id]">) {
  return (
    <div>
      <BackLink href="/automation/purchase-invoices" label="Purchase invoices" className="mb-4 md:hidden" />
      <Suspense fallback={<LoadingState label="Loading the invoice…" />}>
        <Workspace params={props.params} />
      </Suspense>
    </div>
  );
}
