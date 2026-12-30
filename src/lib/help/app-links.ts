/** The article for each screen of the app. The longest matching address wins; a test checks every page has one. */
export const APP_HELP: Record<string, string> = {
  "/home": "find-your-way-around",
  "/inbox": "inbox",
  "/dashboard": "dashboard",
  "/reports": "reports",
  "/runs": "run-a-reconciliation",
  "/runs/*": "read-a-report",
  "/templates": "choose-a-template",
  "/schedules": "schedules",
  "/automation": "automation-basics",
  "/automation/purchase-invoices": "purchase-invoices",
  "/automation/three-way-match": "three-way-match",
  "/automation/supplier-ordering": "supplier-ordering",
  "/automation/settlements": "marketplace-settlements",
  "/automation/cod": "cod-remittances",
  "/settings": "create-your-workspace",
  "/settings/accounts": "team-and-access",
  "/settings/billing": "plan-and-billing",
  "/settings/usage": "usage-and-cost",
  "/settings/connections": "connections",
  "/settings/email": "email-settings",
  "/settings/developers": "api-keys",
};

/** Where Help goes from a screen: its own article, or the start of the help centre. */
export function helpFor(pathname: string): string {
  const parts = pathname.split("/").filter(Boolean);
  for (let n = parts.length; n > 0; n--) {
    const slug = APP_HELP[`/${parts.slice(0, n).join("/")}`] ?? (n === 2 ? APP_HELP[`/${parts[0]}/*`] : undefined);
    if (slug) return `/help/${slug}`;
  }
  return "/help";
}
