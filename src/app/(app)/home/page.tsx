import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LocalTime } from "@/components/local-time";
import { inboxSummary } from "@/lib/inbox/inbox";
import { Pill } from "@/components/data-table";
import { PlusIcon, RunsIcon } from "@/components/icons";
import { DueList } from "@/components/schedules/due-list";
import { buttonClass, cardClass, LoadingState, PageHeader, SectionHeader, StatCard, TextLink } from "@/components/ui";
import { canRun, getCurrentSession } from "@/lib/saas/session";
import { dueSchedules } from "@/lib/schedules/view";
import type { Profile } from "@/lib/profile/profile";
import { getProfile } from "@/lib/profile/session";
import { orgKeyFor } from "@/lib/runs/access";
import { RUN_STATUS } from "@/lib/runs/status";
import { listRuns, type RunSummary } from "@/lib/runs/store";
import { templateFor } from "@/lib/runs/templates";
import { getTemplate, TEMPLATES } from "@/lib/templates/catalog";
import { recommendTemplates } from "@/lib/templates/recommend";
import { FREQUENCY_LABELS, GROUP_LABELS } from "@/lib/templates/types";

export const metadata: Metadata = { title: "Home" };

const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(new Date(iso));

export default function HomePage() {
  return (
    <Suspense fallback={<LoadingState label="Loading…" />}>
      <Home />
    </Suspense>
  );
}

async function Home() {
  const profile = await getProfile();
  if (!profile) return null;
  const runs = await listRuns(orgKeyFor(profile));

  return (
    <div className="space-y-10">
      <PageHeader
        title="Welcome back"
        description={profile.company}
        actions={
          <Link href="/templates" className={buttonClass("primary")}>
            <PlusIcon className="size-4" />
            New reconciliation
          </Link>
        }
      />

      <InboxGlance />
      <DueNow />
      {runs.length === 0 ? <FirstRun profile={profile} /> : <Overview runs={runs} profile={profile} />}
    </div>
  );
}

/** The user's own Inbox at a glance (D-121): unread, what Sawwi sent on, what didn't come in. A nudge to connect when there's no mailbox. */
async function InboxGlance() {
  const session = await getCurrentSession();
  if (!session) return null;
  const g = await inboxSummary(session.org.key, session.user.id);
  if (!g)
    return (
      <p className="mt-6 rounded-xl border border-dashed border-border px-4 py-3 text-sm text-muted">
        <Link href="/settings/connections" className="text-brand underline underline-offset-2">
          Connect your Gmail
        </Link>{" "}
        and suppliers&apos; invoices, couriers&apos; remittances and marketplaces&apos; settlements come into your Inbox and on to their automations on their own.
      </p>
    );
  const parts = [`${g.unread} unread`, g.sentOn ? `${g.sentOn} sent on to an automation this week` : "", g.missed ? `${g.missed} didn't come in` : ""].filter(Boolean);
  return (
    <section className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-3 shadow-sm">
      <div className="min-w-0 text-sm">
        <p className="font-medium">Inbox</p>
        <p className="text-xs text-muted">
          {parts.join(" · ")}
          {g.lastPull && (
            <>
              {" · last pulled "}
              <LocalTime iso={g.lastPull.finishedAt ?? g.lastPull.startedAt} />
            </>
          )}
        </p>
      </div>
      <span className="flex gap-2">
        {g.missed > 0 && (
          <Link href="/inbox?tab=missed" className={buttonClass("secondary")}>
            See what didn&apos;t come in
          </Link>
        )}
        <Link href="/inbox" className={buttonClass(g.unread ? "primary" : "secondary")}>
          Open Inbox
        </Link>
      </span>
    </section>
  );
}

/** Scheduled reconciliations waiting for this period's files (D-26). Hidden when nothing is due. */
async function DueNow() {
  const session = await getCurrentSession();
  if (!session) return null;
  const due = await dueSchedules(session.org.key);
  if (due.length === 0) return null;
  return (
    <section>
      <SectionHeader title="Due now" count={due.length} action={<TextLink href="/schedules">All schedules</TextLink>} />
      <DueList rows={due} canStart={canRun(session.access)} />
    </section>
  );
}

