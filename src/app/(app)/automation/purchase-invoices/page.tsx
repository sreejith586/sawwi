import type { Metadata } from "next";
import Link from "next/link";
import { AUTOMATION_ICONS } from "@/components/shell/nav";
import { connection } from "next/server";
import { Suspense } from "react";
import { isDemoOrg } from "@/lib/demo/demo";
import { blobEnabled } from "@/lib/files/storage";
import { incomingFolder } from "@/lib/automation/purchase-invoices/incoming";
import { SAMPLE_SPECS } from "@/lib/automation/purchase-invoices/samples";
import { currentTarget, listViews, pushTargets } from "@/lib/automation/purchase-invoices/service";
import { getMasterData } from "@/lib/automation/purchase-invoices/store";
import { llmAvailable } from "@/lib/mapping/llm";
import { canRun, getCurrentSession } from "@/lib/saas/session";
import { Queue, type QueueRow } from "./queue";
import { LoadingState, PageHeader } from "@/components/ui";

/** OCR of a scan plus an AI reading (D-69) can take a while; this covers the server actions on the page too. */
export const maxDuration = 300;

export const metadata: Metadata = { title: "Purchase invoices" };

async function Workspace() {
  await connection();
  const session = await getCurrentSession();
  if (!session) return null;
  const orgKey = session.org.key;
  const [views, targets, target] = await Promise.all([listViews(orgKey), pushTargets(orgKey), currentTarget(orgKey)]);
  const md = target ? await getMasterData(orgKey, target.connectionId) : undefined;
  const rows: QueueRow[] = views.map((v) => ({
    id: v.id,
    fileName: v.fileName,
    status: v.status,
    draft: v.draft,
    blockers: v.review.blockers,
    warnings: v.review.warnings,
    checksOk: v.review.checks.every((c) => c.ok),
    hash: v.hash,
    method: v.source.method,
    ai: v.source.ai?.used === "ai",
    layout: v.source.layout ?? null,
    erpNumber: v.erp?.number ?? null,
    failure: v.failure ? { stage: v.failure.stage, message: v.failure.message, attempts: v.failure.attempts } : null,
    createdAt: v.createdAt,
  }));
  const demo = isDemoOrg(orgKey);
  return (
    <Queue
      rows={rows}
      targets={targets}
      target={target ?? null}
      masterFetchedAt={md?.fetchedAt ?? null}
      canEdit={canRun(session.access)}
      demo={demo}
      samples={demo ? SAMPLE_SPECS.map(({ id, title, shows }) => ({ id, title, shows })) : []}
      directUploads={blobEnabled()}
      incomingFolder={incomingFolder(orgKey)}
      aiAvailable={llmAvailable(orgKey)}
    />
  );
}

export default function PurchaseInvoicesPage() {
  const Icon = AUTOMATION_ICONS["purchase-invoices"]!;
  return (
    <div>
      <PageHeader
        back={{ href: "/automation", label: "Automation" }}
        icon={<Icon className="size-5" />}
        title="Purchase invoices"
        description={
          <>
          Upload supplier invoices as PDFs, including scans. Sawwi reads each one into a draft and matches its lines to open purchase orders and their goods
          receipts (GRNs). Review the drafts, approve them one at a time or in bulk, then download them as Excel or CSV, or push them to Business Central:
          against the purchase order where the goods were received, otherwise as an unposted purchase invoice. Invoices Sawwi can&apos;t read wait under
          Failed for a retry or to be typed in.
            <span className="mt-2 block text-xs">
              ✉ Suppliers&apos; invoice PDFs that reach your connected Gmail come here on their own through your{" "}
              <Link href="/inbox" className="text-brand underline underline-offset-2">
                Inbox
              </Link>
              , or send them here from it in one click.
            </span>
          </>
        }
      />
      <Suspense fallback={<LoadingState label="Loading invoices…" />}>
        <Workspace />
      </Suspense>
    </div>
  );
}
