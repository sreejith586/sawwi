"use client";

import Link from "next/link";
import { useId, useState, type ReactNode } from "react";
import type { Chart, Drill, Item, Kpi, Section, StackRow, Tone, Unit } from "@/lib/dashboard/metrics";
import { cardClass } from "@/components/ui";

// The Dashboard's charts (D-125), plain SVG and HTML: KPI tiles with sparklines, bars, columns,
// stacked bars, donuts, funnels, lines and areas, and tables. Every mark that has a drill-down is a
// button: a click opens the panel under the chart with the breakdown and the records behind it.
// All figures come from the server; nothing is computed here but layout.

export const toneColor = (t: Tone | undefined): string =>
  t === "ok" ? "var(--success)" : t === "warn" ? "var(--warn)" : t === "danger" ? "var(--danger)" : t === "muted" ? "color-mix(in oklab, var(--muted) 55%, transparent)" : `var(--viz-${t ?? 1})`;

const nf = (d: number) => new Intl.NumberFormat("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
export function fmt(v: number | null | undefined, unit: Unit, currency?: string, compact = false): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "–";
  if (unit === "percent") return `${nf(Math.abs(v) >= 99.95 || Number.isInteger(v) ? 0 : 1).format(v)}%`;
  if (unit === "count") return compact && Math.abs(v) >= 10_000 ? new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(v) : nf(0).format(v);
  const num = compact || Math.abs(v) >= 1_000_000 ? new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(v) : nf(Math.abs(v) >= 1000 ? 0 : 2).format(v);
  return currency ? `${currency} ${num}` : num;
}

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40";

// ─── Sparkline and KPI tiles ────────────────────────────────────────────────

