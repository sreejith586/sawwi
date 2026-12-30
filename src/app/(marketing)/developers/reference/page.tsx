import type { ReactNode } from "react";
import { C, Code, DocsPage, Part, Table } from "@/components/developers/docs";
import { AREAS, exampleOf, ME_EXAMPLE, PAGE_DEFAULT, PAGE_MAX, RESOURCES, type Field } from "@/lib/api/catalog";
import { pageMetadata } from "@/lib/seo/metadata";
import { appUrl } from "@/lib/site";

const PAGE = { title: "API reference", description: "Every address, filter and field of the Sawwi API: reconciliations, exceptions, purchase invoices, settlements, COD remittances and supplier orders.", path: "/developers/reference" };
export const metadata = pageMetadata(PAGE);

const TYPE: Record<Field["type"], string> = { id: "id", string: "text", date: "day", datetime: "time", number: "number", integer: "whole number", "integer[]": "list of whole numbers", object: "object", array: "list" };
const values = (v?: readonly string[]) =>
  v && (
    <span className="mt-1 block">
      One of{" "}
      {v.map((x, i) => (
        <span key={x}>
          {i > 0 && ", "}
          <C>{x}</C>
        </span>
      ))}
    </span>
  );

/** Fields inside an object or a list are shown under it, with their full name: supplier.name, lines[].quantity. */
const rows = (fields: Field[], under = ""): ReactNode[][] =>
  fields.flatMap((x) => [
    [<C key="n">{under + x.name}</C>, `${TYPE[x.type]}${x.nullable ? ", or null" : ""}`, <span key="a">{x.about}{values(x.values)}</span>],
    ...(x.fields ? rows(x.fields, `${under}${x.name}${x.type === "array" ? "[]" : ""}.`) : []),
  ]);

export default function ReferencePage() {
  return (
    <DocsPage {...PAGE} contents={[{ href: "#me", label: "Your key" }, ...RESOURCES.map((r) => ({ href: `#${r.path}`, label: r.title }))]} intro="Every address of the Sawwi API, with its filters and fields. A list and a single record give the same fields.">
      <Part id="me" title="Your key">
        <p>The workspace the key belongs to and what it can read. Use it to check that a key works.</p>
        <p>
          <C>GET /api/v1/me</C>
        </p>
        <Code title="Answer" text={JSON.stringify(ME_EXAMPLE, null, 2)} />
      </Part>
      {RESOURCES.map((r) => (
        <Part key={r.path} id={r.path} title={r.title}>
          <p>{r.about}</p>
          {r.notes?.map((t) => <p key={t}>{t}</p>)}
          <p>
            <C>GET /api/v1/{r.path}</C>
            {r.one && (
              <>
                <br />
                <C>GET /api/v1/{r.path}/{"{id}"}</C>
              </>
            )}
          </p>
          <p className="text-sm">The key needs access to {AREAS[r.area].label}.</p>
          <h3 className="pt-2 font-semibold text-foreground">Filters for the list</h3>
          <Table
            label={`Filters for ${r.title}`}
            head={["Filter", "Type", "What it does"]}
            rows={[
              ...r.filters.map((p) => [<C key="n">{p.name}</C>, `${TYPE[p.type]}${p.required ? ", required" : ""}`, <span key="a">{p.about}{values(p.values)}</span>]),
              [<C key="n">limit</C>, "whole number", `Records per page, 1 to ${PAGE_MAX}. ${PAGE_DEFAULT} if you leave it out.`],
              [<C key="n">cursor</C>, "text", <span key="a"><C>next_cursor</C> from the page before</span>],
            ]}
          />
          <h3 className="pt-2 font-semibold text-foreground">Fields</h3>
          <Table label={`Fields of ${r.title}`} head={["Field", "Type", "What it is"]} rows={rows(r.fields)} />
          <Code title={`GET ${appUrl()}/api/v1/${r.path}?${r.filters.some((p) => p.required) ? "reconciliation_id=...&" : ""}limit=1`} text={JSON.stringify({ data: [exampleOf(r.fields)], next_cursor: null }, null, 2)} />
        </Part>
      ))}
    </DocsPage>
  );
}
