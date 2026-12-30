import Link from "next/link";
import { C, Code, docLink, DocsPage, Part, Table } from "@/components/developers/docs";
import { API_VERSION, AREA_KEYS, AREAS, ERRORS, ME_EXAMPLE, PAGE_DEFAULT, PAGE_MAX, RATE_LIMIT, RESOURCES } from "@/lib/api/catalog";
import { pageMetadata } from "@/lib/seo/metadata";
import { appUrl } from "@/lib/site";

const PAGE = { title: "Sawwi API for developers", description: "Read your reconciliation results, exceptions, invoices, settlements, remittances and supplier orders from your own systems with Sawwi's REST API.", path: "/developers" };
export const metadata = pageMetadata(PAGE);

const BASE = `${appUrl()}/api/v1`;
const js = `// Node 18 or newer. Reads every invoice that changed since a time.
const base = "${BASE}";
const headers = { Authorization: \`Bearer \${process.env.SAWWI_API_KEY}\` };

async function changedInvoices(since) {
  const invoices = [];
  let cursor = null;
  do {
    const query = new URLSearchParams({ updated_since: since, limit: "${PAGE_MAX}" });
    if (cursor) query.set("cursor", cursor);
    const res = await fetch(\`\${base}/purchase-invoices?\${query}\`, { headers });
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, Number(res.headers.get("Retry-After")) * 1000));
      continue;
    }
    const body = await res.json();
    if (!res.ok) throw new Error(\`\${body.error.code}: \${body.error.message}\`);
    invoices.push(...body.data);
    cursor = body.next_cursor;
  } while (cursor);
  return invoices;
}

console.log(await changedInvoices("2027-01-01T00:00:00Z"));`;
const python = `# pip install requests. Prints the exceptions of your latest finished reconciliation.
import os, time, requests

BASE = "${BASE}"
HEADERS = {"Authorization": f"Bearer {os.environ['SAWWI_API_KEY']}"}

def read(path, **params):
    while True:
        res = requests.get(f"{BASE}/{path}", headers=HEADERS, params=params, timeout=30)
        if res.status_code == 429:
            time.sleep(int(res.headers["Retry-After"]))
            continue
        res.raise_for_status()
        page = res.json()
        yield from page["data"]
        if not page["next_cursor"]:
            return
        params["cursor"] = page["next_cursor"]

latest = next(read("reconciliations", status="done", limit=1))
for x in read("exceptions", reconciliation_id=latest["id"], limit=${PAGE_MAX}):
    print(x["check"]["label"], x["key"], x["value"])`;
const excel = `let
  Key = "paste your key here",
  Page = (cursor) => Json.Document(Web.Contents("${appUrl()}", [
    RelativePath = "api/v1/purchase-invoices",
    Query = if cursor = null then [limit = "${PAGE_MAX}"] else [limit = "${PAGE_MAX}", cursor = cursor],
    Headers = [Authorization = "Bearer " & Key]
  ])),
  Pages = List.Generate(
    () => Page(null),
    each _ <> null,
    each if [next_cursor] = null then null else Page([next_cursor]),
    each [data]
  ),
  Invoices = Table.FromRecords(List.Combine(Pages))
in
  Invoices`;
const contents = [["key", "Get a key"], ["first-call", "Make your first call"], ["what", "What you can read"], ["pages", "Pages"], ["sync", "Keep a copy up to date"], ["examples", "Code examples"], ["formats", "Dates, money and ids"], ["limits", "Call limit"], ["errors", "Errors"], ["safety", "Keep the key safe"], ["changes", "Changes to the API"]];
const ol = "list-decimal space-y-2 pl-5";
const ul = "list-disc space-y-2 pl-5";

