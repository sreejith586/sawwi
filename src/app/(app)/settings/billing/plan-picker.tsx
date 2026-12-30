"use client";

import { track } from "@/lib/analytics/track";
import Link from "next/link";
import { useState, useTransition } from "react";
import { requestPlan } from "@/app/actions/billing";
import { switchPlan } from "@/app/actions/checkout";
import { buttonClass, segmentClass, segmentGroupClass } from "@/components/ui";
import { priceText, type Period, type Plan, type PlanId } from "@/lib/saas/plans";

type Offer = { plan: PlanId; period: Period };

export function PlanPicker({
  plans,
  current,
  currentPeriod,
  requested,
  canManage,
  offers = [],
  subscribed = false,
  cancelled = false,
  renewable = false,
  paywall = true,
}: {
  plans: Plan[];
  current: PlanId;
  currentPeriod?: Period;
  requested?: { plan: PlanId; period?: Period };
  canManage: boolean;
  /** What can be paid by card right now; the rest is asked for and paid by bank transfer. */
  offers?: Offer[];
  /** Pays by card already: picking a plan changes that subscription. */
  subscribed?: boolean;
  /** The subscription is cancelled but still running: picking the same plan keeps it. */
  cancelled?: boolean;
  /** Paid by bank transfer: the current plan can be asked for again. */
  renewable?: boolean;
  paywall?: boolean;
}) {
  const [pending, start] = useTransition();
  const [period, setPeriod] = useState<Period>(currentPeriod ?? "month");
  const [confirming, setConfirming] = useState<PlanId>();
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<string>();

  const request = (p: Plan) => {
    track("plan_upgrade_click", { plan: p.id, action: "request" });
    setDone(undefined);
    start(async () => setError((await requestPlan(p.id, p.monthly === null ? undefined : period)).error));
  };
  const change = (p: Plan) => {
    track("plan_upgrade_click", { plan: p.id, action: "checkout" });
    start(async () => {
      const r = await switchPlan(p.id, period);
      setError(r.error);
      setDone(r.done);
      setConfirming(undefined);
    });
  };

  const note = (text: string) => <p className="text-center text-sm text-muted">{text}</p>;

  function action(p: Plan) {
    const sold = p.monthly !== null;
    const isCurrent = p.id === current && (!sold || !currentPeriod || currentPeriod === period);
    const isRequested = requested?.plan === p.id && (!requested.period || requested.period === period);
    const requestedNote = isRequested && (
      <p className="rounded-lg bg-info-soft px-3 py-2 text-center text-sm font-medium text-info">{sold ? "Requested · we'll email you an invoice" : "Requested · we'll be in touch"}</p>
    );
    if (requestedNote && (!sold || !canManage)) return requestedNote;
    if (p.id === "free") {
      // Free is never bought or requested: a trial lands on it, a cancelled subscription drops to it (D-99).
      if (isCurrent) return note("Your plan");
      return note(current === "trial" ? "Where your workspace goes when the trial ends." : subscribed ? "Cancel in Manage billing to move to Free." : "Talk to us to move to Free.");
    }
    if (isCurrent && !(subscribed && cancelled) && !renewable) return note("Your plan");
    if (!canManage) return null;
    const byCard = offers.some((o) => o.plan === p.id && o.period === period);

    if (sold && subscribed) {
      if (!byCard) return note("This one can't be paid by card yet.");
      if (confirming !== p.id) {
        return (
          <button type="button" disabled={pending} onClick={() => setConfirming(p.id)} className={buttonClass("primary")}>
            {isCurrent ? `Keep ${p.name}` : p.id === current ? `Switch to ${period === "year" ? "yearly" : "monthly"}` : `Switch to ${p.name}`}
          </button>
        );
      }
      return (
        <div className="rounded-lg bg-surface-muted p-3">
          <p className="text-xs leading-relaxed text-muted">
            {isCurrent
              ? "This takes back the cancellation. The plan renews as before."
              : "You switch straight away. In a free trial you still pay nothing until it ends. After that, we charge your card for the rest of the period, less what you've already paid. If you're owed money, it comes off your next invoices."}
          </p>
          <div className="mt-3 flex flex-col gap-2">
            <button type="button" disabled={pending} onClick={() => change(p)} className={buttonClass("primary")}>
              {pending ? "Working…" : isCurrent ? "Keep it" : "Switch now"}
            </button>
            <button type="button" disabled={pending} onClick={() => setConfirming(undefined)} className={buttonClass("secondary")}>
              Not now
            </button>
          </div>
        </div>
      );
    }
    return (
      <>
        {sold && byCard && (
          <Link href={`/checkout/${p.id}?period=${period}`} className={buttonClass("primary")} onClick={() => track("plan_upgrade_click", { plan: p.id, action: "checkout" })}>
            {isCurrent ? "Pay by card instead" : `Choose ${p.name}`}
          </Link>
        )}
        {requestedNote || <button type="button" disabled={pending} onClick={() => request(p)} className={buttonClass(sold && byCard ? "secondary" : "primary")}>
          {!sold ? "Talk to us" : isCurrent ? "Ask for a renewal invoice" : byCard ? "Pay by bank transfer" : paywall ? `Ask for ${p.name}` : `Choose ${p.name}`}
        </button>}
      </>
    );
  }

  return (
    <>
      <div role="group" aria-label="How often you pay" className={`${segmentGroupClass} mt-4`}>
        {(["month", "year"] as const).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={period === k}
            onClick={() => {
              setPeriod(k);
              setConfirming(undefined);
            }}
            className={segmentClass(period === k)}
          >
            {k === "month" ? "Monthly" : "Yearly, 2 months free"}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="mt-4 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
      {done && !error && <p role="status" className="mt-4 rounded-lg bg-success-soft px-3 py-2 text-sm text-success">{done}</p>}
      <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {plans.map((p) => (
          <div key={p.id} data-testid={`plan-${p.id}`} className={`flex flex-col rounded-xl border bg-surface p-5 ${p.id === current ? "border-foreground ring-1 ring-foreground" : "border-border"}`}>
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold">{p.name}</p>
              {p.id === current && <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs font-medium">Current</span>}
            </div>
            <p className="mt-1 text-sm text-muted">{p.blurb}</p>
            <p className="mt-4 text-xl font-semibold tracking-tight">{priceText(p, period)}</p>
            <ul className="mt-4 flex-1 space-y-1.5 text-sm">
              {p.features.map((f) => (
                <li key={f} className="flex gap-2">
                  <span className="text-success" aria-hidden>
                    ✓
                  </span>
                  {f}
                </li>
              ))}
            </ul>
            <div className="mt-5 flex flex-col gap-2">{action(p)}</div>
          </div>
        ))}
      </div>
      {!canManage && <p className="mt-3 text-sm text-muted">Only workspace owners and admins can change the plan.</p>}
    </>
  );
}
