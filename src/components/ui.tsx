import Link from "next/link";
import type { ReactNode } from "react";

// Shared building blocks for every signed-in page (D-122): buttons, page headers, cards, section
// headers, stat tiles, empty states and loading skeletons. Server-safe (no hooks), so server and
// client components both use them. Link tabs need the pathname and live in link-tabs.tsx.

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
type ButtonSize = "sm" | "md";

/** Primary is the brand emerald (D-49); secondary stays neutral; ghost is text-only; danger is for destructive actions. */
export function buttonClass(variant: ButtonVariant = "primary", size: ButtonSize = "md") {
  const base =
    "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg font-medium transition-[color,background-color,border-color,box-shadow] " +
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:ring-offset-1 focus-visible:ring-offset-background " +
    "disabled:pointer-events-none disabled:opacity-40 aria-disabled:pointer-events-none aria-disabled:opacity-40";
  const sizes = size === "sm" ? "h-8 px-3 text-[13px]" : "h-9 px-4 text-sm";
  const variants: Record<ButtonVariant, string> = {
    primary: "bg-brand text-on-brand shadow-xs hover:bg-brand-strong",
    secondary: "border border-border bg-surface text-foreground shadow-xs hover:border-foreground/20 hover:bg-surface-muted",
    ghost: "text-muted hover:bg-surface-muted hover:text-foreground",
    danger: "border border-danger/30 bg-surface text-danger shadow-xs hover:bg-danger-soft",
  };
  return `${base} ${sizes} ${variants[variant]}`;
}

/** The card surface used everywhere: white (or dark surface), hairline border, soft shadow. */
export const cardClass = "rounded-xl border border-border bg-surface shadow-xs";

export function Card({ children, className = "", padded = true }: { children: ReactNode; className?: string; padded?: boolean }) {
  return <div className={`${cardClass} ${padded ? "p-5" : ""} ${className}`}>{children}</div>;
}

/**
 * Back arrow + label above a page title, for pages one level down (an automation, a review).
 * From md up the top bar's breadcrumbs do this job, so PageHeader hides it there.
 */
export function BackLink({ href, label, className = "" }: { href: string; label: string; className?: string }) {
  return (
    <Link
      href={href}
      className={`group inline-flex items-center gap-1 rounded text-sm text-muted transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 ${className}`}
    >
      <svg aria-hidden viewBox="0 0 16 16" className="size-3.5 transition-transform group-hover:-translate-x-0.5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 3.5 5.5 8l4.5 4.5" />
      </svg>
      {label}
    </Link>
  );
}

/**
 * The top of every page: optional back link, optional icon, title, a muted description at reading
 * width, and the page's actions on the right (they wrap under the title on phones).
 */
