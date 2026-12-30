import { Suspense } from "react";
import { PageHeader } from "@/components/ui";
import { SettingsTabs } from "./settings-tabs";

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Settings" description="Your workspace, team, plan, connections, email and API keys.">
        <div className="mt-6">
          <Suspense fallback={<SettingsTabs static />}>
            <SettingsTabs />
          </Suspense>
        </div>
      </PageHeader>
      <div>{children}</div>
    </div>
  );
}
