import { API_VERSION, AREAS, ERRORS, exampleOf, ME_EXAMPLE, PAGE_DEFAULT, PAGE_MAX, RATE_LIMIT, RESOURCES, type ErrorCode, type Field, type Filter, type Resource } from "./catalog";

// The OpenAPI 3.1 description of the API, for Postman, code generators and AI tools. Made from the catalog.

const TYPES = {
  id: { type: "string" },
  string: { type: "string" },
  date: { type: "string", format: "date" },
  datetime: { type: "string", format: "date-time" },
  number: { type: "number" },
  integer: { type: "integer" },
  "integer[]": { type: "array", items: { type: "integer" } },
} as const;

/** purchase-invoices → PurchaseInvoices */
const nameOf = (r: Resource) => r.path.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join("");
const lower = (t: string) => t.replace(/^[A-Z](?![A-Z])/, (c) => c.toLowerCase());

function schemaOf(x: Field): Record<string, unknown> {
  if (x.type === "array") return { type: "array", description: x.about, items: objectOf(x.fields!) };
  if (x.type === "object") return { ...objectOf(x.fields!), description: x.about, ...(x.nullable ? { type: ["object", "null"] } : {}) };
  const t = TYPES[x.type];
  return { ...t, description: x.about, ...(x.values ? { enum: x.nullable ? [...x.values, null] : x.values } : {}), ...(x.nullable ? { type: [t.type, "null"] } : {}) };
}
const objectOf = (fields: Field[]) => ({ type: "object", required: fields.map((x) => x.name), properties: Object.fromEntries(fields.map((x) => [x.name, schemaOf(x)])) });
const filterOf = (p: Filter) => ({
  name: p.name,
  in: "query",
  required: Boolean(p.required),
  description: p.about,
  // A day is fine where a time is asked for.
  schema: p.type === "datetime" ? { type: "string", examples: ["2027-01-31T08:00:00Z", "2027-01-31"] } : { ...TYPES[p.type], ...(p.values ? { enum: p.values } : {}) },
});
const failures = (codes: ErrorCode[]) => Object.fromEntries(codes.map((c) => [String(ERRORS[c].status), { $ref: `#/components/responses/${c}` }]));
const ALWAYS: ErrorCode[] = ["invalid_key", "plan_required", "forbidden", "rate_limited", "server_error"];
const answer = (description: string, schema: object, example: unknown) => ({ description, content: { "application/json": { schema, example } } });

export function openApi(origin: string) {
  const paths: Record<string, unknown> = {
    "/me": { get: { operationId: "getMe", tags: ["Your key"], summary: "Check a key", description: "The workspace, and what the key can read.", responses: { 200: answer("What the key can read", { type: "object" }, ME_EXAMPLE), ...failures(ALWAYS) } } },
  };
  for (const r of RESOURCES) {
    const ref = { $ref: `#/components/schemas/${nameOf(r)}` };
    const description = [r.about, ...(r.notes ?? []), `The key needs access to ${AREAS[r.area].label}.`].join(" ");
    paths[`/${r.path}`] = {
      get: {
        operationId: `list${nameOf(r)}`, tags: [r.title], summary: `List ${lower(r.title)}`, description,
        parameters: [...r.filters.map(filterOf), { $ref: "#/components/parameters/limit" }, { $ref: "#/components/parameters/cursor" }],
        responses: {
          200: answer("One page", { type: "object", required: ["data", "next_cursor"], properties: { data: { type: "array", items: ref }, next_cursor: { type: ["string", "null"], description: "Send it as cursor to get the next page. Null on the last page." } } }, { data: [exampleOf(r.fields)], next_cursor: null }),
          ...failures(["bad_request", ...ALWAYS]),
        },
      },
    };
    if (r.one)
      paths[`/${r.path}/{id}`] = {
        get: {
          operationId: `get${nameOf(r)}`, tags: [r.title], summary: `Get ${r.one}`, description,
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: { 200: answer("The record", { type: "object", required: ["data"], properties: { data: ref } }, { data: exampleOf(r.fields) }), ...failures(["bad_request", "not_found", ...ALWAYS]) },
        },
      };
  }
  return {
    openapi: "3.1.0",
    info: { title: "Sawwi API", version: API_VERSION, description: `Read-only access to your workspace's records in Sawwi. Up to ${RATE_LIMIT} calls a minute for each key. Documentation: ${origin}/developers` },
    servers: [{ url: `${origin}/api/v1` }],
    security: [{ apiKey: [] }],
    tags: [{ name: "Your key" }, ...RESOURCES.map((r) => ({ name: r.title, description: r.about }))],
    paths,
    components: {
      securitySchemes: { apiKey: { type: "http", scheme: "bearer", description: "A key from Settings, Developers in Sawwi" } },
      parameters: {
        limit: { name: "limit", in: "query", description: "Records per page", schema: { type: "integer", minimum: 1, maximum: PAGE_MAX, default: PAGE_DEFAULT } },
        cursor: { name: "cursor", in: "query", description: "next_cursor from the page before", schema: { type: "string" } },
      },
      schemas: {
        Error: { type: "object", required: ["error"], properties: { error: { type: "object", required: ["code", "message"], properties: { code: { type: "string", enum: Object.keys(ERRORS) }, message: { type: "string" } } } } },
        ...Object.fromEntries(RESOURCES.map((r) => [nameOf(r), objectOf(r.fields)])),
      },
      responses: Object.fromEntries((Object.keys(ERRORS) as ErrorCode[]).map((c) => [c, { description: ERRORS[c].about, content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } }])),
    },
  };
}
