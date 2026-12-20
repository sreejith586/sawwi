"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// Underlined page tabs that are links (Settings, Admin console), shared so every tab strip looks
// and behaves the same (D-122). Scrolls sideways on phones instead of wrapping.

export type LinkTab = { href: string; label: string };

export function LinkTabs({ tabs, label, static: isStatic = false }: { tabs: readonly LinkTab[]; label: string; static?: boolean }) {
  return isStatic ? <TabStrip tabs={tabs} label={label} active={null} /> : <ActiveTabStrip tabs={tabs} label={label} />;
}

function ActiveTabStrip({ tabs, label }: { tabs: readonly LinkTab[]; label: string }) {
  return <TabStrip tabs={tabs} label={label} active={usePathname()} />;
}

export function TabStrip({ tabs, label, active }: { tabs: readonly LinkTab[]; label: string; active: string | null }) {
  return (
    <nav aria-label={label} className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
      <div className="flex min-w-max gap-1 border-b border-border">
        {tabs.map((t) => {
          const on = active === t.href;
          return (
            <Link
              key={t.href}
              href={t.href}
              // On phones the strip scrolls: bring the current tab into view.
              ref={on ? (el) => el?.scrollIntoView({ block: "nearest", inline: "center" }) : undefined}
              aria-current={on ? "page" : undefined}
              className={`relative -mb-px rounded-t-md px-3 pt-1 pb-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 ${
                on ? "font-medium text-foreground after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-brand" : "text-muted hover:text-foreground"
              }`}
            >
              {t.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
