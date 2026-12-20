import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { getView } from "@/lib/automation/cod/service";
import { EmailSource } from "@/components/email-source";
import { canRun, getCurrentSession } from "@/lib/saas/session";
import { RemittanceReviewPage } from "./review";
import { BackLink, LoadingState } from "@/components/ui";

export const metadata: Metadata = { title: "Review COD remittance" };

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
      <EmailSource orgKey={session.org.key} userId={session.user.id} destination="cod" recordId={view.id} />
      <RemittanceReviewPage
        key={view.updatedAt}
        view={{ id: view.id, courier: view.courier, batchId: view.batchId, fileName: view.fileName, status: view.status, draft: view.draft, review: view.review, hash: view.hash, erp: view.erp, approvedAt: view.approvedAt }}
        target={target ?? null}
        canEdit={canRun(session.access)}
      />
    </>
  );
}

export default function RemittancePage(props: PageProps<"/automation/cod/[id]">) {
  return (
    <div>
      <BackLink href="/automation/cod" label="COD remittances" className="mb-4 md:hidden" />
      <Suspense fallback={<LoadingState label="Loading the remittance…" />}>
        <Workspace params={props.params} />
      </Suspense>
    </div>
  );
}
