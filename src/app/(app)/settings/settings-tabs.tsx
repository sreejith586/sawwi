"use client";

import { LinkTabs } from "@/components/link-tabs";

const TABS = [
  { href: "/settings", label: "General" },
  { href: "/settings/accounts", label: "Accounts" },
  { href: "/settings/billing", label: "Plan & billing" },
  { href: "/settings/usage", label: "Usage & cost" },
  { href: "/settings/connections", label: "Connections" },
  { href: "/settings/email", label: "Email" },
  { href: "/settings/developers", label: "Developers" },
] as const;

export function SettingsTabs({ static: isStatic = false }: { static?: boolean }) {
  return <LinkTabs tabs={TABS} label="Settings" static={isStatic} />;
}
