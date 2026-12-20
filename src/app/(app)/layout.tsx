import { Suspense } from "react";
import { ChatPanel } from "@/components/shell/chat-panel";
import { ActiveNavItems, NavItems, Sidebar } from "@/components/shell/sidebar";
import { SettingsMenu, SettingsMenuSkeleton } from "@/components/shell/settings-menu";
import { PlanBanner } from "@/components/shell/plan-banner";
import { EnvironmentBadge, EnvironmentBanner } from "@/components/shell/environment-banner";
import { ThemeScope } from "@/components/shell/theme-scope";
import { TopBar } from "@/components/shell/top-bar";
import { labelOf, ROLES } from "@/lib/profile/options";
import { getCurrentSession } from "@/lib/saas/session";
import { inboxUnread } from "@/lib/inbox/inbox";

// Signed-in app: left sidebar, top bar and the right chat panel around every page except onboarding.

async function AccountMenu() {
  const session = await getCurrentSession();
  // src/proxy.ts sends signed-out visitors to /login, so this is only a fallback.
  if (!session) return null;
  const { user, org } = session;
  const initials = user.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  return (
    <SettingsMenu
      profile={{
        company: org.name,
        role: org.profile ? labelOf(ROLES, org.profile.role) : "",
        initials,
        userName: user.name,
        userEmail: user.email,
        isSuperadmin: session.isSuperadmin,
      }}
    />
  );
}

/** The nav, with the Inbox's unread count for the signed-in user's own mailbox (D-121). */
async function CountedNavItems() {
  const session = await getCurrentSession();
  const unread = session ? await inboxUnread(session.org.key, session.user.id) : 0;
  return <ActiveNavItems counts={{ "/inbox": unread }} />;
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    // Everything signed in is client data: Clarity masks all of it, not only inputs (D-97).
    <div className="flex min-h-dvh" data-clarity-mask="True">
      {/* First, so the user's theme is set before the sidebar paints. */}
      <ThemeScope />
      <Sidebar
        nav={
          <Suspense fallback={<NavItems />}>
            <CountedNavItems />
          </Suspense>
        }
        footer={
          <Suspense fallback={<SettingsMenuSkeleton />}>
            <AccountMenu />
          </Suspense>
        }
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          badge={
            <Suspense fallback={null}>
              <EnvironmentBadge />
            </Suspense>
          }
        />
        <Suspense fallback={null}>
          <EnvironmentBanner />
        </Suspense>
        <Suspense fallback={null}>
          <PlanBanner />
        </Suspense>
        {/* The full width of the screen: queues, reviews and reports use it (D-95). Prose keeps its own reading width. */}
        <main className="w-full min-w-0 flex-1 px-4 pt-6 pb-16 sm:px-6 sm:pt-8 lg:px-10">{children}</main>
      </div>
      <ChatPanel />
    </div>
  );
}