export default function DevelopersPage() {
  return (
    <DocsPage
      {...PAGE}
      contents={contents.map(([id, label]) => ({ href: `#${id}`, label }))}
      intro="Read your results and finance records from your own systems: an ERP, a dashboard, Excel or a script. It is a REST API that answers in JSON."
    >
      <Part id="key" title="Get a key">
        <p>
          The API is part of the Growth and Enterprise <Link href="/pricing" className={docLink}>plans</Link>, and of the free trial. A workspace owner or admin makes the key:
        </p>
        <ol className={ol}>
          <li>
            Open <Link href="/settings/developers" prefetch={false} className={docLink}>Settings, Developers</Link> in Sawwi.
          </li>
          <li>Name the key, and choose what it can read and when it stops working.</li>
          <li>Choose “Create key” and copy it. We show it only once.</li>
        </ol>
        <p>A key can only read, and only your own workspace. It can&apos;t add, change, approve or delete anything in Sawwi.</p>
      </Part>

      <Part id="first-call" title="Make your first call">
        <p>
          Every address starts with <C>{BASE}</C>. Send the key in the <C>Authorization</C> header of every call. Start with <C>/me</C>, which shows what your key can read:
        </p>
        <Code title="Terminal" text={`curl ${BASE}/me \\\n  -H "Authorization: Bearer $SAWWI_API_KEY"`} />
        <Code title="Answer" text={JSON.stringify(ME_EXAMPLE, null, 2)} />
        <p>Then read some invoices:</p>
        <Code title="Terminal" text={`curl "${BASE}/purchase-invoices?status=ready&limit=10" \\\n  -H "Authorization: Bearer $SAWWI_API_KEY"`} />
      </Part>

      <Part id="what" title="What you can read">
        <p>
          Each kind of record has a list, such as <C>/settlements</C>, and an address for one record, such as <C>/settlements/{"{id}"}</C>. Both give the same fields. Exceptions only have a list. The{" "}
          <Link href="/developers/reference" className={docLink}>reference</Link> has every filter and field.
        </p>
        <Table
          label="Kinds of records"
          head={["Address", "What it gives", "The key needs"]}
          rows={RESOURCES.map((r) => [<Link key="a" href={`/developers/reference#${r.path}`} className={`whitespace-nowrap ${docLink}`}>/{r.path}</Link>, r.about, AREAS[r.area].label])}
        />
        <p>When you make a key you choose from these areas:</p>
        <Table label="Areas" head={["Area", "In /me", "What is in it"]} rows={AREA_KEYS.map((a) => [AREAS[a].label, <C key="c">{a}</C>, AREAS[a].about])} />
        <p>The API doesn&apos;t give out uploaded files, emails, teammates, or the sign-in details of your connections.</p>
      </Part>

      <Part id="pages" title="Pages">
        <p>
          A list comes in pages, newest first. A page has {PAGE_DEFAULT} records unless you ask for another number with <C>limit</C>, up to {PAGE_MAX}.
        </p>
        <Code title="Answer" text={`{\n  "data": [ ... ],\n  "next_cursor": "WyIyMDI2LTEyLTE4VDA3..."\n}`} />
        <p>
          To get the next page, repeat the call with the same filters and add <C>cursor</C> with the value of <C>next_cursor</C>. On the last page <C>next_cursor</C> is <C>null</C>.
        </p>
      </Part>

      <Part id="sync" title="Keep a copy up to date">
        <p>
          Reconciliations, invoices, settlements and remittances have <C>updated_since</C>, so you don&apos;t need to read everything each time:
        </p>
        <ol className={ol}>
          <li>Note the time, then read everything once.</li>
          <li>
            Next time, note the time again and send the time you noted before as <C>updated_since</C>. Take off a minute to be safe.
          </li>
          <li>
            Match records by <C>id</C>: replace the ones you have, add the ones you don&apos;t.
          </li>
        </ol>
        <p>
          For supplier orders, use <C>from</C> and <C>to</C>. Invoices can be deleted and orders withdrawn, so read those in full now and then.
        </p>
      </Part>

      <Part id="examples" title="Code examples">
        <Code title="JavaScript" text={js} />
        <Code title="Python" text={python} />
        <p>In Excel or Power BI, choose Get data, Blank query, Advanced editor, and paste this. If it asks how to sign in, choose Anonymous: the key is already in the query. Anyone you send the file to can read the key.</p>
        <Code title="Excel and Power BI (Power Query)" text={excel} />
        <p>
          For Postman, code generators and AI tools, use the <a href="/api/v1/openapi.json" className={docLink}>OpenAPI file</a>.
        </p>
      </Part>

      <Part id="formats" title="Dates, money and ids">
        <ul className={ul}>
          <li>
            Times are in UTC, such as <C>2027-01-31T08:00:00.000Z</C>. Days are <C>2027-01-31</C>. The UAE is four hours ahead of UTC.
          </li>
          <li>
            In a filter you can send a time with its time zone, or only a day, which is read as a UTC day. Write a <C>+</C> in an address as <C>%2B</C>.
          </li>
          <li>Amounts are numbers in the record&apos;s own currency. Sawwi doesn&apos;t convert them.</li>
          <li>
            An <C>id</C> is text and never changes.
          </li>
          <li>
            A field without a value is <C>null</C>. It is never left out.
          </li>
        </ul>
      </Part>

      <Part id="limits" title="Call limit">
        <p>Each key can make {RATE_LIMIT} calls a minute. Every answer to a valid key says where you are:</p>
        <Table
          label="Headers"
          head={["Header", "What it says"]}
          rows={[
            [<C key="a">X-RateLimit-Limit</C>, "Calls allowed in a minute"],
            [<C key="a">X-RateLimit-Remaining</C>, "Calls left in this minute"],
            [<C key="a">X-RateLimit-Reset</C>, "Seconds until the count starts again"],
          ]}
        />
        <p>
          After that you get the error <C>rate_limited</C> with the seconds to wait in <C>Retry-After</C>.
        </p>
      </Part>

      <Part id="errors" title="Errors">
        <p>An error has a code for your program and a message for you. The message can change, the code doesn&apos;t.</p>
        <Code title="Answer" text={JSON.stringify({ error: { code: "bad_request", message: "limit must be a number from 1 to 100" } }, null, 2)} />
        <Table label="Errors" head={["Status", "Code", "What it means"]} rows={Object.entries(ERRORS).map(([code, e]) => [e.status, <C key="c">{code}</C>, e.about])} />
      </Part>

      <Part id="safety" title="Keep the key safe">
        <ul className={ul}>
          <li>Treat it like a password. Keep it in a secret store or an environment variable, not in your code or in an email.</li>
          <li>Call the API from a server. Web pages can&apos;t call it, because every visitor could then read the key.</li>
          <li>Make one key for each system, with only the areas it needs.</li>
          <li>A key belongs to the workspace. It keeps working when the person who made it leaves, so check the list when someone does.</li>
          <li>If a key leaks, delete it under Settings, Developers. It stops at once. That page also shows when each key was last used.</li>
        </ul>
      </Part>

      <Part id="changes" title="Changes to the API">
        <p>
          This is version {API_VERSION}. We may add addresses, filters, fields and status values to <C>/api/v1</C>, so let your program ignore what it doesn&apos;t know. A change that would break your program gets a new address, such as <C>/api/v2</C>.
        </p>
        <p>
          Something missing or unclear? <Link href="/contact" className={docLink}>Write to us</Link>.
        </p>
      </Part>
    </DocsPage>
  );
}
