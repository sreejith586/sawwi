import type { ReactNode } from "react";
import {
  AutomationIcon,
  CalendarIcon,
  CartIcon,
  CashIcon,
  DashboardIcon,
  HomeIcon,
  InboxIcon,
  InvoiceIcon,
  MatchIcon,
  OverviewIcon,
  ReportsIcon,
  RunsIcon,
  StoreIcon,
  TemplatesIcon,
} from "@/components/icons";
import { USE_CASES } from "@/lib/automation/use-cases";

// One map of the signed-in app (D-122): the sidebar groups, the breadcrumb labels in the top bar and
// the automation icons all come from here, so a page is named the same everywhere.

export type NavIcon = (p: { className?: string }) => ReactNode;
export type NavItem = { href: string; label: string; icon: NavIcon };

/** Each live automation's icon, by use-case id (lib/automation/use-cases.ts). */
export const AUTOMATION_ICONS: Record<string, NavIcon> = {
  "purchase-invoices": InvoiceIcon,
  "three-way-match": MatchIcon,
  "supplier-ordering": CartIcon,
  "marketplace-settlements": StoreIcon,
  "cod-remittances": CashIcon,
};

/** Shorter names for the sidebar, where width is tight. */
const SHORT: Record<string, string> = { "marketplace-settlements": "Settlements", "cod-remittances": "COD remittances" };

const AUTOMATIONS: NavItem[] = USE_CASES.filter((u) => u.status === "live" && u.href).map((u) => ({
  href: u.href!,
  label: SHORT[u.id] ?? u.title,
  icon: AUTOMATION_ICONS[u.id] ?? AutomationIcon,
}));

// Reconcile and Automate are peers (D-60): each has its own group.
export const NAV_GROUPS: { heading: string; items: NavItem[] }[] = [
  {
    heading: "Workspace",
    items: [
      { href: "/home", label: "Home", icon: HomeIcon },
      { href: "/inbox", label: "Inbox", icon: InboxIcon },
      { href: "/dashboard", label: "Dashboard", icon: DashboardIcon },
      { href: "/reports", label: "Reports", icon: ReportsIcon },
    ],
  },
  {
    heading: "Reconcile",
    items: [
      { href: "/runs", label: "Reconciliations", icon: RunsIcon },
      { href: "/templates", label: "Templates", icon: TemplatesIcon },
      { href: "/schedules", label: "Schedules", icon: CalendarIcon },
    ],
  },
  { heading: "Automate", items: [{ href: "/automation", label: "Overview", icon: OverviewIcon }, ...AUTOMATIONS] },
];

const NAV = NAV_GROUPS.flatMap((g) => g.items);

/** The nav item for a path: the longest href that is the path or a parent of it. */
export function activeHref(pathname: string): string | null {
  let best: string | null = null;
  for (const { href } of NAV) {
    if ((pathname === href || pathname.startsWith(`${href}/`)) && (!best || href.length > best.length)) best = href;
  }
  return best;
}

/** Breadcrumb names for path segments. Ids (anything not listed) take the parent's detail name. */
const SEGMENT_LABELS: Record<string, string> = {
  home: "Home",
  inbox: "Inbox",
  dashboard: "Dashboard",
  reports: "Reports",
  runs: "Reconciliations",
  templates: "Templates",
  schedules: "Schedules",
  automation: "Automation",
  "purchase-invoices": "Purchase invoices",
  "three-way-match": "Three-way match",
  "supplier-ordering": "Supplier ordering",
  settlements: "Marketplace settlements",
  cod: "COD remittances",
  settings: "Settings",
  accounts: "Accounts",
  billing: "Plan & billing",
  usage: "Usage & cost",
  connections: "Connections",
  email: "Email",
  developers: "Developers",
  admin: "Admin console",
  workspaces: "Workspaces",
  users: "Users",
};

/** What one item under a section is called, for a breadcrumb on its detail page. */
const DETAIL_LABELS: Record<string, string> = {
  runs: "Reconciliation",
  templates: "Template",
  "purchase-invoices": "Invoice",
  settlements: "Settlement",
  cod: "Remittance",
};

export type Crumb = { href: string; label: string };

export function breadcrumbs(pathname: string): Crumb[] {
  const parts = pathname.split("/").filter(Boolean);
  const crumbs: Crumb[] = [];
  parts.forEach((part, i) => {
    const href = `/${parts.slice(0, i + 1).join("/")}`;
    const label = SEGMENT_LABELS[part] ?? DETAIL_LABELS[parts[i - 1] ?? ""] ?? "Details";
    crumbs.push({ href, label });
  });
  // Admin usage is "Usage", not the workspace's "Usage & cost".
  if (parts[0] === "admin" && parts[1] === "usage" && crumbs[1]) crumbs[1].label = "Usage";
  return crumbs;
}
