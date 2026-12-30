import { isLive, SUBSCRIPTION_LABELS } from "@/lib/stripe/plans";
import { effectivePlan, planById } from "./plans";
import type { OrgOverview, UserOverview } from "./store";

// Rows for the admin tables and their Excel exports (pure, no DB).

export type OrgRow = {
  id: string;
  name: string;
  owner: string;
  plan: string;
  planId: string;
  status: string;
  trialEnds: string;
  trialEndsLabel: string;
  trialState: "" | "Active" | "Ended";
  users: number;
  runs: number;
  runsThisMonth: number;
  request: string;
  /** "Stripe · Active", "Transfer · until 5 Jan 2027", or "Manual" when a superadmin set the plan. */
  billing: string;
  /** Has a running card subscription, so the plan isn't set by hand. */
  cardPaid: boolean;
  created: string;
};

const dateLabel = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));

export function orgRows(orgs: OrgOverview[], now = Date.now()): OrgRow[] {
  return orgs.map((o) => ({
    id: o.id,
    name: o.name,
    owner: o.ownerEmail ?? "",
    // A trial that has ended is on Free (D-99).
    plan: o.plan === "trial" && effectivePlan(o, now).id === "free" ? "Free (trial ended)" : effectivePlan(o, now).id !== o.plan ? `Free (${planById(o.plan).name} unpaid)` : planById(o.plan).name,
    planId: o.plan,
    status: o.status === "suspended" ? "Suspended" : "Active",
    trialEnds: o.trialEndsAt,
    trialEndsLabel: dateLabel(o.trialEndsAt),
    trialState: o.plan !== "trial" ? "" : new Date(o.trialEndsAt).getTime() > now ? "Active" : "Ended",
    users: o.users,
    runs: o.runs,
    runsThisMonth: o.runsThisMonth,
    request: o.openRequest ? planById(o.openRequest).name : "",
    billing: o.subscriptionStatus && (isLive(o.subscriptionStatus) || !o.paidUntil) ? `Stripe · ${SUBSCRIPTION_LABELS[o.subscriptionStatus] ?? o.subscriptionStatus}` : o.plan === "trial" || o.plan === "free" ? "" : o.paidUntil ? `Transfer · until ${dateLabel(o.paidUntil)}` : "Manual",
    cardPaid: isLive(o.subscriptionStatus),
    created: o.createdAt,
  }));
}

export const ORG_SEARCH = ["name", "owner"] as const;
export const ORG_FILTERS = ["plan", "status", "trialState", "billing"];

export type UserRow = { id: string; name: string; email: string; workspaces: string; access: string; created: string; lastLogin: string };

export function userRows(users: UserOverview[]): UserRow[] {
  return users.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    workspaces: u.orgs,
    access: u.access,
    created: u.createdAt,
    lastLogin: u.lastLoginAt ?? "",
  }));
}

export const USER_SEARCH = ["name", "email", "workspaces"] as const;
