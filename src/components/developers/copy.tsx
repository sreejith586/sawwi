"use client";

import { useState } from "react";

export function CopyButton({ text, className = "" }: { text: string; className?: string }) {
  const [done, setDone] = useState<"yes" | "no" | null>(null);
  return (
    <button
      type="button"
      className={`rounded-md px-2.5 py-1.5 text-xs font-medium text-muted transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 ${className}`}
      onClick={async () => {
        setDone(await navigator.clipboard.writeText(text).then(() => "yes" as const, () => "no" as const));
        setTimeout(() => setDone(null), 2500);
      }}
    >
      <span aria-live="polite">{done === "yes" ? "Copied" : done === "no" ? "Select and copy it" : "Copy"}</span>
    </button>
  );
}
