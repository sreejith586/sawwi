import type { Period, PlanId } from "./plans";

/** Adds a calendar month or year, staying on the last day when the month is shorter (31 Jan → 28 Feb). */
export function addPeriod(from: Date, period: Period): Date {
  const to = new Date(from);
  to.setUTCDate(1);
  to.setUTCMonth(to.getUTCMonth() + (period === "year" ? 12 : 1));
  const last = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() + 1, 0)).getUTCDate();
  to.setUTCDate(Math.min(from.getUTCDate(), last));
  return to;
}

/** Paid up to when, once a transfer arrives: a renewal of the same plan adds to the time already paid, anything else starts today. */
export function paidUntilAfter(org: { plan: PlanId; paidUntil?: string }, plan: PlanId, period: Period, now = new Date()): string {
  const paid = org.plan === plan && org.paidUntil ? new Date(org.paidUntil) : now;
  return addPeriod(paid > now ? paid : now, period).toISOString();
}
