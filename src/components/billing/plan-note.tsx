import { LimitText } from "@/components/billing/limit-text";
import type { Org } from "@/lib/saas/store";
import { orgEntitlement } from "@/lib/saas/session";

/** Says up front that the plan has no new settlements, COD remittances or supplier orders (D-132). */
export async function AutomationPlanNote({ org }: { org: Org }) {
  const e = await orgEntitlement(org, "automation");
  if (e.ok || e.reason !== "automation_limit") return null;
  return (
    <p role="note" className="mb-4 rounded-xl border border-warn/20 bg-warn-soft px-4 py-3 text-sm text-warn">
      <LimitText text={e.message} />
    </p>
  );
}
