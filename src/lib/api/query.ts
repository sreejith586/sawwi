import { PAGE_DEFAULT, PAGE_MAX, type Filter, type Resource } from "./catalog";

// Reads an API call's filters. Unknown ones are refused: a typo would otherwise quietly return everything. Pure.

/** Something the caller can put right. */
export class BadRequest extends Error {}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;
/** A day that exists: not 2027-02-30. */
const realDay = (s: string) => {
  const d = new Date(`${s.slice(0, 10)}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s.slice(0, 10));
};
const isDate = (s: string) => DATE.test(s) && realDay(s);

function valueOf(p: Filter, v: string): string {
  if (p.values && !p.values.includes(v)) throw new BadRequest(`${p.name} must be one of: ${p.values.join(", ")}`);
  if (p.type === "date" && !isDate(v)) throw new BadRequest(`${p.name} must be a day, such as 2027-01-31`);
  if (p.type !== "datetime") return v;
  // Stored times are UTC text with milliseconds, so the same form compares correctly. The whole last day counts.
  if (isDate(v)) return p.op === "lte" ? `${v}T23:59:59.999Z` : `${v}T00:00:00.000Z`;
  // A "+" that wasn't encoded arrives as a space.
  const t = v.replace(/ (\d{2}:\d{2})$/, "+$1");
  if (!TIME.test(t) || !realDay(t) || Number.isNaN(Date.parse(t))) throw new BadRequest(`${p.name} must be a time with its time zone, such as 2027-01-31T08:00:00Z, or a day`);
  return new Date(t).toISOString();
}

/** Where the next page starts: two texts, whose meaning belongs to the list that made them. */
export type Cursor = [string, string];
export const encodeCursor = (c: Cursor) => Buffer.from(JSON.stringify(c)).toString("base64url");
export const WRONG_CURSOR = "cursor is wrong. Use next_cursor from the page before, unchanged, with the same filters";
function decodeCursor(s: string): Cursor {
  try {
    const c: unknown = JSON.parse(Buffer.from(s, "base64url").toString("utf8"));
    if (Array.isArray(c) && c.length === 2 && c.every((x) => typeof x === "string" && x.length <= 100 && !x.includes("\0")) && !Number.isNaN(Date.parse(c[0] as string))) return c as Cursor;
  } catch {
    // The same answer as any other wrong cursor.
  }
  throw new BadRequest(WRONG_CURSOR);
}

export type ListQuery = { limit: number; after: Cursor | null; where: { column: string; op: Filter["op"]; value: string }[] };

export function readListQuery(r: Resource, params: URLSearchParams): ListQuery {
  const q: ListQuery = { limit: PAGE_DEFAULT, after: null, where: [] };
  for (const name of new Set(params.keys())) {
    const all = params.getAll(name);
    if (all.length > 1) throw new BadRequest(`${name} can be used once`);
    const v = all[0].trim();
    if (name === "limit") {
      if (!/^\d{1,4}$/.test(v) || +v < 1 || +v > PAGE_MAX) throw new BadRequest(`limit must be a number from 1 to ${PAGE_MAX}`);
      q.limit = +v;
    } else if (name === "cursor") {
      q.after = decodeCursor(v);
    } else {
      const p = r.filters.find((x) => x.name === name);
      if (!p) throw new BadRequest(`Unknown filter: ${name.slice(0, 60)}. You can use: ${[...r.filters.map((x) => x.name), "limit", "cursor"].join(", ")}`);
      if (!v || v.length > 200 || v.includes("\0")) throw new BadRequest(`${name} is ${v ? "not a value we can use" : "empty"}`);
      q.where.push({ column: p.column, op: p.op, value: valueOf(p, v) });
    }
  }
  for (const p of r.filters) if (p.required && !params.has(p.name)) throw new BadRequest(`Send ${p.name}`);
  return q;
}
