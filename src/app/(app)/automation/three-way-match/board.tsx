"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useMemo, useState, useTransition } from "react";
import { LimitText } from "@/components/billing/limit-text";
import { money, StatusPill, type Status } from "@/components/automation/shared";
import { buttonClass } from "@/components/ui";
import { refreshErpAction } from "@/app/actions/automation";
import { track } from "@/lib/analytics/track";
import type { Draft } from "@/lib/automation/purchase-invoices/draft";
import { LINE_LABEL, MATCH_LABEL, type InvoiceMatch, type LineMatch, type ThreeWay } from "@/lib/automation/purchase-invoices/three-way";

// The three-way match board (D-101): one row per invoice with its POs, GRNs and how many stock
// lines agree; open a row for the line-by-line check. Fixing happens on the invoice's review page.

export type MatchRow = { id: string; fileName: string; status: Status; draft: Draft; result: ThreeWay; createdAt: string };

type Filter = "attention" | InvoiceMatch | "all";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "attention", label: "Needs attention" },
  { id: "matched", label: "Matched" },
  { id: "no_po", label: "No PO" },
  { id: "not_checked", label: "Not checked" },
  { id: "all", label: "All" },
];

const ORDER: InvoiceMatch[] = ["exceptions", "to_confirm", "no_po", "not_checked", "matched"];
const inFilter = (r: MatchRow, f: Filter) => (f === "all" ? true : f === "attention" ? r.result.match === "exceptions" || r.result.match === "to_confirm" : r.result.match === f);

const PILL: Record<InvoiceMatch, string> = {
  matched: "bg-success-soft text-success",
  to_confirm: "bg-info-soft text-info",
  exceptions: "bg-danger-soft text-danger",
  no_po: "bg-warn-soft text-warn",
  not_checked: "bg-surface-muted text-muted",
};

const LINE_TONE: Record<LineMatch, string> = {
  matched: "text-success",
  no_po: "text-warn",
  qty_over: "text-danger",
  price: "text-danger",
  grn_qty: "text-warn",
  grn_order: "text-danger",
  uncoded: "text-muted",
};

// Sum of the quantities that are known, rounded off float noise; "—" when none are.
function qtySum(values: (number | null | undefined)[]) {
  const known = values.filter((v): v is number => typeof v === "number");
  return known.length ? (Math.round(known.reduce((s, v) => s + v, 0) * 1000) / 1000).toLocaleString("en-US") : "—";
}

