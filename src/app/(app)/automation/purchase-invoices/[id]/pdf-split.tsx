"use client";

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from "react";

// The review page's split between the supplier's PDF and the draft: drag the handle between them to
// widen either side (large screens only). The width is a share of the row, remembered in this browser;
// double-click the handle to go back to the default split.

const KEY = "sawwi.invoicePdfWidth";
const MIN = 0.2;
const MAX = 0.75;
const STEP = 0.02;

const clamp = (n: number) => Math.min(MAX, Math.max(MIN, n));

export function usePdfSplit() {
  const gridRef = useRef<HTMLDivElement>(null);
  // null = the default responsive split from the grid's classes.
  const [share, setShare] = useState<number | null>(null);
  const [resizing, setResizing] = useState(false);

  useEffect(() => {
    try {
      const saved = Number(window.localStorage.getItem(KEY));
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once after mount; the server has no localStorage
      if (saved >= MIN && saved <= MAX) setShare(saved);
    } catch {}
  }, []);

  const save = (next: number | null) => {
    setShare(next);
    try {
      if (next === null) window.localStorage.removeItem(KEY);
      else window.localStorage.setItem(KEY, String(next));
    } catch {}
  };

  const gridStyle: CSSProperties | undefined = share === null ? undefined : ({ "--pdf-share": `${(share * 100).toFixed(1)}%` } as CSSProperties);
  const gridColumns =
    share === null ? "lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]" : "lg:grid-cols-[minmax(0,var(--pdf-share))_minmax(0,1fr)]";

  return { gridRef, gridStyle, gridColumns, share, resizing, setResizing, save };
}

export function PdfResizeHandle(props: {
  gridRef: RefObject<HTMLDivElement | null>;
  share: number | null;
  setResizing: (on: boolean) => void;
  save: (share: number | null) => void;
}) {
  const dragging = useRef(false);

  // The PDF's current share of the row, measured when there's no saved one yet.
  const current = () => {
    if (props.share !== null) return props.share;
    const grid = props.gridRef.current;
    const pdf = grid?.firstElementChild as HTMLElement | null;
    return grid && pdf ? clamp(pdf.getBoundingClientRect().width / grid.getBoundingClientRect().width) : 0.4;
  };
  const fromPointer = (clientX: number) => {
    const rect = props.gridRef.current?.getBoundingClientRect();
    return rect ? clamp((clientX - rect.left) / rect.width) : current();
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragging.current = true;
    props.setResizing(true);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragging.current) props.save(fromPointer(e.clientX));
  };
  const end = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    dragging.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    props.setResizing(false);
  };
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const s = current();
    const next = e.key === "ArrowLeft" ? s - STEP : e.key === "ArrowRight" ? s + STEP : e.key === "Home" ? MIN : e.key === "End" ? MAX : undefined;
    if (next === undefined) return;
    e.preventDefault();
    props.save(clamp(next));
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the invoice PDF"
      aria-valuemin={MIN * 100}
      aria-valuemax={MAX * 100}
      aria-valuenow={props.share === null ? undefined : Math.round(props.share * 100)}
      tabIndex={0}
      title="Drag to resize. Double-click to reset."
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => props.save(null)}
      onKeyDown={onKeyDown}
      // Sits in the middle of the 1.5rem gap to the right of the PDF.
      className="group absolute inset-y-0 -right-[1.125rem] z-10 hidden w-3 cursor-col-resize touch-none focus-visible:outline-none lg:block"
    >
      <span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-border transition-colors group-hover:bg-foreground/30 group-focus-visible:bg-foreground/50 group-active:bg-foreground/50" />
    </div>
  );
}
