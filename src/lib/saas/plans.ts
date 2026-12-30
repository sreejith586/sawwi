// Plans and entitlements. Pure (no DB), so the client can render plan cards and tests can
// cover the rules. To change a price, edit it here and run scripts/stripe-setup.mts (docs/DEPLOY.md).
// The limits are enforced in one place, lib/saas/limits.ts, which calls entitlement() (D-99).

export type PlanId = "trial" | "free" | "starter" | "growth" | "enterprise";

/** How often a plan is paid. A year costs ten months (D-127). */
export type Period = "month" | "year";
export const PERIODS: Period[] = ["month", "year"];
export const isPeriod = (p: unknown): p is Period => p === "month" || p === "year";

export type Plan = {
  id: PlanId;
  name: string;
  /** AED a month for the plans sold online; null for the others. */
  monthly: number | null;
  /** The monthly price as text, for cards and pages. */
  price: string;
  blurb: string;
  /** Reconciliation runs started per calendar month (UTC); null = unlimited. */
  runsPerMonth: number | null;
  /** Purchase invoices captured per calendar month (UTC); null = unlimited. */
  invoicesPerMonth: number | null;
  /** Team members including the owner and pending invites; null = unlimited. */
  members: number | null;
  /** Connections to other systems (ERP, marketplaces, accounting); null = unlimited. */
  connectors: number | null;
  /** Whether reconciliations can be scheduled. */
  schedules: boolean;
  /** Whether settlements, COD remittances and supplier ordering can take in new work (D-132). */
  automations: boolean;
  /** Paid AI invoice readings in any 24 hours; null = only the platform cap (SAWWI_AI_INVOICES_PER_DAY). */
  aiReadsPerDay: number | null;
  /** Ask Sawwi model calls in any 24 hours; null = only the platform cap (SAWWI_AGENT_CALLS_PER_DAY). */
  agentCallsPerDay: number | null;
  features: string[];
  /** Shown on pricing and the billing page; the trial is automatic, not picked. */
  public: boolean;
};

const UNLIMITED = { invoicesPerMonth: null, connectors: null, schedules: true, automations: true, aiReadsPerDay: null, agentCallsPerDay: null } as const;

export const aed = (amount: number) => `AED ${amount.toLocaleString("en-US")}`;
/** What one period costs: a year costs ten months. */
export const priceFor = (monthly: number, period: Period) => (period === "year" ? monthly * 10 : monthly);
/** Price as text for a period. Plans without an online price say the same thing either way. */
export const priceText = (plan: Plan, period: Period) => (plan.monthly === null ? plan.price : `${aed(priceFor(plan.monthly, period))} / ${period}`);

const sold = (monthly: number) => ({ monthly, price: `${aed(monthly)} / month` });

export const PLANS: Plan[] = [
  {
    id: "trial",
    name: "Free trial",
    monthly: null,
    price: "Free",
    blurb: "Everything in Growth while you try Sawwi.",
    runsPerMonth: 50,
    members: 5,
    ...UNLIMITED,
    features: ["All templates", "Excel exports", "Up to 5 teammates"],
    public: false,
  },
  {
    id: "free",
    name: "Free",
    monthly: null,
    price: "AED 0",
    blurb: "For one person with a small book. No card needed.",
    runsPerMonth: 5,
    invoicesPerMonth: 10,
    members: 1,
    connectors: 1,
    schedules: false,
    automations: false,
    aiReadsPerDay: 3,
    agentCallsPerDay: 10,
    features: ["1 person", "All templates", "5 reconciliations a month", "10 purchase invoices a month", "1 connection", "Small daily AI allowance"],
    public: true,
  },
  {
    id: "starter",
    name: "Starter",
    ...sold(399),
    blurb: "For a seller reconciling one or two channels.",
    runsPerMonth: 60,
    members: 3,
    ...UNLIMITED,
    features: ["All templates", "60 reconciliations a month", "3 teammates", "Settlements, COD and supplier ordering", "Scheduled reconciliations"],
    public: true,
  },
  {
    id: "growth",
    name: "Growth",
    ...sold(999),
    blurb: "For finance teams across marketplaces, webstore and B2B.",
    runsPerMonth: 300,
    members: 15,
    ...UNLIMITED,
    features: ["Everything in Starter", "300 reconciliations a month", "15 teammates", "Remembered mappings across the team", "Read-only API"],
    public: true,
  },
  {
    id: "enterprise",
    name: "Enterprise",
    monthly: null,
    price: "Talk to us",
    blurb: "For groups with many entities and custom reconciliations.",
    runsPerMonth: null,
    members: null,
    ...UNLIMITED,
    features: ["Unlimited reconciliations", "Unlimited teammates", "Custom templates", "Priority support"],
    public: true,
  },
];

