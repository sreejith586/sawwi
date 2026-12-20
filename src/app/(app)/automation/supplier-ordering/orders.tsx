"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { LocalTime } from "@/components/local-time";
import { buttonClass } from "@/components/ui";
import {
  chooseSupplierAction,
  confirmOrdersAction,
  emailOrdersAction,
  markOrderSentAction,
  moveSupplierLinesAction,
  undoOrderSentAction,
  previewErpPushAction,
  pushToErpAction,
  updateFxRatesAction,
  withdrawOrderAction,
} from "@/app/actions/supplier-ordering";
import type { Allocation, Flag } from "@/lib/automation/supplier-ordering/allocate";
import { fileName } from "@/lib/automation/supplier-ordering/files";
import type { AllocationView, GroupView, PushPreview } from "@/lib/automation/supplier-ordering/orders";
import type { Round } from "@/lib/automation/supplier-ordering/store";

// Supplier ordering, steps 3 "Pick suppliers" and 4 "Send orders" (D-109 §3.5–3.6, D-113).
// Step 3: one row per line asked, one column per supplier with its price in the workspace's
// currency; the winner ticked with its quantity, the lowest labelled, flags and a one-click
// change. Step 4: one card per supplier × location (a PO), confirmations, order sheets, email,
// and the Business Central workbook. Excel at each: allocation, each order, all orders, BC.

const qty = (n: number) => (Math.round(n * 1000) / 1000).toLocaleString("en-US");
const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const price = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const input = "h-8 rounded-lg border border-border bg-surface px-2 text-sm text-foreground outline-none focus:border-foreground/40";

const FLAG: Record<Flag, { label: string; className: string }> = {
  tie: { label: "Tie", className: "bg-warn-soft text-warn" },
  split: { label: "Split", className: "bg-info-soft text-info" },
  short: { label: "Short", className: "bg-danger-soft text-danger" },
  moq: { label: "Minimum", className: "bg-warn-soft text-warn" },
  expired: { label: "Expired price", className: "bg-warn-soft text-warn" },
  no_price: { label: "No price", className: "bg-danger-soft text-danger" },
  no_rate: { label: "No rate", className: "bg-danger-soft text-danger" },
  manual: { label: "Chosen by hand", className: "bg-surface-muted text-foreground" },
  not_ordered: { label: "Not today", className: "bg-surface-muted text-muted" },
};

function Flags({ flags }: { flags: Flag[] }) {
  return (
    <span className="flex flex-wrap gap-1">
      {flags.map((f) => (
        <span key={f} className={`inline-flex whitespace-nowrap rounded-full px-1.5 py-0.5 text-[11px] font-medium ${FLAG[f].className}`}>
          {FLAG[f].label}
        </span>
      ))}
    </span>
  );
}

function Tiles({ items }: { items: [string, string, string][] }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
      {items.map(([label, value, sub]) => (
        <div key={label} className="rounded-xl border border-border bg-surface px-3 py-2.5 shadow-sm">
          <p className="text-xs text-muted">{label}</p>
          <p className="text-xl font-semibold tabular-nums">{value}</p>
          <p className="text-[11px] text-muted">{sub}</p>
        </div>
      ))}
    </div>
  );
}

// ─── Step 3 ────────────────────────────────────────────────────────────────

