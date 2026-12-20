import Link from "next/link";
import { PRESETS, type DateRange } from "@/lib/dashboard/range";
import { buttonClass, segmentClass, segmentGroupClass } from "@/components/ui";

// The period picker shared by the Dashboard and Reports (D-125): preset links, and a from–to form that
// submits as a plain GET, so it works before any script loads. `keep` carries other query values along.

export function RangeFilter({ range, basePath, keep = {} }: { range: DateRange; basePath: string; keep?: Record<string, string> }) {
  const q = (extra: Record<string, string>) => `${basePath}?${new URLSearchParams({ ...keep, ...extra }).toString()}`;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <nav aria-label="Period" className={segmentGroupClass}>
        {PRESETS.map((p) => (
          <Link key={p.id} href={q({ range: p.id })} aria-current={range.preset === p.id ? "page" : undefined} className={segmentClass(range.preset === p.id)} scroll={false}>
            {p.label}
          </Link>
        ))}
      </nav>
      <form method="get" action={basePath} className="flex flex-wrap items-center gap-2 text-sm">
        {Object.entries(keep).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <input type="hidden" name="range" value="custom" />
        <label className="flex items-center gap-1.5 text-muted">
          From
          <input type="date" name="from" defaultValue={range.from ?? ""} max={range.to} className="h-8 rounded-md border border-border bg-surface px-2 text-foreground" />
        </label>
        <label className="flex items-center gap-1.5 text-muted">
          to
          <input type="date" name="to" defaultValue={range.to} className="h-8 rounded-md border border-border bg-surface px-2 text-foreground" />
        </label>
        <button type="submit" className={buttonClass("secondary", "sm")}>
          Apply
        </button>
      </form>
    </div>
  );
}