export function Sparkline({ values, tone, className = "" }: { values: number[]; tone?: Tone; className?: string }) {
  if (values.length < 2) return null;
  const W = 120, H = 32;
  const max = Math.max(...values), min = Math.min(0, ...values);
  const x = (i: number) => (i / (values.length - 1)) * W;
  const y = (v: number) => H - 2 - ((v - min) / (max - min || 1)) * (H - 4);
  const line = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const color = toneColor(tone === "muted" ? 1 : (tone ?? 1));
  return (
    <svg aria-hidden viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={`h-8 w-full ${className}`}>
      <path d={`${line}L${W},${H}L0,${H}Z`} fill={color} opacity={0.12} />
      <path d={line} fill="none" stroke={color} strokeWidth={1.75} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function KpiTile({ kpi, active, onOpen, href }: { kpi: Kpi; active?: boolean; onOpen?: () => void; href?: string }) {
  const body = (
    <>
      <p className="text-[13px] font-medium text-muted">{kpi.label}</p>
      <p className="tabular mt-1.5 truncate text-2xl font-semibold tracking-tight" title={fmt(kpi.value, kpi.unit, kpi.currency)}>
        {fmt(kpi.value, kpi.unit, kpi.currency, Math.abs(kpi.value ?? 0) >= 100_000)}
      </p>
      {kpi.hint && <p className="mt-0.5 truncate text-xs text-muted" title={kpi.hint}>{kpi.hint}</p>}
      {kpi.spark && kpi.spark.some((v) => v !== 0) && <Sparkline values={kpi.spark} tone={kpi.tone} className="mt-2" />}
    </>
  );
  const cls = `${cardClass} block w-full p-4 text-left transition-[border-color,box-shadow] ${focusRing}`;
  if (href)
    return (
      <Link href={href} className={`${cls} hover:border-foreground/20`}>
        {body}
      </Link>
    );
  if (!onOpen) return <div className={cls}>{body}</div>;
  return (
    <button type="button" onClick={onOpen} aria-expanded={active} className={`${cls} hover:border-foreground/20 ${active ? "border-brand/50 ring-1 ring-brand/30" : ""}`}>
      {body}
    </button>
  );
}

// ─── Drill-down panel ───────────────────────────────────────────────────────

export function DrillPanel({ drill, onClose }: { drill: Drill; onClose: () => void }) {
  const [group, setGroup] = useState<string | null>(null);
  const records = group ? drill.records.filter((r) => r.group === group) : drill.records;
  const max = Math.max(...drill.breakdown.map((b) => Math.abs(b.value)), 1);
  const showAmount = drill.records.some((r) => r.amount !== undefined);
  return (
    <div className="mt-4 rounded-lg border border-border bg-surface-muted/40 p-4" role="region" aria-label={`${drill.title}: details`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold">{drill.title}</p>
          <p className="text-xs text-muted">
            {drill.total.toLocaleString("en-US")} record{drill.total === 1 ? "" : "s"}
            {group ? ` · showing ${group}` : ""}
          </p>
        </div>
        <button type="button" onClick={onClose} className={`rounded-md px-2 py-1 text-xs text-muted hover:bg-surface hover:text-foreground ${focusRing}`}>
          Close
        </button>
      </div>
      {drill.breakdown.length > 1 && (
        <div className="mt-3">
          <p className="mb-1.5 text-xs font-medium text-muted">{drill.by}</p>
          <ul className="space-y-1">
            {drill.breakdown.map((b) => (
              <li key={b.label}>
                <button
                  type="button"
                  aria-pressed={group === b.label}
                  onClick={() => setGroup(group === b.label ? null : b.label)}
                  className={`group grid w-full grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-2 rounded px-1 py-0.5 text-left text-xs hover:bg-surface ${focusRing} ${group === b.label ? "bg-surface ring-1 ring-border" : ""}`}
                >
                  <span className="truncate" title={b.label}>{b.label}</span>
                  <span className="h-2 rounded-full bg-surface-muted">
                    <span className="block h-2 rounded-full" style={{ width: `${Math.max(2, (Math.abs(b.value) / max) * 100)}%`, background: toneColor(b.label === "Other" ? "muted" : 1) }} />
                  </span>
                  <span className="tabular text-muted">{fmt(b.value, drill.unit === "percent" ? "count" : drill.unit, drill.currency, true)}</span>
                </button>
              </li>
            ))}
          </ul>
          {group && (
            <button type="button" onClick={() => setGroup(null)} className="mt-1 text-xs text-brand underline underline-offset-2">
              Show all
            </button>
          )}
        </div>
      )}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-border text-left text-muted">
              <th className="py-1.5 pr-3 font-medium">Record</th>
              <th className="hidden py-1.5 pr-3 font-medium @md:table-cell">Date</th>
              {showAmount && <th className="py-1.5 text-right font-medium">{drill.unit === "percent" ? "%" : drill.unit === "money" ? drill.currency || "Amount" : "Count"}</th>}
            </tr>
          </thead>
          <tbody>
            {records.map((r, i) => (
              <tr key={`${r.href}-${i}`} className="border-b border-border/60 last:border-0">
                <td className="max-w-0 py-1.5 pr-3">
                  {r.href ? (
                    <Link href={r.href} className="block truncate font-medium text-foreground underline-offset-2 hover:text-brand hover:underline" title={r.label}>
                      {r.label}
                    </Link>
                  ) : (
                    <span className="block truncate font-medium">{r.label}</span>
                  )}
                  {r.sub && <span className="block truncate text-muted" title={r.sub}>{r.sub}</span>}
                </td>
                <td className="hidden whitespace-nowrap py-1.5 pr-3 align-top text-muted @md:table-cell">{r.date ?? ""}</td>
                {showAmount && <td className="tabular whitespace-nowrap py-1.5 text-right align-top">{r.amount === undefined ? "" : fmt(r.amount, drill.unit, undefined)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        {!records.length && <p className="py-3 text-center text-xs text-muted">None of the first {drill.records.length} records are in {group}.</p>}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span>{drill.total > drill.records.length ? `The ${drill.records.length} ${drill.unit === "money" ? "largest" : "latest"} of ${drill.total.toLocaleString("en-US")}.` : ""}</span>
        {drill.href && (
          <Link href={drill.href} className="font-medium text-brand underline-offset-2 hover:underline">
            Open the full list →
          </Link>
        )}
      </div>
    </div>
  );
}

// ─── Chart forms ────────────────────────────────────────────────────────────

type Pick = (key: string) => void;

function Bars({ chart, selected, onPick }: { chart: Extract<Chart, { kind: "bars" }>; selected: string | null; onPick: Pick }) {
  const max = Math.max(...chart.items.map((i) => Math.abs(i.value)), 1);
  return (
    <ul className="space-y-1.5">
      {chart.items.map((i) => (
        <li key={i.key}>
          <MarkButton item={i} selected={selected === i.key} onPick={onPick} className="grid w-full grid-cols-[minmax(0,48%)_1fr] items-center gap-3 rounded-md px-1.5 py-1 text-left">
            <span className="min-w-0">
              <span className="block truncate text-[13px]" title={i.label}>{i.label}</span>
              {i.sub && <span className="block truncate text-[11px] text-muted">{i.sub}</span>}
            </span>
            <span className="flex items-center gap-2">
              <span className="h-3 flex-1">
                <span className="block h-3 rounded-r-[4px] rounded-l-sm transition-[width]" style={{ width: `${Math.max(1.5, (Math.abs(i.value) / max) * 100)}%`, background: toneColor(i.tone) }} />
              </span>
              <span className="tabular w-[4.5rem] shrink-0 text-right text-xs">{fmt(i.value, chart.unit, chart.currency, true)}</span>
            </span>
          </MarkButton>
        </li>
      ))}
    </ul>
  );
}

function MarkButton({ item, selected, onPick, className, children }: { item: Item | StackRow; selected: boolean; onPick: Pick; className: string; children: ReactNode }) {
  if (!item.drill) return <div className={className}>{children}</div>;
  return (
    <button type="button" aria-pressed={selected} onClick={() => onPick(item.key)} className={`${className} transition-colors hover:bg-surface-muted ${focusRing} ${selected ? "bg-surface-muted ring-1 ring-border" : ""}`}>
      {children}
    </button>
  );
}

function Donut({ chart, selected, onPick }: { chart: Extract<Chart, { kind: "donut" }>; selected: string | null; onPick: Pick }) {
  const total = chart.items.reduce((n, i) => n + Math.max(0, i.value), 0) || 1;
  const R = 52, r = 34, C = 64;
  const gap = chart.items.length > 1 ? 0.025 : 0;
  const sweeps = chart.items.map((i) => (Math.max(0, i.value) / total) * Math.PI * 2);
  const starts = sweeps.map((_, k) => -Math.PI / 2 + sweeps.slice(0, k).reduce((n, v) => n + v, 0));
  const arcs = chart.items.map((i, k) => {
    const sweep = sweeps[k];
    const a0 = starts[k] + gap / 2, a1 = starts[k] + sweep - gap / 2;
    if (sweep >= Math.PI * 2 - 0.001) return { i, d: `M${C - R},${C}A${R},${R} 0 1 1 ${C + R},${C}A${R},${R} 0 1 1 ${C - R},${C}M${C - r},${C}A${r},${r} 0 1 0 ${C + r},${C}A${r},${r} 0 1 0 ${C - r},${C}Z` };
    if (a1 <= a0) return { i, d: "" };
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const p = (rad: number, ang: number) => `${(C + rad * Math.cos(ang)).toFixed(2)},${(C + rad * Math.sin(ang)).toFixed(2)}`;
    return { i, d: `M${p(R, a0)}A${R},${R} 0 ${large} 1 ${p(R, a1)}L${p(r, a1)}A${r},${r} 0 ${large} 0 ${p(r, a0)}Z` };
  });
  const sel = chart.items.find((i) => i.key === selected);
  return (
    <div className="flex w-full flex-col items-center gap-4 @md:flex-row">
      <svg viewBox="0 0 128 128" className="size-36 shrink-0" role="img" aria-label={`${chart.title}: ${chart.items.map((i) => `${i.label} ${fmt(i.value, chart.unit, chart.currency)}`).join(", ")}`}>
        {arcs.map(({ i, d }) =>
          d ? (
            <path
              key={i.key}
              d={d}
              fill={toneColor(i.tone)}
              opacity={selected && selected !== i.key ? 0.35 : 1}
              className={i.drill ? "cursor-pointer transition-opacity" : ""}
              onClick={i.drill ? () => onPick(i.key) : undefined}
            >
              <title>{`${i.label}: ${fmt(i.value, chart.unit, chart.currency)} (${Math.round((i.value / total) * 100)}%)`}</title>
            </path>
          ) : null,
        )}
        <text x={C} y={C - 2} textAnchor="middle" className="fill-foreground text-[13px] font-semibold tabular-nums">
          {fmt(sel ? sel.value : total, chart.unit, undefined, true)}
        </text>
        <text x={C} y={C + 13} textAnchor="middle" className="fill-muted text-[9px]">
          {sel ? `${Math.round((sel.value / total) * 100)}%` : chart.unit === "money" ? (chart.currency ?? "total") : "total"}
        </text>
      </svg>
      <ul className="w-full min-w-0 space-y-0.5 @md:w-auto @md:flex-1">
        {chart.items.map((i) => (
          <li key={i.key}>
            <MarkButton item={i} selected={selected === i.key} onPick={onPick} className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-[13px]">
              <span aria-hidden className="size-2.5 shrink-0 rounded-sm" style={{ background: toneColor(i.tone) }} />
              <span className="min-w-0 flex-1 truncate" title={i.label}>{i.label}</span>
              <span className="tabular text-xs text-muted">{Math.round((i.value / total) * 100)}%</span>
              <span className="tabular w-[4.5rem] text-right text-xs">{fmt(i.value, chart.unit, chart.currency, true)}</span>
            </MarkButton>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Funnel({ chart, selected, onPick }: { chart: Extract<Chart, { kind: "funnel" }>; selected: string | null; onPick: Pick }) {
  const max = Math.max(...chart.items.map((i) => i.value), 1);
  return (
    <ol className="space-y-1.5">
      {chart.items.map((i, k) => {
        const prev = chart.items[k - 1];
        const conv = prev && prev.value ? Math.round((i.value / prev.value) * 100) : null;
        return (
          <li key={i.key}>
            <MarkButton item={i} selected={selected === i.key} onPick={onPick} className="block w-full rounded-md px-1.5 py-1 text-left">
              <span className="flex items-baseline justify-between gap-2 text-[13px]">
                <span className="truncate">{i.label}</span>
                <span className="shrink-0 text-xs text-muted">
                  <span className="tabular font-medium text-foreground">{fmt(i.value, chart.unit, chart.currency)}</span>
                  {conv !== null && <span className="tabular"> · {conv}% of the step before</span>}
                </span>
              </span>
              <span className="mt-1 flex justify-center">
                <span className="block h-4 rounded-[4px]" style={{ width: `${Math.max(2, (i.value / max) * 100)}%`, background: toneColor(i.tone) }} />
              </span>
            </MarkButton>
          </li>
        );
      })}
    </ol>
  );
}

function Stacked({ chart, selected, onPick }: { chart: Extract<Chart, { kind: "stacked" }>; selected: string | null; onPick: Pick }) {
  const max = Math.max(...chart.rows.map((r) => r.values.reduce((n, v) => n + Math.max(0, v), 0)), 1);
  return (
    <div>
      <Legend items={chart.series.map((s) => ({ label: s.label, tone: s.tone }))} />
      <ul className="mt-2 space-y-1.5">
        {chart.rows.map((row) => {
          const total = row.values.reduce((n, v) => n + Math.max(0, v), 0);
          return (
            <li key={row.key}>
              <MarkButton item={row} selected={selected === row.key} onPick={onPick} className="block w-full rounded-md px-1.5 py-1 text-left">
                <span className="flex items-baseline justify-between gap-2 text-[13px]">
                  <span className="truncate">{row.label}</span>
                  <span className="tabular shrink-0 text-xs">{fmt(total, chart.unit, chart.currency, true)}</span>
                </span>
                <span className="mt-1 flex h-3.5 gap-[2px]" style={{ width: `${Math.max(2, (total / max) * 100)}%` }}>
                  {row.values.map((v, k) =>
                    v > 0 ? (
                      <span key={k} className="h-full first:rounded-l-sm last:rounded-r-[4px]" style={{ flexGrow: v, background: toneColor(chart.series[k].tone) }} title={`${chart.series[k].label}: ${fmt(v, chart.unit, chart.currency)}`} />
                    ) : null,
                  )}
                </span>
              </MarkButton>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Legend({ items }: { items: { label: string; tone: Tone }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
      {items.map((s) => (
        <li key={s.label} className="flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-sm" style={{ background: toneColor(s.tone) }} />
          {s.label}
        </li>
      ))}
    </ul>
  );
}

/** Columns, a line or an area over time. Hovering shows the value; clicking a period drills into it. */
function TimeChart({ chart, selected, onPick }: { chart: Extract<Chart, { kind: "columns" | "line" | "area" }>; selected: string | null; onPick: Pick }) {
  const points: Item[] = "items" in chart ? chart.items : chart.points;
  const [hover, setHover] = useState<number | null>(null);
  const clipId = useId();
  if (!points.length) return <p className="py-6 text-center text-sm text-muted">Nothing in this period.</p>;
  const W = 600, H = 160, L = 0, B = 2, T = 8;
  const max = Math.max(...points.map((p) => p.value), 0) || 1;
  const n = points.length;
  const step = (W - L) / n;
  const x = (i: number) => L + step * i + step / 2;
  const y = (v: number) => T + (H - T - B) * (1 - v / max);
  const labelEvery = Math.ceil(n / 5);
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join("");
  const color = toneColor(chart.kind === "area" ? 3 : 1);
  const h = hover !== null ? points[hover] : null;
  return (
    <div className="relative">
      <p className="tabular mb-1 text-[11px] text-muted">{fmt(max, chart.unit, chart.currency, true)}</p>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-40 w-full" role="img" aria-label={`${chart.title}, ${n} periods, highest ${fmt(max, chart.unit, chart.currency)}`} onMouseLeave={() => setHover(null)}>
        <clipPath id={clipId}>
          <rect x={0} y={0} width={W} height={H - B} />
        </clipPath>
        {[0.5, 1].map((f) => (
          <line key={f} x1={0} x2={W} y1={y(max * f)} y2={y(max * f)} stroke="var(--border)" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
        ))}
        <line x1={0} x2={W} y1={H - B} y2={H - B} stroke="var(--border)" vectorEffect="non-scaling-stroke" />
        {chart.kind === "columns" &&
          points.map((p, i) => {
            const bw = Math.max(2, Math.min(28, step * 0.62));
            return (
              <rect
                key={p.key}
                x={x(i) - bw / 2}
                y={y(p.value)}
                width={bw}
                height={Math.max(0, H - B - y(p.value))}
                rx={Math.min(4, bw / 3)}
                fill={color}
                opacity={selected && selected !== p.key ? 0.35 : 1}
              />
            );
          })}
        {chart.kind !== "columns" && (
          <g clipPath={`url(#${clipId})`}>
            {chart.kind === "area" && <path d={`${line}L${x(n - 1)},${H - B}L${x(0)},${H - B}Z`} fill={color} opacity={0.16} />}
            <path d={line} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
          </g>
        )}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="var(--muted)" strokeOpacity={0.4} vectorEffect="non-scaling-stroke" />}
        {/* Hit targets: a full-height strip per period, bigger than the mark. */}
        {points.map((p, i) => (
          <rect
            key={p.key}
            x={L + step * i}
            y={0}
            width={step}
            height={H - B}
            fill="transparent"
            className={p.drill ? "cursor-pointer" : ""}
            onMouseEnter={() => setHover(i)}
            onClick={p.drill ? () => onPick(p.key) : undefined}
          />
        ))}
      </svg>
      {/* Point markers in HTML, so they stay round however wide the chart is drawn. */}
      {chart.kind !== "columns" && (
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-5 h-40">
          {points.map((p, i) =>
            (n <= 40 || hover === i || selected === p.key) && p.value > 0 ? (
              <span
                key={p.key}
                className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface ${selected === p.key || hover === i ? "size-3" : "size-2"}`}
                style={{ left: `${(x(i) / W) * 100}%`, top: `${(y(p.value) / H) * 100}%`, background: color }}
              />
            ) : null,
          )}
        </div>
      )}
      <div className="relative mt-1 h-4 text-[11px] text-muted">
        {points.map((p, i) =>
          i % labelEvery === 0 ? (
            <span key={p.key} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${(x(i) / W) * 100}%` }}>
              {p.label.replace(/^w\/c /, "")}
            </span>
          ) : null,
        )}
      </div>
      {h && (
        <div className="pointer-events-none absolute top-4 rounded-md border border-border bg-surface px-2 py-1 text-xs shadow-sm" style={{ left: `clamp(0px, calc(${(x(hover!) / W) * 100}% - 4rem), calc(100% - 8rem))` }}>
          <p className="text-muted">{h.label}</p>
          <p className="tabular font-semibold">{fmt(h.value, chart.unit, chart.currency)}</p>
        </div>
      )}
      {/* Keyboard and screen-reader access to the periods with something in them. */}
      <div className="sr-only">
        {points.filter((p) => p.drill).map((p) => (
          <button key={p.key} type="button" onClick={() => onPick(p.key)}>
            {p.label}: {fmt(p.value, chart.unit, chart.currency)}
          </button>
        ))}
      </div>
    </div>
  );
}

function Table({ chart }: { chart: Extract<Chart, { kind: "table" }> }) {
  if (!chart.rows.length) return null;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted">
            {chart.columns.map((c) => (
              <th key={c.label} className={`whitespace-nowrap py-1.5 pr-3 font-medium last:pr-0 ${c.numeric ? "text-right" : ""}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {chart.rows.map((r, k) => (
            <tr key={k} className="border-b border-border/60 last:border-0">
              {r.cells.map((v, i) => {
                const col = chart.columns[i];
                const text = typeof v === "number" ? fmt(v, col.unit ?? "count", undefined) : (v ?? "–");
                return (
                  <td key={i} className={`py-1.5 pr-3 last:pr-0 ${col.numeric ? "tabular whitespace-nowrap text-right" : "max-w-[16rem] truncate"}`} title={typeof v === "string" ? v : undefined}>
                    {i === 0 && r.href ? (
                      <Link href={r.href} className="underline-offset-2 hover:text-brand hover:underline">
                        {text}
                      </Link>
                    ) : (
                      text
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const drillOf = (chart: Chart, key: string | null): Drill | undefined => {
  if (!key) return undefined;
  const all: (Item | StackRow)[] = chart.kind === "stacked" ? chart.rows : chart.kind === "line" || chart.kind === "area" ? chart.points : chart.kind === "table" ? [] : chart.items;
  return all.find((i) => i.key === key)?.drill;
};

export function ChartCard({ chart }: { chart: Chart }) {
  const [selected, setSelected] = useState<string | null>(null);
  const pick = (k: string) => setSelected((s) => (s === k ? null : k));
  const d = drillOf(chart, selected);
  const empty =
    (chart.kind === "table" && !chart.rows.length) ||
    (chart.kind === "stacked" && !chart.rows.length) ||
    ((chart.kind === "bars" || chart.kind === "donut" || chart.kind === "funnel") && !chart.items.length) ||
    ((chart.kind === "line" || chart.kind === "area") && !chart.points.some((p) => p.value)) ||
    (chart.kind === "columns" && !chart.items.some((p) => p.value));
  return (
    <div className={`${cardClass} @container flex min-w-0 flex-col p-4 sm:p-5 ${chart.wide || chart.kind === "table" ? "lg:col-span-2" : ""}`}>
      <div className="mb-3">
        <h3 className="text-[15px] font-semibold tracking-tight">{chart.title}</h3>
        {chart.description && <p className="mt-0.5 text-xs text-muted">{chart.description}</p>}
      </div>
      {empty ? (
        <p className="py-6 text-center text-sm text-muted">{chart.note ?? "Nothing in this period."}</p>
      ) : (
        <>
          {chart.kind === "bars" && <Bars chart={chart} selected={selected} onPick={pick} />}
          {chart.kind === "donut" && <Donut chart={chart} selected={selected} onPick={pick} />}
          {chart.kind === "funnel" && <Funnel chart={chart} selected={selected} onPick={pick} />}
          {chart.kind === "stacked" && <Stacked chart={chart} selected={selected} onPick={pick} />}
          {(chart.kind === "columns" || chart.kind === "line" || chart.kind === "area") && <TimeChart chart={chart} selected={selected} onPick={pick} />}
          {chart.kind === "table" && <Table chart={chart} />}
          {chart.note && <p className="mt-3 text-xs text-muted">{chart.note}</p>}
        </>
      )}
      {d && <DrillPanel key={selected} drill={d} onClose={() => setSelected(null)} />}
    </div>
  );
}

/** One area of the workspace: its KPI tiles (each opens its own breakdown) and its charts. */
export function SectionBlock({ section, icon }: { section: Section; icon?: ReactNode }) {
  const [open, setOpen] = useState<string | null>(null);
  const kpi = section.kpis.find((k) => k.id === open);
  return (
    <section id={section.id} className="scroll-mt-20">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div className="flex min-w-0 items-center gap-2.5">
          {icon && <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-brand/15 bg-brand-soft text-brand">{icon}</span>}
          <div className="min-w-0">
            <h2 className="text-lg font-semibold tracking-tight">{section.title}</h2>
            <p className="text-sm text-muted">{section.description}</p>
          </div>
        </div>
        <Link href={section.href} className="group inline-flex items-center gap-1 text-sm font-medium text-muted hover:text-foreground">
          {section.hrefLabel}
          <span aria-hidden className="transition-transform group-hover:translate-x-0.5">→</span>
        </Link>
      </div>
      {section.empty ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed border-border bg-surface/60 px-6 py-8 text-center">
          <p className="font-semibold tracking-tight">{section.empty.title}</p>
          <p className="mt-1 max-w-md text-sm text-muted">{section.empty.description}</p>
          <Link href={section.empty.href} className="mt-4 text-sm font-medium text-brand underline-offset-2 hover:underline">
            {section.empty.action} →
          </Link>
        </div>
      ) : (
        <>
          <div className={`grid grid-cols-2 gap-3 ${section.kpis.length >= 4 ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
            {section.kpis.map((k) => (
              <KpiTile key={k.id} kpi={k} active={open === k.id} onOpen={k.drill ? () => setOpen(open === k.id ? null : k.id) : undefined} />
            ))}
          </div>
          {kpi?.drill && (
            <div className={`${cardClass} @container mt-3 px-4 pb-4`}>
              <DrillPanel key={kpi.id} drill={kpi.drill} onClose={() => setOpen(null)} />
            </div>
          )}
          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            {section.charts.map((c) => (
              <ChartCard key={c.id} chart={c} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