function MatchPill({ match }: { match: InvoiceMatch }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${PILL[match]}`}>{MATCH_LABEL[match]}</span>;
}

export function Board(props: { rows: MatchRow[]; target: string | null; canEdit: boolean }) {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("attention");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, startBusy] = useTransition();

  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.id, props.rows.filter((r) => inFilter(r, f.id)).length])) as Record<Filter, number>, [props.rows]);
  const shown = useMemo(
    () => props.rows.filter((r) => inFilter(r, filter)).sort((a, b) => ORDER.indexOf(a.result.match) - ORDER.indexOf(b.result.match) || b.createdAt.localeCompare(a.createdAt)),
    [props.rows, filter],
  );
  const variance = props.rows.filter((r) => r.status !== "pushed").reduce((s, r) => s + r.result.priceVariance, 0);
  const currencies = [...new Set(props.rows.map((r) => r.draft.currency).filter(Boolean))];

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const matchAgain = () =>
    startBusy(async () => {
      setError("");
      const res = await refreshErpAction();
      track("invoice_link", { kind: "rematch", outcome: res.error ? "failed" : "ok" });
      if (res.error) return setError(res.error);
      setNotice(`Read purchase orders and goods receipts again. ${res.changed} invoice${res.changed === 1 ? "" : "s"} updated.`);
      router.refresh();
    });

  return (
    <div className="mt-6 space-y-6">
      {!props.target ? (
        <section className="rounded-xl border border-warn/40 bg-warn-soft p-4 text-sm">
          <p className="font-medium">Connect Business Central to match invoices</p>
          <p className="mt-1 text-muted">
            Purchase orders and goods receipts are read from Business Central. Connect it under{" "}
            <Link href="/settings/connections" className="underline">
              Connections
            </Link>
            , then pick it as where purchase invoices go on{" "}
            <Link href="/automation/purchase-invoices" className="underline">
              Purchase invoices
            </Link>
            .
          </p>
        </section>
      ) : (
        <section className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface p-4 text-sm">
          <span>
            Matching against <span className="font-medium">{props.target}</span>
          </span>
          <Link href="/automation/purchase-invoices" className={`${buttonClass("secondary")} ml-auto`}>
            Upload invoices
          </Link>
          {props.canEdit && (
            <button type="button" className={buttonClass("secondary")} onClick={matchAgain} disabled={busy}>
              {busy ? "Matching…" : "Match again"}
            </button>
          )}
        </section>
      )}

      {error && (
        <p role="alert" className="rounded-lg border border-danger/40 bg-danger-soft px-4 py-3 text-sm text-danger">
          <LimitText text={error} />
        </p>
      )}
      {notice && (
        <p role="status" className="flex items-start justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3 text-sm">
          {notice}
          <button type="button" className="text-muted hover:text-foreground" onClick={() => setNotice("")} aria-label="Dismiss">
            ✕
          </button>
        </p>
      )}

      {/* At a glance. */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(
          [
            ["Exceptions", props.rows.filter((r) => r.result.match === "exceptions").length, "text-danger"],
            ["To confirm", props.rows.filter((r) => r.result.match === "to_confirm").length, "text-info"],
            ["Matched", counts.matched, "text-success"],
            [
              "Price variance, not yet pushed",
              currencies.length === 1 ? money(variance, currencies[0]) : variance === 0 ? "—" : money(variance),
              variance > 0 ? "text-danger" : "text-foreground",
            ],
          ] as const
        ).map(([label, value, tone]) => (
          <div key={label} className="rounded-xl border border-border bg-surface p-4">
            <p className="text-xs text-muted">{label}</p>
            <p className={`mt-1 text-xl font-semibold tabular-nums ${tone}`}>{value}</p>
          </div>
        ))}
      </section>

      <section>
        <div className="flex rounded-lg border border-border p-0.5 w-fit max-w-full overflow-x-auto" role="tablist" aria-label="Filter invoices">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={`whitespace-nowrap rounded-md px-3 py-1 text-sm ${filter === f.id ? "bg-brand-soft font-medium text-foreground" : "text-muted hover:text-foreground"}`}
            >
              {f.label} <span className="text-xs text-muted">{counts[f.id]}</span>
            </button>
          ))}
        </div>

        {shown.length === 0 ? (
          <p className="mt-6 rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted">
            {props.rows.length === 0 ? (
              <>
                No supplier invoices yet.{" "}
                <Link href="/automation/purchase-invoices" className="underline">
                  Upload them under Purchase invoices
                </Link>{" "}
                and they&apos;re matched here.
              </>
            ) : filter === "attention" ? (
              "Nothing needs attention."
            ) : (
              "Nothing here."
            )}
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-xl border border-border bg-surface">
            <table data-clarity-mask="True" className="w-full min-w-[52rem] text-sm">
              <thead className="bg-surface-muted text-left text-xs text-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Supplier</th>
                  <th className="px-3 py-2 font-medium">Invoice</th>
                  <th className="px-3 py-2 font-medium">Purchase order</th>
                  <th className="px-3 py-2 font-medium">GRN</th>
                  <th className="px-3 py-2 font-medium">Lines matched</th>
                  <th className="px-3 py-2 text-right font-medium">Total</th>
                  <th className="px-3 py-2 font-medium">Match</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const d = r.draft;
                  const t = r.result;
                  const open = expanded.has(r.id);
                  return (
                    <Fragment key={r.id}>
                      <tr className="border-t border-border align-top">
                        <td className="px-3 py-3">
                          <p className="font-medium">{d.vendorName || d.supplierName || r.fileName}</p>
                          <p className="text-xs text-muted">{d.vendorNo || "No vendor yet"}</p>
                        </td>
                        <td className="px-3 py-3">
                          <p>{d.invoiceNumber || <span className="text-warn">missing</span>}</p>
                          <p className="text-xs text-muted">{d.invoiceDate || "No date"}</p>
                        </td>
                        <td className="px-3 py-3">{t.orders.length ? t.orders.join(", ") : <span className="text-muted">{d.poNumber ? `${d.poNumber} (printed)` : "—"}</span>}</td>
                        <td className="px-3 py-3">{t.grns.length ? t.grns.join(", ") : <span className="text-muted">—</span>}</td>
                        <td className="px-3 py-3 tabular-nums">
                          {t.stockLines ? `${t.matchedLines} of ${t.stockLines}` : <span className="text-muted">—</span>}
                          {t.priceVariance !== 0 && <p className="text-xs text-danger">{money(t.priceVariance, d.currency)} price variance</p>}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">{money(d.total, d.currency)}</td>
                        <td className="px-3 py-3">
                          <div className="flex flex-col items-start gap-1">
                            <MatchPill match={t.match} />
                            <StatusPill status={r.status} />
                          </div>
                          <p className="mt-1 max-w-56 text-xs text-muted">{t.reason}</p>
                        </td>
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          {t.lines.length > 0 && (
                            <button type="button" className="mr-3 text-xs text-muted underline hover:text-foreground" aria-expanded={open} onClick={() => toggle(r.id)}>
                              {open ? "Hide lines" : "Lines"}
                            </button>
                          )}
                          <Link href={`/automation/purchase-invoices/${r.id}`} className={buttonClass("secondary")}>
                            {t.match === "exceptions" || t.match === "to_confirm" ? "Resolve" : "Open"}
                          </Link>
                        </td>
                      </tr>
                      {open && (
                        <tr className="border-t border-border bg-surface-muted/50">
                          <td colSpan={8} className="px-3 py-3">
                            <table className="w-full text-xs">
                              <thead className="text-left text-muted">
                                <tr>
                                  <th className="py-1 pr-3 font-medium">#</th>
                                  <th className="py-1 pr-3 font-medium">Item</th>
                                  <th className="py-1 pr-3 text-right font-medium">Invoiced</th>
                                  <th className="py-1 pr-3 text-right font-medium">Received, open</th>
                                  <th className="py-1 pr-3 text-right font-medium">Price · PO price</th>
                                  <th className="py-1 pr-3 font-medium">Check</th>
                                </tr>
                              </thead>
                              <tbody>
                                {t.lines.map((x) => {
                                  const l = d.lines[x.index];
                                  return (
                                    <tr key={x.index} className="border-t border-border/60 align-top">
                                      <td className="py-1.5 pr-3 text-muted">{x.index + 1}</td>
                                      <td className="py-1.5 pr-3">
                                        {l.description || l.sku}
                                        <span className="block text-muted">{l.erpNo || "no item"}</span>
                                      </td>
                                      <td className="py-1.5 pr-3 text-right tabular-nums">{l.qty ?? "—"}</td>
                                      <td className="py-1.5 pr-3 text-right tabular-nums">
                                        {l.grn ? l.grn.quantity : "—"} · {l.po ? l.po.open : "—"}
                                      </td>
                                      <td className="py-1.5 pr-3 text-right tabular-nums">
                                        {l.unitPrice ?? "—"} · {l.po ? l.po.poPrice : "—"}
                                      </td>
                                      <td className="py-1.5 pr-3">
                                        <span className={`font-medium ${LINE_TONE[x.match]}`}>{LINE_LABEL[x.match]}</span>
                                        <span className="block text-muted">{x.note}</span>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                              <tfoot className="border-t border-border text-muted">
                                <tr>
                                  <td className="py-1.5 pr-3" colSpan={2}>
                                    {t.lines.length} item{t.lines.length === 1 ? "" : "s"}
                                  </td>
                                  <td className="py-1.5 pr-3 text-right tabular-nums" title="Total quantity invoiced">
                                    {qtySum(t.lines.map((x) => d.lines[x.index].qty))}
                                  </td>
                                  <td className="py-1.5 pr-3 text-right tabular-nums" title="Total received · total still open on the purchase orders">
                                    {qtySum(t.lines.map((x) => d.lines[x.index].grn?.quantity))} · {qtySum(t.lines.map((x) => d.lines[x.index].po?.open))}
                                  </td>
                                  <td colSpan={2} />
                                </tr>
                              </tfoot>
                            </table>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
