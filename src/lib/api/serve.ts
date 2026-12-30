import { getOrgByKey } from "@/lib/saas/store";
import { apiBlock } from "./access";
import { AREAS, ERRORS, RATE_LIMIT, resourceAt, RESOURCES, type ErrorCode } from "./catalog";
import { countCall } from "./keys";
import { BadRequest, readListQuery } from "./query";
import { readList, readOne } from "./read";

// Answers GET /api/v1/<path> (D-131). Answers hold a company's records: nothing on the way may keep a copy.
const HEADERS = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" };
type Extra = Record<string, string>;

const json = (body: unknown, headers: Extra = {}, status = 200) => Response.json(body, { status, headers: { ...HEADERS, ...headers } });
export const problem = (code: ErrorCode, message: string, headers: Extra = {}) =>
  json({ error: { code, message } }, code === "invalid_key" ? { "www-authenticate": "Bearer", ...headers } : headers, ERRORS[code].status);

const WHERE = "Settings, Developers";
const BROKEN = "Something went wrong on our side. Try again in a minute";

export async function serveApi(request: Request, path: string[]): Promise<Response> {
  const secret = /^Bearer\s+(\S{1,200})$/i.exec((request.headers.get("authorization") ?? "").trim())?.[1];
  if (!secret) return problem("invalid_key", "Send your API key in the Authorization header: Bearer sawwi_...");
  let headers: Extra = {};
  try {
    const use = await countCall(secret);
    if (!use) return problem("invalid_key", "This API key doesn't exist or was deleted");
    headers = { "x-ratelimit-limit": String(RATE_LIMIT), "x-ratelimit-remaining": String(use.remaining), "x-ratelimit-reset": String(use.reset) };
    if (use.expired) return problem("invalid_key", `This API key has expired. Make a new one under ${WHERE}`, headers);
    if (use.limited) return problem("rate_limited", `Too many calls. Try again in ${use.reset} seconds`, { ...headers, "retry-after": String(use.reset) });
    const org = await getOrgByKey(use.orgKey);
    if (!org) return problem("invalid_key", "This API key doesn't exist or was deleted", headers);
    const block = await apiBlock(org);
    if (block === "suspended") return problem("forbidden", "This workspace is suspended", headers);
    if (block) return problem("plan_required", "The API is part of the Growth and Enterprise plans", headers);

    const params = new URL(request.url).searchParams;
    const [name, id, ...rest] = path;
    if (name === "me" && id === undefined) return json({ data: { workspace: { name: org.name }, key: { name: use.key.name, areas: use.key.areas, expires_at: use.key.expiresAt } } }, headers);
    const r = name === undefined ? undefined : resourceAt(name);
    if (!r || rest.length || (id !== undefined && !r.one)) return problem("not_found", `There is no such address. You can use: me, ${RESOURCES.map((x) => x.path).join(", ")}`, headers);
    if (!use.key.areas.includes(r.area)) return problem("forbidden", `This key can't read ${AREAS[r.area].label}. Make a key that can under ${WHERE}`, headers);
    if (id === undefined) return json(await readList(use.orgKey, r, readListQuery(r, params)), headers);
    if ([...params.keys()].length) throw new BadRequest("Filters only work on lists");
    const row = id.length <= 100 && !id.includes("\0") ? await readOne(use.orgKey, r, id) : undefined;
    return row ? json({ data: row }, headers) : problem("not_found", "There is no such record in your workspace", headers);
  } catch (e) {
    if (e instanceof BadRequest) return problem("bad_request", e.message, headers);
    console.error(`API: ${resourceAt(path[0] ?? "")?.path ?? "call"} failed:`, e instanceof Error ? e.message : e);
    return problem("server_error", BROKEN, headers);
  }
}
