"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

// A searchable picker for an ERP item or G/L account on a purchase invoice line. A plain <select>
// per line rendered the whole item master on every line: thousands of options times every line
// froze the review page on a real Business Central. This renders nothing until the user types or
// opens it, and then only the best matches.

export type PickerOption = { value: string; code: string; name: string; group: string };

const MAX_SHOWN = 30;

/** Matches by code first (exact, then prefix), then any word of the name; every typed word must appear. */
export function searchOptions(options: PickerOption[], query: string, max = MAX_SHOWN): PickerOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return options.slice(0, max);
  const words = q.split(/\s+/);
  const scored: { o: PickerOption; score: number }[] = [];
  for (const o of options) {
    const code = o.code.toLowerCase();
    const hay = `${code} ${o.name.toLowerCase()}`;
    if (!words.every((w) => hay.includes(w))) continue;
    const score = code === q ? 0 : code.startsWith(q) ? 1 : hay.includes(q) ? 2 : 3;
    scored.push({ o, score });
  }
  scored.sort((a, b) => a.score - b.score || a.o.code.localeCompare(b.o.code));
  return scored.slice(0, max).map((s) => s.o);
}

export function MasterPicker(props: { label: string; value: string; options: PickerOption[]; onChange: (value: string) => void; className?: string; invalid?: boolean }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  // Fixed to the viewport, so the lines table's scroll box can't clip the list.
  const [box, setBox] = useState<{ top: number; left: number; width: number }>();
  useEffect(() => {
    if (!open) return;
    const place = () => {
      const r = input.current?.getBoundingClientRect();
      if (r) setBox({ top: r.bottom + 4, left: Math.max(8, Math.min(r.left, window.innerWidth - Math.max(r.width, 288) - 8)), width: Math.max(r.width, 288) });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open]);
  const current = useMemo(() => props.options.find((o) => o.value === props.value), [props.options, props.value]);
  const shown = useMemo(() => (open ? searchOptions(props.options, query) : []), [open, props.options, query]);
  const display = current ? `${current.code} · ${current.name}` : props.value ? props.value.split(":")[1] : "";

  const choose = (value: string) => {
    props.onChange(value);
    setOpen(false);
    setQuery("");
    input.current?.blur();
  };

  return (
    <div>
      <input
        ref={input}
        role="combobox"
        aria-label={props.label}
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && shown[active] ? `${id}-${active}` : undefined}
        className={`${props.className ?? ""} ${props.invalid ? "border-warn" : ""}`}
        placeholder={open ? "Type a code or name" : "— Pick —"}
        value={open ? query : display}
        title={display || undefined}
        onFocus={() => {
          setOpen(true);
          setActive(0);
        }}
        onBlur={() => {
          setOpen(false);
          setQuery("");
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, shown.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter" && open && shown[active]) {
            e.preventDefault();
            choose(shown[active].value);
          } else if (e.key === "Escape") {
            setOpen(false);
            setQuery("");
          }
        }}
      />
      {open && box && (
        <ul
          id={`${id}-list`}
          role="listbox"
          style={{ top: box.top, left: box.left, width: box.width }}
          className="fixed z-50 max-h-72 overflow-auto rounded-lg border border-border bg-surface py-1 text-sm shadow-lg"
        >
          {props.value && (
            // onMouseDown, not onClick: it fires before the input's blur closes the list.
            <li role="option" aria-selected={false} className="cursor-pointer px-3 py-1.5 text-muted hover:bg-surface-muted" onMouseDown={(e) => (e.preventDefault(), choose(""))}>
              Clear
            </li>
          )}
          {shown.map((o, i) => (
            <li
              key={o.value}
              id={`${id}-${i}`}
              role="option"
              aria-selected={o.value === props.value}
              className={`cursor-pointer px-3 py-1.5 ${i === active ? "bg-surface-muted" : ""}`}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => (e.preventDefault(), choose(o.value))}
            >
              <span className="font-medium">{o.code}</span> · {o.name} <span className="text-xs text-muted">{o.group}</span>
            </li>
          ))}
          {shown.length === 0 && <li className="px-3 py-1.5 text-muted">No match</li>}
          {shown.length === MAX_SHOWN && <li className="px-3 py-1.5 text-xs text-muted">Showing the first {MAX_SHOWN}; type more to narrow it down.</li>}
        </ul>
      )}
    </div>
  );
}
