import { effectivePlan } from "@/lib/saas/plans";
import { getSettings, type Org } from "@/lib/saas/store";
import { API_PLANS } from "./catalog";

/** Why this workspace can't use the API, if anything. Like the plan limits (D-99), plans only count with the paywall on. */
export async function apiBlock(org: Org): Promise<"suspended" | "plan" | undefined> {
  if (org.status === "suspended") return "suspended";
  if (!(await getSettings()).paywallEnabled) return undefined;
  return API_PLANS.includes(effectivePlan(org).id) ? undefined : "plan";
}
