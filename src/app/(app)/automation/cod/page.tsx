import type { Metadata } from "next";
import Link from "next/link";
import { AUTOMATION_ICONS } from "@/components/shell/nav";
import { connection } from "next/server";
import { Suspense } from "react";
import { COD_SAMPLES } from "@/lib/automation/cod/samples";
import { codIncomingFolder, codTargets, listViews } from "@/lib/automation/cod/service";
import { isDemoOrg } from "@/lib/demo/demo";
import { blobEnabled } from "@/lib/files/storage";
import { canRun, getCurrentSession } from "@/lib/saas/session";
import { CodQueue, type CodRow } from "./queue";
import { AutomationPlanNote } from "@/components/billing/plan-note";
import { LoadingState, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "COD remittances" };
export const maxDuration = 120;

async function Workspace() {
  await connection();
  const session = await getCurrentSession();
  if (!session) return null;
  const orgKey = session.org.key;
  const [{ views, settings, target, erp }, targets] = await Promise.all([listViews(orgKey), codTargets(orgKey)]);
  const rows: CodRow[] = views.map((v) => ({
    id: v.id,
    courier: v.courier,
    batchId: v.batchId,
    status: v.status,
    postingDate: v.draft.postingDate,
    currency: v.draft.currency,
    parcels: v.draft.parcels.length,
    undecided: v.draft.parcels.filter((p) => !p.action).length,
    flagged: Object.keys(v.review.flags).length,
    totals: v.review.totals,
    checksOk: v.review.checks.every((c) => c.ok),
    blockers: v.review.blockers,
    hash: v.hash,
    erp: v.erp ? `${v.erp.payments} payments in ${v.erp.paymentJournal}` : null,
  }));
  const demo = isDemoOrg(orgKey);
  return (
    <>
      <AutomationPlanNote org={session.org} />
      <CodQueue
        rows={rows}
        canEdit={canRun(session.access)}
        demo={demo}
        samples={demo ? COD_SAMPLES.map(({ id, title, shows }) => ({ id, title, shows })) : []}
        directUploads={blobEnabled()}
        incomingFolder={codIncomingFolder(orgKey)}
        targets={targets}
        target={target ?? null}
        settings={{ accounts: settings.accounts, defaultCustomer: settings.defaultCustomer, paymentJournalId: settings.paymentJournalId, generalJournalId: settings.generalJournalId }}
        erp={erp ?? null}
      />
    </>
  );
}

export default function CodPage() {
  const Icon = AUTOMATION_ICONS["cod-remittances"]!;
  return (
    <div>
      <PageHeader
        back={{ href: "/automation", label: "Automation" }}
        icon={<Icon className="size-5" />}
        title="COD remittances"
        description={
          <>
          Upload your couriers&apos; cash-on-delivery remittance reports (Aramex, SMSA, J&amp;T, Quiqup, iMile or any other). Sawwi matches every parcel to its
          sales invoice and applies the cash, flags parcels collected short, never invoiced or already paid, and books the courier&apos;s fees. Review, approve,
          then download CSV or add the payments and journal to Business Central, unposted.
            <span className="mt-2 block text-xs">
              ✉ Couriers&apos; remittance files that reach your connected Gmail come here on their own through your{" "}
              <Link href="/inbox" className="text-brand underline underline-offset-2">
                Inbox
              </Link>
              , or send them here from it in one click.
            </span>
          </>
        }
      />
      <Suspense fallback={<LoadingState label="Loading remittances…" />}>
        <Workspace />
      </Suspense>
    </div>
  );
}
