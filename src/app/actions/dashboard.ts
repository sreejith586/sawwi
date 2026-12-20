"use server";

import { refresh } from "next/cache";
import { seedDemoActivity } from "@/lib/dashboard/demo-activity";
import { isDemoOrg } from "@/lib/demo/demo";
import { getCurrentSession } from "@/lib/saas/session";

/** Demo only (D-125): fills the demo store with 90 days of sample activity for the Dashboard and Reports. */
export async function loadDemoActivity() {
  const session = await getCurrentSession();
  if (!session || !isDemoOrg(session.org.key)) throw new Error("Sample activity is only for the demo workspace.");
  await seedDemoActivity(session.org.key);
  refresh();
}
