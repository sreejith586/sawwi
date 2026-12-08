"use client";

import { LocalTime } from "@/components/local-time";
import { useEffect, useState } from "react";
import { money } from "@/components/automation/shared";
import { PullOpenPos, type OpenPoSourceOption } from "@/components/connectors/pull-open-pos";
import { LimitText } from "@/components/billing/limit-text";
import type { LineFilter, PullSummary } from "@/lib/connectors/open-pos-store";
import type { OpenPoLine } from "@/lib/connectors/types";

// Open purchase orders on the three-way match workspace (D-103): "Pull open POs" reads every open
// PO line from the ERP, then the lines are searched, filtered and paged on the server, so a pull
// of any size stays quick to browse here, and downloads as CSV.

export type LatestPull = { id: string; lines: number; finishedAt: string; source: string; summary: PullSummary };

const PAGE = 50;
const FILTERS: { id: LineFilter; label: string; hint: string }[] = [
  { id: "all", label: "All open lines", hint: "" },
  { id: "to_invoice", label: "Received, not invoiced", hint: "Goods in, no supplier invoice yet: expect a bill." },
  { id: "to_receive", label: "Not yet received", hint: "Still to be delivered." },
];

const qty = (n: number | null) => (n === null ? "—" : (Math.round(n * 1000) / 1000).toLocaleString("en-US"));