export function PickStep(props: { round: Round; view: AllocationView; canEdit: boolean; onError: (e?: string) => void }) {
  const router = useRouter();
  const { round, view } = props;
  const [busy, start] = useTransition();
  const [info, setInfo] = useState<string>();
  const name = new Map(view.suppliers.map((s) => [s.rfqId, s.name]));
  const t = view.totals;
  const confirmable = view.groups.filter((g) => !g.confirmation?.current);

  const act = (fn: () => Promise<{ error?: string }>) =>
    start(async () => {
      props.onError(undefined);
      setInfo(undefined);
      props.onError((await fn()).error);
    });

  const confirmAll = () =>
    start(async () => {
      props.onError(undefined);
      const r = await confirmOrdersAction(round.id);
      if (r.error) props.onError(r.error);
      else router.push(`/automation/supplier-ordering?round=${round.id}&step=orders`);
    });

  // Per supplier: what it's getting.
  const bySupplier = view.suppliers
    .map((s) => {
      const gs = view.groups.filter((g) => g.rfqId === s.rfqId);
      return { ...s, lines: gs.reduce((n, g) => n + g.lines.length, 0), units: gs.reduce((n, g) => n + g.units, 0), value: gs.reduce((n, g) => n + g.value, 0), valueLocal: gs.reduce((n, g) => n + g.valueLocal, 0), currency: gs[0]?.currency ?? "" };
    })
    .filter((s) => s.lines > 0);

  return (
    <section aria-label="Pick suppliers" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">
          Pick suppliers · {round.roundDate}
          {round.seq > 1 ? ` (round ${round.seq})` : ""}
        </h2>
        <p className="text-xs text-muted">Lowest valid price in {view.currency} wins; prices in other currencies are converted at the rates below.</p>
      </div>

      <Tiles
        items={[
          ["Lines", qty(t.lines), `${t.flagged} flagged`],
          ["Ordering", qty(t.ordered), "units"],
          ["Short", qty(t.short), `${t.shortLines} lines carried to tomorrow`],
          [`Value (${view.currency})`, money(t.valueLocal), "at the chosen prices"],
          ["Purchase orders", qty(t.orders), "one per supplier × location"],
        ]}
      />

      {info && (
        <p role="status" className="rounded-lg border border-success/40 bg-success-soft px-3 py-2 text-sm">
          {info}
        </p>
      )}

      <Rates view={view} canEdit={props.canEdit} onError={props.onError} />

      <div className="flex flex-wrap items-center justify-between gap-2">
        {props.canEdit ? <MoveAll view={view} busy={busy} onMove={(from, to, reason) => start(async () => {
          props.onError(undefined);
          const r = await moveSupplierLinesAction(round.id, from, to, reason);
          if (r.error) return props.onError(r.error);
          setInfo(`Moved ${r.moved} line${r.moved === 1 ? "" : "s"} to ${name.get(to)}.${r.notPriced ? ` ${r.notPriced} stay: ${name.get(to)} didn't price them.` : ""}`);
        })} /> : <span />}
        <div className="flex items-center gap-2">
          <span className="hidden font-mono text-[11px] text-muted sm:inline">{fileName("Allocation", { date: round.roundDate, seq: round.seq })}</span>
          <a href={`/api/automation/supplier-ordering/export?round=${round.id}&step=allocation`} className={buttonClass("secondary")} download>
            Download allocation (Excel)
          </a>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
        <table className="w-full min-w-[960px] text-sm">
          <thead className="bg-surface-muted text-left text-xs text-muted">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">Item</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Needed</th>
              {view.suppliers.map((s) => (
                <th key={s.rfqId} scope="col" className="px-3 py-2 text-right font-normal">
                  <span className="block font-medium text-foreground">{s.name}</span>
                  {s.vendorNo}
                </th>
              ))}
              <th scope="col" className="px-3 py-2 font-medium">Ordered from</th>
            </tr>
          </thead>
          <tbody>
            {view.allocations.map((a) => (
              <PickRow key={a.line.no} a={a} view={view} canEdit={props.canEdit} busy={busy} onChoose={(rfqId) => act(() => chooseSupplierAction(round.id, a.line.no, rfqId, ""))} />
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">
        ✓ is who the line goes to, with the quantity. Expired prices, minimums above the need and currencies without a rate are skipped unless you choose them. A tie goes to the
        supplier already getting more lines. If the cheapest can&apos;t supply all of it, the rest goes to the next cheapest.
      </p>

      {bySupplier.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
          <table className="w-full text-sm">
            <thead className="bg-surface-muted text-left text-xs text-muted">
              <tr>
                <th className="px-3 py-2 font-medium">Supplier</th>
                <th className="px-3 py-2 text-right font-normal">Lines</th>
                <th className="px-3 py-2 text-right font-normal">Units</th>
                <th className="px-3 py-2 text-right font-normal">Value</th>
                <th className="px-3 py-2 text-right font-medium">Value ({view.currency})</th>
              </tr>
            </thead>
            <tbody>
              {bySupplier.map((s) => (
                <tr key={s.rfqId} className="border-t border-border">
                  <td className="px-3 py-1.5">{s.name}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{s.lines}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{qty(s.units)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums text-muted">
                    {s.currency} {money(s.value)}
                  </td>
                  <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{money(s.valueLocal)}</td>
                </tr>
              ))}
              <tr className="border-t border-border bg-surface-muted/50">
                <td className="px-3 py-1.5 font-medium">Today</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{bySupplier.reduce((n, s) => n + s.lines, 0)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{qty(t.ordered)}</td>
                <td />
                <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{money(t.valueLocal)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-4">
        <span className="text-xs text-muted">
          {confirmable.length ? `Confirms ${confirmable.length} purchase order${confirmable.length === 1 ? "" : "s"}; changing a line afterwards withdraws its confirmation.` : "Every order is confirmed."}
        </span>
        {props.canEdit && confirmable.length > 0 ? (
          <button type="button" className={buttonClass("primary")} disabled={busy || view.missingRates.length > 0} title={view.missingRates.length ? `Set a rate for ${view.missingRates.join(", ")} first` : undefined} onClick={confirmAll}>
            Confirm {qty(t.ordered)} units
          </button>
        ) : (
          <Link href={`/automation/supplier-ordering?round=${round.id}&step=orders`} className={buttonClass("primary")}>
            Go to orders
          </Link>
        )}
      </div>
    </section>
  );
}

function PickRow({ a, view, canEdit, busy, onChoose }: { a: Allocation; view: AllocationView; canEdit: boolean; busy: boolean; onChoose: (rfqId: string | null | undefined) => void }) {
  const value = a.override ? (a.override.rfqId ?? "none") : "auto";
  return (
    <tr className="border-t border-border align-top">
      <th scope="row" className="px-3 py-2 text-left font-normal">
        <span className="block font-medium">{a.line.description || a.line.itemNo}</span>
        <span className="block text-xs text-muted">
          {a.line.location || "No location"} · {a.line.itemNo}
        </span>
      </th>
      <td className="px-3 py-2 text-right font-semibold tabular-nums">{qty(a.line.qty)}</td>
      {view.suppliers.map((s) => {
        const o = a.offers.find((x) => x.rfqId === s.rfqId);
        const pick = a.picks.find((p) => p.rfqId === s.rfqId);
        if (!o) return <td key={s.rfqId} className="px-3 py-2 text-right text-xs text-muted">—</td>;
        return (
          <td key={s.rfqId} className={`px-3 py-2 text-right ${pick ? "bg-success-soft/60" : ""} ${o.usable ? "" : "text-muted"}`}>
            <span className={`block tabular-nums ${pick ? "font-semibold" : ""} ${o.usable ? "" : "line-through"}`}>
              {pick && "✓ "}
              {o.unitLocal !== null ? price(o.unitLocal) : `${price(o.unitPrice)} ${o.currency}`}
            </span>
            <span className="block text-[11px] text-muted">
              {pick ? `${qty(pick.qty)} ordered` : ""}
              {a.lowest === s.rfqId && !pick ? "lowest" : ""}
              {a.lowest === s.rfqId && pick ? " · lowest" : ""}
            </span>
            <span className="block text-[11px] text-muted">
              {[o.currency !== view.currency ? `${price(o.unitPrice)} ${o.currency}` : "", o.available < a.line.qty ? `has ${qty(o.available)}` : "", o.moq ? `min ${qty(o.moq)}` : "", o.validUntil ? `to ${o.validUntil}` : ""]
                .filter(Boolean)
                .join(" · ")}
            </span>
            {o.why && <span className="block text-[11px] text-warn">{o.why === "expired" ? "Expired" : o.why === "moq" ? "Minimum above need" : o.why === "no_rate" ? "No rate" : "None available"}</span>}
          </td>
        );
      })}
      <td className="px-3 py-2">
        <span className="block text-xs">
          {a.picks.length ? a.picks.map((p) => `${view.suppliers.find((s) => s.rfqId === p.rfqId)?.name} ${qty(p.qty)}`).join(" + ") : "Nobody"}
          {a.short > 0 ? ` · ${qty(a.short)} short` : ""}
        </span>
        <span className="mt-1 block">
          <Flags flags={a.flags} />
        </span>
        {a.override && <span className="mt-0.5 block text-[11px] text-muted">{a.override.reason}</span>}
        {canEdit && (
          <select
            aria-label={`Supplier for ${a.line.itemNo} at ${a.line.location || "no location"}`}
            className={`${input} mt-1 max-w-48 text-xs`}
            value={value}
            disabled={busy}
            onChange={(e) => onChoose(e.target.value === "auto" ? undefined : e.target.value === "none" ? null : e.target.value)}
          >
            <option value="auto">Lowest price</option>
            {a.offers.map((o) => (
              <option key={o.rfqId} value={o.rfqId}>
                All to {view.suppliers.find((s) => s.rfqId === o.rfqId)?.name}
              </option>
            ))}
            <option value="none">Not today</option>
          </select>
        )}
      </td>
    </tr>
  );
}

function MoveAll({ view, busy, onMove }: { view: AllocationView; busy: boolean; onMove: (from: string, to: string, reason: string) => void }) {
  const winners = view.suppliers.filter((s) => view.groups.some((g) => g.rfqId === s.rfqId));
  const [from, setFrom] = useState(winners[0]?.rfqId ?? "");
  const [to, setTo] = useState(view.suppliers.find((s) => s.rfqId !== winners[0]?.rfqId)?.rfqId ?? "");
  const [reason, setReason] = useState("");
  if (winners.length === 0 || view.suppliers.length < 2) return <span />;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="text-muted">Move all of</span>
      <select aria-label="Move lines from" className={input} value={from} onChange={(e) => setFrom(e.target.value)}>
        {winners.map((s) => (
          <option key={s.rfqId} value={s.rfqId}>
            {s.name}
          </option>
        ))}
      </select>
      <span className="text-muted">lines to</span>
      <select aria-label="Move lines to" className={input} value={to} onChange={(e) => setTo(e.target.value)}>
        {view.suppliers
          .filter((s) => s.rfqId !== from)
          .map((s) => (
            <option key={s.rfqId} value={s.rfqId}>
              {s.name}
            </option>
          ))}
      </select>
      <input aria-label="Reason" placeholder="Reason (optional)" className={`${input} w-40`} value={reason} onChange={(e) => setReason(e.target.value)} />
      <button type="button" className={buttonClass("secondary")} disabled={busy || !from || !to || from === to} onClick={() => onMove(from, to, reason)}>
        Move
      </button>
    </div>
  );
}

function Rates({ view, canEdit, onError }: { view: AllocationView; canEdit: boolean; onError: (e?: string) => void }) {
  const quoted = [...new Set([...Object.keys(view.rates), ...view.missingRates])].sort();
  const [rates, setRates] = useState<Record<string, string>>(Object.fromEntries(quoted.map((c) => [c, view.rates[c] ? String(view.rates[c]) : ""])));
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState(false);
  if (quoted.length === 0) return null;
  return (
    <div className={`flex flex-wrap items-center gap-2 rounded-xl border px-4 py-2.5 text-xs ${view.missingRates.length ? "border-danger/40 bg-danger-soft" : "border-border bg-surface"}`}>
      <span className="font-medium">Exchange rates</span>
      {quoted.map((c) => (
        <label key={c} className="flex items-center gap-1">
          1 {c} =
          <input aria-label={`${view.currency} per ${c}`} inputMode="decimal" className={`${input} w-20`} disabled={!canEdit} value={rates[c] ?? ""} onChange={(e) => (setSaved(false), setRates({ ...rates, [c]: e.target.value }))} />
          {view.currency}
        </label>
      ))}
      {canEdit && (
        <button
          type="button"
          className={buttonClass("secondary")}
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await updateFxRatesAction(rates);
              onError(r.error);
              setSaved(!r.error);
            })
          }
        >
          {pending ? "Saving…" : "Save rates"}
        </button>
      )}
      {saved && <span className="text-success">Saved.</span>}
      <span className="text-muted">{view.missingRates.length ? `Set a rate for ${view.missingRates.join(", ")}: those prices aren't compared until then.` : "Only for comparing: each PO keeps its supplier's currency."}</span>
    </div>
  );
}

// ─── Step 4 ────────────────────────────────────────────────────────────────

export function OrdersStep(props: { round: Round; view: AllocationView; canEdit: boolean; demo: boolean; onError: (e?: string) => void }) {
  const { round, view } = props;
  const [busy, start] = useTransition();
  const [info, setInfo] = useState<string>();
  const confirmed = view.groups.filter((g) => g.confirmation?.current);
  const unsent = confirmed.filter((g) => !g.confirmation?.sentAt);
  const pending = view.groups.filter((g) => !g.confirmation?.current);
  const units = confirmed.reduce((n, g) => n + g.units, 0);
  const valueLocal = confirmed.reduce((n, g) => n + g.valueLocal, 0);

  const act = (fn: () => Promise<{ error?: string }>, done?: string) =>
    start(async () => {
      props.onError(undefined);
      setInfo(undefined);
      const r = await fn();
      props.onError(r.error);
      if (!r.error && done) setInfo(done);
    });

  const [preview, setPreview] = useState<PushPreview | null>(null);
  const notInErp = confirmed.filter((g) => g.confirmation?.erp?.status !== "created");

  // "Create in Business Central": first what would be created and what BC would refuse, then the person's click (D-116).
  const askPush = (ids?: string[]) =>
    start(async () => {
      props.onError(undefined);
      setInfo(undefined);
      const r = await previewErpPushAction(round.id, ids);
      if (r.error) return props.onError(r.error);
      setPreview(r.preview ?? null);
    });
  const doPush = () =>
    start(async () => {
      if (!preview) return;
      const go = preview.orders.filter((o) => !o.created && o.problems.length === 0);
      const r = await pushToErpAction(round.id, go.map((o) => ({ confirmationId: o.confirmationId, hash: o.hash })));
      if (r.error) return props.onError(r.error);
      const res = r.results ?? [];
      const made = res.filter((x) => x.status === "created" || x.status === "found");
      const bad = res.filter((x) => x.status === "failed" || x.status === "skipped");
      setInfo(
        [made.length ? `In Business Central: ${made.map((x) => `${x.poRef} → ${x.poNumber}`).join(", ")}.` : "", bad.length ? `Not created: ${bad.map((x) => `${x.poRef} (${x.error})`).join("; ")}` : ""]
          .filter(Boolean)
          .join(" "),
      );
      setPreview(null);
    });

  const email = (ids?: string[]) =>
    start(async () => {
      props.onError(undefined);
      setInfo(undefined);
      const r = await emailOrdersAction(round.id, ids);
      if (r.error) return props.onError(r.error);
      setInfo([r.sent?.length ? `Emailed ${r.sent.join(", ")}.` : "Nothing emailed.", r.noEmail?.length ? `No email address for ${r.noEmail.join(", ")}.` : ""].filter(Boolean).join(" "));
    });

  return (
    <section aria-label="Send orders" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">
          Send orders · {round.roundDate}
          {round.seq > 1 ? ` (round ${round.seq})` : ""}
        </h2>
        <p className="text-xs text-muted">
          {view.bcExportedAt ? (
            <>
              Business Central file downloaded <LocalTime iso={view.bcExportedAt} />.{pending.length || view.stale.length ? <span className="text-warn"> Orders changed since: download it again once they&apos;re confirmed.</span> : null}
            </>
          ) : (
            "Nothing is written to Business Central: import the file there."
          )}
        </p>
      </div>

      <Tiles
        items={[
          ["Confirmed orders", `${confirmed.length}`, pending.length ? `${pending.length} to confirm` : "all confirmed"],
          ["Units", qty(units), `${confirmed.reduce((n, g) => n + g.lines.length, 0)} lines`],
          [`Value (${view.currency})`, money(valueLocal), "confirmed"],
          ["Sent to suppliers", `${confirmed.length - unsent.length}`, `of ${confirmed.length}`],
          ["Carried to tomorrow", qty(view.carried.reduce((n, c) => n + c.qty, 0)), `${view.carried.length} lines`],
        ]}
      />

      {info && (
        <p role="status" className="rounded-lg border border-success/40 bg-success-soft px-3 py-2 text-sm">
          {info}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {props.canEdit && !props.demo && unsent.length > 0 && (
            <button type="button" className={buttonClass("secondary")} disabled={busy} onClick={() => email()}>
              Email {unsent.length} order{unsent.length === 1 ? "" : "s"}
            </button>
          )}
          {props.canEdit && pending.length > 0 && (
            <button type="button" className={buttonClass("secondary")} disabled={busy} onClick={() => act(() => confirmOrdersAction(round.id), "Confirmed.")}>
              Confirm {pending.length} more
            </button>
          )}
          <span className="font-mono text-[11px] text-muted">{fileName("Orders", { date: round.roundDate, seq: round.seq })}</span>
          <a href={`/api/automation/supplier-ordering/export?round=${round.id}&step=orders`} className={buttonClass("secondary")} download>
            Download all orders (Excel)
          </a>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {view.groups.map((g) => (
          <OrderCard key={g.key} g={g} currency={view.currency} canEdit={props.canEdit} demo={props.demo} busy={busy} onEmail={() => email([g.confirmation!.id])} onSent={() => act(() => markOrderSentAction(g.confirmation!.id))} onWithdraw={() => act(() => withdrawOrderAction(g.confirmation!.id))} onConfirm={() => act(() => confirmOrdersAction(round.id, [g.key]))} onCreate={() => askPush([g.confirmation!.id])} onUndoSent={() => act(() => undoOrderSentAction(g.confirmation!.id), `${g.poRef}: back to not sent.`)} />
        ))}
      </div>

      {view.carried.length > 0 && (
        <div className="rounded-xl border border-border bg-surface px-4 py-3 text-sm shadow-sm">
          <p className="font-medium">Carried to tomorrow</p>
          <p className="text-xs text-muted">Still needed and not ordered today. They stay in the sleeping orders, so tomorrow&apos;s round asks for them again.</p>
          <ul className="mt-2 space-y-0.5 text-xs">
            {view.carried.map((c) => (
              <li key={c.line.no}>
                <span className="font-medium">{c.line.description || c.line.itemNo}</span> · {c.line.location || "no location"} · {qty(c.qty)} · <span className="text-muted">{c.why}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="rounded-xl border border-border bg-surface shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
          <p className="text-sm font-medium">
            Business Central file <span className="font-normal text-muted">· Purchase Headers and Purchase Lines, confirmed orders only</span>
          </p>
        </div>
        <div className="overflow-x-auto border-t border-border">
          <table className="w-full min-w-[720px] text-xs">
            <thead className="bg-surface-muted text-left text-muted">
              <tr>
                {["Document Type", "No.", "Buy-from Vendor No.", "Location Code", "Order Date", "Currency Code", "Your Reference", "Lines"].map((h) => (
                  <th key={h} className="px-3 py-1.5 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {confirmed.map((g) => (
                <tr key={g.key} className="border-t border-border font-mono">
                  <td className="px-3 py-1.5">Order</td>
                  <td className="px-3 py-1.5">{g.poRef}</td>
                  <td className="px-3 py-1.5">{g.vendorNo}</td>
                  <td className="px-3 py-1.5">{g.location}</td>
                  <td className="px-3 py-1.5">{round.roundDate}</td>
                  <td className="px-3 py-1.5">{g.currency === view.currency ? "" : g.currency}</td>
                  <td className="px-3 py-1.5">{g.poRef}</td>
                  <td className="px-3 py-1.5">{g.lines.length}</td>
                </tr>
              ))}
              {confirmed.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-3 py-4 text-center text-muted">
                    Confirm orders to see them here.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {preview && <PushConfirm preview={preview} busy={busy} onCreate={doPush} onCancel={() => setPreview(null)} />}

      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-4">
        <span className="text-xs text-muted">Or import the file in Business Central:</span>
        <span className="font-mono text-[11px] text-muted">{fileName("BC-PO", { date: round.roundDate, seq: round.seq })}</span>
        {confirmed.length > 0 ? (
          <a href={`/api/automation/supplier-ordering/export?round=${round.id}&step=bc`} className={buttonClass("secondary")} download>
            Download for Business Central (.xlsx)
          </a>
        ) : (
          <button type="button" className={buttonClass("secondary")} disabled>
            Download for Business Central (.xlsx)
          </button>
        )}
        {props.canEdit && (
          <button type="button" className={buttonClass("primary")} disabled={busy || notInErp.length === 0} title={notInErp.length ? undefined : confirmed.length ? "Every confirmed order is in Business Central" : "Confirm orders first"} onClick={() => askPush()}>
            {notInErp.length ? `Create ${notInErp.length} in Business Central` : "Create in Business Central"}
          </button>
        )}
      </div>
    </section>
  );
}

function PushConfirm({ preview, busy, onCreate, onCancel }: { preview: PushPreview; busy: boolean; onCreate: () => void; onCancel: () => void }) {
  const go = preview.orders.filter((o) => !o.created && o.problems.length === 0);
  return (
    <section aria-label="Create in Business Central" className="rounded-xl border-2 border-brand bg-surface p-4 shadow-sm">
      <p className="font-medium">
        Create {go.length} purchase order{go.length === 1 ? "" : "s"} in {preview.company}?
      </p>
      <p className="text-xs text-muted">
        {preview.target}. Each order gets a Comment line with its Sawwi ref, so it&apos;s never created twice. Orders are left unreleased in Business Central; Sawwi doesn&apos;t release or post them.
      </p>
      <ul className="mt-2 space-y-2">
        {preview.orders.map((o) => (
          <li key={o.confirmationId} className={`rounded-lg border px-3 py-2 text-xs ${o.problems.length ? "border-danger/50 bg-danger-soft" : o.created ? "border-border bg-surface-muted" : "border-border"}`}>
            <p>
              <span className="font-mono">{o.poRef}</span> · <span className="font-medium">{o.supplier}</span> ({o.vendorNo}) · location {o.location || "none"} · {o.currency}{" "}
              {o.value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · {o.lines.length} line{o.lines.length === 1 ? "" : "s"}
            </p>
            <p className="text-muted">{o.lines.map((l) => `${l.itemNo} × ${qty(l.qty)} at ${price(l.unitPrice)}`).join(" · ")}</p>
            {o.created && <p className="text-success">Already in Business Central{o.created.poNumber ? ` as ${o.created.poNumber}` : ""}: not created again.</p>}
            {o.problems.map((pr) => (
              <p key={pr} className="text-danger">
                {pr}
              </p>
            ))}
            {o.problems.length > 0 && <p className="text-muted">Fix it in Business Central (or the supplier list), then try again. This one is left out.</p>}
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" className={buttonClass("primary")} disabled={busy || go.length === 0} onClick={onCreate}>
          {busy ? "Creating…" : `Create ${go.length} in ${preview.company}`}
        </button>
        <button type="button" className={buttonClass("secondary")} disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </section>
  );
}

function ErpStatus({ erp }: { erp: NonNullable<GroupView["confirmation"]>["erp"] }) {
  if (!erp) return <span className="text-muted">Not in Business Central yet</span>;
  if (erp.status === "pushing") return <span className="text-muted">Creating in Business Central…</span>;
  if (erp.status === "failed") return <span className="text-danger">Not created in Business Central: {erp.error}</span>;
  return (
    <span className="text-success">
      ✓ In Business Central as{" "}
      {erp.link ? (
        <a href={erp.link} target="_blank" rel="noreferrer" className="font-mono underline underline-offset-2">
          {erp.poNumber}
        </a>
      ) : (
        <span className="font-mono">{erp.poNumber}</span>
      )}
      {erp.company ? ` (${erp.company})` : ""}
    </span>
  );
}

function OrderCard(props: { g: GroupView; currency: string; canEdit: boolean; demo: boolean; busy: boolean; onEmail: () => void; onSent: () => void; onWithdraw: () => void; onConfirm: () => void; onCreate: () => void; onUndoSent: () => void }) {
  const { g } = props;
  const c = g.confirmation;
  const inErp = c?.erp?.status === "created" || c?.erp?.status === "pushing";
  const state = !c ? { label: "Not confirmed", className: "bg-surface-muted text-muted" } : !c.current ? { label: "Changed: confirm again", className: "bg-warn-soft text-warn" } : c.sentAt ? { label: c.sentVia === "email" ? "Emailed" : "Sent", className: "bg-success-soft text-success" } : { label: "Confirmed", className: "bg-info-soft text-info" };
  return (
    <div className="rounded-xl border border-border bg-surface p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">{g.name}</p>
          <p className="text-xs text-muted">
            {g.vendorNo} · deliver to {g.location || "no location"} · {g.poRef ?? "PO ref on confirming"}
          </p>
        </div>
        <span className={`inline-flex shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${state.className}`}>{state.label}</span>
      </div>
      <table className="mt-2 w-full text-xs">
        <tbody>
          {g.lines.map((l) => (
            <tr key={l.lineNo} className="border-t border-border/60">
              <td className="py-1 pr-2">
                {l.description || l.itemNo} <span className="text-muted">· {l.itemNo}</span>
              </td>
              <td className="py-1 pr-2 text-right tabular-nums">{qty(l.qty)}</td>
              <td className="py-1 pr-2 text-right tabular-nums text-muted">× {price(l.unitPrice)}</td>
              <td className="py-1 text-right tabular-nums">{money(l.qty * l.unitPrice)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-right text-sm">
        <span className="font-semibold">
          {g.currency} {money(g.value)}
        </span>
        {g.currency !== props.currency && <span className="text-xs text-muted"> · {props.currency} {money(g.valueLocal)}</span>}
        <span className="text-xs text-muted"> · {qty(g.units)} units</span>
      </p>
      {c && (
        <p className="mt-1 text-xs">
          <ErpStatus erp={c.erp} />
          {c.erp?.status === "created" && !c.current && <span className="text-warn"> · the allocation changed since: change the order in Business Central</span>}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-xs">
        {c?.current ? (
          <a href={`/api/automation/supplier-ordering/export?order=${c.id}&step=po`} className="font-mono text-brand underline underline-offset-2" download>
            {g.fileName}
          </a>
        ) : (
          <span className="font-mono text-muted">{g.fileName}</span>
        )}
        {props.canEdit && (
          <span className="flex flex-wrap gap-3">
            {c?.current ? (
              <>
                {!props.demo && g.emails.length > 0 && (
                  <button type="button" className="text-brand underline underline-offset-2" disabled={props.busy} onClick={props.onEmail}>
                    {c.sentVia === "email" ? "Email again" : "Email"}
                  </button>
                )}
                {!c.sentAt && (
                  <button type="button" className="text-brand underline underline-offset-2" disabled={props.busy} onClick={props.onSent}>
                    Sent it myself
                  </button>
                )}
                {c.sentAt && c.undoable && (
                  <button type="button" className="text-brand underline underline-offset-2" disabled={props.busy} title="Marked by mistake? Put it back to not sent." onClick={props.onUndoSent}>
                    Undo sent
                  </button>
                )}
                {!inErp && (
                  <button type="button" className="text-brand underline underline-offset-2" disabled={props.busy} onClick={props.onCreate}>
                    {c.erp?.status === "failed" ? "Try Business Central again" : "Create in Business Central"}
                  </button>
                )}
                {!inErp && (
                  <button type="button" className="text-muted underline underline-offset-2 hover:text-danger" disabled={props.busy} onClick={props.onWithdraw}>
                    Withdraw
                  </button>
                )}
              </>
            ) : (
              <button type="button" className="text-brand underline underline-offset-2" disabled={props.busy} onClick={props.onConfirm}>
                Confirm
              </button>
            )}
          </span>
        )}
      </div>
    </div>
  );
}
