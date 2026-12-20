// The period the Dashboard and Reports cover (D-124): a preset (last 7, 30 or 90 days, last 12
// months, all time) or a custom from–to. Dates are ISO days in UTC, both ends included. Pure.

export const PRESETS = [
  { id: "7d", label: "7 days", days: 7 },
  { id: "30d", label: "30 days", days: 30 },
  { id: "90d", label: "90 days", days: 90 },
  { id: "12m", label: "12 months", days: 365 },
  { id: "all", label: "All time", days: null },
] as const;

export type PresetId = (typeof PRESETS)[number]["id"] | "custom";

export type DateRange = {
  preset: PresetId;
  /** First day, ISO (YYYY-MM-DD); null for all time. */
  from: string | null;
  /** Last day, ISO, included. */
  to: string;
  label: string;
};

/** How the time charts group days: by day up to a month, by week up to six months, by month beyond. */
export type Grain = "day" | "week" | "month";

const DAY = 86_400_000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (s: unknown): s is string => typeof s === "string" && ISO.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
export const today = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const fmt = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

/** Reads `?range=`, `?from=` and `?to=`. Unknown or broken values fall back to the last 30 days. */
export function parseDateRange(q: { range?: string | null; from?: string | null; to?: string | null }, now = Date.now()): DateRange {
  const end = today(now);
  if (q.range === "custom" || (!q.range && (q.from || q.to))) {
    let from = isDay(q.from) ? q.from : null;
    let to = isDay(q.to) ? q.to : end;
    if (from && from > to) [from, to] = [to, from];
    if (from) return { preset: "custom", from, to, label: `${fmt(from)} – ${fmt(to)}` };
    return { preset: "custom", from: null, to, label: `Up to ${fmt(to)}` };
  }
  const p = PRESETS.find((x) => x.id === q.range) ?? PRESETS[1];
  if (p.days === null) return { preset: "all", from: null, to: end, label: "All time" };
  return { preset: p.id, from: addDays(end, -(p.days - 1)), to: end, label: `Last ${p.label}` };
}

/** The range as query-string pairs, to keep it on links (drill-downs, report downloads). */
export function rangeQuery(r: DateRange): Record<string, string> {
  if (r.preset !== "custom") return { range: r.preset };
  return { range: "custom", ...(r.from ? { from: r.from } : {}), to: r.to };
}

/** ISO timestamps bounding the range, for SQL on text columns: `>= start` and `< end`. */
export function bounds(r: DateRange): { start: string; end: string } {
  return { start: r.from ? `${r.from}T00:00:00.000Z` : "0000", end: `${addDays(r.to, 1)}T00:00:00.000Z` };
}

/** True when an ISO date or timestamp falls in the range. */
export function inRange(r: DateRange, iso: string | null | undefined): boolean {
  if (!iso) return false;
  const d = iso.slice(0, 10);
  return (!r.from || d >= r.from) && d <= r.to;
}

export function grainFor(r: DateRange, firstSeen?: string): Grain {
  const from = r.from ?? firstSeen?.slice(0, 10) ?? r.to;
  const days = Math.round((Date.parse(`${r.to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY) + 1;
  return days <= 31 ? "day" : days <= 190 ? "week" : "month";
}

/** The bucket a day belongs to: itself, its week's Monday, or its month's first day. */
export function bucketOf(iso: string, grain: Grain): string {
  const d = iso.slice(0, 10);
  if (grain === "day") return d;
  if (grain === "month") return `${d.slice(0, 7)}-01`;
  const dow = (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
  return addDays(d, -dow);
}

/** Every bucket from the range's start (or the first record) to its end, so empty periods show as zero. */
export function buckets(r: DateRange, grain: Grain, firstSeen?: string): string[] {
  const from = r.from ?? firstSeen?.slice(0, 10);
  if (!from) return [];
  const out: string[] = [];
  let b = bucketOf(from, grain);
  const last = bucketOf(r.to, grain);
  for (let guard = 0; b <= last && guard < 400; guard++) {
    out.push(b);
    b = grain === "day" ? addDays(b, 1) : grain === "week" ? addDays(b, 7) : nextMonth(b);
  }
  return out;
}

const nextMonth = (iso: string) => {
  const [y, m] = iso.split("-").map(Number);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
};

export function bucketLabel(iso: string, grain: Grain): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (grain === "month") return new Intl.DateTimeFormat("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }).format(d);
  const s = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(d);
  return grain === "week" ? `w/c ${s}` : s;
}