export function OpenPos(props: { sources: OpenPoSourceOption[]; defaultConnectionId?: string; latest: LatestPull | null; canEdit: boolean }) {
  const [latest, setLatest] = useState(props.latest);
  const [error, setError] = useState<string>();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<LineFilter>("all");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<{ lines: OpenPoLine[]; total: number; key: string }>();

  // Search as the user types, once they pause.
  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(q.trim());
      setOffset(0);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const key = latest && open ? `${latest.id}|${filter}|${query}|${offset}` : "";
  useEffect(() => {
    if (!key || !latest) return;
    let live = true;
    const params = new URLSearchParams({ filter, q: query, offset: String(offset) });
    fetch(`/api/open-pos/${latest.id}?${params}`)
      .then((r) => r.json() as Promise<{ lines?: OpenPoLine[]; total?: number; error?: string }>)
      .then((json) => {
        if (!live) return;
        if (json.error) setError(json.error);
        else setPage({ lines: json.lines ?? [], total: json.total ?? 0, key });
      })
      .catch(() => live && setError("The lines didn't load. Check your connection and try again."));
    return () => {
      live = false;
    };
  }, [key, latest, filter, query, offset]);

  if (props.sources.length === 0 && !latest) return null;

  const onDone = async ({ pullId, lines, connectionId }: { pullId: string; lines: number; connectionId: string }) => {
    const res = await fetch(`/api/open-pos/${pullId}?summary=1&limit=1`);
    const json = (await res.json().catch(() => ({}))) as { summary?: PullSummary; error?: string };
    if (!json.summary) throw new Error(json.error ?? "The open purchase orders were read but couldn't be shown. Reload the page.");
    const source = props.sources.find((x) => x.connectionId === connectionId);
    setLatest({ id: pullId, lines, finishedAt: new Date().toISOString(), source: source?.label ?? "", summary: json.summary });
    setOffset(0);
    setPage(undefined);
    setOpen(true);
  };

  const s = latest?.summary;
  const tiles: [string, string, string?][] = s
    ? [
        ["Open PO lines", s.lines.toLocaleString("en-US")],
        ["Purchase orders", `${s.orders.toLocaleString("en-US")} · ${s.vendors.toLocaleString("en-US")} vendor${s.vendors === 1 ? "" : "s"}`],
        ["Received, not invoiced", s.toInvoice === null ? "Not tracked" : `${s.toInvoice.toLocaleString("en-US")} line${s.toInvoice === 1 ? "" : "s"}`, s.toInvoice ? "text-warn" : undefined],
        ["Still to invoice", s.openValue.length === 0 ? "—" : s.openValue.map((v) => money(v.amount, v.currency)).join(" + ")],
      ]
    : [];
  const total = page?.total ?? 0;
  // The page shown is for an older search or offset while the next one loads.
  const loading = Boolean(key) && page?.key !== key;

  return (
    <section className="rounded-xl border border-border bg-surface p-4 text-sm">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="font-medium">Open purchase orders</h2>
          <p className="mt-0.5 text-muted">
            {latest ? (
              <>
                {latest.lines.toLocaleString("en-US")} line{latest.lines === 1 ? "" : "s"} pulled <LocalTime iso={latest.finishedAt} />
                {latest.source ? ` from ${latest.source}` : ""}.
              </>
            ) : (
              "Pull every open PO line from your ERP to see what's ordered, received and still to be invoiced."
            )}
          </p>
        </div>
        {props.canEdit && (
          <PullOpenPos
            sources={props.sources}
            defaultConnectionId={props.defaultConnectionId}
            location="three_way_match"
            label={latest ? "Pull again" : "Pull open POs"}
            onDone={onDone}
            onError={setError}
          />
        )}
      </div>

      {error && (
        <p role="alert" className="mt-3 rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-danger">
          <LimitText text={error} />
        </p>
      )}

      {s && (
        <>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {tiles.map(([label, value, tone]) => (
              <div key={label} className="rounded-lg border border-border p-3">
                <p className="text-xs text-muted">{label}</p>
                <p className={`mt-1 font-semibold tabular-nums ${tone ?? ""}`}>{value}</p>
              </div>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" className="text-sm underline text-muted hover:text-foreground" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              {open ? "Hide lines" : "Show lines"}
            </button>
            <a href={`/api/open-pos/${latest!.id}/export`} className="text-sm underline text-muted hover:text-foreground">
              Download CSV
            </a>
          </div>
        </>
      )}

      {s && open && (
        <div className="mt-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex w-fit max-w-full overflow-x-auto rounded-lg border border-border p-0.5" role="tablist" aria-label="Filter open PO lines">
              {FILTERS.filter((f) => f.id === "all" || s.toInvoice !== null).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  title={f.hint || undefined}
                  aria-selected={filter === f.id}
                  onClick={() => {
                    setFilter(f.id);
                    setOffset(0);
                  }}
                  className={`whitespace-nowrap rounded-md px-3 py-1 ${filter === f.id ? "bg-brand-soft font-medium text-foreground" : "text-muted hover:text-foreground"}`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search PO, vendor or item"
              aria-label="Search open PO lines"
              className="h-9 w-full rounded-lg border border-border bg-surface px-3 outline-none focus:border-foreground/40 sm:w-64"
            />
          </div>

          <div className="mt-3 overflow-x-auto rounded-lg border border-border">
            <table data-clarity-mask="True" className="w-full min-w-[52rem] text-xs">
              <thead className="bg-surface-muted text-left text-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">PO</th>
                  <th className="px-3 py-2 font-medium">Vendor</th>
                  <th className="px-3 py-2 font-medium">Item</th>
                  <th className="px-3 py-2 text-right font-medium">Ordered</th>
                  <th className="px-3 py-2 text-right font-medium">Received</th>
                  <th className="px-3 py-2 text-right font-medium">Invoiced</th>
                  <th className="px-3 py-2 text-right font-medium">Unit price</th>
                  <th className="px-3 py-2 font-medium">Expected</th>
                </tr>
              </thead>
              <tbody className={loading ? "opacity-60" : ""}>
                {(page?.lines ?? []).map((l, i) => (
                  <tr key={`${l.orderNumber}-${offset + i}`} className="border-t border-border align-top">
                    <td className="px-3 py-2">
                      <p className="font-medium">{l.orderNumber}</p>
                      <p className="text-muted">{l.orderDate}</p>
                    </td>
                    <td className="px-3 py-2">
                      <p>{l.vendorName || l.vendorNumber}</p>
                      <p className="text-muted">{l.vendorNumber}</p>
                    </td>
                    <td className="px-3 py-2">
                      <p>{l.description || l.itemNumber}</p>
                      <p className="text-muted">{l.itemNumber}</p>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{qty(l.quantity)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{qty(l.received)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{qty(l.invoiced)}</td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{money(l.unitPrice, l.currency)}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{l.expectedDate || "—"}</td>
                  </tr>
                ))}
                {page && page.lines.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-3 py-6 text-center text-muted">
                      No lines match.
                    </td>
                  </tr>
                )}
                {!page && (
                  <tr>
                    <td colSpan={8} className="px-3 py-6 text-center text-muted">
                      Loading lines…
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {total > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-3 text-muted">
              <span className="tabular-nums">
                {(offset + 1).toLocaleString("en-US")}–{Math.min(offset + PAGE, total).toLocaleString("en-US")} of {total.toLocaleString("en-US")}
              </span>
              <button type="button" className="underline hover:text-foreground disabled:no-underline disabled:opacity-40" disabled={offset === 0 || loading} onClick={() => setOffset((o) => Math.max(o - PAGE, 0))}>
                Previous
              </button>
              <button type="button" className="underline hover:text-foreground disabled:no-underline disabled:opacity-40" disabled={offset + PAGE >= total || loading} onClick={() => setOffset((o) => o + PAGE)}>
                Next
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
