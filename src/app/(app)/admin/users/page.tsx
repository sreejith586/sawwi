import type { Metadata } from "next";
import { Suspense } from "react";
import { requireSuperadminPage } from "@/lib/saas/admin";
import { userRows } from "@/lib/saas/admin-rows";
import { listUsersForAdmin } from "@/lib/saas/store";
import { UsersTable } from "./users-table";
import { LoadingState } from "@/components/ui";

export const metadata: Metadata = { title: "Users · Admin" };

async function Users() {
  await requireSuperadminPage();
  return <UsersTable rows={userRows(await listUsersForAdmin())} />;
}

export default function AdminUsersPage() {
  return (
    <Suspense fallback={<LoadingState label="Loading users…" />}>
      <Users />
    </Suspense>
  );
}