function FirstRun({ profile }: { profile: Profile }) {
  const { recommended } = recommendTemplates(TEMPLATES, profile);
  return (
    <section className="relative overflow-hidden rounded-2xl border border-border bg-surface p-6 shadow-xs sm:p-8">
      {/* A soft brand wash in the corner: decoration only. */}
      <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-brand/10 blur-3xl" />
      <h2 className="relative text-lg font-semibold tracking-tight">Run your first reconciliation</h2>
      <p className="relative mt-1 max-w-xl text-sm text-muted">
        Pick one of these, upload the two files it asks for, answer a couple of one-click questions and you&apos;ll have a report in under a
        minute.
      </p>
      <ol className="relative mt-6 grid gap-3 text-sm sm:grid-cols-3">
        {["Pick a template", "Upload your files", "Review the exceptions"].map((s, i) => (
          <li key={s} className="flex items-center gap-2.5 rounded-lg bg-surface-muted/70 px-3 py-2 font-medium">
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand text-xs font-semibold text-on-brand">{i + 1}</span>
            {s}
          </li>
        ))}
      </ol>
      <div className="relative mt-6 grid gap-3 md:grid-cols-3">
        {recommended.slice(0, 3).map((t) => (
          <TemplateCard key={t.id} id={t.id} />
        ))}
      </div>
    </section>
  );
}

function TemplateCard({ id }: { id: string }) {
  const t = getTemplate(id)!;
  return (
    <Link
      href={`/templates/${t.id}`}
      className="group flex flex-col rounded-xl border border-border bg-surface p-4 shadow-xs transition-[translate,border-color,box-shadow] hover:-translate-y-px hover:border-brand/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 motion-reduce:hover:translate-y-0"
    >
      <span className="text-xs text-muted">
        {GROUP_LABELS[t.group]} · {FREQUENCY_LABELS[t.frequency]}
      </span>
      <span className="mt-1.5 font-medium leading-snug">{t.title}</span>
      <span className="mt-1 line-clamp-2 text-sm text-muted">{t.summary}</span>
      <span className="mt-auto pt-3 text-sm font-medium text-muted transition-colors group-hover:text-brand">Open →</span>
    </Link>
  );
}

async function Overview({ runs, profile }: { runs: RunSummary[]; profile: Profile }) {
  // Exceptions only count from the latest reconciled run of each template, so re-runs don't double up.
  const latest = new Map<string, RunSummary>();
  for (const r of runs) if (r.exceptions !== undefined && !latest.has(r.templateId)) latest.set(r.templateId, r);
  const open = [...latest.values()];
  const exceptions = open.reduce((s, r) => s + (r.exceptions ?? 0), 0);
  const currencies = new Set(open.map((r) => r.currency).filter(Boolean));
  const value = open.reduce((s, r) => s + (r.value ?? 0), 0);
  const inProgress = runs.filter((r) => r.status !== "done");
  const recent = runs.slice(0, 6);
  const titles = await Promise.all(recent.map(async (r) => (await templateFor(r.orgKey, r.templateId, r.id))?.title ?? r.templateId));

  const recommended = recommendTemplates(TEMPLATES, profile).recommended.filter((t) => !runs.some((r) => r.templateId === t.id));

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Reconciliations" value={runs.length.toLocaleString("en-US")} />
        <StatCard label="In progress" value={inProgress.length.toLocaleString("en-US")} tone={inProgress.length ? "text-warn" : undefined} />
        <StatCard label="Open exceptions" value={exceptions.toLocaleString("en-US")} tone={exceptions ? "text-danger" : "text-success"} hint="Latest run of each" />
        <StatCard
          label="Value flagged"
          value={`${currencies.size === 1 ? `${[...currencies][0]} ` : ""}${money(value)}`}
          tone={value ? "text-danger" : "text-success"}
          hint={currencies.size > 1 ? "Mixed currencies" : "Latest run of each"}
        />
      </div>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="min-w-0">
          <SectionHeader title="Recent reconciliations" action={<TextLink href="/runs">View all</TextLink>} />
          <ul className={`${cardClass} divide-y divide-border overflow-hidden`}>
            {recent.map((r, i) => {
              const status = RUN_STATUS[r.status];
              return (
                <li key={r.id}>
                  <Link href={`/runs/${r.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-muted/50">
                    <span aria-hidden className="hidden size-9 shrink-0 place-items-center rounded-lg bg-surface-muted text-muted sm:grid">
                      <RunsIcon className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{titles[i]}</p>
                      <p className="text-xs text-muted">
                        Started {day(r.createdAt)} · {r.files} file{r.files === 1 ? "" : "s"}
                      </p>
                    </div>
                    {r.exceptions !== undefined && (
                      <span className={`tabular hidden text-sm font-medium sm:block ${r.exceptions ? "text-danger" : "text-success"}`}>
                        {r.exceptions ? `${r.exceptions.toLocaleString("en-US")} exceptions` : "Clean"}
                      </span>
                    )}
                    <Pill tone={status.tone}>{status.label}</Pill>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>

        <section>
          <SectionHeader title="Suggested next" action={<TextLink href="/templates">All templates</TextLink>} />
          <div className="space-y-3">
            {recommended.slice(0, 3).map((t) => (
              <TemplateCard key={t.id} id={t.id} />
            ))}
            {recommended.length === 0 && <p className="text-sm text-muted">You&apos;ve tried every template recommended for you.</p>}
          </div>
        </section>
      </div>
    </>
  );
}
