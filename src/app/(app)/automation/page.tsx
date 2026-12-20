import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AutomationIcon } from "@/components/icons";
import { AUTOMATION_ICONS } from "@/components/shell/nav";
import { buttonClass, cardClass, PageHeader, SectionHeader, Skeleton, Tag } from "@/components/ui";
import { currentTarget, listViews } from "@/lib/automation/purchase-invoices/service";
import { listCaptures } from "@/lib/automation/purchase-invoices/store";
import { threeWay } from "@/lib/automation/purchase-invoices/three-way";
import { listJournals } from "@/lib/automation/settlements/store";
import { listRemittances } from "@/lib/automation/cod/store";
import { totals } from "@/lib/automation/supplier-ordering/netting";
import { latestRound } from "@/lib/automation/supplier-ordering/store";
import { USE_CASES } from "@/lib/automation/use-cases";
import { getCurrentSession } from "@/lib/saas/session";

export const metadata: Metadata = { title: "Automation" };

// The Automation section (D-60): use cases that turn documents into ERP entries. The live one
// opens its workspace; the backlog is shown in value order, marked "Coming soon".

async function LiveCounts({ id }: { id: string }) {
  const session = await getCurrentSession();
  if (!session) return null;
  if (id === "three-way-match") return <MatchCounts orgKey={session.org.key} />;
  if (id === "supplier-ordering") return <OrderingCounts orgKey={session.org.key} />;
  const all = id === "purchase-invoices" ? await listCaptures(session.org.key) : id === "cod-remittances" ? await listRemittances(session.org.key) : await listJournals(session.org.key);
  const count = (s: string) => all.filter((c) => c.status === s).length;
  const toReview = count("needs_review") + count("ready");
  return (
    <p className="text-xs text-muted">
      {all.length === 0 ? "None yet." : `${toReview} to review · ${count("approved")} approved · ${count("pushed")} sent to the ERP`}
    </p>
  );
}

/** Supplier ordering (D-110): the newest round's lines and units to order. */
async function OrderingCounts({ orgKey }: { orgKey: string }) {
  const round = await latestRound(orgKey);
  if (!round) return <p className="text-xs text-muted">None yet.</p>;
  const t = totals(round.result.lines);
  return (
    <p className="text-xs text-muted">
      {round.roundDate}: {t.linesToOrder} of {t.lines} lines to order · {t.toOrder.toLocaleString("en-US")} units
    </p>
  );
}

/** Three-way match (D-101): how the invoices stand against their POs and GRNs. */
async function MatchCounts({ orgKey }: { orgKey: string }) {
  const [views, target] = await Promise.all([listViews(orgKey), currentTarget(orgKey)]);
  if (!target) return <p className="text-xs text-muted">Connect Business Central to match invoices against purchase orders and goods receipts.</p>;
  const results = views.filter((v) => v.status !== "failed").map((v) => threeWay(v.draft, { erp: true, pushedToOrder: v.status === "pushed" && v.erp?.mode === "order" }).match);
  const count = (m: string) => results.filter((r) => r === m).length;
  return (
    <p className="text-xs text-muted">
      {results.length === 0 ? "None yet." : `${count("exceptions")} with exceptions · ${count("to_confirm")} to confirm · ${count("matched")} matched · ${count("no_po")} on no PO`}
    </p>
  );
}

export default function AutomationPage() {
  const live = USE_CASES.filter((u) => u.status === "live");
  const soon = USE_CASES.filter((u) => u.status !== "live");
  return (
    <div>
      <PageHeader
        title="Automation"
        description="Documents in, ERP entries out. Sawwi reads the document and drafts the entry. You review and approve it, then download it or push it to your ERP. Nothing is posted without you."
      />

      <section>
        <SectionHeader title="Available now" count={live.length} />
        <div className="grid gap-4 lg:grid-cols-2">
          {live.map((u) => {
            const Icon = AUTOMATION_ICONS[u.id] ?? AutomationIcon;
            return (
              <div key={u.id} className={`${cardClass} group relative flex flex-col p-5 transition-[border-color,box-shadow] hover:border-brand/40 hover:shadow-md`}>
                <div className="flex items-start gap-4">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-brand/15 bg-brand-soft text-brand">
                    <Icon className="size-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold tracking-tight">{u.title}</p>
                    <p className="mt-0.5 text-xs text-muted">{u.flow}</p>
                  </div>
                </div>
                <p className="mt-4 flex-1 text-sm leading-relaxed text-pretty">{u.summary}</p>
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                  <div className="min-w-0 flex-1">
                    <Suspense fallback={<Skeleton className="h-3.5 w-48" />}>
                      <LiveCounts id={u.id} />
                    </Suspense>
                  </div>
                  {/* The button's link covers the whole card, so anywhere on it opens the automation. */}
                  <Link href={u.href!} className={`${buttonClass("secondary", "sm")} after:absolute after:inset-0 after:rounded-xl group-hover:border-brand/40 group-hover:text-brand`}>
                    Open
                    <span aria-hidden>→</span>
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="mt-12">
        <SectionHeader
          title="Coming soon"
          count={soon.length}
          description="In order of value to GCC sellers: how many documents a month, minutes saved on each, and the cost of a mistake."
        />
        <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {soon.map((u, i) => (
            <li key={u.id} className="rounded-xl border border-dashed border-border bg-surface/60 p-4">
              <div className="flex items-start gap-3">
                <span className="tabular grid size-7 shrink-0 place-items-center rounded-full bg-surface-muted text-xs font-semibold text-muted" aria-label={`Rank ${i + 1}`}>
                  {i + 1}
                </span>
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {u.title}
                    <Tag>Coming soon</Tag>
                  </p>
                  <p className="mt-0.5 text-xs text-muted">{u.flow}</p>
                  <p className="mt-2 text-sm">{u.summary}</p>
                  <p className="mt-2 flex gap-1.5 text-xs text-muted">
                    <AutomationIcon className="mt-0.5 size-3.5 text-brand" />
                    <span>{u.value}</span>
                  </p>
                </div>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