export const planById = (id: string): Plan => PLANS.find((p) => p.id === id) ?? PLANS[0];

export type OrgStatus = "active" | "suspended";

/** How much of each limited thing the workspace has used (months are calendar months, days are the last 24 hours). */
export type Usage = {
  runsThisMonth: number;
  members: number;
  invoicesThisMonth: number;
  connectors: number;
  aiReadsToday: number;
  agentCallsToday: number;
};

/** What decides the plan that applies: the stored plan, and how it's being paid for. */
export type PlanStanding = {
  plan: PlanId;
  trialEndsAt: string;
  /** When a card renewal first failed (the start of the unpaid period). Unset once it's paid. */
  pastDueSince?: string;
  /** For plans paid by bank transfer: paid up to here. Unset: no end date. */
  paidUntil?: string;
};

export type BillingState = PlanStanding & { status: OrgStatus } & Usage;

const DAY = 86_400_000;

/** Days a paid plan keeps working after a renewal wasn't paid, by card or by transfer (D-127). */
export const GRACE_DAYS = 14;

/** When an unpaid plan stops: two weeks after the renewal was due. Undefined while it's paid. */
export function graceEnds(state: Pick<PlanStanding, "pastDueSince" | "paidUntil">, now = Date.now()): Date | undefined {
  const due = state.pastDueSince ?? state.paidUntil;
  if (!due || new Date(due).getTime() > now) return undefined;
  return new Date(new Date(due).getTime() + GRACE_DAYS * DAY);
}

/**
 * The plan that applies now. A trial that has ended is the Free plan (D-99): the workspace keeps
 * working within Free's limits instead of being blocked. Nothing is written; picking a plan does that.
 * A paid plan whose renewal wasn't paid does the same once its two weeks are up (D-127).
 */
export function effectivePlan(state: PlanStanding, now = Date.now()): Plan {
  if (state.plan === "trial" && new Date(state.trialEndsAt).getTime() <= now) return planById("free");
  const stops = state.plan === "trial" || state.plan === "free" ? undefined : graceEnds(state, now);
  if (stops && stops.getTime() <= now) return planById("free");
  return planById(state.plan);
}

/**
 * Whether the plan is for one person (D-132). Then only the owner works in the workspace; anyone else
 * in it can still open everything, and gets their access back with a plan that has room for them.
 */
export const ownerOnly = (state: PlanStanding, paywallEnabled: boolean, now = Date.now()) => paywallEnabled && effectivePlan(state, now).members === 1;

export const OWNER_ONLY_MESSAGE = "The Free plan is for one person, so only the workspace's owner can make changes. You can still open and download everything. Upgrade in Plan & billing.";

/** Something that counts against a limit. "work" is any other new work: only role and suspension apply. */
export type LimitAction = "run" | "invoice" | "invite" | "connector" | "schedule" | "automation" | "ai_read" | "agent_call" | "work";

export type LimitReason = "run_limit" | "invoice_limit" | "member_limit" | "connector_limit" | "schedule_limit" | "automation_limit" | "ai_limit" | "agent_limit";

/** Category for the plan_limit_hit analytics event. */
export const LIMIT_CATEGORY: Record<LimitReason, "runs" | "invoices" | "members" | "connectors" | "schedules" | "automations" | "ai_reads" | "agent_calls"> = {
  run_limit: "runs",
  invoice_limit: "invoices",
  member_limit: "members",
  connector_limit: "connectors",
  schedule_limit: "schedules",
  automation_limit: "automations",
  ai_limit: "ai_reads",
  agent_limit: "agent_calls",
};

export type Entitlement =
  | { ok: true; reason: "paywall_off" | "plan" | "trial"; daysLeft?: number; plan: PlanId }
  | { ok: false; reason: "suspended"; message: string; plan: PlanId }
  | { ok: false; reason: LimitReason; message: string; plan: PlanId };

/** Every limit message ends with this, and the UI turns "Plan & billing" into a link (LimitText). */
export const UPGRADE_HINT = "Upgrade in Plan & billing.";

const n = (x: number) => x.toLocaleString("en-US");

