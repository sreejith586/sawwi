import type { Metadata } from "next";
import { Suspense } from "react";
import { requireSuperadminPage } from "@/lib/saas/admin";
import { orgRows } from "@/lib/saas/admin-rows";
import { listOrgsForAdmin } from "@/lib/saas/store";
import { WorkspacesTable } from "./workspaces-table";
import { LoadingState } from "@/components/ui";

export const metadata: Metadata = { title: "Workspaces · Admin" };

async function Workspaces() {
  await requireSuperadminPage();
  return <WorkspacesTable rows={orgRows(await listOrgsForAdmin())} />;
}

export default function AdminWorkspacesPage() {
  return (
    <Suspense fallback={<LoadingState label="Loading workspaces…" />}>
      <Workspaces />
    </Suspense>
  );
}
