"use client";

import { useSyncExternalStore } from "react";
import { localTime, utcTime, type TimeStyle } from "@/lib/time";

// A date or time in the viewer's time zone without a hydration mismatch (D-107): the server and the
// hydrating render show UTC, then the browser re-renders in local time.

const noop = () => () => {};

export function LocalTime({ iso, style = "datetime" }: { iso: string; style?: TimeStyle }) {
  const hydrated = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  return (
    <time dateTime={iso} title={utcTime(iso, style)}>
      {hydrated ? localTime(iso, style) : utcTime(iso, style)}
    </time>
  );
}
