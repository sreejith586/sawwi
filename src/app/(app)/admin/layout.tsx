import { Suspense } from "react";
import { LoadingState, PageHeader, Tag } from "@/components/ui";
import { requireSuperadminPage } from "@/lib/saas/admin";
import { AdminTabs } from "./admin-tabs";

// The whole console, heading included, renders only for superadmins; everyone else gets a 404.
async function AdminShell({ children }: { children: React.ReactNode }) {
  await requireSuperadminPage();
  return (
    <div>
      <PageHeader title="Admin console" badge={<Tag>Superadmin</Tag>}>
        <div className="mt-6">
          <Suspense fallback={<AdminTabs static />}>
            <AdminTabs />
          </Suspense>
        </div>
      </PageHeader>
      <div>{children}</div>
    </div>
  );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<LoadingState />}>
      <AdminShell>{children}</AdminShell>
    </Suspense>
  );
}
