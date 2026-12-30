"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { searchHelp, type HelpEntry } from "@/lib/help/search";

let entries: Promise<HelpEntry[]> | null = null;
const load = () =>
  (entries ??= fetch("/help/search.json")
    .then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.json() as Promise<HelpEntry[]>;
    })
    .catch((e) => {
      entries = null;
      throw e;
    }));

/** Finds words in every article. The texts load when someone clicks in the box. */
export function HelpSearch({ large }: { large?: boolean }) {
  const id = useId();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const [data, setData] = useState<HelpEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const ready = () => {
    setFailed(false);
    load().then(setData, () => setFailed(true));
  };
  const typed = q.trim().length > 1;
  const hits = data && typed ? searchHelp(data, q) : [];
  const show = open && typed;
  const go = (href: string) => {
    setOpen(false);
    setQ("");
    input.current?.blur();
    router.push(href);
  };

  return (
    <div
      className="relative"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <input
        ref={input}
        type="search"
        role="combobox"
        aria-label="Search help"
        aria-expanded={show}
        aria-controls={id}
        aria-autocomplete="list"
        aria-activedescendant={show && hits[at] ? `${id}-${at}` : undefined}
        placeholder={large ? "What do you want to do?" : "Search help"}
        autoComplete="off"
        value={q}
        onFocus={() => {
          setOpen(true);
          if (!data) ready();
        }}
        onChange={(e) => {
          setQ(e.target.value);
          setAt(0);
          setOpen(true);
          if (failed) ready();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setAt((i) => Math.min(i + 1, Math.max(hits.length - 1, 0)));
          }
          if (e.key === "ArrowUp") {
            e.preventDefault();
            setAt((i) => Math.max(i - 1, 0));
          }
          if (e.key === "Enter" && hits[at]) {
            e.preventDefault();
            go(hits[at].href);
          }
        }}
        className={`w-full rounded-lg border border-border bg-surface outline-none transition-colors placeholder:text-muted focus:border-foreground/40 ${large ? "h-12 px-4 text-base shadow-sm" : "h-10 px-3 text-sm"}`}
      />
      {show && (
        <div className={`absolute left-0 z-20 mt-2 max-h-96 w-full overflow-y-auto rounded-xl border border-border bg-surface p-1.5 shadow-lg ${large ? "" : "lg:w-96"}`}>
          <ul id={id} role="listbox" aria-label="Results">
            {hits.map((h, i) => (
              <li key={`${h.href}${h.heading}`} id={`${id}-${i}`} role="option" aria-selected={i === at}>
                <a
                  href={h.href}
                  tabIndex={-1}
                  onMouseEnter={() => setAt(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                    e.preventDefault();
                    go(h.href);
                  }}
                  className={`block rounded-lg px-3 py-2 ${i === at ? "bg-surface-muted" : ""}`}
                >
                  <span className="block text-sm font-medium">{h.heading ?? h.article}</span>
                  {h.heading && <span className="block text-xs text-brand">{h.article}</span>}
                  <span className="mt-0.5 block text-xs text-muted">{h.excerpt}</span>
                </a>
              </li>
            ))}
          </ul>
          <p role="status" className={hits.length ? "sr-only" : "px-3 py-3 text-sm text-muted"}>
            {hits.length ? `${hits.length} results` : failed ? "The search didn't load. Check your connection and try again." : data ? "Nothing found. Try another word, or fewer words." : "Searching…"}
          </p>
        </div>
      )}
    </div>
  );
}