export function PageHeader({
  title,
  description,
  actions,
  back,
  icon,
  badge,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  back?: { href: string; label: string };
  icon?: ReactNode;
  badge?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="mb-8">
      {back && (
        <div className="mb-3 md:hidden">
          <BackLink {...back} />
        </div>
      )}
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="flex min-w-0 flex-1 items-start gap-4">
          {icon && <span className="hidden size-11 shrink-0 place-items-center rounded-xl border border-brand/15 bg-brand-soft text-brand sm:grid">{icon}</span>}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-[1.75rem] sm:leading-9">{title}</h1>
              {badge}
            </div>
            {description && <div className="mt-1.5 max-w-3xl text-sm leading-relaxed text-pretty text-muted">{description}</div>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </header>
  );
}

/** A section title inside a page, with an optional count, a one-line description and a link or action on the right. */
export function SectionHeader({
  title,
  count,
  description,
  action,
  className = "",
}: {
  title: ReactNode;
  count?: number;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-1 ${className}`}>
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
          {title}
          {count !== undefined && <span className="tabular rounded-full bg-surface-muted px-2 py-0.5 text-xs font-medium text-muted">{count.toLocaleString("en-US")}</span>}
        </h2>
        {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
      </div>
      {action}
    </div>
  );
}

/** "View all →" style link used in section headers. */
export function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="group inline-flex items-center gap-1 text-sm font-medium text-muted transition-colors hover:text-foreground">
      {children}
      <span aria-hidden className="transition-transform group-hover:translate-x-0.5">
        →
      </span>
    </Link>
  );
}

/** A KPI tile: label, big tabular value, optional tone (a text-* colour), hint and icon. */
export function StatCard({ label, value, tone, hint, icon }: { label: string; value: ReactNode; tone?: string; hint?: string; icon?: ReactNode }) {
  return (
    <div className={`${cardClass} p-4 sm:p-5`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] font-medium text-muted">{label}</p>
        {icon && <span className="text-muted">{icon}</span>}
      </div>
      <p className={`tabular mt-2 truncate text-2xl font-semibold tracking-tight ${tone ?? ""}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

/** Nothing here yet: an icon in a soft tile, a title, one line of help and the next step. */
export function EmptyState({
  icon,
  title,
  description,
  action,
  className = "",
  compact = false,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  compact?: boolean;
}) {
  return (
    <div className={`flex flex-col items-center rounded-xl border border-dashed border-border bg-surface/60 text-center ${compact ? "px-6 py-8" : "px-6 py-14"} ${className}`}>
      {icon && <span className="mb-4 grid size-12 place-items-center rounded-xl border border-border bg-surface text-muted shadow-xs">{icon}</span>}
      <p className="font-semibold tracking-tight">{title}</p>
      {description && <div className="mt-1 max-w-md text-sm text-pretty text-muted">{description}</div>}
      {action && <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

/** A grey shimmer block. */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse rounded-md bg-surface-muted ${className}`} />;
}

/**
 * Loading placeholder for a page section: a few skeleton rows inside a card, with the old
 * "Loading …" words kept for screen readers.
 */
export function LoadingState({ label = "Loading…", rows = 4, className = "" }: { label?: string; rows?: number; className?: string }) {
  return (
    <div role="status" aria-live="polite" className={`${cardClass} overflow-hidden ${className}`}>
      <span className="sr-only">{label}</span>
      <div className="flex items-center gap-3 border-b border-border px-4 py-3">
        <Skeleton className="h-3.5 w-32" />
        <Skeleton className="ml-auto h-3.5 w-16" />
      </div>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 border-b border-border px-4 py-3.5 last:border-b-0">
          <Skeleton className="size-8 shrink-0 rounded-lg" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3 w-2/5" />
            <Skeleton className="h-2.5 w-1/4" />
          </div>
          <Skeleton className="h-5 w-16 rounded-full" />
        </div>
      ))}
    </div>
  );
}

/** Small neutral tag, e.g. "Coming soon", "Superadmin". Status colours stay with Pill (data-table.tsx). */
export function Tag({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center rounded-full border border-border bg-surface px-2 py-0.5 text-[11px] font-medium text-muted">{children}</span>;
}

/** A segmented control (filter tabs over a queue): the group, and each segment. Scrolls sideways on phones. */
export const segmentGroupClass =
  "inline-flex w-fit max-w-full overflow-x-auto rounded-lg border border-border bg-surface-muted/60 p-0.5 text-sm [scrollbar-width:none]";

export function segmentClass(on: boolean) {
  return `whitespace-nowrap rounded-md px-3 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 ${
    on ? "bg-surface font-medium text-foreground shadow-xs ring-1 ring-border" : "text-muted hover:text-foreground"
  }`;
}

/** A drop-files-here area (a <label> around a hidden file input). */
export const dropzoneClass =
  "group flex cursor-pointer flex-col items-center rounded-xl border-2 border-dashed border-border bg-surface/60 px-6 py-10 text-center transition-colors hover:border-brand/50 hover:bg-brand-soft/40";

/** The upload arrow shown at the top of a drop zone. */
export function UploadGlyph() {
  return (
    <span aria-hidden className="mb-3 grid size-11 place-items-center rounded-xl border border-border bg-surface text-muted shadow-xs transition-colors group-hover:text-brand">
      <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 13V3.5M6 7.5l4-4 4 4M3.5 13v2.5a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V13" />
      </svg>
    </span>
  );
}

/** The quiet "nothing in this tab" notice under a queue's filter tabs. */
export const emptyNoticeClass = "mt-4 rounded-xl border border-dashed border-border bg-surface/60 px-6 py-12 text-center text-sm text-muted";
