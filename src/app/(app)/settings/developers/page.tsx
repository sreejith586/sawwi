import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import { apiBlock } from "@/lib/api/access";
import { listKeys } from "@/lib/api/keys";
import { isDemoOrg } from "@/lib/demo/demo";
import { canManageTeam, getCurrentSession } from "@/lib/saas/session";
import { ApiKeys } from "./api-keys";

export const metadata: Metadata = { title: "Developers" };

const notice = "rounded-xl border border-dashed border-border p-4 text-sm text-muted";
const link = "text-foreground underline underline-offset-4";

async function Developers() {
  const session = await getCurrentSession();
  if (!session) return null;
  const demo = isDemoOrg(session.org.key);
  const manages = canManageTeam(session.access);
  const block = await apiBlock(session.org);
  return (
    <div className="space-y-6">
      <p className="text-sm text-muted">
        Read your results and finance records from your own systems with an API key. A key can only read.{" "}
        <Link href="/developers" target="_blank" className={link}>
          Read the documentation
        </Link>
      </p>
      {demo ? (
        <p className={notice}>The demo store is shared, so it has no API keys. Create your own workspace to try the API.</p>
      ) : !manages ? (
        <p className={notice}>Only owners and admins can see and manage API keys.</p>
      ) : (
        <>
          {block === "suspended" && <p className={notice}>This workspace is suspended, so its keys don&apos;t work.</p>}
          {block === "plan" && (
            <p className={notice}>
              The API is part of the Growth and Enterprise plans. Keys you already have work again once you change your plan.{" "}
              <Link href="/settings/billing" className={link}>
                See the plans
              </Link>
            </p>
          )}
          <ApiKeys keys={await listKeys(session.org.key)} canCreate={!block} now={new Date().toISOString()} />
        </>
      )}
    </div>
  );
}

export default function DevelopersSettingsPage() {
  return (
    <Suspense fallback={<LoadingState label="Loading…" />}>
      <Developers />
    </Suspense>
  );
}