function limitBlock(plan: Plan, action: LimitAction, u: Usage): { reason: LimitReason; message: string } | undefined {
  const on = plan.id === "free" ? " on the Free plan" : " in your plan";
  const hit = (cap: number | null, used: number) => cap !== null && used >= cap;
  switch (action) {
    case "run":
      if (hit(plan.runsPerMonth, u.runsThisMonth)) return { reason: "run_limit", message: `You've used all ${n(plan.runsPerMonth!)} reconciliations${on} this month. ${UPGRADE_HINT}` };
      return;
    case "invoice":
      if (hit(plan.invoicesPerMonth, u.invoicesThisMonth)) return { reason: "invoice_limit", message: `You've captured all ${n(plan.invoicesPerMonth!)} purchase invoices${on} this month. ${UPGRADE_HINT}` };
      return;
    case "invite":
      if (hit(plan.members, u.members)) return { reason: "member_limit", message: plan.members === 1 ? `The ${plan.name} plan is for one person. ${UPGRADE_HINT}` : `Your plan includes ${n(plan.members!)} teammates, counting pending invites. ${UPGRADE_HINT}` };
      return;
    case "connector":
      if (hit(plan.connectors, u.connectors)) return { reason: "connector_limit", message: `Your plan includes ${n(plan.connectors!)} connection${plan.connectors === 1 ? "" : "s"}. Remove one, or upgrade in Plan & billing.` };
      return;
    case "schedule":
      if (!plan.schedules) return { reason: "schedule_limit", message: `Scheduled reconciliations aren't included${on}. You can still start them by hand. ${UPGRADE_HINT}` };
      return;
    case "automation":
      if (!plan.automations) return { reason: "automation_limit", message: `New settlements, COD remittances and supplier orders aren't included${on}. You can still open and finish the ones you have. ${UPGRADE_HINT}` };
      return;
    case "ai_read":
      if (hit(plan.aiReadsPerDay, u.aiReadsToday)) return { reason: "ai_limit", message: `You've used the ${n(plan.aiReadsPerDay!)} AI invoice readings${on} for the last 24 hours. Type it in, try again later, or upgrade in Plan & billing.` };
      return;
    case "agent_call":
      if (hit(plan.agentCallsPerDay, u.agentCallsToday)) return { reason: "agent_limit", message: `Ask Sawwi has used the ${n(plan.agentCallsPerDay!)} assistant calls${on} for the last 24 hours. Try again later, or upgrade in Plan & billing.` };
      return;
    case "work":
      return;
  }
}

/**
 * Whether an org may do this new thing now. Reading existing reports is never blocked.
 * With the paywall off (the default) only a suspension blocks; limits are not enforced.
 * Free's limits follow the same switch (D-99); the platform's AI caps apply either way.
 */
export function entitlement(state: BillingState, paywallEnabled: boolean, action: LimitAction = "run", now = Date.now()): Entitlement {
  const plan = effectivePlan(state, now);
  if (state.status === "suspended") return { ok: false, reason: "suspended", message: "This workspace is suspended. Contact support to restore access.", plan: plan.id };
  if (!paywallEnabled) return { ok: true, reason: "paywall_off", plan: plan.id };

  const blocked = limitBlock(plan, action, state);
  if (blocked) return { ok: false, ...blocked, plan: plan.id };
  if (plan.id === "trial") return { ok: true, reason: "trial", daysLeft: Math.ceil((new Date(state.trialEndsAt).getTime() - now) / DAY), plan: plan.id };
  return { ok: true, reason: "plan", plan: plan.id };
}

/** The tighter of the platform cap and the plan's own (the plan's counts only with the paywall on). */
export function dailyCap(platformCap: number, planCap: number | null, paywallEnabled: boolean): number {
  return paywallEnabled && planCap !== null ? Math.min(platformCap, planCap) : platformCap;
}

/** Why a workspace can't move to this plan yet: more people than it holds. Everything else counts per month. */
export function tooSmall(plan: Plan, members: number): string | undefined {
  if (plan.members === null || members <= plan.members) return undefined;
  return `${plan.name} includes ${n(plan.members)} teammates and you have ${n(members)}, counting pending invites. Remove ${n(members - plan.members)} first.`;
}

export type UsageRow = { key: keyof Usage; label: string; used: number; limit: number | null };

/** Whether a row has reached its limit. The owner alone on a plan for one person is normal, not full. */
export const isFull = (r: UsageRow) => r.limit !== null && (r.key === "members" && r.limit === 1 ? r.used > 1 : r.used >= r.limit);

/** What the billing page shows: each limited thing, used against the plan's limit (null = no plan limit). */
export function usageRows(plan: Plan, u: Usage): UsageRow[] {
  return [
    { key: "runsThisMonth", label: "Reconciliations this month", used: u.runsThisMonth, limit: plan.runsPerMonth },
    { key: "invoicesThisMonth", label: "Purchase invoices this month", used: u.invoicesThisMonth, limit: plan.invoicesPerMonth },
    { key: "members", label: "Teammates (incl. pending invites)", used: u.members, limit: plan.members },
    { key: "connectors", label: "Connections", used: u.connectors, limit: plan.connectors },
    { key: "aiReadsToday", label: "AI invoice readings, last 24 hours", used: u.aiReadsToday, limit: plan.aiReadsPerDay },
    { key: "agentCallsToday", label: "Ask Sawwi calls, last 24 hours", used: u.agentCallsToday, limit: plan.agentCallsPerDay },
  ];
}
