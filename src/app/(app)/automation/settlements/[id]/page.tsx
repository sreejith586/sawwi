import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { BUCKETS } from "@/lib/automation/settlements/buckets";
import { getView } from "@/lib/automation/settlements/service";
import { EmailSource } from "@/components/email-source";
import { canRun, getCurrentSession } from "@/lib/saas/session";
import { SettlementReview } from "./review";
import { BackLink, LoadingState } from "@/components/ui";

export const metadata: Metadata = { title: "Review settlement" };

async function Workspace({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const session = await getCurrentSession();
  if (!session) notFound();
  const found = await getView(session.org.key, id);
  if (!found) notFound();
  const { view, target } = found;
  return (
    <>
      <EmailSource orgKey={session.org.key} userId={session.user.id} destination="settlements" recordId={view.id} />
      <SettlementReview
        key={view.updatedAt}
        view={{
          id: view.id,
          marketplace: view.marketplace,
          settlementId: view.settlementId,
          fileName: view.fileName,
          status: view.status,
          draft: view.draft,
          journal: view.journal,
          hash: view.hash,
          erp: view.erp,
          approvedAt: view.approvedAt,
        }}
        buckets={BUCKETS.map(({ id, label, hint }) => ({ id, label, hint }))}
        target={target ?? null}
        canEdit={canRun(session.access)}
      />
    </>
  );
}

export default function SettlementPage(props: PageProps<"/automation/settlements/[id]">) {
  return (
    <div>
      <BackLink href="/automation/settlements" label="Marketplace settlements" className="mb-4 md:hidden" />
      <Suspense fallback={<LoadingState label="Loading the settlement…" />}>
        <Workspace params={props.params} />
      </Suspense>
    </div>
  );
}
