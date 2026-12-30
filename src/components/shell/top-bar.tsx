"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { ChatIcon, HelpIcon, MenuIcon } from "@/components/icons";
import { helpFor } from "@/lib/help/app-links";
import { toggleChatPanel } from "@/lib/chat-panel";
import { useChatPanelOpen } from "./chat-panel";
import { setNavOpen } from "./sidebar";
import { LogoLockup, LogoMark } from "@/components/brand/logo";
import { Breadcrumbs } from "./breadcrumbs";

const iconButton =
  "grid size-9 place-items-center rounded-lg text-muted transition-colors hover:bg-surface-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40";

/** Opens the help article for this screen in a new tab, so nothing on the page is lost (D-130). */
function HelpLink() {
  return (
    <a href={helpFor(usePathname())} target="_blank" className={iconButton} aria-label="Help for this page (opens in a new tab)" title="Help">
      <HelpIcon />
    </a>
  );
}

// Content top bar: menu + logo on phones, breadcrumbs (D-122), and the button that opens the right
// chat panel (components/shell/chat-panel.tsx) everywhere.
export function TopBar({ badge }: { badge?: React.ReactNode }) {
  const chatOpen = useChatPanelOpen();

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-background/85 px-3 backdrop-blur-md sm:px-6">
      <button type="button" onClick={() => setNavOpen(true)} className={`${iconButton} md:hidden`} aria-label="Open menu">
        <MenuIcon />
      </button>
      <Link href="/home" className="flex shrink-0 items-center md:hidden" aria-label="Sawwi home">
        {/* Just the mark on small phones, so the page name beside it has room. */}
        <LogoMark className="size-7 sm:hidden" />
        <span className="hidden sm:flex">
          <LogoLockup />
        </span>
      </Link>
      <span aria-hidden className="mx-1 h-5 w-px bg-border md:hidden" />
      <Suspense fallback={null}>
        <Breadcrumbs />
      </Suspense>
      {/* Sandbox or Production (D-104), rendered on the server. */}
      <div className="ml-auto flex shrink-0 items-center">{badge}</div>
      <Suspense fallback={null}>
        <HelpLink />
      </Suspense>
      <button
        type="button"
        onClick={toggleChatPanel}
        aria-expanded={chatOpen}
        aria-controls="chat-panel"
        className={`${iconButton} relative ${chatOpen ? "bg-surface-muted text-foreground" : ""}`}
        aria-label={chatOpen ? "Close Ask Sawwi" : "Open Ask Sawwi"}
        title="Ask Sawwi"
      >
        <ChatIcon />
        {/* Shown by CSS while the run's chat is waiting for an answer and the panel is closed. */}
        <span aria-hidden className="app-chat-dot absolute right-1.5 top-1.5 size-2 rounded-full bg-danger ring-2 ring-background" />
      </button>
    </header>
  );
}
