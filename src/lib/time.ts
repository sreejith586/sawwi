// Dates and times shown to people (D-107). The server renders in UTC and the browser in the
// viewer's time zone, so a time formatted with the defaults differs between the two and React's
// hydration fails (error #418), which can leave a page stuck on its loading fallback. The server,
// and the browser's first render, use `utcTime`; <LocalTime> switches to `localTime` after hydration.

export type TimeStyle = "datetime" | "date";

const OPTIONS: Record<TimeStyle, Intl.DateTimeFormatOptions> = {
  datetime: { dateStyle: "medium", timeStyle: "short" },
  date: { dateStyle: "medium" },
};

const parse = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? undefined : d;
};

/** The same text on every server and browser: en-US, in UTC, marked as such. */
export function utcTime(iso: string, style: TimeStyle = "datetime"): string {
  const d = parse(iso);
  if (!d) return iso;
  const text = d.toLocaleString("en-US", { ...OPTIONS[style], timeZone: "UTC" });
  return style === "date" ? text : `${text} UTC`;
}

/** In the viewer's time zone (en-US wording, like the rest of the app). Browser only. */
export function localTime(iso: string, style: TimeStyle = "datetime", timeZone?: string): string {
  const d = parse(iso);
  if (!d) return iso;
  return d.toLocaleString("en-US", { ...OPTIONS[style], ...(timeZone ? { timeZone } : {}) });
}
