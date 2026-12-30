# Decisions

One entry per decision. Add new entries at the bottom; never rewrite an old one. When a decision changes, add a new entry and mark the old one **Superseded by D-n**.

---

### D-1: v1 scope is GCC e-commerce sellers and brands
- **Context:** Sawwi could serve many industries; trying all at once dilutes the templates.
- **Decision:** v1 covers e-commerce only, from the seller/brand perspective, in the GCC. It covers three channels: marketplaces (Amazon.ae/.sa, Noon, Namshi, Trendyol, any other), own webstores (Shopify, Magento 1 and 2 / Adobe Commerce, WooCommerce, Salla, Zid) and direct B2B sales. Other industries are deferred until these are done end to end.
- **Consequences:** templates, aliases, currencies (AED, SAR, …) and VAT rules are GCC-specific.

### D-2: The LLM never matches rows
- **Context:** most jobs are repeats with new files, and token cost has to stay low.
- **Decision:** matching and checks are deterministic code that runs declarative template specs. LLMs are used only for column mapping (Haiku) and, from Phase 4, for narrative and chat over aggregates. Raw rows are never sent.
- **Consequences:** results are reproducible and cheap, and templates must be expressive enough to declare their checks.

### D-3: Mapping runs cheapest first
- **Decision:** saved mapping by header-layout fingerprint, then known-header heuristics, then Haiku for the leftovers, then one-click chip questions. A repeat run with the same file layout asks nothing.

### D-4: Prompt caching by design
- **Decision:** system prompts and glossaries form a byte-stable prefix with `cache_control` (1h TTL). Usage (input, cache read, cache write, output) is logged per call in `llm_usage`.

### D-5: Matching engine in TypeScript, not DuckDB
- **Context:** the architecture first planned DuckDB.
- **Decision:** joins run in memory in TS. Uploads are capped at 25 MB (~200k rows), which runs in well under a second, and there's no native binary to deploy.
- **Consequences:** revisit if volumes grow.

### D-6: Local SQLite store for now
- **Decision:** `node:sqlite` in `.data/` (git-ignored, `SAWWI_DATA_DIR` overrides it). All SQL is kept in store modules so it can be ported to Postgres later.

### D-7: Uploads go through a route handler
- **Context:** Next.js server actions are capped at 1 MB.
- **Decision:** files are posted to `/api/runs/[id]/files`, and the upload cap is 25 MB.

### D-8: Honest check status
- **Decision:** a check with no automated rule shows "Not run" and is never silently passed. A check that needs an optional file that wasn't uploaded is "skipped". The `asOf` date is the latest date in the files, so results are reproducible.

### D-9: UI language
- **Decision:** neutral app chrome with semantic colours for values: high = danger red, medium = amber (#dc6803 in light mode), info = blue, success = green. Every table has sort and filter and downloads to Excel (built server-side with exceljs, using the same query as the screen).

### D-10: Profile lives on the workspace
- **Decision:** the business profile is stored on the workspace (`orgs.profile_json`), not in a cookie. Runs are filed under the workspace's fixed key. New profile fields are optional and default to "no", so existing workspaces keep working.

### D-11: Accounts and paywall
- **Decision:** email and password accounts with workspaces and roles (owner, admin, editor, viewer). A paywall is off by default and turned on by a superadmin. Stripe Checkout (embedded) handles card payments. See ARCHITECTURE §6a.

### D-12: Brand name stays Sawwi (for now)
- **Context:** a rename to "Sawwina" (e96ff7c) was made because a Saudi company trades as "Sawwi" (sawwi.ai).
- **Decision:** the rename was reverted (1deb94f). The public address is `sawwi.hypermaxsolutions.com` (cddff64).
- **Consequences:** the trademark question is still open. See PROGRESS → Open questions.
- **Update:** the public address moved to `sawwiapp.ai` (D-43).

### D-13: 3-way matching is cumulative per PO line
- **Decision:** PO, GRN and supplier invoice are matched on PO number + SKU, so partial deliveries and split invoices add up. The accepted quantity is received minus rejected. Price is checked per invoice line against the PO price through a lookup link. Row-level rules can take a `value` expression, because GRNs carry no prices.
- **Consequences:** quantity differences are added into "value at risk" alongside money. This is a known wart, shared with the sales-side 3-way check.

### D-14: Pull requests and living docs
- **Decision:** every change goes through a PR from a descriptively named branch. CI runs tests, typecheck, lint and build. Only the user merges. Every commit updates `docs/PROGRESS.md`, `docs/DECISIONS.md` and, where affected, `docs/ARCHITECTURE.md` and `README.md`. The rules are in `CLAUDE.md` and `docs/PROCESS.md`, so every session picks them up.

### D-15: Narrative from a digest, cached per result
- **Context:** Phase 4 adds a plain-language analysis. Re-opening a run must not spend tokens, and raw rows never go to the LLM (D-2).
- **Decision:** Claude Sonnet 5.5 writes the analysis (headline, up to four findings, three next steps) from `digestText`: totals, how the files matched, every check's count and value, and the 8 largest exceptions by key. It is generated after the report renders and stored in `run_narratives`, keyed by the result's timestamp. Without an API key, or for a viewer opening an uncached run, Sawwi shows the rule-based summary and does not cache it, so a key added later still writes one.
- **Consequences:** re-running a reco invalidates and regenerates it. The narrative can be wrong only in phrasing, not in numbers, because the numbers come from the digest.

### D-16: Chat answers by code first, LLM only for prose
- **Decision:** "What should I fix first?" (ranked by value × severity weight) and breakdowns (by key, month or low-cardinality mapped fields, grouped from the rows behind each exception) are computed in code and use no tokens. The LLM writes only prose: email drafts (Sonnet, from one check's aggregates and its 15 largest items), single-exception explanations (Haiku, from that exception's own rows) and free-text answers (Haiku, digest plus earlier follow-ups). Each has a code-written fallback. Chat messages carry a `payload_json` card.
- **Consequences:** the chips work without an API key, and breakdown numbers always tie to the report.

### D-17: One cached prefix for all report-writing calls
- **Decision:** every narrative, email, explanation and chat call sends two system blocks with `cache_control` (`ttl: "1h"`): the fixed instructions shared by every run and customer, then the run digest shared by every turn on that run. Nothing volatile goes before them. Usage is logged per purpose (`narrative`, `email_draft`, `explain`, `chat`). Sonnet calls set `fallbacks: "default"` (server-side refusal fallback, beta `server-side-fallback-2026-07-01`).
- **Consequences:** Sonnet and Haiku each keep their own cache, so a run's follow-ups on one model read the digest from cache.

### D-18: Generic two-file reco confirms every column with chips
- **Context:** "No template fits" needs to work for any pair of exports, and generic fields like "key" and "amount" match almost any header.
- **Decision:** the generic template (`src/lib/templates/custom.ts`) has a key, an amount, and an optional date, description and currency. Its checks are: missing on either side, amount mismatch within the user's tolerance, and duplicates on either side. Templates with `confirmColumns` skip the AI and turn every required field into a chip ("Is X the key?" or "Which column holds the key?"). For key (id) fields, free-text columns score at half weight and are listed after identifier-like columns, so a bank "Narrative" is never proposed over "Txn Ref". Optional fields map only on a strong name match, or to the file's single date column. The file names and tolerance are set on a chip-first form in the gallery.
- **Consequences:** a few more clicks the first time; the saved mapping makes repeats free.

### D-19: Saved templates are per workspace and carry their mappings
- **Decision:** "Save as a reusable template" stores the generic spec, with the user's names, tolerance and title, in `custom_templates`, keyed by workspace (id `custom-…`). It copies the confirmed column mappings to the new template id, so the next run with the same exports asks nothing. Saved templates appear under "Your templates" in the gallery, where they can be started or deleted. `src/lib/runs/templates.ts` resolves catalogue, generic and saved templates for every run.
- **Consequences:** saved templates aren't shared across workspaces and aren't editable yet. To change one, run a custom reco and save it again.

<!-- D-20 is taken by PR #3 (the PDF plan). -->

### D-20: PDF inputs are Phase 5, cheapest extraction first
- **Context:** GCC bank statements and invoices often come only as PDF. Uploads accepted CSV, TSV and XLSX only.
- **Decision:** PDF support becomes Phase 5, ahead of the usage dashboard and connectors (now Phase 6). A PDF is converted into the same table `parseUpload` returns, so mapping and matching are unchanged. The order is: embedded ZATCA e-invoice XML, then text-layer extraction in code, then a per-workspace layout memory. Deterministic balance and VAT checks run before matching. Scanned PDFs use local OCR only; the user chose this over Claude vision, so page images never leave the server and D-2 holds.
- **Consequences:** text PDFs cost no tokens, and repeat statements ask nothing. How it was built: D-21 to D-24.

### D-21: PDFs are read with pdf.js in Node, with no AI and no native binary
- **Context:** Phase 5 (D-20) needs text with positions, PDF attachments and QR codes from server code, and the app avoids native binaries in deployment (D-5).
- **Decision:** `pdfjs-dist` (legacy build) reads text items with positions, attachments and image data; pages are never rendered, so its optional canvas package is not installed (`ignoredOptionalDependencies` in `pnpm-workspace.yaml`), and `pdfjs-dist` is a `serverExternalPackages` entry so its worker module loads from `node_modules`. `jsqr` (pure JS) decodes ZATCA QR images. UBL XML is read by a small built-in reader. Order: embedded ZATCA XML, then the text layer (QR fills missing invoice totals), then refuse. No LLM calls in this step.
- **Consequences:** text PDFs cost no tokens and give the same answer every time. Scanned PDFs are refused until the user decides on OCR or Claude vision (D-20).

### D-22: The shape of a PDF table
- **Decision:** statements and other tables keep their printed column names, so header fingerprints and saved mappings stay stable month to month; set-aside lines (opening/closing, brought/carried forward, totals, repeated headers) and statement metadata never become rows. Invoices get fixed column names that the heuristics map. The slot picks the grain: slots with SKU, quantity, unit price or line-amount fields get one row per invoice line, others one row per invoice. Credit notes are negative. Several files into one slot are stacked with a `Source file` column. A layout recipe per workspace and issuer (`pdf_layouts`) is saved after every text-layer read and used first next time.
- **Consequences:** a repeat statement from the same bank is read with its saved recipe and mapped from the cache, so it asks nothing. Per-invoice and per-line slots never double count invoice totals.

### D-23: A failed PDF check holds the run
- **Context:** a misread PDF row would otherwise flow silently into matching.
- **Decision:** balance checks (opening + credits − debits = closing, printed totals, running balance) and invoice checks (lines = subtotal, qty × price, VAT = rate × net at 5% UAE / 15% KSA / 10% Bahrain, net + VAT = total) run before matching. A failure is a chat question ("Use these rows anyway?" / "I'll upload a corrected file"). The second answer keeps the question open, so the run stays on hold until the user continues or replaces the file. The file card lists every check, and the preview shows a red banner over the rows. A VAT rate that doesn't match the workspace's countries also fails the check.
- **Consequences:** no silent runs on bad extractions. A UAE workspace that receives KSA invoices sees a 15% warning it has to confirm once per upload.

### D-24: Scanned PDFs are read by local OCR only
- **Context:** D-20 left scanned (image-only) PDFs on hold: Claude vision would send page images beyond D-2, or local OCR keeps them on the server. The user chose: "use local OCR only for scanned PDFs".
- **Decision:** scanned pages are OCR'd on the server with `tesseract.js` (WebAssembly, no native binary, in line with D-21), English and Arabic, using language data from npm packages (`@tesseract.js-data/eng`, `/ara`). It is never fetched from a CDN at runtime. Page images are taken from the PDF as decoded by pdf.js, so nothing is rendered and no canvas package is needed. Page images are never sent to Claude or any external service; D-2 stays intact. The OCR words go through the same table reader, layout memory and balance/VAT checks. Guards: 20 scanned pages per file, one recognition at a time, and OCR output marked as such (confidence, low-confidence rows) on the card, in the chat and over the preview. A failed check holds the run, and so does a scan with nothing to check against.
- **Consequences:** scanned statements and invoices work with no tokens and no data leaving the server, at a few seconds a page. Accuracy depends on scan quality; the checks catch most digit errors. The language data adds about 4.4 MB to `node_modules`. Arabic OCR is untested on real scans until samples arrive.

### D-25: Usage and cost dashboard, priced from one dated table
- **Context:** Phase 6 starts with making token spend visible (ARCHITECTURE §5: "track per-run tokens from day one so cache hit rate is visible"). `llm_usage` already logs every call, keyed by run, so the dashboard needs no new logging and no LLM calls.
- **Decision:** a read-only page at Settings → Usage & cost for every member of the workspace (viewers included; reading is never paywalled, so it needs a session, not `runBlocker()`), and a cross-workspace tab at `/admin/usage` for superadmins. A call belongs to the workspace of its run. It shows tokens (input, cache read, cache write, output), cache hit rate = cache read ÷ (input + cache read + cache write), and estimated cost, by day (UTC), purpose, model and run (admins also by workspace), for the last 7, 30 or 90 days or all time. Every breakdown has sort, filter and an Excel download of the same rows. Prices are US dollars per million tokens in one constant table, `src/lib/usage/pricing.ts`, with an as-of date and a source note: Haiku 5.5 $0.10 / $0.50, Sonnet 5.5 $2 / $10, cache reads at their listed rate, and cache writes at the 1-hour TTL (2× input), because every call caches with `ttl: "1h"` (D-17). Opus 5.5 and Fable 5.1 are listed so a call served by the Sonnet refusal fallback is still priced; a model with no price is counted but left out of the cost, and marked. "Repeat runs that asked nothing" counts completed runs in the period whose workspace had run the same template before, and of those the ones with no chip question and no mapping call. History before the period decides what is a repeat. All maths is pure (`src/lib/usage/aggregate.ts`) and tested.
- **Consequences:** costs are estimates at list prices, not an invoice (no Batch or partner pricing, no Haiku long-prompt tier). Changing prices means editing one table and its date. A fallback-served call is logged under the model that answered, as before. The chart is a single series, so it has no legend; it uses a new `--chart-1` token, validated in both themes.
### D-26: Scheduled runs are reminders with an inbox, computed on read
- **Context:** most recos repeat weekly or monthly with new files (§5). Until connectors exist (Phase 6, part 3) there is no automatic file source, so a schedule can't run a reco by itself. The app has no job runner, cron or email sender.
- **Decision:** the smallest useful version. A **schedule** is a template + cadence: weekly on a weekday, or monthly on a day (29–31 fall back to the month's last day), in UTC, stored per workspace (`schedules`). Editors add one from the template page ("Remind us every week on …"). Whether it is due is worked out when a page loads (`src/lib/schedules/due.ts`, pure and tested), so nothing runs in the background. The first due date is the first occurrence on or after the day the schedule was made. A due schedule shows in **Due now** on Home and on the new Schedules page (sidebar). **Start** creates an ordinary run for that period and tags it (`runs.schedule_id`, `runs.schedule_period`). The run is created on click, not ahead of time, so a schedule nobody acts on never uses up the plan's monthly runs. Clicking again opens the same run, so nothing is created or counted twice. Saved mappings (D-3) apply as on any run, so a repeat with the same exports asks nothing. The schedule then shows "In progress" until the run has a report, then "Up to date" with the next date. A period that was never started is skipped once the next one comes due, and only the latest period is shown. Gating: creating a schedule and starting its run go through `runBlocker()`, so viewers, suspended workspaces and ended trials or used-up run limits are blocked, and starting a run counts toward `runsPerMonth` like any run. Pause, resume and delete need edit rights (`canRun`). Viewers can see schedules and download them, but change nothing. There is no separate per-plan schedule limit. Every table sorts, filters and downloads as Excel (`/api/schedules`).
- **Rejected alternatives:** (1) **pre-creating each period's run** when it comes due. It would use up a plan run (`runsThisMonth` counts created runs) for every schedule, whether or not anyone uploads, and it would need something to create the run, i.e. a page load or a job. Creating it on Start gives the user the same thing (a run for the period, with mappings reused) without the side effect. (2) A **job runner** (cron, queue, worker), ruled out for now (no new infrastructure); computing due state on read needs none.
- **Consequences:** no new infrastructure and no LLM calls. Reminders are in-app only. Emailed reminders, or runs that start themselves when a connector brings new files, need a job runner (and an email provider). I'll ask the user before adding either. Custom saved templates can be scheduled by the action, but the form is only on catalogue template pages for now.
### D-27: Connectors plan: a connector is another way a file arrives
- **Context:** Phase 6 includes connectors (marketplace APIs, ERPs, bank feeds). Each needs real accounts, credentials and often app review, and the app has no job runner.
- **Decision (plan only, no code yet):** see ARCHITECTURE §9.
  - A connector pulls a report and emits the same `{ headers, rows }` table as `parseUpload`, with fixed column names per report type. It goes through `ingestFiles` → mapping cache → engine unchanged, so after the first confirmed mapping a pull asks nothing. No new LLM use (D-2).
  - Order of work: Shopify or Odoo first (free test accounts, simple auth, proves the pipeline), then Amazon SP-API (most value, gated by app review), then Salla/Zid, payment gateways, Zoho and other ERPs, and bank feeds via a licensed open-banking aggregator (Lean or Tarabut) or MT940/CAMT.053 over SFTP. Noon, Namshi and Trendyol depend on partner API access.
  - Credentials: OAuth, or provider-issued read-only keys, entered by an owner or admin on the provider's page or a key form. Secrets are encrypted at rest (AES-256-GCM; KMS in production) in their own table, never shown, logged or sent to the browser. Disconnecting revokes them.
  - Sync: pull per schedule period (D-26) through slot bindings, idempotent per window. The run is created behind `runBlocker()` and reconciled automatically when nothing needs an answer.
- **Consequences:** connectors depend on a job runner, which needs the user's approval (D-26). The user picks the first connector and connects it with their own account; agents never enter real credentials.

### D-28: First connector is Shopify orders, behind a small connector framework
- **Context:** the user asked for as much as possible without them. Connectors need real accounts, so this has to be built against the providers' documented APIs and tested with synthetic fixtures, then verified live by the user later.
- **Decision:**
  - A small framework (`src/lib/connectors/`): source interface, encrypted credentials per workspace, import history, and pulls fed into `ingestFiles` as a CSV, so mapping and matching are unchanged (D-27).
  - The first connector is **Shopify orders** (Admin GraphQL `2026-10`, read-only `read_orders`). Its token comes from a custom app the merchant creates in their own admin, so Sawwi needs no public-app listing or OAuth review to start. Its fixed columns map onto the webstore orders slot by name.
  - Secrets use AES-256-GCM with `SAWWI_CONNECTOR_KEY` from the environment, and the workspace is bound as associated data. Secrets are never returned to the browser.
  - Pulls are manual: "Import from a connection" on a run slot, behind `runBlocker()`. Owners and admins add or remove connections.
  - Rejected alternatives:
    - A **watched folder or SFTP drop**: it needs a server filesystem or an SFTP service per tenant, and a poller.
    - An **upload-by-email inbox**: it needs an inbound mail provider and a domain.
    - **Amazon SP-API first**: more valuable, but it can't be built or verified without a registered developer app.
    - **Shopify OAuth (public app)** instead of a custom-app token: it needs an app listing and callback hosting; it can come later for one-click installs.
    - **Scheduled automatic pulls**: they need a job runner (D-26), which the brief rules out for now.
- **Consequences:** the whole flow is tested with replayed responses, but not yet against a live store. The user needs to create a custom app in a Shopify store and paste its token once. Changing `SAWWI_CONNECTOR_KEY` makes stored tokens unreadable (reconnect needed). The `read_orders` scope only reaches back 60 days unless the merchant grants `read_all_orders`.

### D-29: Business Central connector (API v2.0, client credentials), with a mock tenant for tests and demos
- **Context:** the user's design partner runs Microsoft Dynamics 365 Business Central, so the user asked for it first ("Can we start building a connector for that first?"), then for a mock-up of the connection and its data. Nobody has a BC tenant for Sawwi yet, and agents never enter real credentials.
- **Decision:**
  - **Auth:** service-to-service OAuth (client credentials) against Microsoft Entra ID: tenant ID or domain, environment name, application (client) ID, client secret, and an optional company name. Token from `login.microsoftonline.com/{tenant}/oauth2/v2.0/token`, scope `https://api.businesscentral.dynamics.com/.default`. Entra only offers `API.ReadWrite.All` for BC, so read-only is enforced inside BC: the customer adds the app on "Microsoft Entra Applications" with a read-only permission set (e.g. D365 READ). Sawwi only sends GETs. Both hosts are fixed and tenant/environment are validated; `@odata.nextLink` must stay on the API host.
  - **Data:** the standard API v2.0, no BC extension needed. Eight reports with fixed column names chosen to match the template field labels, so mapping is exact with no AI: sales invoices, sales invoice lines, sales credit memos, open sales order lines, sales shipment lines, open purchase order lines, purchase receipt lines (GRN) and purchase invoice lines. They feed the B2B templates (cash application, order → delivery → invoice, price compliance, returns vs credit notes, B2B payment release) and the purchasing three-way match. Window filter on `postingDate` (`orderDate` for orders); drafts are left out. Decimals are written with at least 2 places (`7350.00`), as BC shows them; whole numbers would otherwise profile as IDs on small pulls.
  - **Two API v2.0 limits, handled deterministically:** invoice lines carry no shipment number, so "Delivery note no." is filled from the order's shipments only when unambiguous (one shipment of that item, or exactly one with the same quantity), else left blank. And BC deletes an order once it is fully invoiced, so the order-lines reports cover open orders only.
  - **Report hints per template:** the slot key `invoices` means customer invoices, sales invoice lines or vendor invoice lines depending on the template, so a report's slot hint can name `template/slot`; the run page offers those first.
  - **Mock tenant** (`src/lib/connectors/mock/`): an in-process stand-in for Entra and BC API v2.0 (token, companies, companyInformation, `$filter`, `$expand`, paging) with an invented company, *Sawwi Demo Trading LLC*, and October 2026 documents containing deliberate exceptions. Tests run the real connector against it. Locally, `SAWWI_CONNECTOR_MOCK=business-central` routes BC's hosts to it so the whole flow can be demoed in the browser; Settings shows a "Demo mode" note with **Fill demo values**. It is ignored when `NODE_ENV=production`. The demo values (including a made-up secret) are sent to the form only in mock mode; they work only against the mock.
  - **Rejected alternatives:**
    - **OData web services or a custom AL API page** (e.g. for customer/vendor ledger entries, which v2.0 lacks): more data, but the customer must publish pages or install an extension. Standard v2.0 works on any BC online tenant; ledgers can follow as a small AL extension if the partner wants them.
    - **Delegated OAuth (a user signs in)**: tokens tied to one person, MFA and expiry; client credentials suit unattended pulls.
    - **BC on-premises**: needs Entra auth configured on their server and a reachable URL; online first.
    - **A recorded-fixture JSON file** like Shopify's: fine for unit tests, but can't drive a browser demo. The mock answers real URLs, so the same code path runs in tests and in the demo.
- **Consequences:** no live tenant has been called. The partner needs an Entra app registration, a client secret, and the app enabled in BC with a read-only permission set; then a live check (D-28's rule: the user connects with their own account). Customer and vendor ledger statements (b2b-customer-statement, p2p-supplier-statement) aren't covered by v2.0 and still come from uploads.

### D-30: Magento 2 connector (REST, integration token), a network guard for self-hosted sources, and a mock store
- **Context:** the user asked for Magento 2 after Business Central ("yes, start Magento 2 with a mock store"). Magento 1/2 exports are already the most common webstore uploads (the alias table is built around their grids), so a connector removes the most frequent manual export. Unlike Shopify or Business Central, every Magento store runs on its own domain.
- **Decision:**
  - **Auth:** an integration access token (System → Extensions → Integrations) with read-only resources: Sales → Operations (Orders, Credit Memos, Shipments) and Stores → Settings (for the weight unit). Sent as a Bearer token, which Magento 2.4.4+ accepts only with "Allow OAuth Access Tokens to be used as standalone Bearer tokens" = Yes; the help text and error message say so. Sawwi only sends GETs to `/rest/V1`.
  - **Three reports** with fixed columns named after the template fields:
    - **Orders** feed the orders slot of orders vs gateway, COD remittance and BNPL. They include the payment method code and title, and totals, refunds and shipping.
    - **Credit memo lines** feed the refunds slot of refunds vs returns. There is one line per refunded item, configurable parent/child pairs are collapsed to one line, and the order's number is looked up because credit memos only carry its internal ID.
    - **Shipments** feed the courier freight shipments slot. There is one row per tracking number. Weight is in kg, converted from lbs if the store uses lbs. When the unit can't be read, the row says "kgs (assumed)".
  - Windows use `created_at` in UTC as whole days, both ends inclusive. Paging stops at `total_count`, because Magento repeats the last page when asked past the end.
  - **Network guard for every live connector request** (`net-guard.ts`):
    - only https, and the store URL must be a public host name (no IPs, ports, logins or internal names);
    - every request's host is resolved and refused if any address is private, loopback, link-local, CGNAT or reserved;
    - redirects aren't followed.
    This stops a connection from pointing Sawwi's server at its own network. Shopify and Business Central go through the same guard.
  - **Mock store** (`mock/magento*.ts`): the invented *Sawwi Demo Store* at the reserved address `demo-store.sawwi-mock.example`, with October 2026 orders paid by card, cash on delivery and BNPL, a cancellation, a partial and a full refund, a shipment with two tracking numbers and one with none, and orders just outside the month. It answers Magento's search criteria (filters, `in`, paging). Tests use it. `SAWWI_CONNECTOR_MOCK=magento` (or `business-central,magento`) enables it locally, never in production.
  - **Connection form:** it now submits without React's automatic form reset. The reset made the source picker show Shopify while Magento's fields were on screen.
  - **Rejected alternatives:**
    - **Magento GraphQL**: built for the storefront; admin sales data (credit memos, shipments) is in REST.
    - **OAuth 1.0a signed requests**: work on every version without the bearer setting, but every request has to be signed with four secrets. The bearer token is one secret and is Adobe's documented path for 2.4.4+. Signing can come later if a store can't change the setting.
    - **Admin username and password tokens** (`integration/admin/token`): they'd hold an admin's login and expire after hours.
    - **Pinning the host like Shopify**: impossible for self-hosted stores, hence the guard.
- **Consequences:** no real store has been called. The user, or the merchant, creates the integration and pastes its token once. Magento 1 isn't covered (its API is SOAP/XML-RPC and end-of-life); Magento 1 grid exports keep coming in as uploads. The guard resolves DNS before each request, so a host that changes its DNS between the check and the connection (DNS rebinding) is a small remaining risk. Pinning the resolved address per request would close it.

### D-31: One-click demo data for every reconciliation the mocks can cover
- **Context:** the user wanted to see how reconciliations work from the demo connections ("Let me import mock data when I use Import from connection so I can see demo how the recon works"). The Business Central and Magento mocks only fill their own side. Orders vs gateway, for example, also needs a gateway settlement, and COD needs courier files. Importing slot by slot was also slow for a demo.
- **Decision:**
  - **"Demo data" source** (`src/lib/connectors/demo.ts`, data in `mock/demo-files.ts`): made-up counterpart files that fit the mock store's and mock company's documents, each with planted exceptions:
    - a card gateway settlement and a Tabby settlement;
    - courier COD status and remittance;
    - a courier freight invoice and rate card;
    - warehouse returns received;
    - bank receipts for cash application.

    It has no credentials, calls nothing, and has `template/slot` hints so the right file is offered for each slot. Dated files are filtered to the period.
  - **"Fill with demo data"** on the run page (`/api/runs/[id]/demo-fill`, `demo-fill.ts`): it connects the mocked sources and Demo data if they aren't connected yet. For each empty slot it imports the best-fitting report from those sources only, never a real connection, for October 2026. It goes through `runBlocker()` like any import, and is offered to editors.
  - **Covered templates:** orders vs gateway, BNPL, COD remittance, refunds vs returns, courier freight, cash application, order → delivery → invoice and the three-way match all fill completely, ask nothing, and find their planted exceptions (tested).
  - **Only in demo mode:** all of this needs `SAWWI_CONNECTOR_MOCK` set, and none of it works in production. The source isn't offered, its saved connections are hidden, and the route answers 404.
  - **Rejected alternatives:**
    - **Static sample CSVs to upload by hand:** slower to demo, and they would drift from the mock data.
    - **A "demo workspace" seeded in the database:** it hides how a real run is built, and it would be hard to keep in step with templates and mappings.
    - **Running the reconciliation automatically after the fill:** a demo should show the "Ready to reconcile" step.
- **Consequences:** marketplace templates, price compliance, returns vs credit notes and the supplier and customer statements have no demo data yet. The button names the slots it couldn't fill. Changing the mock documents means updating the counterpart files and their tests together.

### D-32: A public demo store, reset daily, replaces the developer demo switch
- **Context:** the user asked for demo data for the marketplace templates too, then: "Make the demo data only available for a default demo store so visitors can run it and see how the reconciliation works", and "let the demo store reset every 24 hours." Until now demo data was a developer switch (`SAWWI_CONNECTOR_MOCK`, D-29 to D-31). It added demo connections to whichever workspace was signed in, and it never ran in production.
- **Decision:**
  - **One shared demo workspace** (`src/lib/demo/`), key `_sawwi_demo`, named "Sawwi Demo Trading".
    - Real keys come from company names and only contain letters, digits and hyphens, so no customer workspace can ever be mistaken for it.
    - It is created on first use, on the unlimited plan, with a profile covering every channel so every template applies.
    - One shared visitor user has Editor access and a random, discarded password. Visitors can run reconciliations but can't manage the team, plan or profile, and nobody can log in as the visitor.
  - **Entry:** "Try the live demo" on the landing and login pages is a form POST, so link prefetching never starts a session. It signs the browser in as the visitor; no account is needed. A banner in the app says it's the live demo, that the data is invented and shared, and when it next resets, with a link to create a real workspace. `SAWWI_DEMO=off` hides the demo.
  - **Demo data lives only there.**
    - The Business Central and Magento mocks and the Demo data files are built-in sources of the demo workspace (`demo:<provider>`), not saved connections. They hold no secrets, need no encryption key, and their requests are answered in-process.
    - Real workspaces never see these sources, can't add Demo data, and get "no longer exists" if they try to pull from a `demo:` source.
    - `SAWWI_CONNECTOR_MOCK` and the "Fill demo values" form are removed.
  - **Marketplace demo data:** one invented seller (MP-10xx orders, two October settlements, fees, ads, returns, claims, fulfilment stock, business-order invoices). All 8 marketplace templates fill completely and find their planted exceptions, so 16 templates have demo data in total.
  - **Shared and public, so:**
    - **Uploads are off.** Nobody's real files end up where other visitors can see them; the upload area explains this.
    - **Connections can't be added or removed** in the demo.
    - **No AI calls.** `llmAvailable()` is false for the demo workspace, so visitors can't run up token costs. Summaries, emails and explanations use the rule-based text, and free-text chat says it is off in the demo.
  - **Daily reset at 00:00 UTC**, on the first request after midnight (checked in `getCurrentSession`), like due dates in D-26, so no job runner is needed.
    - It deletes every row filed under the demo's key, and its runs' rows, in every table, including tables added later. It also removes the runs' uploaded files.
    - The workspace and its visitor stay, so an open tab keeps working; earlier runs simply disappear.
    - The last reset time is stored in a new `demo_state` table.
  - **Rejected alternatives:**
    - **A private sandbox per visitor:** nobody sees anyone else's runs, but every visit creates a workspace, which needs cleanup and abuse limits. One shared store, wiped daily, is the "default demo store" the user described.
    - **Keeping the developer switch alongside:** two ways to get demo data, one of which could put mock sources in a real workspace.
    - **Allowing uploads with a warning:** visitors would still put real customer files into a shared space.
    - **A cron job for the reset:** needs a job runner (D-26). Resetting on read does the same without one.
    - **Allowing AI in the demo with a quota:** possible later; the rule-based text already shows the flow.
- **Consequences:** visitors share one store, so they can see each other's runs for up to a day. That's acceptable for invented data, and the banner says so. A visitor working at midnight UTC sees their runs vanish. The supplier and customer statement, price compliance and returns-vs-credit-notes templates still have no demo data. The demo's runs count in admin usage and lists like any workspace. Developers now try the connectors through the demo store; there's no switch to mock them in their own workspace.

### D-33: The chat lives in a resizable right sidebar, the mirror of the left nav
- **Context:** the user asked: "Open the chat agent on a right side bar similar to the left nav bar. Also allow width adjustment using mouse so the user can click and drag the left border." Before this, "Ask Sawwi" was a fixed 384px overlay opened from the top bar, with placeholder content. The real chat agent was a fixed 360px column on each reconciliation page.
- **Decision:**
  - **One right-hand panel in the app shell** (`components/shell/chat-panel.tsx`), opened and closed from the top bar's chat button.
    - From 64rem it docks: full height and sticky, pushing the page over like the left sidebar does.
    - Below 64rem it is an overlay drawer with a backdrop, and Escape closes it, as the left nav does on phones.
    - Open/closed and the width live on `<html>` (`data-chat`, `--chat-width`) and in localStorage. An inline script restores them before first paint (`lib/chat-panel.ts`, same pattern as the sidebar and theme), so the panel never jumps on load.
  - **Resizing:** the user drags the panel's left border.
    - The width stays between 300 and 720 px, and never takes more than 60% of the window.
    - Double-click resets it to 384 px.
    - The border is also a focusable `separator`: Left and Right arrows change it by 24 px, and Home / End go to the maximum and minimum.
  - **A reconciliation's chat goes into the panel** through a portal into `#chat-panel-slot`, so its state stays in the run page. The page itself uses the full width. On other pages the general Ask Sawwi panel shows, still a placeholder.
    - When a run has a setup question, the panel opens on wide screens, and the chat button shows a red dot whenever the panel is closed.
    - Clicking "Explain" or a follow-up opens the panel.
    - The question count under the title has an "Answer in the chat" link.
- **Rejected alternatives:**
  - **Keeping the run chat in its page column alongside a separate panel:** two chats side by side, and less room for the report.
  - **A resize library:** pointer events and one CSS variable are enough.
  - **Width in React state:** it would flash the default width before hydration, and layouts would re-render while dragging.
- **Consequences:** on a run page the chat is closed until the user opens it, unless a question is waiting, so it no longer takes 360 px by default. On narrow screens it covers the page while open.

### D-34: Run pages open the chat panel by default, under one header
- **Context:** after D-33 the user asked: "open the chat panel by default on run pages". On a reconciliation, the chat is where setup questions are answered and the report's follow-ups happen, so it should be in view without a click.
- **Decision:**
  - **Where it can dock** (64rem and up), a run page opens the panel. On a direct visit the inline script opens it before first paint, so it doesn't pop in late. On a click-through, the run page opens it when it mounts.
  - **Not saved as the user's choice.** Leaving the run restores the panel to how the user left it elsewhere. Only the top bar's button and the close button save a choice. Explain, the follow-ups and "Answer in the chat" also open it without saving.
  - **Narrow screens:** the panel stays closed, because it would cover the page. The chat button's dot still shows when a question is waiting.
  - **One header.** The user asked: "Do we need both the headers?" The panel header ("Ask Sawwi" and close) and the run chat's own header ("S · Sawwi · Ask about this result · AI off") are merged. The run's status and the AI off tag now sit under "Ask Sawwi", portalled into a second panel slot (`header`), and the run chat no longer has a header of its own.
  - **Robustness fix:** the panel announces its slots when it mounts, and run pages subscribe to them. The run's chat therefore lands in the panel whichever of the two renders first. Before, a run page could miss the slot and never look again.
- **Rejected alternatives:**
  - **Saving "open" when a run page opens it:** the panel would then stay open on every page afterwards, which the user didn't ask for.
  - **Opening it on narrow screens too:** it covers the whole page there.
- **Consequences:** closing the panel on a run page closes it for this visit only; the next run page opens it again. Testing note: a hidden browser pane never runs animation frames, so React never reveals streamed page content there and pages look stuck on "Loading…". That is a test-environment effect, not an app bug.

### D-35: Canned questions in a fresh chat, answered by rules
- **Context:** the user asked: "Add a list of canned questions when the chat is fresh." A new chat showed only a greeting, so people didn't know what to ask. Before a report there was nothing to ask at all, and the general panel was a "coming soon" placeholder.
- **Decision:**
  - **On a reconciliation:** while nobody has asked anything and no setup question is waiting, the chat lists "What files do I need?", "What does this reconciliation check?", "How are the files matched?" and "Where do I find these exports?".
    - Each is a new chat intent (`about`), answered from the template by rules (`src/lib/insights/about.ts`): the files with their required fields, the automatic and manual checks, each link's keys, tolerances and date window, and typical exports per file. That means no AI and no tokens.
    - It works before any file is uploaded, and in the demo store. The answers are saved in the run's chat like any other.
    - Questions not yet asked stay listed as "More questions" until there's a report. After that, the report's follow-up buttons take over, so "What should I fix first?" isn't listed twice.
  - **In the general panel** (no reconciliation open): "What can Sawwi reconcile?", "How does matching work?", "Is my data sent to AI?" and "Which reconciliations need my attention?".
    - The answers are fixed, shown on the spot in the panel, and link to Templates, Reconciliations and Home.
    - They aren't saved. Free questions across all reconciliations are still to come.
- **Rejected alternatives:**
  - **Sending canned questions to the AI:** it costs tokens for answers the template already knows, and it wouldn't work in the demo or without a key.
  - **Showing them only before the first message:** the remaining ones were lost after one click.
  - **Static FAQ text in the panel:** a question and its answer read better in a chat.
- **Consequences:** the answers change automatically when a template changes. They are only as good as the template's descriptions and examples.

### D-36: Demo data for every template, and Phase 6 closed
- **Context:** the user asked to "add demo data for the remaining templates" and to start the next phase in a new session if Phase 6 is then finished. Seven templates had no demo data: customer and supplier statements, price compliance, returns vs credit notes, post-dated cheques, bank vs payouts, and import landed cost.
- **Decision:**
  - Add made-up files for them (`src/lib/connectors/mock/finance-files.ts`), served by the demo store's Demo data source (D-31, D-32). They refer to the demo company's own documents, so each reconciliation lines up end to end:
    - Business Central invoices and credit memos meet a customer's statement, a price list and an RMA log;
    - its vendor bills meet a supplier statement;
    - the demo store's card, Tabby and courier payouts meet a bank statement;
    - its POs meet customs declarations and forwarder bills.

    Each file plants exceptions. A test fills and reconciles all 23 templates and fails if a template is added without demo data.
  - Phase 6 (usage dashboard, scheduled runs, connectors, plus the demo store and chat panel built along the way) is marked done. What's left is live checks and decisions that need the user or the design partner, listed in PROGRESS → Next and Open questions. The next phase starts in a new session, beginning with a scope proposal, because no Phase 7 is defined yet.
- **Rejected alternative:** a future-dated cheque to show "Due within 30 days". A reconciliation's "as of" date is the latest date in its data, so a future cheque becomes the as-of date and reads as already due. The demo shows past-due cheques only.
- **Consequences:** a planted duplicate shows up twice on purpose. A bill entered twice in the supplier ledger is flagged as a duplicate, and its total also differs from the statement. The same happens with the AWB billed twice in courier freight.


### D-37: Phase 7 is "go live": Postgres on Neon, private Blob uploads, a connector keyring, deployed on Vercel
- **Context:** Phase 6 left three candidates: a job runner, more connectors, and production readiness. Nothing has run for a real user yet. The Anthropic path and the Business Central, Shopify and Magento live checks are all waiting, and where the app is hosted decides how a job runner works. The user chose production readiness on **Vercel + Neon**.
- **Decision:** Phase 7 makes Sawwi deployable at sawwi.hypermaxsolutions.com. It ships as six PRs, in order:
  1. **Scope** (this entry).
  2. **Postgres everywhere.** `node:sqlite` goes. Production uses Neon, added through the Vercel Marketplace (`DATABASE_URL`), via `pg` with a module-level `Pool` and `attachDatabasePool` from `@vercel/functions` (Fluid compute). Local dev and tests use PGlite (in-process Postgres, no Docker, no account) when `DATABASE_URL` is unset, so there's one SQL dialect. The store API becomes async. SQL stays in the store modules, and the schema stays in `src/lib/db.ts` as numbered migrations recorded in a `schema_migrations` table. No ORM.
  3. **Uploads in private Vercel Blob** (`@vercel/blob` 2.3+, private store), behind a small file-storage interface; local disk in dev. Vercel caps a function's request body at 4.5 MB, below the 25 MB upload cap, so files go from the browser straight to Blob (client upload with a server-issued token, checked with `runBlocker()`), and the server reads them back from Blob.
  4. **A connector keyring.** Envelope encryption: each secret gets its own data key, wrapped by a master key with a key ID. Master keys come from a sensitive Vercel environment variable (`SAWWI_CONNECTOR_KEYS`, several allowed for rotation), and a re-wrap command moves secrets to the newest key. A cloud KMS can be added later as another key provider. There is no AWS or GCP account in this plan, so none is required now.
  5. **Vercel deploy.** Project config, a `/api/health` route (database and Blob reachable), the region chosen next to the Neon database, the full environment variable list, and a runbook (`docs/DEPLOY.md`): first deploy, domain, secrets, Stripe webhook, rollback, backups (Neon point-in-time restore).
  6. **Jobs table + Vercel Cron.** This is the smallest job runner from D-26/D-27, option (a). It's a `jobs` table and a cron route protected by `CRON_SECRET`, which first takes over the demo store's daily reset and a sweep of due schedules. Scheduled connector pulls and emailed reminders build on it in a later phase.
- **Needs from the user:**
  - a Vercel Pro team (the Hobby plan is for non-commercial use and allows only daily cron), with the project linked to the GitHub repo;
  - Neon and a private Blob store added from the project's Storage tab;
  - the DNS record for sawwi.hypermaxsolutions.com;
  - production secrets entered by the user in Vercel: Stripe live keys and webhook secret, `ANTHROPIC_API_KEY`, the connector keys and `CRON_SECRET`.

  Agents never enter or see them.
- **Rejected alternatives:**
  - The Neon serverless driver (`@neondatabase/serverless`): `pg` with pooling is the fit for Vercel Fluid compute.
  - Keeping SQLite for dev next to Postgres in production: two dialects, and production bugs found late.
  - Docker Postgres for tests: an extra install for every contributor and in CI.
  - Uploads as `bytea` in Postgres: it bloats the database and its backups.
  - Public blobs: uploads are customers' financial data.
  - An AWS KMS now: a second cloud account the user didn't choose.
  - Building B (job runner) or C (connectors) first: B depends on the host, and C adds unverified connectors before the built ones have had a live check.
- **Consequences:**
  - Every store call and its callers become async, which is the largest single change of the phase.
  - Tests run against PGlite, which is real Postgres, so SQL tested locally is the SQL that runs in production.
  - Data residency for GCC customers (UAE, and KSA's PDPL) depends on the Vercel and Neon regions. It's an open question for the user before real customer data goes in.

### D-38: Postgres everywhere: raw SQL kept, `?` placeholders numbered at runtime, PGlite for dev and tests
- **Context:** D-37's second PR. `node:sqlite` is synchronous and file-based, which doesn't work on Vercel (no persistent disk). About 100 store functions and every caller had to become async.
- **Decision:**
  - `src/lib/db.ts` exposes a small async API (`all`, `get`, `run`, `tx`) over two drivers: `pg` with a pool when `DATABASE_URL` is set (Neon), PGlite otherwise. It is cached on `globalThis` so dev hot reloads never open a second PGlite on the same folder.
  - The SQL stays raw, in the store modules. `?` placeholders are kept and numbered (`$1`, `$2`, …) at runtime, outside quoted text, so the SQL diff is small and readable. Only SQLite-only syntax changed:
    - `json_extract` became `::jsonb #>>`;
    - `GROUP_CONCAT` became `string_agg`;
    - `PRAGMA` and `sqlite_master` became `information_schema` (in the demo wipe, which runs in one transaction);
    - `AUTOINCREMENT` became an identity column;
    - an ambiguous `uses + 1` is qualified.
  - All tables, including the ones the SaaS store and team roster used to create lazily, now live in one numbered migration in `db.ts`, recorded in `schema_migrations`. Later schema changes are new migrations, never edits.
  - Column types stay as they were (TEXT for dates and JSON, INTEGER flags). Changing them would touch every mapper for no user-visible gain. Revisit with real volumes.
  - The callers were converted by a codemod plus hand fixes. Lists that looked up templates one at a time now look them up with `Promise.all`. `LayoutMemory` (PDF layout recipes) accepts async `find`/`save`.
  - Type-aware lint rules (`no-floating-promises`, `no-misused-promises`, `await-thenable`) are on for `src/`, so a forgotten `await` fails CI.
  - The connection string is read from `DATABASE_URL`, or from `SAWWI_DATABASE_URL`. The second is the name Vercel's Neon integration gives it when, as in production, the integration was set up with the "SAWWI" prefix.
- **Rejected alternatives:**
  - An ORM (Drizzle, as ARCHITECTURE §6 first planned): a rewrite of every query on top of the async change.
  - Rewriting placeholders to `$n` by hand: noisy diffs, and easy to misnumber.
  - Keeping SQLite for development: two dialects (D-37).
  - Importing old local `.data/sawwi.db` data: it's development data only, and nothing is in production yet.
- **Consequences:**
  - Local data starts empty after this change (the old SQLite file is ignored).
  - Tests run on real Postgres semantics. The suite also passed against a Postgres 17 container through the `pg` driver, apart from one test that assumes its own database per file.
  - `pnpm lint` is slower, since it now type-checks.
  - Tests time out after 30 s instead of 5 s: the first query in each file starts PGlite, which takes seconds on a busy runner.

### D-39: Files in a private Vercel Blob store; large uploads go from the browser straight to Blob
- **Context:** D-37's third PR. Normalized tables were written to `.data/uploads` on local disk, which doesn't survive on Vercel. Vercel also caps a function's request body at 4.5 MB, while Sawwi accepts uploads up to 25 MB.
- **Decision:**
  - A small file store (`src/lib/files/storage.ts`: put, read, size, delete, delete by prefix) over a **private** Vercel Blob store when its token is set, and `.data/files/` otherwise.
    - A connected store shows up as `BLOB_STORE_ID`, and the SDK signs in with the deployment's short-lived Vercel OIDC token, so no long-lived Blob secret exists. A read-write token (`BLOB_READ_WRITE_TOKEN`, or `SAWWI_`-prefixed) works too.
    - On Vercel without a token it refuses to run, like the database.
    - Keys are built on the server and checked, so they can't climb out of the store's folder.
  - What's kept is unchanged: each slot's **normalized CSV** (`runs/<run>/<slot>.csv`), not the original upload. `run_files.stored_path` now holds that key.
  - **Uploads with Blob on:**
    1. The browser uploads each file to `incoming/<run>/<slot>/` through a **presigned URL** from `/api/runs/[id]/uploads`. That route uses `issueSignedToken`, which works with OIDC, unlike the older client-token flow, which needs a read-write token. It signs only for the run's own workspace, never in the demo store, and only for one `put` on one path in that folder, limited to the upload file types, 25 MB and 10 minutes.
    2. The browser posts the resulting paths to the existing files route. It accepts only paths in that run's slot folder, re-checks the 25 MB total, reads and parses the files, and always deletes the raw copies.

    Locally, without Blob, the browser still posts multipart form data.
  - The browser checks the file type and the 25 MB total before uploading, with the server's own wording, so a refused token never shows up as a vague network error.
  - The upload limits live in `upload-paths.ts`, shared by the browser and the server.
  - **Fixed along the way:** uploading a file, answering a setup question and remapping a column now go through `runBlocker()`, like pulls, demo fill and reconciling already did. Before, a Viewer (or a suspended workspace, or one whose trial had ended) could upload files into a run, answer its questions and change its mappings, though Viewers are meant to read reports only.
- **Rejected alternatives:**
  - Public blobs: they're reachable by anyone with the URL, and these are financial files.
  - Streaming uploads through a function: the 4.5 MB cap.
  - Keeping the original files: nothing reads them after parsing, and keeping them would double the stored customer data.
  - Using the upload-completed webhook: it can't reach localhost or previews reliably. The browser's second request is simpler and goes through the same session checks.
- **Consequences:**
  - A raw upload abandoned between the two requests (the tab closed) stays in `incoming/` until the jobs runner (PR 6) cleans the folder.
  - The direct-upload path needs a real Blob store to run, so it is tested with a mocked SDK, and checked on a preview deploy.
  - **Found on the first preview deploy:** the connected store came with `BLOB_STORE_ID` (OIDC) and no read-write token, so Blob stayed off and the demo reset failed. Blob is now on with either credential, and deleting an empty list needs no store.

### D-40: Connector secrets: envelope encryption under a named, rotatable key ring
- **Context:** D-37's fourth PR. Connection tokens were sealed straight under one key, `SAWWI_CONNECTOR_KEY`. That key had no name, and changing it made every stored token unreadable. D-37 ruled out a cloud KMS for now, since there's no AWS or GCP account.
- **Decision:**
  - **Envelope encryption** (format `v2`). Each secret is sealed with its own random 256-bit data key (AES-256-GCM, workspace and provider as associated data). The data key is wrapped by a master key whose id is stored with the secret.
  - **Master keys** come from `SAWWI_CONNECTOR_KEYS`, a list of `id:key` entries with the active key first. In production this is a sensitive Vercel variable. A malformed ring switches connections off rather than half-working. The old single `SAWWI_CONNECTOR_KEY` still works as key `k0`, and `v1` secrets still open, so nothing breaks on deploy.
  - **Rotation:**
    1. Add the new key in front of the old one and redeploy.
    2. In Admin → Connection secrets, re-encrypt: every secret gets a fresh data key under the active key, written only if it hasn't changed since it was read.
    3. Remove the old key once that page shows no secrets left under it.

    Secrets that no key on the server opens are counted, never overwritten. It's a superadmin action rather than a script because Vercel has no shell.
  - The design leaves room for a cloud KMS later: it would wrap and unwrap the data keys instead of the environment keys, with no change to the stored format beyond the key id.
- **Rejected alternatives:**
  - A cloud KMS now: a second cloud account, which D-37 ruled out.
  - Re-encrypting with one new key and no ids: a deploy gap would leave secrets unreadable.
  - A command-line rotation script: there's no shell on Vercel.
- **Consequences:** env-held master keys are only as safe as the Vercel project's environment settings, so production keys must be marked Sensitive. Losing every key that a secret is sealed under means those connections must be re-added.

### D-41: Deploying on Vercel: functions in Frankfurt next to Neon, a health check, a runbook
- **Context:** D-37's fifth PR. The Vercel project already existed, and production (`main`, still SQLite) was failing on every page: `mkdir /var/task/.data` fails on Vercel's read-only disk. Neon (`neon-sawwi`, Frankfurt, Free plan) and a private Blob store (`sawwi-blob`, signed in through OIDC) are connected for Production and Preview, with the "SAWWI" prefix. The team is on a Vercel Pro trial.
- **Decision:**
  - **Region:** functions run in `fra1` (`vercel.json`), the same region as the Neon database. A page makes several sequential queries, and a cross-region round trip on each would cost more than the distance to the Gulf.
  - **Health check:** `/api/health` is public and uncached. It reports only ok/failing for the database and the file store, plus which store and region, never error details. Uptime checks and the runbook use it.
  - **`pg` SSL:** a Neon URL's `sslmode=require` is rewritten to `verify-full`. That's what `pg` already does, but it warns about it on every cold start.
  - **Runbook:** `docs/DEPLOY.md` lists what production needs, every environment variable per environment, how to ship and check a change, how to roll back, and how to restore.
  - **Schema migrations stay additive,** because a rollback doesn't undo them and the old deployment serves against the new schema until promotion.
- **Rejected alternatives:**
  - A region nearer the Gulf with the database in Frankfurt: every query would cross regions.
  - Moving Neon to a Gulf region: there's no Neon region in the GCC. The UAE and KSA data-residency question stays open.
- **Consequences:**
  - Gulf users get roughly 100 ms extra latency per page.
  - Neon Free's limits (storage, compute hours, short restore window) mean upgrading before real customer data.
  - Production stays broken until this PR stack (#16–#20) is merged, because `main` still uses SQLite.

### D-42: Background jobs: a jobs table run by Vercel Cron every 15 minutes
- **Context:** D-37's last PR. The app had no way to do work without a visitor. The demo store reset on its first request after midnight (D-32), and raw uploads abandoned between the two upload requests (D-39) were never cleaned up. D-26 and D-27 deferred a job runner for scheduled pulls and emailed reminders.
- **Decision:** option (a) from D-27: a `jobs` table in Postgres plus Vercel Cron calling a protected route.
  - **Queueing is by unique key**, so two ticks or two instances never queue the same work twice. Periodic jobs are keyed by their period (day or hour) and queued as of the tick's own clock, so they run in that tick.
  - **Claiming** uses `FOR UPDATE SKIP LOCKED` with a 5-minute lock. Two runners never take the same job, and a job whose runner crashed is taken again once its lock expires.
  - **Retries:** 3 attempts, 1 and 2 minutes apart, then the job is marked failed. An unknown kind fails at once. Handlers must be idempotent.
  - **`/api/cron/tick`** checks `Authorization: Bearer $CRON_SECRET` in constant time. It is off (503) when no secret is set. It runs jobs within a 45 s budget, and `vercel.json` schedules it every 15 minutes.
  - **First jobs:** the demo reset (the on-request check stays as a fallback), deleting `incoming/` uploads older than an hour, and pruning finished jobs older than 30 days.
  - Admin lists the last 15 jobs with their status, attempts and result or error.
- **Rejected alternatives:**
  - Inngest or another hosted queue: a new account and SDK for three small jobs.
  - A separate worker process: Vercel doesn't run one.
  - One cron entry per job: harder to add jobs to, and no retries or history.
- **Consequences:**
  - Cron runs on production deployments only, and more often than daily needs Vercel Pro.
  - Jobs start at most 15 minutes late.
  - The next job kinds are scheduled connector pulls and emailed reminders (D-26, D-27). Reminders also need an email provider.

### D-43: The public address is sawwiapp.ai; every other domain redirects to it
- **Context:** the user registered `sawwiapp.com` and `sawwiapp.ai` and pointed both at the Vercel project. Both served the app directly, next to `sawwi.hypermaxsolutions.com` (D-12). Several addresses serving the same app split sign-in cookies (a session on one domain isn't sent to another), can't all be the Stripe webhook URL, and split search ranking.
- **Decision:**
  - `sawwiapp.ai` is the primary domain, chosen by the user. `DEFAULT_APP_URL` (`src/lib/site.ts`) and the documented `APP_URL` are `https://sawwiapp.ai`.
  - `sawwiapp.com`, the `www` hosts and `sawwi.hypermaxsolutions.com` are set in Vercel to redirect (308) to `sawwiapp.ai`, so old links keep working.
  - The Stripe webhook points at `https://sawwiapp.ai/api/stripe/webhook`, and the runbook (`docs/DEPLOY.md`) spells out the event destination settings.
- **Rejected alternatives:**
  - `sawwiapp.com` as primary: the user's choice was `.ai`.
  - Serving every domain without redirects: split cookies and duplicate content.
  - Dropping `sawwi.hypermaxsolutions.com`: links already shared would break.
- **Consequences:** users signed in on the old address sign in once more on `sawwiapp.ai`. The domain redirects and `APP_URL` are set by the user in Vercel; the code default only matters where `APP_URL` is unset.

### D-44: Phase 8 is email through Resend, and SEO for the reconciliations Sawwi covers
- **Context:** Phase 7 is live at `sawwiapp.ai` (D-43). The jobs table (D-42) made background work possible, and D-26/D-27/D-42 left emailed reminders waiting on an email provider. The site had one public page, so search engines had nothing to find for "Magento reconciliation" or "Business Central reconciliation". The user chose Phase 8: Resend for email, and SEO that clearly covers Magento, Dynamics 365 Business Central and the other important reconciliations. Scheduled connector pulls were not chosen; they stay for later.
- **Decision:** three PRs, stacked in this order so they merge without conflicts:
  1. **Email foundation, reminders and notices** (D-45): an email module (Resend when `RESEND_API_KEY` is set, a log line otherwise), sending as `send_email` jobs with unique keys, an hourly sweep that emails owners, admins and editors when a schedule comes due, a "ready to review" email when a reconciliation finishes, and per-user switches in Settings → Email.
  2. **Password reset** (D-46): `/forgot-password` with a signed, single-use token that expires within an hour, stored hashed, rate-limited, that never reveals whether an email has an account.
  3. **SEO** (D-47): public pages for Magento 2, Business Central, Shopify, Amazon and Noon settlements, and bank, gateway, COD and BNPL reconciliation; a public template catalogue built from the seeded specs; sitemap, robots, metadata, canonical URLs, OpenGraph and JSON-LD.
- **Rules for both:** agents never create the Resend account or enter keys; tests never call Resend. Public copy says only what the product does today: connectors are built but not yet checked against live accounts (PROGRESS), so the pages say "connector" for Shopify, Magento 2 and Business Central and "upload the export" for everything else. No reviews, ratings or customer logos.
- **Rejected alternatives:** scheduled connector pulls (not chosen by the user); Postmark or SES (the user picked Resend, and has a key).
- **Consequences:** the user sets up Resend (account, DNS records for `sawwiapp.ai`, `RESEND_API_KEY` and `EMAIL_FROM` in Vercel, docs/DEPLOY.md). Until then, emails are logged, not sent.

### D-45: Email: Resend's REST API, one job per message, reminders hourly, notices right away
- **Context:** D-44's first PR.
- **Decision:**
  - **Transport** (`src/lib/email/send.ts`, like `files/storage.ts`): with `RESEND_API_KEY`, a `POST` to Resend's `/emails` with `fetch`, no SDK. Without it, a log line (the body too, but only off Vercel, since a body can hold a single-use link). The sender is `EMAIL_FROM`, by default `Sawwi <sawwi@sawwiapp.ai>`. Resend's 429 and 5xx answers are retried; other errors (a refused address) fail the job at once.
  - **One `send_email` job per message.** The job key is the message's identity (`email:reminder:<schedule>:<period>:<user>`, `email:ready:<run>:<user>`), so the same email is never queued twice, and it's also sent as Resend's `Idempotency-Key`, so a retry after a timeout isn't delivered twice. The job stores the template name and its data; the email is rendered when it's sent.
  - **Right away when a person is waiting.** An email queued during a request is sent from `after()` once the response is out (`runJobsNow`, which claims only those keys). If that fails, the job stays queued and the cron tick retries it.
  - **Reminders:** a periodic `schedule_reminders` job, hourly, looks at every workspace with a live schedule (not the demo store, not suspended workspaces). A schedule that is due with no run started for the period, and came due in the last 7 days, gets one email per owner, admin and editor. Viewers can't start a run, so they get none. Once someone starts the run, nobody is reminded again.
  - **"Ready to review":** when someone runs a reconciliation, everyone else in the workspace (all roles) gets the exception count and value, rows matched, and a link to the report. The person who ran it is looking at it, so they're left out. It's sent once per run: re-running after a fix doesn't mail again.
  - **Switches:** Settings → Email, per user, for reminders and for notices (`email_prefs`, migration 3; no row means both on). They're checked when the email is queued and again when it's sent. Deactivated teammates get nothing.
  - **Design** (the user asked for designed emails, not plain text): a branded HTML layout in the app's palette, with the logo, a white card, a heading, figures in tiles (exceptions and value in the danger colour, green when clean), one button and a quiet footer. It's built from tables with inline styles, so Gmail, Outlook and Apple Mail render it alike, and it fits a phone. A plain-text copy goes along as the multipart alternative, for spam filters and text-only readers.
  - **Copy:** short, with the workspace, the template, the numbers and one link, plus a footer linking to Settings → Email. Links use `APP_URL` (`https://sawwiapp.ai`).
  - **Test send:** `scripts/send-test-email.ts`, run by a person with their own key, sends one of each email with made-up data.
- **Rejected alternatives:**
  - The `resend` npm package: one `fetch` does it, and tests mock `fetch` without a module mock.
  - Sending inline from the action: a slow or failing Resend call would hold up the reconciliation, and nothing would retry it.
  - A reminder for viewers: they can't act on it.
  - "Ready to review" to the person who ran it: it's on their screen.
- **Consequences:** with no Resend key, nothing is sent and the log shows what would have been. Reminders go out at most an hour after a schedule comes due (the sweep is hourly, the tick every 15 minutes). Preview deployments have no cron (D-42), so only emails sent from a request (notices, resets) go out there, and their links point at `APP_URL`.

### D-46: Password reset: a hashed single-use token for an hour, the same answer for every email, rate-limited in the database
- **Context:** D-44's second PR. Until now, a forgotten password needed a superadmin.
- **Decision:**
  - **`/forgot-password`** takes an email and always answers "If there's a Sawwi account for that email, we've sent it a link". The email goes out after the response (`sendSoon`), so the answer takes about the same time whether or not there's an account.
  - **The link** is `/reset-password?token=…`, with 32 random bytes (256 bits). Only its SHA-256 hash is stored (`password_resets`, migration 4), the same way sessions are, so a copy of the database gives nobody a working link. It works for 60 minutes and once: using it is a single `UPDATE … WHERE used_at IS NULL AND expires_at > now RETURNING`, so two submits can't both succeed.
  - **"Signed":** the brief asked for a signed token. A random token looked up by its hash gives what signing would: it can't be forged or guessed, and nothing is readable in it. It also needs no signing key to keep secret or rotate. So there's no HMAC over the token.
  - **After a reset:** the new password is set, every other open link for that user stops working, and every session is deleted (signed out on every device). The person logs in again with the new password.
  - **Rate limits** live in Postgres (`reset_requests`), not in memory, because Vercel runs many instances. They count by hashed email and hashed IP over the last hour. More than 3 requests for one email: the answer stays the same and nothing is sent, so nobody can flood an inbox and the answer gives nothing away. 10 requests from one address: "Too many reset requests from here", which says nothing about any account. Requests and old links are pruned after a day by `prune_jobs`.
  - **The email** uses the same designed layout (D-45), is always sent whatever the user's switches, and its job payload (which holds the link) is cleared once it's sent. The reset page sends no referrer and isn't indexed.
- **Rejected alternatives:**
  - An HMAC-signed token with an expiry inside it: it's single-use only with a database row anyway, and it needs a new secret.
  - Signing the person in straight after the reset: a link that signs someone in is worth more to an attacker. Logging in again is one step.
  - An in-memory rate limit, as the login form has: it's per instance, so it does little on Vercel.
- **Consequences:** reset emails need Resend (D-45). Without it, the link appears only in the server log (locally with the body). Links point at `APP_URL`, so on a preview without `APP_URL` they open production.

### D-47: SEO: public reconciliation pages and a template catalogue, built from the specs and checked against the connectors
- **Context:** D-44's third PR. The only public page was the landing page, and everything under `/templates` is behind login (`src/proxy.ts`). The user asked for pages that clearly cover Magento, Dynamics 365 Business Central and the other important reconciliations, with copy that matches what the product does.
- **Decision:**
  - **Nine reconciliation pages** at `/reconciliation/<slug>`: `magento-2`, `dynamics-365-business-central`, `shopify`, `amazon-settlement`, `noon-settlement`, `bank`, `payment-gateway`, `cash-on-delivery` and `bnpl`, plus a hub at `/reconciliation`. Each has a title, intro, "how your data gets in", the templates that apply, how it works, FAQs and related pages. The copy is in `src/lib/seo/solutions.ts`.
  - **A public template catalogue** at `/reconciliation-templates`, with a page per seeded template (`/reconciliation-templates/<id>`). The files a template needs, what it checks and what it produces come straight from its spec, so the pages can't drift from the engine. Checks without a rule are shown as "listed for you to review (not calculated automatically yet)", not as automated checks.
  - **Connector claims are checked in code.** `src/lib/seo/coverage.ts` maps each connector to the template slots it can fill, and a test checks every entry against that connector's real report list (`slotFit`). Pages say "connector" only for Shopify (orders), Magento 2 (orders, credit memo lines, shipments) and Business Central (eight sales and purchase reports). Everything else says "upload the export", and pages note there's no Amazon, Noon, Tabby, Tamara or bank-feed connector. Connector pages say the connector is new and offer the upload path, since live checks with real accounts are still to come.
  - **Metadata:** each page has a title under ~60 characters and a description under 160 (tested), a canonical URL on `APP_URL` (`https://sawwiapp.ai`), OpenGraph and Twitter cards, and one shared preview image (`app/opengraph-image.tsx`). `pageMetadata()` names the image again, because a page's own `openGraph` replaces the root one.
  - **JSON-LD:** `SoftwareApplication` (no offers or ratings: nothing we don't actually have), `BreadcrumbList` on every public page, `FAQPage` on reconciliation pages, and `ItemList` on the catalogue. It's escaped so it can't close its `<script>` tag.
  - **`sitemap.xml`** lists every public page. **`robots.txt`** allows the public pages, keeps out the app (`/home`, `/runs`, `/templates`, `/settings`, `/admin`, `/api/` and so on) and the reset pages, and asks preview deployments not to be crawled at all.
  - **Shared footer** with links to every reconciliation page and the catalogue, on the landing page too, so each public page is one click from the others. The landing page gets a "By system" row.
  - The two `[slug]`/`[id]` pages are prerendered from `generateStaticParams` and set `instant = false`. They read `params` before rendering, so an unknown slug is a real 404. `dynamicParams` isn't allowed with `cacheComponents`.
- **Rejected alternatives:**
  - Opening `/templates` to the public: it's the signed-in gallery, shaped by the workspace profile, with run buttons.
  - A blog or comparison pages: more copy to keep accurate. They can come later.
  - `AggregateRating` or `Offer` in `SoftwareApplication`: there are no reviews, and prices depend on the paywall switch.
- **Consequences:** new templates and connectors appear on the public pages automatically. A new connector also needs an entry in `coverage.ts`. The user should submit `https://sawwiapp.ai/sitemap.xml` in Google Search Console and Bing Webmaster Tools (verifying the domain needs a DNS TXT record).

### D-48: Logo: two sheets, the front one ticked, with a "sawwiapp" wordmark
- **Context:** the app showed a black square with an "S" as its logo, plus Next's default favicon. A Saudi company trades as "Sawwi" at sawwi.ai (D-12). Its logo is a blue four-point star, and its "Sawwi" wordmark draws the "ww" as one joined stroke. Our address is sawwiapp.ai (D-43), so the logo has to be clearly different from theirs.
- **Decision:**
  - **Mark:** two rounded sheets, with the front one ticked, standing for two files, reconciled. It sits on a rounded tile. Chosen by the user from several concepts.
  - **Wordmark:** lowercase `sawwiapp` in Geist, with "app" in the brand colour, matching the domain. The letters are plain, with no stylised "ww". Sizes (raised at the user's request after launch): 20px next to the 28px mark in headers, 18px next to the 24px mark in the footer.
  - **Colour:** emerald (`#0e7c66` in light mode, `#2bbf95` in dark mode). It's a different shade from the success green, so it never reads as a status. Where else it appears is set in D-49.
  - **Theme:** the mark's colours are tokens (`--brand`, `--logo-*` in `globals.css`). The tile is dark on light pages and light on dark pages.
  - **Files:** `src/components/brand/logo.tsx` (`LogoMark`, `Wordmark`, `LogoLockup`) is used in the marketing header, the shared public footer (`marketing/footer.tsx`), auth and checkout pages, onboarding, sidebar and phone top bar. `src/app/icon.svg`, `apple-icon.png` and `favicon.ico` (16/32/48) use the dark tile. The link-preview image (`opengraph-image.tsx`) draws the same mark. Emails show `apple-icon.png` from the site, since mail clients don't render SVG, with the wordmark beside it and an emerald button.
  - Product copy still says "Sawwi" ("Open Sawwi", "Ask Sawwi", page titles). Only the logo lockup says "sawwiapp".
- **Rejected alternatives:**
  - The shadda-check marks (the shadda of سوّي turning into a tick, "ww✓"): their "ww" stroke is too close to sawwi.ai's wordmark.
  - Two overlapping rings with a filled middle: too close to Mastercard's logo.
  - Balance tick and merge tick: offered; the user picked the two sheets.
- **Consequences:** the two-sheet mark is close to generic "copy" and "done" icons, so the tile, colours and wordmark carry most of the recognition. Always show the mark on its tile. The trademark question in D-12 stays open; a distinct logo lowers the risk of confusion but doesn't settle it.

### D-49: The brand emerald as a quiet accent across the app
- **Context:** after D-48 the user asked for the brand colours to be used "smart and subtle" across the app pages. D-9 kept the chrome neutral (near-black and white) and kept colour for meaning (danger, warn, info, success).
- **Decision:** emerald marks the main call to action, focus, selection and "where you are". It never marks a value or a status.
  - Tokens: `--brand`, `--brand-strong` (hover), `--brand-soft` (a pale tint), `--on-brand` (text on the solid), with matching Tailwind colours.
  - **Call-to-action buttons are emerald**, at the user's request: `buttonClass("primary")`, the sidebar's "New reconciliation" button and the chat's Send button. Secondary buttons stay neutral.
  - Focus rings everywhere use `ring-brand/40` (they were `ring-foreground/30`). Text selection gets a light emerald tint.
  - Selected chips (onboarding, settings) get an emerald outline, a soft tint and an emerald check (they were black).
  - The active sidebar item gets the soft tint with an emerald icon.
  - Progress markers use the solid: onboarding steps, "how it works" step numbers, and the tick on a filled file slot. Numbered next steps in the run analysis use the soft tint.
  - Landing page: section eyebrows and feature icon tiles in emerald; template cards get an emerald border on hover.
  - The landing page's bottom CTA band stays black (the user tried emerald and reverted it). The paywall banner and chat bubbles stay neutral too. Success green, amber, red and blue keep their meanings (D-9).
- **Rejected alternatives:**
  - Neutral (black) primary buttons: the user wanted the call to action in the brand colour. The risk is that an emerald button reads as "success". The brand emerald is bluer and darker than the success green, and success colour only appears on values and badges, never on buttons.
  - Keeping the chrome fully neutral: the user asked for the brand to show in the app.
- **Consequences:** D-9 still holds for values. New UI uses `brand` for the primary action and for focus, selection, active or progress states; it uses the semantic colours for meaning. Emerald doesn't fill large areas.

### D-50: An Anthropic key not scoped to a workspace needs ANTHROPIC_WORKSPACE_ID
- **Context:** in production every AI call failed with a 400: "This API key is not scoped to a workspace, so this request must include the anthropic-workspace-id header". The key set in Vercel is an unscoped one. Users only saw the rule-based summary and "I couldn't answer that just now" in the chat.
- **Decision:**
  - Every Anthropic client comes from `anthropicClient()` (`src/lib/anthropic.ts`). When `ANTHROPIC_WORKSPACE_ID` is set, each request carries it as the `anthropic-workspace-id` header. Unset, nothing changes.
  - Either fix works in production: set `ANTHROPIC_WORKSPACE_ID` to the Claude Console workspace ID (`wrkspc_…`), or replace the key with one created inside a workspace.
- **Rejected alternatives:**
  - Requiring a workspace-scoped key with no code change: it works, but an unscoped key is what was set up, and the header keeps both kinds working.
- **Consequences:** production was fixed first by the user swapping in a workspace-scoped key (2026-11-07); this change keeps an unscoped key working too. `llmAvailable()` still only checks that a key exists, so a misconfigured key shows up as "LLM … failed" errors in the Vercel logs, not in the UI.

### D-51: Light by default; the theme switch and the user's theme live in the app only
- **Context:** the user asked for light as the default, and for the theme switch to be removed from the homepage and every page without a sidebar, so the theme is switched inside the app only. Until now, with nothing saved the site followed the OS ("System"), and a Light/System/Dark switch sat in the marketing header, log-in, checkout and onboarding.
- **Decision:**
  - **Default:** nothing saved means light. "System" is now saved explicitly (`sawwi-theme` = `system`), and choosing Light clears the saved value. Visitors who never picked a theme, and were following a dark OS, now see light.
  - **Where it applies:** only the signed-in app (the sidebar layout). Pages without the sidebar are always light: the landing page, public reconciliation pages, log in and sign up, password reset, checkout and onboarding. Otherwise someone who picked dark in the app would land on a dark homepage with no switch to change it.
  - **Where it's switched:** Settings and the account menu, both inside the app. The switch is gone from the marketing header and the auth, checkout and onboarding layouts.
  - **How:** the theme script moved from the root layout into `components/shell/theme-scope.tsx`, rendered first in `(app)/layout.tsx`. On a full load it sets `data-theme-scope="app"`, `data-theme-pref` and `data-theme` before the app paints. On a client navigation into the app a layout effect does the same, and leaving the app removes `data-theme`, so the CSS falls back to light. The "System" and other-tab listeners do nothing outside the app scope.
- **Rejected alternatives:**
  - Applying the saved theme on every page while showing the switch only in the app: a dark pick would follow the user to public pages that have no way to change it back.
  - Keeping "System" as the default: the user asked for light.
- **Consequences:** a dark theme no longer shows on public or auth pages, even for signed-in users who picked it. New pages inside `(app)` get the theme automatically; pages outside it are light.

### D-52: Magento ↔ Business Central templates; first, store invoices vs. ERP posted invoices
- **Context:** the design partner runs Business Central with a Magento 2 web store, so the user picked five Magento scenarios: Magento orders vs BC posted invoices, credit memos vs BC credit notes, stock per SKU, prices, and payouts by payment method vs the bank. They ship as a small stack of PRs, one template each. This entry covers the stack and the first template.
- **Decision:**
  - **Generic templates, named connectors.** Each template is written for "store" and "ERP" so an upload from any store or ERP works; the Magento and Business Central connectors fill it with no questions. New template `web-erp-invoices` ("Store invoices vs. ERP posted invoices").
  - **Left side is Magento's invoices, not its orders.** An order is owed a posted invoice once Magento invoices it (card and BNPL when paid, COD when delivered). New Magento report `invoices` (`/V1/invoices` by `created_at`, paging to `total_count`), with the order number and customer e-mail looked up in one `orders` call per 100 invoices.
  - **Right side is BC's posted invoices that carry a store order number.** New BC report `web_sales_invoices`: posted `salesInvoices` with a non-empty External Document No. (where Magento↔BC connectors write the order number) and the sell-to e-mail (`email` in API v2.0). Matched on the order number with leading zeros stripped, many-to-many, so partial invoices sum.
  - **Checks:** not posted (unmatched), posted twice (same order and same amount, so a legitimate second partial invoice isn't called a duplicate), total and VAT differences (0.05), and a different customer, compared on e-mail. "Posted without a store invoice" is listed for review only: in a company that also sells B2B, customer PO numbers live in External Document No. too, and month-end timing would make it noisy.
  - **Engine:** a new rule kind `text_mismatch` compares a text field between matched records (trimmed, case-insensitive, blanks skipped). Severity high; the fix-first action says to correct whichever side is wrong.
  - **Demo:** the mock tenant gets a third company, "Sawwi Demo Store LLC", holding the demo Magento store's books, served as its own demo source (`demo:business-central-store`) that offers only the web reports. The trading company keeps every other report. So the existing B2B demo results don't change. Planted: one order never synced (only a draft), one posted twice, one posted with shipping (504 vs 484), one posted without VAT, one posted to a guest e-mail. Invented shoppers use `example.com`.
- **Rejected alternatives:**
  - Posting the web invoices into the trading company: cash application, order-to-invoice and price compliance would all pick them up and change their planted results.
  - Comparing customer names: BC copies the name from the customer card, and Magento guests have none. E-mail is set per document and is what connectors carry over. If a business posts every web order to one generic customer with one e-mail, this check will flag every order and should be ignored; that is noted on the check.
  - Magento orders as the left side: unpaid or undelivered orders aren't owed an invoice yet and would show as "not synced".
- **Consequences:** 24 templates. The Magento connector has four reports, Business Central nine. Public pages for Magento 2 and Business Central list the new template and report; the connector-claims test checks both. Live checks with the design partner's tenant and store still wait for the user.

### D-53: Store refunds vs. ERP credit notes
- **Context:** PR 2 of the Magento ↔ Business Central stack (D-52): every Magento refund should be posted in BC as a credit memo for the same amount.
- **Decision:**
  - New template `web-erp-credit-memos`, built like `web-erp-invoices`: Magento credit memos against BC posted sales credit memos, matched on the order number (leading zeros stripped), many-to-many so several refunds on one order sum.
  - **Key is the order number, not the credit memo number.** Magento numbers orders and credit memos in separate series that overlap (order 000000103, credit memo 000000103 are different documents), so trying the credit memo number first could pair the wrong documents. Web connectors that post refunds commonly carry the order number to External Document No.
  - New Magento report `credit_memos`: one row per credit memo with subtotal, shipping refunded, adjustment, VAT and total. The item-level `credit_memo_lines` stays for refunds vs. returns; an adjustment-only refund (no items) appears only in the new report.
  - New BC report `web_sales_credit_memos`: posted `salesCreditMemos` with a store order number in External Document No., plus the sell-to e-mail.
  - **Checks:** not posted, posted twice (same order and amount), amount and VAT differences (0.05). "Credit note without a store refund" is listed for review, for the same reason as D-52.
  - **Demo:** order 108 gets a 15.00 goodwill refund, offline as store credit with no items (so refunds vs. returns and the card gateway file are unaffected; the gateway template still flags 108 as before). In the store company: 103's refund posted twice, 106's only as a draft, 108's posted as 20.00.
- **Rejected alternatives:** matching on the credit memo number with the order number as fallback (`combine: "or"`): see the overlapping series above. Comparing customer e-mail here too: refunds go back to the customer of the order, which `web-erp-invoices` already checks.
- **Consequences:** 25 templates. Magento has five reports, Business Central ten.

### D-54: Store stock vs. ERP inventory
- **Context:** PR 3 of the Magento ↔ Business Central stack (D-52): compare Magento's sellable quantity per SKU with BC's item inventory, flagging overselling (Magento shows more than BC holds) and hidden stock (Magento shows less).
- **Decision:**
  - New template `web-erp-stock`: BC items (one row per SKU) against Magento stock (one row per SKU and source), summed per SKU, tolerance 0. Checks: overselling, hidden stock, and SKUs with sellable stock that BC doesn't know. "In the ERP, not in the store" is listed for review, since many ERP items aren't sold online.
  - **Magento side is source quantity, not "salable quantity".** New report `source_items` reads Multi-Source Inventory `GET /V1/inventory/source-items` (all pages, sorted by SKU then source, stopping at `total_count`). A source's quantity counts as sellable while its status is in stock. Magento's salable quantity also subtracts reservations for orders not yet shipped, but BC's inventory only drops when a shipment is posted, so source quantity is the like-for-like figure; it is also one paged call instead of one call per SKU. A store without MSI gets a message to upload a stock export instead.
  - **BC side** is the standard API v2.0 `items` entity (`inventory`, `unitPrice`, `priceIncludesTax`). New report `items`, the first report with no date field: it's the current state, so the window is ignored and no `$filter` is sent. The price template (next PR) reuses it.
  - **Demo:** the store company gets items for the store's SKUs (plus a showroom-only gift box and a delivery service item), and the Magento store gets two sources. Planted: OUD-50 oversold (10 vs 4), SND-42 hidden (a source set out of stock: 15 vs 20), OUD-100 not in BC.
- **Rejected alternatives:** per-SKU `get-product-salable-quantity` calls (thousands of requests, and the wrong comparison, above); the legacy `stockItems` API (one call per SKU, single source).
- **Value at risk for quantities** (found in the browser check, where a 6-unit gap showed as "AED 6.00"):
  - A `compare` rule may give a `value` expression for the money at risk, with `diff` as left minus right. Here overselling and hidden stock are `abs(diff) * unit_price`, using BC's unit price (a new optional field on the ERP slot), so oversold OUD-50 is AED 1,710 at risk, not "AED 6".
  - "Sold online, unknown to the ERP" has no price to go on, so its `value` is 0; unmatched rules now keep showing the row's own figure (the store's quantity) when `value` prices it differently. Templates that used `value` because the side had no amount behave as before.
  - "Explain" on a compare check whose figures are all number fields says "units" instead of a currency, then the money at risk.
  - Generated text keeps acronyms when it lower-cases a label (`inText`): "the ERP posted credit notes", "goods returns (GRN / RMA)", not "erp" or "grn".
  - **Remembered layouts pick up new fields.** The same browser check reused a column mapping saved before the unit price field existed, so the field showed "Not in file". Now, when a remembered mapping lacks fields the template has gained since, those fields map on a strong name match (≥ 0.85) among unused columns, with no AI and no questions; anything else stays unmapped as before. The file is then shown as auto-mapped rather than fully remembered.
- **Consequences:** 26 templates. Magento has six reports, Business Central eleven. Quantity checks elsewhere still add quantities into value at risk (D-13) until they get a `value`. Both sides are snapshots, so run it when no sync is in progress.

### D-55: Store prices vs. ERP prices; BC price list lines left out
- **Context:** PR 4 of the Magento ↔ Business Central stack (D-52): compare each SKU's Magento price, special price and dates with BC's unit price or price list lines, flagging wrong prices and special prices past their end date.
- **Decision:**
  - New template `web-erp-prices`: Magento prices looked up against BC items by SKU. Checks: price differs (0.01), special price past its end date, special price above the regular price, SKU unknown to BC.
  - **BC side is the item's unit price** (the `items` report from D-54). Business Central's standard API v2.0 has no price list endpoint (checked against Microsoft's APIV2 pages: items, but no `priceListLines`); reading price list lines would need a custom API page installed in the customer's tenant (an AL extension), like the ledger entries in the open questions. Not built: the brief allowed "unit price or price list lines", and an extension is the design partner's IT's call. Both systems must hold prices on the same VAT basis; BC reports "Price includes VAT" next to the price.
  - **Expired special prices are judged on Magento alone:** `special_to` before the "Checked on" date. Magento's prices are current, so the report stamps each row with the period's end, or today if that is earlier; the demo's October window is therefore reproducible. `date_outside` now allows leaving out `from`, so a special price that hasn't started yet isn't flagged.
  - New Magento report `product_prices`: `GET /V1/products` filtered to simple, virtual and downloadable products (configurable, bundle and grouped parents get their price from children), with `special_price`, `special_from_date` and `special_to_date` from `custom_attributes`. Default store view only; website-level prices aren't read.
  - **Demo:** Magento products with an expired special price (ABY-BLK-M), a wrong price (SND-42, 189 vs 199), a special price above the price (MAT-01) and a SKU BC doesn't have (OUD-100), plus a configurable parent the pull leaves out.
- **Rejected alternatives:** publishing BC page 7001 "Price List Lines" as an OData web service: it's a list part that depends on its header page, so its OData shape isn't dependable; a custom API page is the supported route if this is wanted later.
- **Consequences:** 27 templates. Magento has seven reports; Business Central's `items` report serves the stock and price templates. A follow-up, if the design partner wants promotions checked against BC: a small AL API page for price list lines and an optional slot on this template.

### D-56: Webstore sales by payment method vs. payouts and bank
- **Context:** PR 5 of the Magento ↔ Business Central stack (D-52), the user's scenario 8: group Magento orders by payment method (card, PayPal, Apple Pay, Tabby and so on) and check expected payouts against bank credits, reusing `bank-payouts` where it fits.
- **Decision:**
  - New template `web-payouts-by-method` in "Payouts & bank", three files: the store's sales per payment provider, the providers' payouts, and the bank statement. Sales meet payouts per provider (many-to-many sums; payouts counted before fees, `amount + fees`, tolerance 1). Payouts meet the bank exactly as in `bank-payouts`.
  - **Reuse:** the payouts slot (now `providerPayouts`, with a new optional "Fees deducted" field) and the payouts-to-bank link (`payoutsToBank`) are shared with `bank-payouts`, so its demo results don't change. `bank-payouts` itself isn't extended with a sales file: its payouts mix marketplaces, couriers and gateways, and the Magento orders report's generic `orders` hint would make the demo fill a new optional slot there and change its results.
  - **Checks:** sold but not yet paid out, paid out more than sold, a provider with sales and no payouts, payouts from a provider with no sales, payout not credited, bank credit differs, unidentified credit.
  - **New Magento report `payment_totals`:** orders created in the period in state processing, complete or closed, totalled per payment method code and title: orders, order total, refunds made online, expected to receive. Offline refunds (store credit, cash) are left out because they don't come out of a provider's payouts (`total_online_refunded`, falling back to `total_refunded`).
  - **Provider names** come from the method code (`stripe…` → Stripe, `…paypal…` → PayPal, `checkout…` → Checkout.com, `tabby…`, `tamara…`, `cashondelivery` → Cash on delivery, and Adyen, Braintree, Tap, PayTabs, Telr, Amazon Pay); unknown codes keep their title. Wallets such as Apple Pay run through a gateway, so they share its provider and stay apart as their own method row. The payouts file must name providers the same way; the slot says so.
  - **Demo:** order 108's 15.00 goodwill refund is offline. A payouts file named by provider, with fees: Stripe paid 5.00 short (108's capture), Tabby hasn't paid out order 109, COD was collected 10.00 short; the bank file is `bank-payouts`'s.
- **Rejected alternatives:** matching provider totals straight to bank credits by narration: payouts are net of fees and several land per month, so per-provider totals wouldn't meet single credits; payout IDs do. Expected payout from `total_paid`: Magento only sets it when an invoice is paid, so COD orders delivered but not yet invoiced would be missed.
- **Consequences:** 28 templates. Magento has eight reports. Timing shows up as "not yet paid out": sales at month end are paid out next month. Comparing a full month of sales with the same month's payouts is the intended use.

### D-57: Gift cards and store credit roll-forward (Adobe Commerce)
- **Context:** the user added scenario 9 (relayed by the Phase 6 session, 2026-11-08): per gift card account or customer, opening + issued − redeemed − expired should equal the closing balance, with redemptions taken from orders. Flag cards redeemed above their balance, negative balances and redemptions with no issuance. Gift cards and store credit are Adobe Commerce features, not Magento Open Source, and the template and copy must say so. The user asked for the work to be finished without them, so these calls are recorded here instead of asked.
- **Decision:**
  - New template `web-gift-cards` with three files: gift card balances, store credit balances (optional) and redemptions on orders. Each balance file links to the redemptions by account (gift card code, or the customer's e-mail for store credit). The link's amount is opening + issued − expired − closing on the left against redeemed on the right.
  - **Checks, for gift cards and for store credit each:**
    - the balance doesn't roll forward;
    - redeemed above opening + issued − expired;
    - negative closing balance;
    - redeemed with no issuance (a redemption whose account isn't in the balances; `where` on the redemption type keeps gift cards and store credit apart).
  - **Engine:** `compare` takes `unmatchedAsZero`, so an account with no redemptions in the period must still roll forward. `row_match` takes `key` and `value`, so a negative balance is keyed by its account and valued at the shortfall.
  - **Gift cards through the connector:** new report `gift_card_balances` reads Adobe Commerce's documented `/V1/giftcardaccounts` (ACL `Magento_GiftCardAccount::giftcardaccount`). It builds each account's opening and closing balance and the issued and expired amounts from the account's balance history, using Commerce's history actions (created, used, sent, redeemed, expired, updated).
  - **Not confirmed yet:** whether a live Commerce store returns that history through REST. So the report reads `history` on the account when it's there, and otherwise stops with a message to upload the history export. It never guesses a balance. This waits on a live Adobe Commerce store.
  - A Magento Open Source store gets "an Adobe Commerce feature" for the 404.
  - **Redemptions through the connector:** new report `gift_card_redemptions` reads orders in the period. Gift cards come from the order's `gift_cards` list (Commerce's `{c: code, a: amount}`), and store credit from `customer_balance_amount`, keyed by the customer's e-mail. Cancelled orders are left out.
  - **Store credit balances by upload, not a mocked endpoint:** Adobe Commerce documents no admin REST list of customer balances (store credit is in GraphQL for the shopper only). Inventing a route would make a connector claim Sawwi can't back, so the slot takes the admin's store credit export. The demo store's built-in "Demo data" source supplies an invented one.
  - **Demo:** four Commerce gift card accounts with history, and redemptions on orders 101, 104, 106 and 108. The order totals are left as they were, so every other demo result is unchanged. Planted:
    - GC-BBB2 redeemed above its balance, closing at −50;
    - GC-CCC3's balance doesn't roll forward;
    - GC-ZZZ9 used with no account;
    - a store credit balance that doesn't roll forward;
    - a customer spending store credit with no balance on file.
- **Rejected alternatives:**
  - Mocking a customer balance REST endpoint (the relayed brief suggested it): Adobe Commerce documents none.
  - Deriving the opening balance as closing + redeemed − issued: that assumes the movements are complete, which is what the roll-forward is meant to prove.
- **Consequences:** 29 templates. Magento has ten reports, two of them Adobe Commerce only (labelled so). The Magento 2 public page says gift cards and store credit need Adobe Commerce.

### D-58: Multi-store, multi-currency store invoices vs. ERP
- **Context:** the user added scenario 10 (relayed 2026-11-08), to be finished without them. For each store view or website, convert totals at the rate Magento recorded (`base_to_order_rate`, `base_grand_total` vs `grand_total`). Compare that with what BC booked, by currency code, amount in that currency (FCY) and in local currency (LCY). Flag FX differences above a tolerance, invoices posted in the wrong currency and stores missing from BC.
- **Decision:**
  - New template `web-erp-fx`, built on invoices like `web-erp-invoices`, since an invoice is what gets posted. Link 0 is the order number: Magento's base total against BC's LCY amount, tolerance 1.00 in base currency, plus the currencies compared as text. Link 1 is the store: Magento's store view code against BC's Global Dimension 1.
  - **Checks:** FX difference, wrong currency, not posted, and a store missing from BC (one finding per invoice of that store, valued at its base total).
  - **New Magento report `invoice_currencies`:** each invoice's store view code and name (`/V1/store/storeViews`), order currency and total, base currency and total, the recorded rate, and total ÷ rate as a cross-check. Without Stores → Settings access, the store ID stands in for the code.
  - **New BC report `web_sales_invoices_fx`:** posted web invoices with currency (blank means LCY), FCY amount, the rate and the LCY amount, and `shortcutDimension1Code` as the store.
  - **LCY is calculated, not read.** API v2.0 posted invoices have no currency factor and no LCY amounts. So Sawwi applies the rate BC would use from the standard `currencyExchangeRates` table: the latest starting date on or before the posting date, LCY per unit = relational ÷ exchange rate amount. An invoice whose rate was changed by hand on the document isn't visible this way. Reading customer ledger entries' "Amount (LCY)" would need a custom API page, like D-55.
  - **Assumption for the live check:** web invoices carry the Magento store view code in Global Dimension 1. That is a common setup, not a given, so it is noted in PROGRESS.
  - **Payouts by payment method (D-56) now match per provider and currency.** With SAR and OMR sales in the demo, provider-only matching would have summed SAR into AED payouts. The demo now also shows the KSA and Oman cash-on-delivery sales with no payouts.
  - **Demo:** a KSA store view (SAR, 15% VAT) and an Oman one (OMR) with four delivered cash-on-delivery orders, and three SAR invoices posted in the store company, with SAR rates that move on 20 October. Planted:
    - one SAR invoice posted in AED;
    - one posted after the rate moved (19.26 lower in AED);
    - the Oman store never posted.
  - The Oman order also shows in `web-erp-invoices` as not synced. Other templates are unchanged: the new orders are cash on delivery, so the card and Tabby templates skip them, and they have no shipments or refunds.
- **Rejected alternatives:**
  - Orders instead of invoices: orders that aren't invoiced yet aren't owed a posting.
  - A percentage tolerance: the engine compares absolute amounts, and 1.00 in base currency covers rounding at GCC rates.
- **Consequences:** 30 templates. Magento has eleven reports, Business Central twelve.

### D-59: A GitHub Action deletes a PR's Neon preview database when the PR closes
- **Context:** Vercel's Neon integration creates a database branch (`preview/<git branch>`) for each new preview git branch, and nothing deletes it. On Neon's Free plan, 10 branches fill up after 9 previews. From 7 Nov 2026 every preview of a new branch failed in about a second with `Resource provisioning failed` (PRs #29–#38), while production kept deploying. The user deleted the 9 stale branches by hand on 8 Nov.
- **Decision:** a workflow, `.github/workflows/neon-preview-cleanup.yml`, runs on `pull_request: closed` (merged or not, since a closed PR's preview is no longer needed) and deletes the Neon branch named `preview/<head branch>` through the Neon API. It only ever deletes a branch whose name starts with `preview/` and that isn't the default branch. If the branch doesn't exist, or the secret and variable aren't set, it succeeds without deleting anything. It can also be run by hand for one git branch. Fork PRs are skipped (they get no secrets). It uses `curl` and `jq` rather than a third-party action, so no outside code runs with the key.
- **Consequences:** needs a `NEON_API_KEY` secret and a `NEON_PROJECT_ID` variable in the GitHub repository; the user adds them. Reopening a PR makes a new database branch on its next preview. More than 9 PRs open at the same time still fill the Free plan. Previews still get their own database branch, so they never touch production data (DEPLOY.md).


### D-60: Phase 9 is Automation, a peer of Reconciliation; purchase invoice capture first
- **Context:** the user wants Sawwi to do work as well as check it: turn documents GCC e-commerce sellers type in by hand into ERP entries. Purchase invoices come first. The other use cases are to be researched and shown as "coming soon", ranked by value.
- **Decision:**
  - A new **Automation** section sits beside Reconciliation in the sidebar. The nav is grouped: Home; Reconcile (Reconciliations, Templates, Schedules); Automate (Automation).
  - `/automation` lists the use cases. The one that's live opens its workspace; the rest are cards marked "Coming soon", in value order. The list lives in code (`src/lib/automation/use-cases.ts`), with a value score and the reason for it, so ranking changes go through review.
  - **First use case: purchase invoices** at `/automation/purchase-invoices`. Upload supplier invoice PDFs (text, scans or ZATCA e-invoices) and get a draft per invoice. Review and correct it, then download CSV or push it to Business Central as an unposted purchase invoice.
  - **Ranked backlog**, by value = documents a month × minutes saved per document × cost of a mistake, with what Sawwi already has noted:
    1. Marketplace settlements (Amazon, Noon, Namshi, Trendyol) → journal entries. Every seller has them, every fortnight, with dozens of fee lines each. Settlements are already parsed for reconciliation.
    2. COD remittances (Aramex, SMSA, J&T, Quiqup…) → cash receipts applied to orders. Cash on delivery is still a large share of GCC orders, and applying remittances order by order is the slowest manual job.
    3. Payment gateway and BNPL payouts (Tabby, Tamara, Checkout.com, PayTabs, Tap, Stripe) → cash receipts plus fee and VAT-on-fee entries.
    4. Supplier credit notes → draft purchase credit memos. Almost free once purchase invoices exist: the reader already tells credit notes apart.
    5. Ad and SaaS bills (Meta, Google, TikTok, Shopify…) → purchase invoices with reverse-charge VAT. Monthly, foreign suppliers, and the VAT treatment is easy to get wrong.
    6. Supplier statements → payment proposals: pay what's due, matched and not disputed. Builds on the supplier statement template.
    7. Import and customs bills → landed cost (item charges spread over receipts). High value per document, but fewer documents and a harder allocation.
    8. New suppliers from their TRN or VAT certificate → vendor cards. Rare, but it closes the "vendor not found" gap in purchase invoice capture.
  - **Considered and left out for now:** VAT return workpapers (a report, not an entry), and sales invoices for B2B customers (already made in the ERP).
- **Consequences:** Phase 9 opens with one PR: the plan, the section, the purchase invoice flow end to end against the mock Business Central, and the backlog. Each later use case is its own PR and decision.

### D-61: Purchase invoice capture: the Phase 5 reader, no LLM, supplier memory learned from corrections
- **Context:** repeat suppliers must cost nothing to read. Phase 5's reader (ARCHITECTURE §8, D-24) already reads invoices with no AI: embedded ZATCA XML, then the text layer or local OCR of scans, with the ZATCA QR for totals. It remembers a table layout per issuer in `pdf_layouts`.
- **Decision:**
  - **Reading:** `extractPdf` at line grain, with the workspace's layout memory, so a supplier's line table is learned the first time and reused after. The reader now also picks up the due date ("Due date", "Payment due") and keeps it apart from the invoice date. Dates become ISO, read day-first as in the GCC.
  - **No LLM in v1.** Rules plus the review screen cover the fields; a supplier whose layout the rules can't read is fixed once by hand, and the fix is remembered. A Haiku fallback for a first-time supplier's missing header fields (text only, cached per supplier) is left for later and would be its own decision.
  - **Supplier memory** (`supplier_profiles`, per workspace, keyed by the reader's issuer key, with the TRN as a second key):
    - the ERP vendor the user picked;
    - supplier SKU or description → ERP item or G/L account, from each line the user mapped;
    - payment terms in days, used when an invoice has no due date.
    These are saved when a draft is pushed or exported, not on every keystroke, so only reviewed choices are learned.
  - **The source PDF is kept** with its draft (`automation/<org>/purchase-invoices/<id>.pdf`), so review shows the document next to the form. That's unlike reconciliation uploads (D-39), which aren't kept. It is deleted with the draft. Uploads go to Blob from the browser where Blob is on, as in D-39.
  - **Checks** are the reader's (lines add up to the subtotal, VAT = rate × net, net + VAT = total) and are run again on the edited draft. A draft can't be pushed while a total check fails, nor while a line has no item or account, nor without a vendor.
- **Consequences:** no AI cost per invoice. A supplier whose PDF has no line table still gives a one-line draft (net, VAT, total) the user can split. OCR'd drafts say so and ask for a closer look.

### D-62: Matching suppliers and items to Business Central records
- **Decision:**
  - **Vendor**, first hit wins: the supplier memory; then TRN equal to the vendor's `taxRegistrationNumber`; then name, compared without case, punctuation or legal suffixes (LLC, FZE, FZCO, Co., Trading, Est.…), which must match exactly one vendor. Otherwise the user picks from the vendor list. Sawwi never creates vendors (that is backlog item 8).
  - **Line**, first hit wins: the supplier memory for that SKU or description; then SKU equal to an item number; then SKU equal to the item's GTIN; then the description equal to exactly one item's name, after the same normalising. Otherwise the user picks an item, or a G/L account for freight, services and the like.
  - **Master data is cached** per workspace and connection (`erp_master_data`) for an hour: vendors, items and G/L accounts that allow direct posting. The review screen has "Refresh from Business Central". The cache is read-only data the ERP already holds, and it is deleted with the connection.
- **Consequences:** a repeat supplier with mapped SKUs goes straight to "Ready". Fuzzy matching is left out on purpose, since a wrong item on a purchase invoice costs more than a click.

### D-63: Duplicate supplier invoices are caught three times
- **Decision:**
  1. **Same file:** a SHA-256 of the PDF. Uploading it again opens the existing draft instead of making a new one.
  2. **Same invoice in Sawwi:** same supplier (vendor, else TRN, else issuer) and the same invoice number after normalising (case, spaces, dashes, leading zeros). Shown as a warning on both drafts. A second push of the same draft is refused.
  3. **Already in the ERP:** before every push, Sawwi asks Business Central for purchase invoices of that vendor with that vendor invoice number, posted or not (`purchaseInvoices?$filter=vendorNumber eq '…' and vendorInvoiceNumber eq '…'`). If there is one, the push is refused, with its number. The same check runs when a draft is opened, so it shows early.
  - **Soft warning:** the same supplier, date and total under another invoice number ("possible duplicate"). It doesn't block.
- **Consequences:** Business Central also refuses to post a second invoice with the same vendor invoice number, but only at posting. Sawwi stops it before a draft is made.

### D-64: Writing to the ERP: connectors gain a write capability, drafts only, confirmed per push
- **Context:** connectors have only read so far (D-27–D-30). Creating a purchase invoice is the first write.
- **Decision:**
  - **Capability, not a new connector:** `Connector.purchaseInvoices?` holds three functions: `masterData` (vendors, items, accounts), `findExisting` (the duplicate check) and `createDraft`. Only Business Central has it for now. A connection whose connector lacks it can't be a push target.
  - **Drafts only.** Sawwi creates an unposted purchase invoice (`POST …/purchaseInvoices`, then `POST …/purchaseInvoices({id})/purchaseInvoiceLines` per line) and never posts, releases or changes an existing document. If a line fails, Sawwi deletes the half-made draft it just created (only that one, by id) and reports the error.
  - **VAT is Business Central's.** Lines carry type, number, description, quantity and direct unit cost. Business Central works out VAT from its posting setup. Sawwi then reads the draft back and compares BC's total with the invoice's. A difference is shown on the draft (for example, a vendor posting group with the wrong VAT), and the BC draft is left for the user to fix.
  - **Explicit confirmation per push:** the dialog names the company, vendor, invoice number and total. The server takes a hash of the exact draft it showed and refuses if the draft changed since, so a confirmation never carries over to other content. Every push is recorded on the draft: who, when, BC number and id. Viewers can't push, and `runBlocker()` applies (role, plan, trial).
  - **Same network rules as reads:** live requests go through `liveDeps`, so `assertPublicUrl` applies (https, public addresses only, no redirects, 30 s timeout). The connector also only ever builds URLs on the fixed Business Central host. The demo store pushes to the in-process mock BC (D-29), which now accepts these writes, keeps them in memory, and forgets them at the demo's nightly reset.
  - **Customer setup:** the Entra app already has `API.ReadWrite.All` (there is no read-only scope, D-29). To push, its permission set in Business Central must also allow creating purchase invoices, for example "D365 PURCH DOC, EDIT" next to "D365 READ". Without it Business Central answers 403, and Sawwi says which permission set to add.
- **Consequences:** reading and writing share one connection and one secret. Pushing more document types later means adding functions to the capability. A live push waits for the user and a sandbox tenant.

### D-65: Purchase invoice CSV: one row per line, header repeated, ERP numbers alongside the supplier's
- **Decision:** the CSV is one row per line, with the invoice header repeated on each row, so it loads as a flat table into Business Central configuration packages, Excel or another ERP. Columns:
  - header: Vendor No., Vendor name, Vendor TRN, Vendor invoice no., Invoice date, Due date, Currency, Purchase order no.;
  - line: Line no., Type (Item / G/L Account), No., Description, Supplier SKU, Quantity, Direct unit cost, VAT %, Line amount excl. VAT, Line VAT;
  - totals: Invoice amount excl. VAT, Invoice VAT, Invoice amount incl. VAT.
  Dates are ISO and amounts are plain numbers with a dot. One invoice, or every draft marked ready, in one file.
- **Consequences:** CSV works with no ERP connection. Vendor and item numbers are blank where nothing matched yet.

### D-66: A review queue with single and bulk approval; approval is required before CSV-or-push, and is for exact content
- **Context:** the user asked (8 Nov 2026, during the build) for a review screen showing all the extracted invoice data for manual review, with single and bulk approve. They also asked for the scanned PDF to be shown on the review screen (already planned in D-61).
- **Decision:**
  - **The queue is the review screen.** `/automation/purchase-invoices` lists every captured invoice with the extracted data:
    - supplier, TRN, the vendor it matched and how;
    - invoice number, how the PDF was read, and dates;
    - lines, net, VAT and total, and whether the totals check;
    - status and the first blocker.
    A row expands to its lines with their item or account coding and every blocker and warning. Tabs: To review, Approved, In ERP, All. Checkboxes allow bulk approve, CSV download and push.
  - **Single invoice:** its own page shows the PDF (text or scan) next to an editable form, with checks run live.
  - **Approve is a status, not a push.** Statuses: needs review → ready → approved → pushing → pushed. Only a draft with nothing blocking can be approved; bulk approve approves those and says why each other one wasn't. An approval stores a hash of the draft and the push target. Any edit, or a change of target, voids it.
  - **Push takes approved drafts only**, still with the confirmation from D-64. One dialog lists every invoice, vendor and total for a bulk push, and each push is checked against its own hash. "Download approved as CSV" exports every approved draft.
- **Consequences:** two people can split the work, one approving and another pushing. The approver is recorded on the draft. Separate approver and pusher roles (four eyes) aren't enforced yet; that is an open product choice.

### D-67: Phone camera capture: one invoice from one or more page photos, made into a PDF in the browser
- **Context:** the user asked (8 Nov 2026, during the build) for camera support on phones, and for adding pages to the same invoice the way the Daftar project's receipt capture does.
- **Decision:**
  - **Flow, as in Daftar:** below the `md` breakpoint the purchase invoices page shows "Take a photo" (rear camera, `capture="environment"`) and "Gallery" (several at once). After the first photo the button reads "Add another page" with a page count, and a page list shows thumbnails, "Page n of N", rotate, move up and down, remove, and "Remove all". "Read invoice (N pages)" sends them as one invoice. Up to 10 pages.
  - The camera input has no `multiple`, because Android Chrome then ignores `capture` and opens the file chooser (Daftar found the same).
  - **Photos become a PDF in the browser** (`components/automation/photo.ts`, `lib/automation/purchase-invoices/photo-pdf.ts`). Each photo is:
    - turned upright from its EXIF orientation, then by the user's quarter turns;
    - scaled to at most 2400 px on its long side;
    - made grayscale with its contrast stretched (2nd–98th percentile), which helps OCR on paper photos;
    - saved as a JPEG page in a minimal multi-page PDF written by hand (no library).
    The server sees a scanned PDF: the same upload route, local OCR (D-24), the same checks, and the PDF kept and shown on the review page. Uploads stay PDF only, and no AI is involved.
  - **Reader fix found while testing this:** an invoice number must contain a digit, so "Invoice No:  Bill To: …" with the number left blank no longer reads as "Bill".
- **Rejected alternatives:**
  - Accepting JPEG/PNG on the server: the reader, storage and review screen all expect a PDF, and a multi-page invoice would need one anyway.
  - A live in-page camera (`getUserMedia`): the phone's own camera app focuses and exposes better, and needs no permission prompt.
  - Edge detection or perspective correction: worth it if real photos read badly; it waits on photos of real invoices.
- **Consequences:** photos read at OCR quality, so the review page says to check the figures against the image. The demo store still takes no uploads, so the camera is offered only in real workspaces.

### D-68: Approving and pushing can be the same person
- **Context:** D-66 left open whether approving and pushing should be separate roles. The user decided (8 Nov 2026): they can be the same.
- **Decision:** any editor or above can approve and push, including an invoice they approved themselves. The approver and the pusher are still recorded on each draft. No separate approver role.
- **Consequences:** no change to the code from D-66. A four-eyes option can be added later per workspace if a customer asks.

### D-69: AI-assisted reading when the rules fall short, accuracy first
- **Context:** D-61 kept capture rule-only and left an AI fallback open. The user decided (8 Nov 2026) that AI assistance is required where the rules can't read an invoice, with "no compromise in accuracy as much as possible".
- **Decision:**
  - **Rules first, still.** A supplier whose invoice the rules read completely, with every check passing, costs nothing, as in D-61.
  - **When the AI is asked:**
    - the rules can't read the PDF as an invoice (unreadable scan, unusual layout);
    - a totals check fails;
    - the invoice number, date, total, supplier or line items are missing, or lines are incomplete;
    - only the ZATCA QR could be read;
    - OCR confidence is below 85%;
    - or the user clicks "Read again with AI" on a draft not yet pushed.
  - **Model and settings, for accuracy:** Claude Opus 5.5 (`claude-opus-5-5`, the most capable default model) at effort `high`. It reads the PDF itself (text and page images, so scans and photos too), with structured output against a fixed schema and the server-side refusal fallback. The instructions are byte-stable and cached for an hour (D-4). They tell the model to copy what is printed and never compute or infer a figure; anything not printed is null. Net = qty × price is the only figure Sawwi fills in.
  - **Verification:**
    - the AI's reading goes through the same totals checks as a rule-read draft;
    - it is kept unless it checks worse than the rules' reading, or says the document isn't an invoice while the rules read one;
    - blank header fields are filled from the other reading;
    - every field the two read differently (TRN, number, dates, currency, net, VAT, total, line count) is shown as "Check against the PDF";
    - the AI's own notes are shown, and the draft is marked "Read by AI" in the queue and on the review page;
    - nothing read by AI skips review, since approval (D-66) is still required.
  - **No AI in the demo store** (`llmAvailable`, D-32), and none without an API key; then the rules' reading stands as before.
  - **Cost:** each AI reading is logged as "Invoice reading (AI)". Since there is no run, `llm_usage` gains an `org_key` (migration 6), so the usage dashboard counts it for the workspace. A one- or two-page invoice is a few thousand input tokens: a few US cents on Opus 5.5.
  - **Time:** the capture route and the pages' server actions allow 300 seconds (`maxDuration`), for OCR plus an AI reading.
- **Rejected alternatives:**
  - The AI on every invoice: it costs every time, and the rules are exact where they work.
  - Sonnet or Haiku for this: the user put accuracy first.
  - Sending the rules' reading to the AI as a hint: it would anchor the AI on the rules' mistakes. The two readings are independent, then compared.
- **Consequences:** a repeat supplier whose layout the rules can't read is read by AI each time. Learning a layout recipe from an AI reading is a possible follow-up. Live checks against the API wait for the user, as tests use a fake reader.

### D-70: Marketplace settlements → journal entries, the second Automation use case
- **Context:** the user asked (8 Nov 2026) to continue with the top of the D-60 backlog: turn marketplace settlement reports into journal entries.
- **Decision:**
  - **In:** settlement reports as CSV, TSV, Excel or PDF, read by the existing upload parser. A file may hold several settlements.
  - **Two layouts are recognised:**
    - **long:** one row per amount, with a type and description column, as in Amazon's settlement flat file (V2). The `total-amount` and `deposit-date` on its summary row give the stated payout;
    - **wide:** one row per order or transaction, with a column per amount type, as in Noon's and most other marketplaces' statements and the demo's generic marketplace. A "net paid" column gives the stated payout.
  - **One journal per settlement:**
    - each amount category, summed over the settlement, goes to the G/L account its bucket is mapped to;
    - the payout goes to a marketplace clearing (or bank) account;
    - the journal balances by construction when the categories add up to the payout. If they don't, the difference blocks approval ("a line may be missing").
  - **Buckets:** sales, shipping charged, promotions, refunds, commission, fulfilment, storage, advertising, VAT on fees (input VAT), output VAT, reimbursements, other fees, reserve held/released, and payout.
    - Common category names (Amazon's `amount-description`, Noon's columns, the demo's) are classified by a built-in dictionary.
    - Anything else is left for the user to classify once; the choice is remembered per workspace and marketplace.
  - **Accounts:**
    - each bucket maps to a G/L account once per workspace, picked from the ERP's accounts or typed when there is no ERP;
    - mapping "Sales" to a marketplace receivable instead of a sales account suits sellers who already invoice marketplace sales in the ERP; the screen says so;
    - an optional "sales include VAT at n%" setting splits output VAT out of sales, shipping, promotions and refunds.
  - **Same review flow as purchase invoices (D-66):** a queue with every settlement's figures and checks, single and bulk approve, CSV, and push behind a confirmation. Approval is for an exact content hash.
- **Consequences:** the D-60 backlog's first item is live, and the Automation page lists it as available. Rows are aggregated per category, not posted per order: order-level detail stays in the reconciliation templates (`mkt-settlement-vs-sales` and others).

### D-71: Pushing journal lines to Business Central
- **Decision:**
  - The connector capability `Connector.journals` (Business Central only) has three operations:
    - `listJournals` reads the general journal batches;
    - `findDocument` looks for the settlement's document number among the batch's unposted lines (`journals({id})/journalLines`) and among posted G/L entries (`generalLedgerEntries`);
    - `createLines` posts one `journalLines` row per journal line: `accountType` "G/L Account", `accountNumber`, `postingDate` = deposit date (else settlement end), `documentNumber` = settlement ID (the first 20 characters), `externalDocumentNumber` = the marketplace, the amount (positive = debit) and a description.
  - **Unposted only.** The lines wait in the chosen batch for the user to post, as with draft purchase invoices (D-64). If a line fails, Sawwi deletes the lines it created in that push, by id, and nothing else.
  - **Same safeguards as D-64:** a confirmation per push bound to each journal's hash; `liveDeps` / `assertPublicUrl`; the fixed API host; `runBlocker()`.
  - The Entra app's permission set must allow general journals (e.g. "D365 JOURNALS, EDIT").
  - **Currency:** a settlement in a currency other than the company's local currency can't be pushed; it downloads as CSV. API v2.0 journal lines carry no currency code. This waits on a live tenant.
- **Consequences:** every push is visible in Business Central before posting. The batch is chosen once per workspace.

### D-72: Duplicate settlements
- **Decision:**
  - The same marketplace and settlement ID already in Sawwi is not captured twice: the upload says which draft has it.
  - Before every push, Business Central is asked for the document number in the batch's unposted lines and in posted G/L entries. If it's there, the push is refused.
- **Consequences:** re-uploading a month's file that overlaps an earlier one only adds the new settlements.

### D-73: The demo's settlements post to the web store company
- **Decision:**
  - The demo marketplace seller's books are the mock "Sawwi Demo Store LLC" (D-52). In the demo, settlements push there (`demo:business-central-store`), while purchase invoices keep going to the trading company.
  - The store company gains G/L accounts for each bucket and a "DEFAULT" general journal batch in the mock.
  - **Samples:** the demo's existing generic marketplace settlement file (settlements S-2026-10-A and -B), and an invented Amazon-style flat file with an unknown category, to show classifying one.
- **Consequences:** no demo reconciliation result changes: the reconciliation reports don't read accounts or journals.

### D-74: COD remittances → customer payments applied to invoices, the third Automation use case
- **Context:** the user asked (8 Nov 2026) to continue with the next backlog item (D-60 #2): courier cash-on-delivery remittances. Applying them order by order is the slowest manual job in the month.
- **Decision:**
  - **In:** a courier's remittance report (Aramex, SMSA, J&T, Quiqup, iMile or any other) as CSV, Excel or PDF, read by the upload parser. Columns are found by name: AWB or tracking number, order reference, amount collected, COD fee, VAT on the fee, net remitted, and the remittance or batch ID and date. A file may hold several batches; each batch is one draft.
  - **Matching each parcel to an invoice:**
    - the order reference is matched against the ERP's posted sales invoices: External Document No. (the web order number, as in D-52), then the invoice number, then the order number;
    - **open** invoices are read once per batch (`status eq 'Open'`); references still unmatched are looked up one by one to tell "already paid" from "no invoice".
  - **One action per parcel:**
    - **apply** to the invoice, for the full amount collected. When less was collected than is open, the rest stays open and the parcel is flagged "short"; when more, it's flagged "over" and the excess stays on account;
    - **on account** (an unapplied payment to the invoice's customer, or to a default COD customer);
    - **leave out.**
    - A parcel with no invoice, or with an invoice already paid, blocks approval until the user picks one of these.
  - **Out:**
    - one customer payment per parcel, applied to its invoice, with document number = batch ID and external document number = AWB;
    - one general journal per batch for the money side: Dr bank (net remitted), Dr COD fees, Dr input VAT on fees, Cr courier clearing (total collected);
    - the customer payment batch's balancing account in Business Central must be the same courier clearing account, so the clearing account nets to zero. The screen says so.
  - **Checks:**
    - collected − fees − VAT = net remitted, per parcel and for the batch;
    - an AWB already remitted in another batch is flagged;
    - the batch ID already in Sawwi isn't captured twice.
  - **Same review flow as D-66:** a queue, single and bulk approve (hash-bound), CSV, and push behind a confirmation.
- **Consequences:** this also reaches cash collected but never invoiced, a common COD gap. The reconciliation template `web-cod-remittance` still checks delivered vs remitted. This turns what was remitted into entries.

### D-75: Business Central customer payments
- **Decision:**
  - New connector capability `Connector.customerPayments` (Business Central only):
    - `openInvoices` reads posted sales invoices with `status eq 'Open'`;
    - `lookupInvoices` reads specific references (External Document No. or number) for "already paid";
    - `listJournals` reads `customerPaymentJournals`;
    - `findDocument` checks the batch's `customerPayments` and posted `generalLedgerEntries` for the batch ID;
    - `createPayments` posts `customerPayments` with `customerNumber`, `appliesToInvoiceNumber`, `postingDate`, `documentNumber`, `externalDocumentNumber`, `amount` and `description`.
  - **Amount sign:** a payment received is negative (a credit to the customer), as in Business Central's payment journal. This is to be confirmed on the user's sandbox before the first live push, along with whether `appliesToInvoiceNumber` is accepted on create.
  - The money side reuses the general journal capability from D-71.
  - **Unposted only.** If any write fails, the lines this push created are deleted. The permission set needs "D365 CASH RECEIPT" or "D365 JOURNALS, EDIT".
- **Consequences:** two Business Central batches are configured per workspace: a customer payment batch and a general journal batch.

### D-76: Sign convention and amounts for COD
- **Decision:** courier reports show fees as positive numbers in a "fee" column, or negative in a long list. Sawwi stores collected, fee and VAT on the fee as positive amounts, and net = collected − fee − VAT. A report that gives net but not VAT, where net ≠ collected − fee, treats the difference as VAT on the fee when it's 5% (UAE), 10%, 15% (KSA) or 0% of the fee. Otherwise it's a blocking difference.
- **Consequences:** most couriers' reports read without configuration. An odd one shows exactly which parcel doesn't add up.

### D-77: COD demo: open November invoices in the web store company
- **Decision:**
  - The mock store company gains six November COD web invoices (PSI-W1031–W1036, orders 000000131–136), five of them open.
  - **Samples:**
    - an Aramex-style remittance (batch ARX-RMT-2026-11-07) with:
      - parcels paid in full;
      - one collected 10.00 short;
      - one with no invoice;
      - one whose invoice is already paid;
    - an SMSA-style report, laid out differently, that repeats one AWB from the Aramex batch.
  - November falls outside the October window the reconciliation demo pulls, so no reconciliation result changes.
  - Pushes go to the store company's "CODRCPT" customer payment batch and DEFAULT general batch.

### D-78: The pdf.js worker is imported by name so Vercel deploys it
- **Context:** every PDF upload in production (seen on the demo account with CAS-55188.pdf, 10 Nov 2026) failed with "Sawwi couldn't open this PDF". In Node, pdf.js runs its worker on the main thread and loads it with `import(workerSrc)`, a path known only at runtime. Vercel's file tracing can't follow that, so `pdf.worker.mjs` was missing from the deployed functions, the import failed, and the error fell into `loadPdf`'s catch-all. Locally the whole `node_modules` is there, so tests and `next dev` never showed it.
- **Decision:** `read.ts` imports `pdfjs-dist/legacy/build/pdf.worker.mjs` by its literal name, which the tracer follows, and sets it as `globalThis.pdfjsWorker`. pdf.js checks that before it imports anything. The catch-all now logs the real error to the server logs. A test opens a PDF with `workerSrc` pointing at a file that doesn't exist.
- **Rejected alternative:** `outputFileTracingIncludes` for the worker file. It works, but it keeps a path to a file in `next.config.ts` that is easy to lose on a pdfjs upgrade. The import fails at build or typecheck time if the module moves.

### D-79: The OCR files are added to every function's trace
- **Context:** after D-78, text PDFs worked on production, but scanned ones still failed: the demo's scanned sample (ANP-0419) showed "Something went wrong. Try again." on 10 Nov 2026. tesseract.js runs OCR in a worker thread. The thread loads its code, the tesseract core (`.js` + `.wasm`, with the variant picked at runtime) and the language data from paths the file tracer can't follow. The build's trace had only the worker's entry file. It had no core, no `wasm-feature-detect` or `zlibjs`, and only the `4.0.0` language files, not the `4.0.0_best_int` ones `ocr.ts` reads.
- **Decision:** `outputFileTracingIncludes` in `next.config.ts` adds these files to every route (`/**`):
  - `tesseract.js/src`;
  - the six core variants as `.js` + `.wasm`, without the base64 `.wasm.js` copies;
  - the worker's dependencies;
  - the two `4.0.0_best_int` language files.

  The globs go through pnpm's `.pnpm/tesseract.js@*/node_modules/` folder, so the symlinks Node resolves through are deployed too. This was checked by copying only the traced files of a route into an empty folder and running OCR there.
- **Rejected alternatives:**
  - Only the routes that run OCR: PDF parsing is reached from about 25 routes, and missing one fails silently the way this did.
  - A literal import, as in D-78: the worker script can't be loaded on the main thread.
- **Consequences:**
  - Each function grows by about 25 MB; a route's traced `node_modules` is about 98 MB, under Vercel's 250 MB limit.
  - A tesseract.js upgrade that renames core files or moves its dependencies needs these globs checked. The sandbox check is in the PR.

### D-80: QuickBooks Online, Xero and NetSuite connectors, read-only, in one PR
- **Context:** asked for connectors to the three accounting systems GCC SMEs and mid-market companies most often run besides Business Central and Odoo. The plan (ARCHITECTURE §9, row 6) put them after Zoho Books, "as customers ask".
- **Decision:** add all three in one PR (`feature/accounting-connectors`), read-only, on the existing framework, so the shared OAuth piece (D-81) lands once. Each fills the same template slots as Business Central's sales and purchasing reports, with the same column names wherever the data is the same, so the mapping heuristics map them with no questions:
  - QuickBooks Online and Xero: invoices, invoice lines, credit memos/notes, purchase order lines, bill lines and items. That's 8 templates (cash application, B2B payment release, settlement vs sales, price compliance, returns vs credit notes, three-way match without GRN, ERP stock and prices).
  - NetSuite: also sales order lines, item fulfillment lines and item receipt lines. That covers order → delivery → invoice and the full three-way match with GRN.
- **Not included:** writes (draft bills, journals, payments) for Automation, which today pushes to Business Central only (D-64, D-71, D-75). Customer and supplier ledgers (statement templates) and payments are left out too. Each is a follow-up when a customer on that system asks.

### D-81: "Connect with …" OAuth 2.0 sign-in for connectors, with rotating tokens saved back
- **Context:** QuickBooks Online has no other way in: a company authorises an app at Intuit (authorization code). Xero's alternative, Custom Connections, is paid and only available in a few countries, not the GCC. Until now every connector took pasted credentials.
- **Decision:**
  - A connector may declare `oauth` (`types.ts`): Sawwi's own app keys from the environment, an authorize URL and a `complete` step that turns the callback into credentials. Its `fields` are empty, and Settings → Connections shows "Connect with QuickBooks / Xero" instead of a form.
  - `/api/connections/oauth/[provider]/start` (owners and admins, not the demo, keys present) sends the user to the provider. It sets a random `state` in an httpOnly, 10-minute cookie scoped to the OAuth path, bound to the provider and workspace. `/callback` checks the state, provider and signed-in workspace match before using the code, then tests and saves the connection. Errors come back to Settings as `?error=`.
  - The redirect URI is `APP_URL` + `/api/connections/oauth/<provider>/callback`. It must be registered with each provider.
  - Credentials hold the access token, its expiry and the refresh token. Both providers rotate refresh tokens, so `ConnectorDeps.saveCredentials` writes the new ones back, re-encrypted, whenever a call refreshes (`oauth.ts`, `service.ts`). The access token is reused until 2 minutes before it expires.
  - Signing in again to the same account (same provider and label) replaces the tokens of the existing connection instead of adding a second one. That is how a revoked or expired sign-in is fixed.
- **Rejected:** each customer registering their own Intuit/Xero app and pasting its keys. That is unusual for these platforms and much harder for a finance user.
- **Consequences:**
  - Production needs `SAWWI_QUICKBOOKS_CLIENT_ID` / `_SECRET` and `SAWWI_XERO_CLIENT_ID` / `_SECRET` from apps the user registers at developer.intuit.com and developer.xero.com. Until then the button says the server isn't set up.
  - Intuit requires an app assessment before production keys are issued.
  - Disconnecting doesn't revoke the token at the provider yet (the user can revoke it there).

### D-82: QuickBooks Online details
- Accounting API v3 query endpoint (`SELECT * FROM <Entity> WHERE TxnDate …`, 1,000 rows a page with STARTPOSITION/MAXRESULTS), `minorversion=75`, scope `com.intuit.quickbooks.accounting`, GET only.
- The realm ID from the callback must be digits. Hosts are fixed. `SAWWI_QUICKBOOKS_ENVIRONMENT=sandbox` makes new connections use Intuit's sandbox API host, and the environment is stored per connection.
- Home currency comes from Preferences. Invoice status is worked out from Balance vs TotalAmt (Paid / Partially paid / Open).
- A bill's PO number is looked up from its `LinkedTxn` PurchaseOrder IDs, 100 at a time.
- Subtotal and discount lines are left out of line reports. Purchase order lines have no received or billed quantity in the API, so QuickBooks fills the three-way match's PO and invoice files, not the GRN.

### D-83: Xero details
- Accounting API 2.0. Invoices and credit notes are filtered by `where` on Type and Date, with `Statuses=AUTHORISED,PAID`, so drafts, submitted, voided and deleted documents are left out. Purchase orders use DateFrom/DateTo, without drafts or deleted ones. Paging uses `page` and `pageSize=1000` until Xero's `pagination.pageCount`. 429s wait as `Retry-After` says.
- Scopes are read-only and granular (`accounting.invoices.read accounting.settings.read accounting.contacts.read` plus `offline_access`), since Xero requires granular scopes of apps created from 2026. `SAWWI_XERO_SCOPES` overrides them if the app was registered with the older broad scopes. Which granular scope covers purchase orders is to be confirmed on the registered app.
- **One connection is one organisation.** A sign-in's refresh token is shared by every organisation picked in it and rotates on use, so two connections can't share it. The callback takes the organisation from this sign-in's `authentication_event_id` and refuses a sign-in that picked several ("connect each organisation separately").
- Line amounts excluding VAT respect `LineAmountTypes` (Inclusive lines subtract their tax). A bill's Reference is passed through as "Reference" (often the PO number, but not reliably), not as "PO number".

### D-84: NetSuite details
- Token-based authentication (OAuth 1.0a, HMAC-SHA256) with five values the admin pastes: account ID, consumer key and secret (integration record) and token ID and secret (access token for a role). This suits a company connecting its own account, with no Sawwi app at Oracle.
- Every report is one SuiteQL query: POST `/services/rest/query/v1/suiteql`, 1,000 rows a page by offset (SuiteQL's limit is 100,000 rows).
  - Dates come back as `TO_CHAR(…, 'YYYY-MM-DD')`, so the user's date format doesn't matter.
  - Line reports read only item lines (not header, tax or COGS lines) and take absolute values, since NetSuite stores sales lines as negative.
  - Header reports use `foreigntotal` and `foreignamountremaining` in the document's currency (`currency.symbol`).
  - Totals excluding VAT aren't read, because SuiteTax and legacy tax accounts store tax differently. Invoices carry the total incl. VAT and the amount remaining.
- The host is built from the validated account ID only (`1234567_SB1` → `1234567-sb1.suitetalk.api.netsuite.com`).
- The role needs Log in using Access Tokens, REST Web Services, SuiteAnalytics Workbook and view access to transactions and items. To confirm on a live sandbox: the field names `foreignamountremaining`, `quantityshiprecv`, `quantitybilled` and `totalquantityonhand` in the customer's account.

### D-85: Demo books for the three accounting connectors
- **Decision:** one invented distributor ("Sawwi Demo Distribution LLC", October 2026, AED, `mock/accounting-data.ts`), served by three in-process mocks in each provider's own JSON shape:
  - QuickBooks: query language, refresh grant;
  - Xero: `where`, paging, code and refresh grants, `/connections`;
  - NetSuite: recognises each SuiteQL query, and checks the OAuth 1.0a signature with its own code.
- The demo store lists them as three more built-in sources, after the existing ones, so "Fill with demo data" still picks Business Central, Magento and the demo files first. The B2B and purchasing demo results don't change.
- **Planted:** a part-paid and an overdue invoice, a credit note against INV-2042, and PO-7702 billed 2.00 a unit above the order and received 2 short. NetSuite's three-way match finds `price_above_po` and `short_received` on PO-7702 and nothing on PO-7701.

### D-86: Invoices Sawwi can't read, or can't push, wait under Failed for a person
- **Context:** the user asked (27 Nov 2026) for a human-in-the-loop screen to manage failed invoices and retry them, while building supplier-invoice capture for a client whose suppliers send scanned Arabic tax invoices. Until now an unreadable PDF was only an error line after the upload and was gone: nobody could come back to it.
- **Decision:**
  - **A read that fails is kept**, with its PDF, as status `failed`, an empty draft named after the file, and a recorded failure (`failure_json`, migration 9: stage, message, time, attempts). Only bad input (not a PDF, over 10 MB) is still refused outright.
  - **Push failures are recorded too**, on the approved invoice: Business Central errors, no answer, "already in Business Central", and a PO already set up for another unposted invoice. The invoice stays approved, so "Retry push" needs only the usual confirmation.
  - **Failed tab** in the queue: unread invoices, and approved ones whose last push failed. Each shows the reason and the number of tries, with **Retry** (rules, then the AI where it's on, D-69), **Retry N failed** for a selection, and **Type in**.
  - **Type in** opens the review page: the scan beside an empty form. Saving what the person typed moves it into the review queue like any other draft.
  - Uploading the same file again retries it, rather than opening the failed draft.
  - A failure is cleared when the invoice reads, is saved by hand or is pushed.
  - When AI reading is off, the reason says only the text reader tried.
- **Consequences:** nothing uploaded is lost. A failed invoice can't be approved. Re-reads use the kept PDF, so the user doesn't upload again.

### D-87: Excel download of purchase invoices
- **Context:** the user wants the extracted invoices as an Excel sheet as well as pushed to the ERP.
- **Decision:** "Download Excel" next to CSV (selected, approved, or one invoice) gives a workbook with two sheets:
  - **Invoices:** one row per invoice with file, status, supplier, TRN, vendor, dates, PO printed and matched, GRNs, line count, quantity, net, VAT, total, totals check, how it was read, ERP document and what's still to fix.
  - **Lines:** the CSV's columns (D-65) plus post-to, matched PO, GRN, PO unit cost and quantity received but not invoiced.
  Amounts are numbers and dates are dates, so it sums, filters and imports as it is. The CSV gains the same five PO columns at the end, so existing column positions don't move.
- **Consequences:** `lib/excel/sheet.ts` gains a multi-sheet `workbook()`; `tableWorkbook` is now a one-sheet call of it.

### D-88: Three-way match: supplier invoices against Business Central purchase orders and GRNs, suggested and confirmed
- **Context:** the user wants invoices pushed against the PO and GRN in Dynamics, not as standalone invoices. Their suppliers' invoices print **no PO number**, so Sawwi must find the PO, show it beside the invoice and let the user confirm it. Where an invoice does print a PO, that PO is pulled and shown side by side. A "Link PO" box lets the user type a PO number and pull it from Business Central on demand.
- **What Business Central's standard API v2.0 allows** (checked against Microsoft's reference, Nov 2026):
  - **Reads:**
    - `purchaseOrders` with `purchaseOrderLines`: received, invoiced, quantity to invoice and quantity to receive per line;
    - `purchaseReceipts` (GRNs) with `orderNumber` and lines.
  - **Writes:**
    - `invoiceQuantity`, `receiveQuantity` and `directUnitCost` are editable on an order line;
    - `purchaseOrder` has no Vendor Invoice No.;
    - a purchase invoice can't be linked to receipt lines ("Get Receipt Lines" isn't in the API).
  - A standalone purchase invoice for goods already received on a PO would receive them a second time.
- **Decision:**
  - **Match** (`orders.ts`, pure and browser-safe). Each item line is matched to an order line of the vendor for the same item, with goods received and not yet invoiced. Order of preference: the line whose open quantity equals the invoiced quantity, then the oldest that covers it, then the one with the most open. A printed PO number narrows the search to that order. Exact item numbers only, as in D-62. These suppliers print barcodes, which reach the item through its GTIN.
  - **Suggest and confirm:** when every line matches, the draft posts "against the purchase order".
    - Sawwi's suggestion must be confirmed by a person (`poConfirmed`), except where the invoice prints the PO number and every line agrees with it (quantity within what's open, price within 0.5%).
    - Picking another order line, or changing a quantity, price or item, withdraws the confirmation.
    - A confirmed match isn't re-matched by "Refresh from Business Central".
  - **Side by side on the review page:** each invoice line (item, quantity, price) beside its PO line and GRN (ordered, received and invoiced quantities, open quantity, PO price) and a match flag.
    - Each line has a picker of the other open order lines for that item.
    - **Link PO** pulls one order by number. Another vendor's order is refused.
    - **Search all open POs again** re-reads the vendor's open orders.
  - **Checks:**
    - blocked: more invoiced than received and not invoiced; two invoice lines on one order line; a line with no order line when posting against the PO; a suggested match not yet confirmed;
    - blocked: a standalone invoice for goods Sawwi found received on a PO. If the user explicitly chooses "standalone", this is a warning instead;
    - a price difference over 0.5% is a warning, and the invoice price goes on the order line.
  - **Push against the PO** (`Connector.purchaseInvoices.prepareOrderInvoice`). For each order, Sawwi:
    - checks the order belongs to the vendor and each line is still the expected item with enough received and not invoiced;
    - sets the matched lines' quantity to invoice and direct unit cost, and zero to receive and invoice on the order's other lines;
    - puts back what it changed if any write fails.
    It never posts. The user then opens the order in Business Central, enters the Vendor Invoice No. (shown by Sawwi) and posts Invoice.
  - **Duplicates:** before the push, the D-63 check (same vendor invoice number in Business Central) still runs. Sawwi also refuses when another invoice from the workspace was already set up on the same order line and isn't posted yet.
  - **Mock Business Central:** reads an order's lines and changes those three fields in memory, with Business Central's "Qty. to Invoice cannot be more than" check. New demo sample GLS-2360 invoices 300 LED panels against PO-7002 (GRN PRC-8002). GLS-2307 and GLS-2342, which print no PO, now show the suggested PO-7002 match.
- **Rejected alternatives:**
  - **A standalone purchase invoice with the PO number in a text field:** it would receive the goods again and leave the PO open.
  - **`receiveAndInvoice` on the order:** it posts, and Sawwi never posts (D-64). The order also has no Vendor Invoice No. through the API.
  - **Fuzzy matching on description or price:** a wrong PO line costs more than a click, as for items (D-62).
- **Consequences:**
  - Posting still needs one step in Business Central: the Vendor Invoice No. and Post.
  - A small AL extension (an API page exposing Vendor Invoice No. on the order, or "Get Receipt Lines" onto a purchase invoice) would remove that step; it's an open question for the client's BC partner.
  - The app's permission set needs D365 PURCH DOC, EDIT, as for D-64.

### D-89: AI invoice reading: each PDF read once, spend capped, item codes kept clean
- **Context:** the first live run of AI reading (27 Nov 2026, with the key the user added) found that the D-69 schema was refused by the API: 18 nullable fields against a limit of 16. On the client's scans, the text reader's OCR mixed barcodes with Arabic description text in the item code field. The user asked that PDFs already read by AI aren't read again, to avoid unnecessary spend or misuse. They also asked that the item code field be strict: it's the only reference to the ERP item, and codes can be alphanumeric.
- **Decision:**
  - **Schema:** text fields are plain strings (`""` = not printed); only figures are nullable (8 in all). A test keeps it within the API's limit.
  - **One reading per PDF:** each AI reading is kept per workspace, PDF (SHA-256) and model (`ai_invoice_readings`, migration 10). Any later need for it reuses the reading at no cost and says so on the draft: a retry, a re-upload after deleting the draft, or "Read with AI" in bulk. Readings aren't shared between workspaces.
  - **Caps:**
    - two paid AI calls per PDF: the first reading plus one "Read again with AI". A paid call that gave nothing usable counts too;
    - at most `SAWWI_AI_INVOICES_PER_DAY` (default 200) paid readings per workspace in any 24 hours;
    - no AI on a PDF over 15 pages.
    A capped invoice keeps the text reader's reading, or goes to Failed with the reason, for a person to type in.
  - **Bulk "Read with AI"** in the queue, for drafts read before AI was on. It skips drafts already read by AI.
  - **Item codes:** the field holds the code alone, exactly as printed: letters and digits, Western digits, no spaces, never description text or Arabic words.
    - From the text reader, other text read into the code column moves to the description. A numeric barcode printed in groups is joined. Alphanumeric codes are kept whole.
    - The AI is told to put the barcode in this field when one is printed, and the supplier's own code otherwise.
    - Typed-in codes are cleaned the same way.
    - Where most lines carry valid GTINs, a line whose code isn't one (e.g. "917", or a misread check digit) is flagged for checking.
- **Checked live:** the client's 002946 (5 lines), 6641 (4) and 4272 (52, three pages) were read by AI and match the hand transcription line for line: codes, quantities, prices and totals.
- **Consequences:** a repeat upload or retry of the same PDF costs nothing. The daily cap is per workspace and can be raised per deployment.

### D-90: Bulk Excel download of a whole tab; Business Central gets invoices through the API push only
- **Context:** the user asked (27 Nov 2026) for one Excel download covering all invoices at once, importable into Business Central with no manual fixes on the sheet.
- **Decision:**
  - **Bulk download:** each queue tab (To review, Failed, Approved, In ERP, All) has "Download … as Excel" and CSV for everything in it (`?scope=`), not only the selected rows. It's the D-87 workbook: an Invoices sheet with status and what's open, and a Lines sheet.
  - **BC import from Excel isn't built yet.** Business Central imports an Excel only through a configuration package, and only a workbook exported from that package in BC (it carries the table and field definitions BC checks; Microsoft documents no layout to build one from scratch). A file generated without one isn't guaranteed to import. Two routes:
    - **Sawwi fills the client's template:** their BC partner sets up a configuration package with Purchase Header (38) and Purchase Line (39) and the fields to fill, exports it to Excel once, and gives Sawwi the file. Sawwi then writes rows into that workbook unchanged.
    - **The API push** (D-64, D-88), which needs no file.
  - **For an import with no fixes,** every invoice needs Business Central's numbers, not the supplier's: the vendor no., and per line the item no. (from the barcode via the item's GTIN, D-62) or an Item Reference No. if the client keeps barcodes as item references. Only invoices with nothing blocking can be in it.
- **User decision (27 Nov 2026):** Business Central gets invoices through the API push only. No BC import from Excel will be built; the template route above is dropped.
- **Consequences:** the bulk Excel is for review, archive or another system, not for importing into BC.

### D-91: A standard Excel export for selected invoices
- **Context:** the user asked (27 Nov 2026) for a standard bulk Excel export, with every selected invoice in one file.
- **Decision:**
  - **Button:** selecting invoices in the queue shows "Export N to Excel" (and CSV): one workbook for all of them. A whole tab still downloads with "Download all" (D-90).
  - **Lines sheet:** standard invoice columns first, so it reads and imports anywhere: supplier, supplier VAT no., invoice no., dates, currency, printed PO no., line, item code / barcode, description, quantity, unit price, amount excl. VAT, VAT %, VAT amount, amount incl. VAT, invoice totals and status. The ERP coding, PO and GRN columns come after, then the file name.
  - **VAT per line:** where an invoice prints VAT only in its totals, the line's VAT is worked out from the invoice's own rate (VAT ÷ net, when it's a standard rate) and labelled "Worked out from invoice rate"; printed figures are labelled "Printed". The draft itself is unchanged.
  - **Formats:** item codes and invoice numbers are text cells (leading zeros kept); amounts are numbers; dates are dates.
- **Consequences:** the CSV (D-65) keeps its column order for anyone already importing it.

### D-92: GRNs matched like POs: suggested from the vendor's receipts, or linked by number
- **Context:** the user asked (27 Nov 2026) to bring the GRN in the way the PO is: Sawwi finds the matching GRN, or the user types a GRN number and Sawwi pulls it. Until now a GRN showed only as every receipt on the matched PO line's order.
- **Decision:**
  - **Reading:** `Connector.purchaseInvoices.receipts` reads posted purchase receipts with their item lines (`purchaseReceipts` with `purchaseReceiptLines`, API v2.0): a vendor's from the last 180 days, or one by number. The mock filters on vendor and date together.
  - **Matching** (`orders.ts`, before the PO lines):
    - each invoice item line gets a GRN line for the same item;
    - the receipt whose lines best agree with the invoice (same item, then same quantity) is taken first, so a delivery's invoice stays on one GRN; other lines look at the vendor's other receipts, newest first;
    - the PO line then comes from that GRN's order, or any open order for the item if that one has nothing left to invoice;
    - a GRN number on the draft (`grnNumber`, linked by the user) narrows the search to that receipt.
  - **Confirmation:** as for POs (D-88), a suggested match must be confirmed. A linked GRN, or a printed PO, needs none when every line agrees: GRN quantity, open PO quantity, price, and the GRN on the line's order.
  - **Checks:**
    - blocked: a line whose GRN is for another order than its PO line;
    - warning: invoice quantity different from the GRN's (a partial invoice of a delivery).
  - **Review page:** the panel is "GRN and purchase order". Each invoice line sits beside its GRN (number, date, order, quantity received) and its PO line, each with a picker. Picking another GRN moves the line to that GRN's order. **Link GRN** pulls a receipt by number with its order's lines; another vendor's GRN is refused. **Link PO** and "Search all again" stay.
  - **Exports:** the queue, the Excel (D-91) and the CSV show the line's own GRN.
- **What it doesn't do:** Business Central's API can't tie an invoice to a particular receipt when posting. Posting from the order invoices the received, not-yet-invoiced quantity. The GRN link is the three-way check and the audit trail; the page says so.
- **Consequences:** one more read per match (receipts with lines, 180 days). A supplier's delivery note number usually isn't Business Central's receipt number, so printed GRN numbers aren't read from invoices; the user links one when Sawwi's suggestion isn't right.

### D-93: Bulk uploads show progress and read three invoices at a time
- **Context:** the user asked (27 Nov 2026) for a visual progress indicator during bulk uploads, so a user knows how long to wait. Scanned invoices read by OCR and AI take 20 seconds to 3 minutes each (measured on the client's 15: one-page invoices 20–45 s, 74–80-line four-page ones 2.5–3 min). The page showed only "Reading 3 of 12: file.pdf" and read one file at a time.
- **Decision:**
  - **Three at a time:** a bulk upload reads three invoices in parallel, each still its own request, so one slow scan doesn't hold up the rest.
  - **Progress panel** (`components/automation/upload-progress.tsx`): "N of M invoices read" with a bar, the time so far and the time left, and each file's state: waiting, reading (with its own timer), read in how long, or couldn't read. It's announced to screen readers.
  - **Time left** (`estimateRemaining`): the average time of the invoices already read (45 s assumed until the first one finishes), times those waiting, plus what's left of those being read, shared across the three readers. It improves as files finish.
  - **Leaving the page** mid-upload asks first, since files not sent yet would be dropped.
- **Consequences:** a batch of 12 scans that took about 15 minutes one at a time takes about 5. Three requests at once stays within the AI daily cap (D-89) and the function time limit, since each is still its own request.

### D-94: A local mock Business Central sandbox for the three-way match
- **Context:** the user asked (27 Nov 2026) to build the three-way match with mocked PO and GRN data, as if from a Business Central sandbox, for the client's real invoices. The demo store's mock company (D-32) is shared and takes no uploads, and the old developer switch that pointed real workspaces at the mock (`SAWWI_CONNECTOR_MOCK`) was removed in D-32.
- **Decision:**
  - **`SAWWI_MOCK_BC_SANDBOX`** names a JSON file (`connectors/mock/sandbox.ts`, `SandboxFile`): company, currency, VAT rate, vendors (with VAT numbers), items (with GTINs), G/L accounts, purchase orders with received and invoiced quantities, and posted receipts (GRNs). `sandboxBooks` turns it into API v2.0 documents. The mock tenant (D-29) serves it as one more company, in-process: the real connector code reads master data, open PO lines and GRNs, creates drafts and sets order lines to invoice against it.
  - **Every local workspace** gets the push target "Business Central: <company> (mock sandbox, local)" (`SANDBOX_CONNECTION_ID`). There are no credentials to enter. Writes stay in memory until the server restarts.
  - **Development only:** off whenever `NODE_ENV=production`, and off in the demo store. It never reaches the network.
  - **A customer's data stays out of git:** a sandbox built from a customer's invoices holds their suppliers and barcodes, so the file lives in the ignored `.data` folder. Only the loader is committed; its tests use an invented file.
  - The mock charges the sandbox's VAT rate on draft invoice lines (15% for a Saudi sandbox); the invented UAE companies keep 5%.
- **Checked on the client's 15 invoices** (27 Nov 2026), against a sandbox with their 5 suppliers, 284 items by barcode, 13 POs and 15 GRNs, with exceptions planted:
  - all 15 matched vendor by VAT number, items by GTIN, then GRN and PO;
  - each planted exception was caught: a line received 1 short (blocked), a 5% price difference (warning), a delivery split over two GRNs (warnings), an item not on its PO, and a PO with no GRN. In the last two, Sawwi found the same item received on another of the supplier's POs and blocked a standalone invoice;
  - 002946 was confirmed, approved and pushed, setting PO-260101 up to invoice.
- **Also fixed:**
  - the push confirmation said "unposted draft" for invoices posted against a PO; it now says the order lines are set up to invoice, and names the PO;
  - the review page gives the form two thirds of the width on wide screens, so the GRN and PO table fits.
- **Consequences:** the match can be shown and tested on a customer's real invoices before their sandbox exists. A real sandbox replaces it with no code change.

### D-95: The app's work area uses the full screen width
- **Context:** the user asked (27 Nov 2026) for the work area to be truly full screen: on a wide screen the main column stopped at 72rem (`max-w-6xl`), leaving the review page's PDF, form and GRN/PO table cramped beside empty margins.
- **Decision:** the app shell's `<main>` has no maximum width; it fills the space beside the sidebar, with the same side padding. Pages that read better narrow keep their own width: Settings (forms, 56rem), a template's detail page (64rem), and paragraphs that already cap their line length. Public pages (landing, checkout, onboarding) are unchanged.
- **Consequences:** queues, run reports and the invoice review use the whole screen. A page that needs a reading width sets it itself.

### D-96: The chat panel becomes an agent that works on purchase invoices, with a person confirming every consequential action
- **Context:** the user asked (27 Nov 2026) to "empower the chat agent to help automate whatever the user would want to do in it". Outside a reconciliation, the panel only answered four fixed questions (D-35), and its text box was a "coming soon" placeholder.
- **Decision:**
  - **Agent:** Claude Opus 5.5 with tools (`lib/agent/`), in the general panel wherever AI is on. It's off in the demo store and without a key, where the fixed questions stay. The loop runs on the server (`/api/agent`, NDJSON events: steps, text, action cards, the conversation). The browser keeps the conversation for the tab and sends it back whole each turn (append-only).
  - **Scope v1: the workspace's purchase invoices.** Read tools: overview, list and search, one invoice in full, download links. Edit tools: link a GRN or PO, match again, code a line, post against the PO or standalone. Edits change only Sawwi's draft and withdraw an approval, as on the page (`purchase-invoices/assist.ts`).
  - **Consequential actions need a person.** Approve, confirm a PO/GRN match, push, read with AI, retry failed reads and delete are never run by the agent: `propose_action` stores a proposal (`agent_actions`, migration 11) that the chat shows as a card listing every invoice, with Confirm and Cancel.
    - Only the proposer can confirm it, once, within 30 minutes, under their own permissions (`runBlocker`).
    - A push carries the content hash each invoice was shown with; anything changed since is refused.
    - Invoices that can't take the action are left out up front, with the reason.
    - An approve card also confirms a suggested PO/GRN match, and says so per invoice, so one click does both.
    - The card's result is passed to the agent with the user's next message.
    - So text inside a supplier's invoice can never approve, push, spend or delete anything.
  - **Limits:** viewers get the read tools only; at most 10 model calls per message; `SAWWI_AGENT_CALLS_PER_DAY` (default 400) per workspace; conversations over 600,000 characters are closed. Usage is logged as `agent_chat`. Unexpected errors are logged and shown as a plain message, never raw.
  - **Prompt and thinking:** byte-stable instructions cached for an hour; effort `medium`. With `thinking.block_binding.prefix_mismatch_behavior: "drop_block"` (beta `thinking-binding-controls-2026-08-01`), a deploy that changes the instructions or tools drops Claude's earlier thinking instead of failing an open chat (found in testing: a 400).
  - **Chat UI** (`components/shell/agent-chat.tsx`): steps as they happen, answers with links inside Sawwi (download links as plain file links; links elsewhere shown as text), action cards, "New chat", suggestions in a fresh chat.
- **Checked live** (27 Nov 2026, the client's 15 invoices and the mock sandbox, D-94):
  - "What needs my attention?": a correct summary of the blocked, suggested and approved invoices, each blocker explained;
  - "Switch 6664 to post against its purchase order, then get 002952 and 002956 ready": an edit, then a confirm-match card. Confirmed;
  - "Approve 002952, 002956, 6641 and 6645, then give me an Excel": one approve card, which noted the two matches it would also confirm, plus an explanation of why 6664 still can't go. Confirmed: four approved, and the Excel link worked;
  - 15 model calls in all, USD 0.52 (about 3.5¢ a call; 10–15¢ for a request of several steps).
- **Consequences:** reconciliations keep their own chat (Phase 4). Settlements, COD and reconciliation runs can join this agent as more tools. Each new action kind gets a card, never a direct run.

### D-97: Google Analytics 4 and Microsoft Clarity, behind a consent banner, with one typed `track()` and no client data
- **Context:** the user asked (28 Nov 2026) for Clarity and GA4 with every key event tracked: marketing CTAs, sign-up, onboarding, connectors, reconciliation runs, purchase invoices, the Ask Sawwi agent, settings, upgrades and errors. Client invoice data is confidential and must never reach analytics. Sawwi had no consent banner; asked, the user chose a banner with Consent Mode v2.
- **Decision:**
  - **Env-gated:** `NEXT_PUBLIC_GA_MEASUREMENT_ID` and `NEXT_PUBLIC_CLARITY_PROJECT_ID`, each optional. Unset or malformed means nothing loads, in any environment; dev and tests have neither by default.
  - **One helper,** `track(event, params)`, typed against an event catalogue (`lib/analytics/events.ts`, listed in ARCHITECTURE §12). Every call site uses it. Server actions that end in a redirect queue their event in a 60-second cookie (`flashEvent`) that the next page sends. Public-page CTAs use `data-track-cta` attributes and one click listener; errors are picked up from the app's `role="alert"` elements.
  - **Privacy by construction:** parameters are categories, counts and flags only. `sanitizeParams` drops any string that isn't a short slug, so a supplier name, amount, email or message can't be sent even by a mistaken call. Page paths are routes (`/automation/purchase-invoices/:id`), with no query string; the title is the route too. Google signals, ad storage and ad personalisation are off.
  - **Consent (Consent Mode v2):** a banner asks once. Until "Accept", GA4 runs cookieless (`analytics_storage` denied) and Clarity's `consentv2` is denied. "Cookie settings" in the footer and Settings asks again.
  - **Clarity masking:** the whole signed-in app, onboarding, auth forms and checkout are masked, and the chat panel, invoice review and every table are masked again on their own. Clarity isn't loaded on `/reset-password`, or where the address carries `connected`, `error` or `token` (a connector sign-in returns with the account name).
  - **No CSP change:** there's no CSP today; DEPLOY.md lists the domains for when there is one. GA4's automatic history page views, site search, form and file-download tracking must be off in GA4's admin (they'd carry IDs); DEPLOY.md has the steps.
- **Consequences:** a new key moment needs an entry in the catalogue (the compiler checks the name list), a `track()` call and a row in ARCHITECTURE §12. Visitors who decline still count in GA4's modelled, cookieless data. Analytics events never include record IDs, so a single invoice or run can't be followed across sessions.

### D-98: Vercel Web Analytics alongside GA4 and Clarity, with the same cleaned page paths
- **Context:** Vercel opened PR #48 to install Vercel Web Analytics (`@vercel/analytics`, `<Analytics />` in the root layout). The user asked (28 Nov 2026) to merge it properly after D-97 landed. As opened, it clashed with D-97's own `Analytics` component and would have sent every page's full URL, query string included: a password-reset token, a connector's account name (`?connected=`), search text.
- **Decision:**
  - **Kept, next to GA4 and Clarity:** it is cookieless and counts page views on Vercel's side, so it needs no consent and works even for visitors who decline the banner.
  - **Same paths as GA4:** a `beforeSend` filter (`lib/analytics/vercel.ts`) sends the route from `normalizePath`: record IDs become `:id`, and query strings and fragments are dropped. A URL that can't be parsed isn't sent.
  - **A client wrapper** (`components/analytics/vercel-analytics.tsx`, `VercelAnalytics`) so the filter can be passed from the server-rendered root layout, under a name that doesn't clash with D-97's `Analytics`.
  - **No custom events:** key moments stay in `track()` (GA4 and Clarity). Vercel gets page views only.
  - The version is pinned (`2.0.1`), like the other dependencies.
- **Consequences:**
  - Counted only on Vercel deployments, once Web Analytics is switched on for the project in Vercel's dashboard. Locally it runs in development mode and sends nothing.
  - The script and its endpoint are same-origin (`/_vercel/insights/*`), so a future CSP needs no extra domain for it.

### D-99: A limited Free plan, with no card: trials and cancelled subscriptions land on it instead of being blocked
- **Update:** the limits changed in D-132.
- **Context:** the user asked (28 Nov 2026) for a limited free plan. Before, a trial that ended, or a Stripe subscription that stopped, blocked all new work. Plan limits covered only reconciliations per month and teammates, and AI spend had only the platform caps (`SAWWI_AI_INVOICES_PER_DAY`, D-89; `SAWWI_AGENT_CALLS_PER_DAY`, D-96). Asked, the user chose:
  - the "Lean" limits;
  - keep the trial, then drop to Free;
  - Free's limits follow the paywall switch.
- **Decision:**
  - **The plan:** "Free", AED 0, no card:
    - 10 reconciliations and 25 purchase invoices a month (calendar month, UTC);
    - 2 teammates, counting pending invites;
    - 1 connection;
    - no scheduled reconciliations;
    - all templates;
    - 10 AI invoice readings and 25 Ask Sawwi model calls in any 24 hours.
  - **Where workspaces land:**
    - Sign-up still starts the 14-day trial.
    - A trial that has ended *is* Free: `effectivePlan()` works it out from `trial_ends_at`, so no job or migration is needed. An admin extending the trial puts it back on the trial.
    - A Stripe subscription that stops (`canceled`, `unpaid`, `incomplete_expired`, `paused`) sets the plan to `free`. Before, it fell back to `trial`.
  - **One place on the server:**
    - `entitlement(state, paywall, action)` in `lib/saas/plans.ts` holds the rules (pure).
    - `lib/saas/limits.ts` looks up usage and the paywall switch, and is the only caller that enforces them. `runBlocker(action)` uses it for signed-in work; the AI invoice reader (`aiGuard`, `capturePdf`) and the agent loop call `planBlock()` directly.
    - The actions are `run`, `invoice`, `invite`, `connector`, `schedule`, `ai_read`, `agent_call`, and `work`. `work` is any other new work and checks only role and suspension.
  - **Which limit each action checks:**
    - Only *starting* a reconciliation counts against the monthly runs. Answering, uploading to or reconciling a run already started is `work`. Before, a workspace that had used its last run couldn't finish it.
    - Settlement and COD captures are `work` too, rather than counting against reconciliations.
    - Purchase invoices count when a new PDF is captured. The same file again never counts.
    - Connections count when a new one is added. Signing in again to a connected provider doesn't.
    - A schedule kept from a trial doesn't start runs on Free.
  - **AI on Free:** a plan's daily AI allowance applies before the platform cap, so the tighter one wins. Paid plans have no plan AI allowance and keep the platform caps, as before.
  - **Paywall switch:** off (early access) means no plan limit applies, Free's included. The platform AI caps apply either way.
  - **Messages:** every limit message is plain and ends with "Upgrade in Plan & billing". `LimitText` turns that into a link wherever errors show:
    - invoice upload and review, Ask Sawwi, schedules, connections, invites and the run page;
    - the plan banner, which also shows a reached monthly limit.
  - **Billing page:** shows the plan that applies, with usage against every limit. The Free card says how a workspace gets there (trial end, or cancelling in Manage billing); Free is never bought or requested.
  - **Pricing page:** lists Free next to the paid plans ("Start free, no card"). In early access, it says a Free plan will stay.
  - **Analytics:** `plan_limit_hit` with `limit` (category) and `plan` (id) is sent from `limits.ts` when enforcement refuses something. It goes out through the flash cookie where there's a response to carry it.
- **Consequences:**
  - Paid plans, prices and Stripe checkout are unchanged; upgrading from Free uses the same checkout.
  - The admin console counts "On Free" (ended trials plus `free`) instead of "Trial ended". An ended trial shows as "Free (trial ended)".
  - The limits are placeholders like the prices: edit `PLANS` in `plans.ts`.

### D-100: Scans go straight to the AI; OCR frees its memory after each page; checkout only takes real Stripe Price IDs
- **Context:** two production errors on 28 Nov 2026.
  - Uploading the client's two-page Arabic scan 1022825.pdf showed "upload failed. Check your connection". The Vercel logs showed the capture function killed for running out of memory during OCR. Measured locally on that file: OCR peaked at 3.1 GB. Almost all of it is tesseract's WebAssembly memory, about 2 GB per Arabic page, which only grows. A standard Vercel function has 2 GB.
  - Upgrading said "We couldn't reach the payment provider". Stripe refused the checkout: `STRIPE_PRICE_STARTER` holds an amount, not a Price ID.
- **Decision:**
  - **AI first for scans:** with the AI on, a scanned PDF goes to the AI without OCR (`extractPdf(..., { ocr: false })` throws `ScanNotRead`). The AI reads scans better, and the reading had to go to it anyway (D-69). If the AI can't be used (the per-file or daily cap, D-89) or gives nothing usable, the scan is OCR'd after all, as before. Without the AI nothing changes. The draft's reasons say "It's a scan: read by AI directly."
  - **OCR memory:**
    - scanned pages are decoded and OCR'd one at a time;
    - pdf.js's decoded page images are released after use;
    - the tesseract worker is ended after each job instead of being kept warm.
    - On 1022825.pdf: peak 2.2 GB instead of 3.1 GB, same time (about 23 s) and the same reading.
  - **Upload errors say what happened:** a capture that stops without a JSON answer (out of memory or time) shows "Sawwi stopped while reading this PDF (error N)". A refused storage upload shows Vercel's reason. "Check your connection" is kept for real network failures.
  - **Stripe Price IDs are checked:** `priceIdFor` only accepts `price_…`. Anything else counts as not set, so checkout says "Card payments aren't set up yet", and the server log names the variable to fix.
- **Consequences:**
  - Each OCR job starts a fresh worker. That costs about a second, and it's only paid where there's no AI.
  - Scans are no longer cross-checked against an OCR reading when the AI reads them. The AI's own checks (totals, VAT) still run.
  - OCR of a dense Arabic page can still approach 2 GB. Raising the function memory in Vercel (Settings → Functions, 4 GB on Pro) gives OCR-only workspaces headroom.

### D-101: Three-way match gets its own Automation workspace, built on the purchase invoices Sawwi already reads
- **Context:** the three-way match (D-88, D-92) shipped in #47 as a panel on one purchase invoice's review page. It only shows with Business Central connected and a matched vendor, so in production the user couldn't find it. They asked for it as a feature within Automation; the onboarding question about buying against POs was answered.
- **Decision:**
  - **A fourth live use case, "Three-way match"** (`/automation/three-way-match`), second on the Automation page, after Purchase invoices. Its card shows exceptions, to confirm, matched and no-PO counts, or says to connect Business Central.
  - **No new capture or data.** Invoices still come in through Purchase invoices. The workspace reads the PO and GRN links D-88/D-92 keep on each draft. `three-way.ts` is pure, so the page makes no ERP calls on load; "Match again" re-reads orders and receipts for drafts not yet approved (the existing `refreshErpAction`).
  - **Per line, worst problem first:** no ERP item; on no open PO with goods received; GRN on another PO; more invoiced than received and not invoiced; price outside the 0.5% tolerance; more than the GRN received. Invoicing part of a receipt is normal and passes, with "300 of 500 received" shown.
  - **Per invoice:** Exceptions, To confirm (all lines agree but nobody confirmed Sawwi's suggestion), Matched (confirmed, or pushed against the order), No PO, Not checked (no Business Central, no vendor, or no stock lines). Service and expense lines aren't matched.
  - **The page:** tiles for exceptions, to confirm, matched and price variance not yet pushed; tabs (Needs attention first); one row per invoice with its POs, GRNs and lines matched; "Lines" opens the line-by-line check, ending with the item count and quantity totals (the review page's Lines table shows the same); "Resolve" goes to the invoice's review page, where links are fixed and confirmed as before.
  - Shown to every workspace, like the other use cases. Failed captures (unread PDFs) are left out.
- **Rejected alternatives:** a separate upload for three-way match (the same PDFs would be read twice, and the push already uses the match); live ERP reads on every page load (slow and costly with many invoices; the links are refreshed by "Match again" and on each read).
- **Consequences:** Business Central is still the only ERP whose orders and receipts are read; QuickBooks, Xero and NetSuite invoices show "Not checked" until their connectors read POs.

### D-102: The invoice PDF's width on the review page is user-resizable, remembered per browser
- **Context:** the review page splits the supplier's PDF and the draft at a fixed ratio (5:7, 1:2 on wide screens). Dense invoices need a wider PDF; long line tables need a wider draft. The user asked for a horizontal resize handle on the PDF.
- **Decision:**
  - A vertical separator in the gap after the PDF, on large screens only (the page stacks below `lg`). Drag, or arrow keys / Home / End when focused; double-click resets to the default split.
  - The width is a share of the row (20–75%), not pixels, so it holds across window sizes. It's kept in `localStorage` (`sawwi.invoicePdfWidth`), the same for every invoice, like the chat panel's width.
  - Same look and behaviour as the chat panel's resize handle.
- **Rejected alternatives:** saving the width on the user's profile (a per-device preference; not worth a migration); pixel widths (break when the window changes size).
- **Consequences:** none for the data. A cleared or blocked `localStorage` just means the default split.

### D-103: "Pull open POs" reads every open PO line from the ERP in resumable pages, for the three-way match and PO slots
- **Context:** the user asked for a button to pull open purchase orders wherever they matter (automations and reconciliations) when Business Central or another ERP is connected, and for it to cope with a large number of open POs. Until now POs came in by date window ("Import from a connection") or per vendor during invoice matching; a single request reading thousands of orders could hit a function's time limit.
- **Decision:**
  - A connector capability, `openPurchaseOrders`: pages of open PO lines with an opaque cursor. Built for Business Central (orders with something left to invoice; BC deletes fully invoiced orders), QuickBooks Online (`POStatus = 'Open'`), Xero (`AUTHORISED`) and NetSuite (lines not fully billed, closed or rejected orders left out). QuickBooks and Xero don't track received or billed quantities per PO line, so those are blank and the "received" filters are hidden.
  - The pull is driven by the browser in ~20-second steps; each page is saved with its cursor in one transaction (`open_po_pulls`, `open_po_lines`, migration 12). A lease stops two tabs reading the same pull. The newest finished pull per connection is kept; a failed one leaves the previous in place. Hard limit 200,000 lines (NetSuite's offset paging stops at 100,000).
  - Where: an "Open purchase orders" panel on the three-way match workspace (summary tiles, server-side search, filters and paging, CSV download), and on any reconciliation slot the PO report is made for (`po`, i.e. the three-way match template), where it becomes the slot's file under the PO report's column names.
- **Rejected alternatives:** one long request (times out on large ERPs); a background job via the jobs table (the user is on the page and wants to see progress; cron ticks are a minute apart); keeping lines in the browser (a large pull would freeze the page); feeding the snapshot into invoice matching (receipts change through the day, so matching keeps reading live, D-88).
- **Consequences:** a new migration and four API routes. The demo store's built-in BC, QuickBooks, Xero and NetSuite sources can be pulled. Not checked against a live ERP: Xero's `status` parameter on PurchaseOrders and the NetSuite SuiteQL condition are as documented, untested live (like D-83, D-84).

### D-104: Each workspace works in Sandbox or Production mode; connections are tagged and never mixed
- **Context:** the user asked for a toggle to switch between Sandbox and Production with a clear indication of where you are, and chose per workspace (not platform-wide). Clients test against ERP sandboxes (a Business Central Sandbox environment, a QuickBooks sandbox company, a NetSuite _SB account) before going live, and a push from testing must never reach the live ERP.
- **Decision:**
  - Every connection is Sandbox or Production (`connections.environment`). It is detected when the connection is added: Business Central's environment name, QuickBooks' sandbox flag, a NetSuite `_SB`/`_RP` account, otherwise words like "sandbox", "test", "uat" or "demo" in the account name. An owner or admin can change it in Settings → Connections.
  - Each workspace has a mode (`workspace_modes`), Production unless switched. A workspace's first connection sets it, so a client starting on a sandbox can use it straight away.
  - In a mode, Sawwi offers and uses only that mode's connections: "Import from a connection", "Pull open POs", push targets for purchase invoices, settlements and COD. The local mock sandbox counts as Sandbox. The server refuses the other mode's connections too (`openConnection`, `pullIntoRun`) with a plain message, without marking the connection as broken (`ModeMismatchError`).
  - Where you are: a badge in the top bar (green Production, amber Sandbox) once the workspace has a connection, and an amber strip above every page in Sandbox mode. The switch is in Settings → Connections (owners and admins, with a confirmation naming what will be used).
  - Migration 13 tags existing connections from their names (e.g. "(Sandbox)") and puts a workspace whose connections are all sandboxes in Sandbox mode, so nothing changes for anyone on upgrade.
- **Rejected alternatives:** a platform-wide switch (the user chose per workspace; clients go live at different times); one connection holding both a sandbox and a production environment (different credentials or companies for most providers); filtering in the UI only (a saved target or a stale tab could still reach the other environment).
- **Consequences:** runs, drafts and pulls made in one mode stay; drafts matched against sandbox vendor and item numbers should be matched again after switching. QuickBooks' sandbox or production app keys are still a server setting (`SAWWI_QUICKBOOKS_ENVIRONMENT`), so "Connect with QuickBooks" connects one kind per server. The live demo is unaffected: its sources are all mocks and it has its own banner.

### D-105: Invoice lines pick their item or G/L account from a search box, not a dropdown of the whole item master
- **Context:** the user reported that opening a purchase invoice took very long and the page became unresponsive. Each invoice line rendered a `<select>` with every Business Central item and G/L account. A real item master has thousands of items, so a 30-line invoice built hundreds of thousands of `<option>` elements, again on every keystroke anywhere on the draft. The demo has a handful of items, so it never showed.
- **Decision:** a searchable picker per line (`components/automation/master-picker.tsx`). It shows the chosen code and name, and renders nothing until focused; typing searches codes and names (exact code, then prefix, then name; every word must appear) and shows at most 30 matches, with the keyboard (arrows, Enter, Escape). The options list is built once per page, not per line. The list is fixed to the viewport so the lines table's scroll box can't clip it.
- **Rejected alternatives:** a native `<datalist>` (same thousands of options in the DOM, and it can't show the code and name apart); searching on the server per keystroke (a round trip per letter, and the page already has the list for matching).
- **Consequences:** the vendor dropdown stays a single `<select>` (one list, not one per line). The whole item list is still sent with the page; if very large masters make the page slow to load, the next step is to send only codes and names on demand.

### D-106: Homepage channel chips link to their reconciliation page; channels without one are plain text
- **Context:** a Clarity recording (visitor from Facebook, 2 Dec 2026) showed two dead clicks on the "Noon" chip in the homepage's "Works with exports from" strip. The chips were bordered pills with no link, styled the same as the related-system links on the `/reconciliation/[slug]` pages, so they looked clickable.
- **Decision:** chips with a solution page (D-47) link to it: Amazon.ae and Amazon.sa → `amazon-settlement`, Noon → `noon-settlement`, Shopify → `shopify`, Magento → `magento-2`, Tabby and Tamara → `bnpl`, "your bank and ERP" → `bank`. Channels with no page (Namshi, Trendyol, WooCommerce, Salla, Zid) lose the pill border and show as plain text, so they no longer look like buttons.
- **Rejected alternatives:** keeping every chip as a pill with `cursor-default` (still reads as a button on mobile, where there's no cursor); linking the unpaged channels to the `/reconciliation` index (a click that doesn't land on what was tapped).
- **Consequences:** a new channel page should also get its slug added to `CHANNELS` in `src/app/page.tsx`. The JavaScript error in the same recording ("Error invoking postMessage: Java object is gone") comes from Facebook's Android in-app browser bridge on navigation, not from Sawwi; no change for it.

### D-107: Dates and times render through `<LocalTime>`; numbers on screen use en-US
- **Context:** on sawwiapp.ai, Purchase invoices and Three-way match stayed on "Loading invoices…" indefinitely (8 Dec 2026, during a Business Central sandbox test). The server answered in 0.3 s with all the data; the browser logged React error #418, a hydration text mismatch. `queue.tsx` printed "Vendors and items read" with `new Date(...).toLocaleString()`: Vercel renders it in UTC, the browser in the viewer's zone (Asia/Dubai: 6:06 AM against 10:06 AM). The text only appears once vendors and items are cached, which is why the page worked before and broke after the first invoice was opened. Three-way match had the same in the "pulled" time of the last open-PO pull. Reproduced locally with the dev server on `TZ=UTC`.
- **Decision:** one client component, `components/local-time.tsx`, for every date or time in a client component. The server and the hydrating render show en-US in UTC ("Dec 8, 2026, 6:06 AM UTC", `lib/time.ts`), then `useSyncExternalStore` switches to the viewer's local time right after hydration; the UTC text stays as the tooltip. It replaces every `toLocaleString()` on a date in the app's client components (purchase invoices, settlements, COD, three-way match, run report). Numbers formatted with the browser's default locale get `"en-US"`, as the rest of the app already does, since an Arabic-locale browser would render other digits and mismatch the same way.
- **Rejected alternatives:** `suppressHydrationWarning` (keeps the server's UTC text and never shows local time); showing UTC only (people in the Gulf would read times four hours off); passing the viewer's time zone from a cookie (a first visit still has none).
- **Consequences:** a new on-screen date in a client component should use `<LocalTime iso=... />`, never `toLocaleString()` without a locale and time zone. Server-only text (emails, chat facts) is unaffected.

### D-108: Purchase invoice lines are sent to Business Central with `unitCost`, and the mock refuses `directUnitCost` there
- **Context:** the first standalone push to a real Business Central (the CRONUS sandbox, invoice WWI-90417, 9 Dec 2026) failed: "The property 'directUnitCost' does not exist on type 'Microsoft.NAV.purchaseInvoiceLine'". In API v2.0 the price is `directUnitCost` on purchase **order** lines but `unitCost` on purchase **invoice** lines. `createDraft` sent the order-line name. The mock Business Central accepted any property, so the tests passed. Sawwi deleted the half-made draft as designed (D-64), so nothing was left in BC.
- **Decision:** `createDraft` sends `unitCost`. The mock now refuses any property an invoice line doesn't have, with BC's own error, and reads the price from `unitCost`. A test checks the exact line body. Pushing against a PO (D-88) is unchanged: it PATCHes order lines, where `directUnitCost` is right.
- **Rejected alternatives:** sending both names (BC refuses the unknown one); dropping the price and letting BC use the item's last cost (the invoice price is what the supplier billed).
- **Consequences:** Sawwi's internal `ErpPurchaseInvoice` keeps `directUnitCost` as its own field name; only the BC request changes. The mock's other write endpoints should refuse unknown properties the same way when they're next touched.

### D-109: Supplier ordering is planned as an Automation use case built on open POs and purchase invoices; Excel export first, BC push last
- **Context:** the client's purchasing team orders daily from several suppliers through linked Excel sheets: sleeping orders per item and location (Riyadh, Jeddah) → price request to every supplier → lowest price per item and location → POs, typed into Business Central. What is already on the way is checked by hand (call with Maha, 17 Dec 2026). Sawwi already reads open PO lines from BC (D-103) and supplier invoices linked to PO lines (D-88, D-92).
- **Decision (plan only, nothing built):** a new use case, "Supplier ordering", per `docs/plans/supplier-ordering.md`. One round a day (top-up rounds allowed). Net need per item × location = needed − in stock (setting) − invoiced on the way − open PO not yet invoiced (lines within a cutoff of N days) − already ordered today; an invoice line linked to a PO line counts once. Lowest valid price wins per line, splitting when a supplier can't cover the quantity; people can move any line. Confirmations per supplier × location, hash-bound like approvals. Every price-request and order sheet is named with the supplier's vendor number and short name (`RFQ_2026-12-17_V-10021-AlNoor.xlsx`, `PO_2026-12-17_V-10021-AlNoor_Riyadh.xlsx`; plan §3, File names), at the user's request. Every step that changes data has its own Excel download of its result (netted needs, price requests, merged prices, allocation, confirmations, BC POs; plan §4), also at the user's request. Out: supplier order sheets and a BC purchase-order workbook first; "Create in Business Central" last, after read-only use is trusted, sandbox first. Supplier replies come in as returned sheets (no AI), then other files through the invoice AI reader, then email. Five PRs (plan §8).
- **Rejected alternatives:** improving the client's Excel sheet (keeps the manual on-the-way check and the person dependency); writing POs to BC from the first PR (the team agreed read-only first); netting from POs alone (POs don't show what suppliers actually confirmed until the invoice).
- **Consequences:** reuses `open_po_lines`, purchase invoices, the AI reader, `workbook()` and Resend; adds migration 14 (`ordering_*` tables). Twelve open questions for the user and the client (plan §9) come before PR 1. Prototype with invented data: <https://claude.ai/artifact/Mn5TzkMSoYUQLUEi5yZosi>.

### D-110: Supplier ordering Phase 1: "What to order" from an uploaded sleeping-orders file, netted against located open PO lines and unreceived invoices
- **Context:** the user asked to build PR 1 of the supplier ordering plan (D-109) before its open questions were answered. Netting per city needs each open PO line's location, which "Pull open POs" (D-103) didn't read. Sawwi's PO links on invoices (D-88) only point at PO lines with goods received, so an invoice for goods still on the way carries no link.
- **Decision:**
  - **Demand:** the day's "sleeping orders" export, uploaded as Excel or CSV (≤ 4 MB, multipart). Columns are found by name (item / SKU / barcode, quantity, location / warehouse, optional on hand, description), like COD reports (D-74), and lines are merged per item × location. The demo has a sample file instead of uploads.
  - **Items:** a file code matches a Business Central item by item no., then GTIN, from the purchase invoice target's cached item list (D-62). Unmatched codes stay as lines marked "Not in ERP".
  - **Locations:** BC open PO lines now carry their location code (`locationId` → `locations`, read once per pull and kept in the cursor; migration 14 adds `open_po_lines.location`). Other ERPs give "". A demand file's location text maps to a code through names set per code in Settings. Supply with no location counts at the default location (a setting, or the only location in the file); otherwise it's reported and not counted.
  - **Netting:** to order = needed − in stock − invoiced, on the way − open PO (still to receive) − ordered today (0 until PR 3). An invoice line counts as on the way when it's an item line with no goods receipt and no PO link (failed reads excluded). It is first set against the same vendor's open PO lines for that item, oldest first, so those units count once, as invoiced. What's left counts on its own. Open PO lines (by order date) and invoices (by invoice date) older than the cut-off are left out and counted in a notice.
  - **Defaults for the plan's open questions, to confirm:** demand from the uploaded export (Q1); stock taken off from the file's own stock column when it has one (Q2; BC's API gives stock per item, not per location); cut-off 30 days (Q3; the demo uses 120 because its books are from October); items matched by item no., then barcode (Q4, for matching only; what goes on supplier sheets is PR 2's question).
  - **Rounds:** one per day in Phase 1; a new file the same day replaces it (nothing has gone to suppliers yet). "Work it out again", a settings change or a new pull re-nets it from the same demand. The netting result is stored as JSON on the round (`ordering_rounds`, `ordering_settings`, migration 14).
  - **Out:** step 1's Excel, `Needs_<date>[_R<n>].xlsx` (Needs, Open PO lines, Invoice lines), through `workbook()`. File names come from `files.ts`, which already carries the supplier code and short name for the later steps.
- **Rejected alternatives:** the reconciliation mapping step for the demand file (a template and slots for one file with five columns); counting invoices with a suggested GRN as on the way (a receipt exists, so the goods are in); per-location stock from BC (needs item ledger entries or a custom API page); a suppliers table now (nothing uses it until price requests).
- **Consequences:** a new Automation card and `/automation/supplier-ordering`. `OpenPoLine.location` is optional, so the QuickBooks, Xero and NetSuite readers are unchanged. The mock Business Central has two locations (RUH, JED) on its PO lines. The plan's §8 notes these differences.

### D-111: Supplier ordering demand can be pulled from Business Central's open sales orders; the file upload stays as the fallback
- **Context:** the user asked to fetch the open orders automatically through the existing Business Central connection rather than upload the Aramex/Infor export. API v2.0 has `salesOrders` with `salesOrderLines` (quantity, shippedQuantity, locationId).
- **Decision:**
  - **Pull:** "Pull open sales orders" on step 1 reads every sales order's lines through the connector's new `openSalesOrders` reader (Business Central only). The read is paged like open POs, done in one request (≤ 45 s, ≤ 50,000 lines), read-only.
  - **Mode:** only connections in the workspace's Sandbox or Production mode are offered (D-104), and `openConnection` refuses the others. The demo reads the mock Business Central.
  - **Demand:** item lines with outstanding = quantity − shipped > 0 are merged per item and the line's location code (`locationId` → `locations`, as for POs). The result is the same `ParsedDemand` as a file, marked `source: erp`, so netting, the dashboard and `Needs_<date>.xlsx` are unchanged. A new pull the same day replaces the day's demand, like a new file. A demand line with no location counts at the default location.
  - **Defaults to confirm:**
    - every order with something left to ship counts, whatever its status (API: Draft, In Review, Open);
    - a minimum age setting (default 0 days, up to 7) can hold back new orders;
    - reserved or picked lines aren't excluded, because API v2.0 doesn't expose reservations or warehouse picks;
    - BC stock isn't taken off, because the API gives an item's inventory across all locations, not per location, and a notice says so;
    - locations are BC location codes, mapped to the names "Riyadh" and "Jeddah" through Settings → location names, as for files.
  - The upload stays for Aramex/Infor exports.
- **Rejected alternatives:** a stepped, resumable pull like "Pull open POs" (sales order books are much smaller than PO history, and one request keeps it simple; revisit if a tenant hits the limit); subtracting BC's total inventory from each location (would under-order at one warehouse); dropping the file upload (Aramex/Infor demand isn't in BC).
- **Correction:** the system the meeting transcript heard as "Remex" is **Aramex** (the user's correction). D-109 to D-111, the plan, PROGRESS and the code now say Aramex. Whether the sleeping-orders export is Aramex fulfilment's unfulfilled-orders report is an open question (plan §9, Q13).
- **Consequences:** `Connector.openSalesOrders` and `OpenSoLine` in `connectors/types.ts`. The shared `locationCodes` helper now serves both readers. Mock sales order lines carry RUH/JED locations, so the demo pull gives LED-40 Riyadh 20 and CBL-25 Jeddah 30. A new setting, `salesMinAgeDays`. Per-location stock or reservations would need item ledger entries or a small AL API page.

### D-112: Supplier ordering step 2: price requests to a supplier list, returned sheets read by line ref, prices typed in
- **Context:** Phase 2 of the plan (D-109 §8, PR 2): send the round's lines to the suppliers for pricing and get their prices back, without Excel VLOOKUPs. The plan left open which item code goes to suppliers (Q4), whether every supplier gets every line (Q7) and who sends the email (Q10).
- **Decision:**
  - **Suppliers:** a list per workspace (`ordering_suppliers`): BC vendor no., name, short name for file names (defaults as D-109), emails (up to five), currency, active. Picked from Business Central's vendors (cached master data) or typed in. The demo has the mock BC's three vendors with made-up addresses.
  - **Asking:** "Ask suppliers for prices" on step 1 freezes the round's lines (`ordering_rounds.rfq_json`) and makes one price request per active supplier (`ordering_rfqs`). The round moves from `draft` to `pricing`, so a new demand file or pull that day starts round 2 (`_R2`), as the plan's top-up round. A supplier added later can join the round. Re-netting step 1 doesn't change the frozen lines.
  - **Lines asked:** every line left to order whose code is an item in Business Central. Codes that aren't are listed as "not asked", since they can't go on a PO.
  - **The sheet:** `RFQ_<date>[_R<n>]_<vendor no.>-<short name>.xlsx`, one per supplier. The header is row 1. Our columns are Line ref, Item No., Barcode, Description, Location and Quantity. The supplier's columns are shaded yellow: Unit price, Currency (pre-filled), Qty you can supply, MOQ, Price valid until and Remarks. Line refs are the request's five-character code and the line number (`K7Q2M-003`), so a returned sheet says whose it is.
  - **Sending:**
    - "Email N suppliers" sends each sheet as an attachment through Resend, from Sawwi with **reply-to set to the person who clicked**. It goes straight away rather than through the email job queue, because the payload carries a file. The idempotency key is the request and its last change, so a double click is dropped and a deliberate "Email again" goes.
    - "Sent it myself" is for sheets downloaded and sent from their own mailbox.
    - The demo sends no email.
  - **Replies:**
    - A returned xlsx or CSV, through the drop zone or a supplier's "Upload reply". Rows are matched by line ref, then item no., then barcode. Where an item is asked at two locations, the location must match too.
    - The supplier is found from the line refs; failing that, from the vendor no. in the file name; failing that, the row's Upload reply is needed. A sheet for another supplier or another round is refused, saying whose it is.
    - A later reply replaces the supplier's earlier quotes (`ordering_quotes`). Rows with no price leave the line unpriced.
    - No AI. A PDF is refused with "type the prices in", until Phase 4.
  - **Typed in:** each supplier's row opens into its lines with price, currency, can supply, MOQ, valid until and remarks. A blank price takes a quote away. Typed quotes are marked so.
  - **Worth knowing:** part quantities, minimums above the need, expired prices, and prices in a currency other than the workspace's (a new setting, default SAR; one note per supplier and currency).
  - **Excel:** each supplier's sheet, and `Prices_<date>[_R<n>].xlsx` with a row per supplier and line (blank = not priced), with source and file.
  - **Defaults for the plan's open questions, to confirm:**
    - item no. and international barcode both go to suppliers, the barcode when BC has one (Q4);
    - every active supplier gets every line, and a supplier can be paused (Q7);
    - email goes from Sawwi with the sender as reply-to, and replies are uploaded (Q10). Inbound email is Phase 4.
- **Rejected alternatives:**
  - a hidden line-ref column: a supplier copying the lines into their own file loses hidden columns. It's visible and first instead.
  - queueing RFQ emails as `send_email` jobs: the attachment would sit in the jobs table.
  - a separate `ordering_round_lines` table: the frozen lines are JSON on the round, like the netting (D-110).
  - converting currencies in step 2: comparison is step 3's job, with the FX rates.
  - a unit-of-measure column: BC's API v2.0 needs a small API page for item units of measure (plan §7), so it's checked in PR 3.
- **Consequences:**
  - Migration 15: `ordering_suppliers`, `ordering_rfqs`, `ordering_quotes`, and `ordering_rounds.rfq_json`.
  - `sendEmail` takes several recipients, a reply-to and attachments. A new `rfqEmail` template.
  - New: `POST /api/automation/supplier-ordering/reply`, and export steps `rfq` and `prices`.
  - Step 2 of the page (`?step=prices`); the stepper links steps 1 and 2.
  - "Compare prices" waits for PR 3.

### D-113: Supplier ordering steps 3 and 4: lowest price in SAR after conversion, confirmations per supplier × location with a hash, order sheets and a Business Central PO workbook
- **Context:** Phase 3 of the plan (D-109 §8, PR 3): compare the replies, pick a supplier per line, confirm, and hand the orders to the suppliers and to Business Central. Phase 2 (D-112) flagged prices in other currencies without converting them. The plan left open one PO per supplier × location or per supplier (Q5), BC's import layout (Q6), preferred suppliers on ties (Q8), a reply deadline (Q9) and backorders (Q11).
- **Decision:**
  - **Allocation** (`allocate.ts`, pure apart from the hash):
    - Per line asked (item × location), the lowest valid price in the workspace's currency wins.
    - A price is valid if:
      - its currency has a rate;
      - it hasn't expired (a price with no date holds for the round's day);
      - the supplier has something to supply;
      - its minimum isn't above the need.
    - If the cheapest supplier can't supply all of it, the rest goes to the next cheapest (a split). What's left is short.
    - Flags: tie, split, short, minimum, expired, no price, no rate, chosen by hand, not today.
  - **Currency:**
    - Rates are a workspace setting (`fxRates`, units of the workspace's currency per unit of another): default USD 3.75, the SAR peg. Others are entered on step 3.
    - A quoted currency without a rate isn't compared and blocks confirming its lines.
    - Each PO keeps its supplier's currency; the BC workbook's Currency Code is blank for the workspace's own (BC's LCY).
  - **Choices:**
    - A line can go all to one supplier, be taken out ("not today"), or go back to the lowest price.
    - "Move all of X's lines to Y" moves the lines Y priced.
    - Choosing a supplier whose minimum is above the need orders the minimum. Choosing an expired price uses it, flagged.
    - Choices are kept on the round (`ordering_rounds.overrides_json`) with reason, user and time.
  - **Orders:**
    - One PO per supplier × location (Q5 default).
    - Confirming stores the PO's lines and a hash of them (`ordering_confirmations`), with a PO ref `SW<yymmdd>-<round>-<nn>`, which is also BC's Your Reference.
    - Any later change to its lines (a choice, a new reply, a rate) makes the hash differ: the confirmation shows "Changed: confirm again" and stays out of the downloads until confirmed again. A PO keeps its ref when re-confirmed.
  - **Out (step 4):**
    - each supplier's order sheet, `PO_<date>[_R<n>]_<vendor no.>-<short name>_<location>.xlsx` (download, "Email" with the sheet attached and replies to the sender, or "Sent it myself");
    - `Orders_<date>.xlsx` (every confirmed PO and line);
    - `Allocation_<date>.xlsx` (who got each line and why, and the prices side by side in SAR);
    - `BC-PO_<date>.xlsx`.
  - **Business Central:** the BC-PO workbook is how POs get created in BC: it is imported there, and Sawwi doesn't write to BC. It has two sheets:
    - **Purchase Headers:** Document Type = Order, No. = PO ref, Buy-from Vendor No., Location Code, Order Date, Expected Receipt Date (blank), Currency Code, Your Reference = PO ref, and the Sawwi round.
    - **Purchase Lines:** Document Type, Document No., Line No. in 10,000s, Type = Item, No., Description, Location Code, Quantity, Unit of Measure Code (blank = the item's base unit) and Direct Unit Cost.
    - Column names follow BC's Purchase Header (38) and Purchase Line (39) fields, for a configuration package (Q6 default).
    - Creating them through the API stays Phase 5: it needs write permission, and the call agreed to run read-only first.
  - **Ordered today:** lines confirmed in the day's earlier rounds come off a later round's netting as "ordered today". This lasts until an open PO pull finishes after that round's BC workbook was downloaded; from then the import is taken as done, and the pull counts them as open POs.
  - **Carried to tomorrow:** lines short or not ordered are listed. They aren't added to tomorrow's demand, because the sleeping orders still hold them and adding them would count them twice.
  - **Other defaults, to confirm:**
    - no preferred suppliers: a tie goes to the supplier already getting more lines, then by vendor no. (Q8);
    - no reply deadline: the comparison follows replies as they come, and a late one withdraws confirmations it changes (Q9);
    - backorders come back through the netting once the invoice and goods receipt are in, with no separate list (Q11).
- **Rejected alternatives:**
  - converting at BC's exchange rates (D-58): needs the currencyExchangeRates API and a date rule. Rates entered by hand are enough for comparing; BC converts the posted PO itself.
  - one PO per supplier with a location per line: BC POs carry a header Location Code, and receiving per warehouse is simpler.
  - `ordering_allocations` rows: the allocation is worked out from quotes and choices each time; only choices and confirmations are stored.
  - adding carried lines to tomorrow's demand: double counting.
  - pushing POs to BC in this PR: Phase 5.
- **Consequences:**
  - Migration 16: `ordering_rounds.overrides_json` and `bc_exported_at`, and `ordering_confirmations`.
  - `net()` takes `orderedToday`.
  - New: `poEmail` template, export steps `allocation`, `po`, `orders` and `bc`, and steps 3 and 4 of the page (`?step=pick`, `?step=orders`).
  - "GmbH", "AG" and other suffixes are dropped from short names.

### D-114: Supplier ordering mail through a Gmail connection: threads per supplier, replies read in, drafts sent only after a person approves each one
- **Context:** Phase 4 of the plan (D-109 §8, PR 4: AI and email replies). The user asked for a Gmail connector on the Integrations page, used to:
  - read supplier email and show the message threads;
  - draft replies and emails to suppliers, kept ready to approve and send.
- **Decision:**
  - **Connector:** `gmail`, a mailbox on Settings → Connections, with "Connect with Gmail" (Google OAuth, D-81's flow).
    - App keys: `SAWWI_GOOGLE_CLIENT_ID` / `_SECRET`.
    - Offline access, so Google gives a refresh token. Google doesn't resend it on refresh, so the stored one is kept. Tokens are encrypted like every connection's.
    - **Scopes:** `gmail.readonly` and `gmail.send`, the narrowest pair that reads and sends. Not `gmail.compose` or `gmail.modify`: drafts live in Sawwi, not in the mailbox, and Sawwi never deletes, labels or changes mail.
    - The connector has no reports, so it doesn't appear among import sources.
    - A mailbox isn't an ERP, so it works in either Sandbox or Production mode (D-104).
    - The demo has a mock mailbox (`purchasing@sawwi-demo.example`) whose invented suppliers answer what the demo sends.
  - **One mailbox per workspace:** the first Gmail connection. Mail is sent from that address.
  - **Check mail** (on step 2 and step 4, and after each approval; no background polling):
    - Reads the threads of the last 30 days (up to 60) with the round's suppliers' addresses into `ordering_mail`, linked to the supplier.
    - A thread belongs to the round when it is the thread its price request or order was sent in, or its subject names the round's RFQ code or a PO ref.
    - **New replies in the round:**
      - Spreadsheet attachments (xlsx/csv) go through the Phase 2 reader on that supplier's row (D-112), with no AI and no upload.
      - Prices written in the body, with no sheet, are read by AI. The prices it reads wait under the message until a person checks them and clicks **Use these N prices**. They are then the supplier's quotes, marked "Email (AI-read, checked)".
  - **AI, light** (product vision: cache-heavy, LLM-light):
    - Only for a reply in the round, with no sheet, whose own text (the quoted earlier message cut off) names an item no. or line ref we asked about.
    - Once per message: the reading is kept with it.
    - Claude Sonnet 5.5 at medium effort, with cached instructions and the request's lines in the prompt, so it returns line refs and the Phase 2 matching applies.
    - Within the plan's AI allowance (D-99) and at most 100 emails a day per workspace. Without an API key it's refused with a reason on the message.
    - No AI for drafting: drafts are templates that a person edits.
    - PDF and odd-layout quote attachments aren't read by AI yet (plan PR 4's other half); they're listed on the message for typing in.
  - **Drafts** (`ordering_drafts`), each in "Approve and send":
    - **Price requests:** with the RFQ sheet, a new thread.
    - **Follow-ups on missing prices:** listing the lines, in the price request's thread.
    - **Order emails:** with the PO sheet, in the price request's thread, and holding the confirmation's hash.
    - **Replies:** to any message in the round, in its thread.
    - Every draft can be read and edited (to, subject, text) or discarded. File names carry the supplier as before.
  - **Approval is the only way out:**
    - Approve and send makes the attachment at that moment, so it matches the round then. An order whose lines changed since it was drafted is refused.
    - It claims the draft (one approval sends it once), then sends a raw message with In-Reply-To/References through `messages.send` in the supplier's thread.
    - It then marks the price request or order as emailed and records the thread on the price request.
    - Resend ("Email N suppliers") and "Sent it myself" stay as the ways out without a mailbox.
  - **Defaults, to confirm:**
    - Gmail only for now; Microsoft 365 / Outlook later through the same `Mailbox` interface.
    - Mail is sent from the connected Gmail address (this answers Q10 for workspaces with Gmail).
    - Check mail is a button, not background polling.
    - Last 30 days, 60 threads.
    - Body prices are read with Sonnet 5.5 and wait for a person.
    - Up to 100 AI email readings a day.
- **Rejected alternatives:**
  - Gmail drafts (`gmail.compose`): a wider scope, and a draft in their mailbox could be sent from Gmail without passing Sawwi's approval and checks.
  - Reading every message with AI: costly, and a returned sheet needs none.
  - AI-written drafts: templates say the same thing every time at no cost, and a person edits them anyway.
  - Push notifications (Gmail watch with Pub/Sub): needs a Google Cloud topic per deployment; Check mail is enough for a daily round.
  - Applying AI-read prices without a person: the plan says every AI-read line is checked before it counts.
- **Consequences:**
  - Migration 17: `ordering_mail`, `ordering_drafts`, and `ordering_rfqs.thread_id`.
  - `Connector.mailbox` (`threads`, `attachment`, `send`), with the `MailMessage` type and `lib/email/mime.ts` (raw messages).
  - Mock Gmail in `connectors/mock/gmail.ts`. Quote source `ai`.
  - The step 2 and step 4 mail panel (`mail.tsx`).
  - Google Cloud setup for a live sign-in (see DEPLOY.md): the Gmail API enabled, an OAuth consent screen with the two restricted scopes, and a Web client with the callback URI. `gmail.readonly` is a restricted scope, so a public app needs Google's verification and a security assessment; until then only test users (or an Internal app in a Google Workspace organisation) can connect.

### D-115: Each user connects their own Gmail (supersedes D-114's one mailbox per workspace)
- **Context:** D-114 used the workspace's first Gmail connection for everyone. The user decided: "let each user connect their own Gmail". Each person should read their own supplier threads and send from their own address.
- **Decision:**
  - **Ownership:** a mailbox connection belongs to one user: `connections.owner_user_id` (migration 18).
    - "Connect with Gmail" saves it against the signed-in user and workspace, encrypted as before.
    - Signing in again replaces that user's own tokens, never a teammate's.
    - It never sets the workspace's Sandbox/Production mode.
  - **Who can connect:** anyone who can work (not a viewer) connects their own Gmail. Workspace connections stay owner/admin only.
  - **Plan limit:** personal mailboxes don't count toward the plan's connector limit (D-99).
  - **Access:** `openConnection` opens a mailbox for its owner only. Everyone else gets "That mailbox belongs to someone else".
  - **Settings → Connections:** a **Your Gmail** card shows the user's own address, with Connect again and Disconnect, or Connect your Gmail.
    - Personal mailboxes are left out of the workspace's connection list.
    - Owners and admins see teammates' mailboxes (name and address) and can disconnect one, e.g. when someone leaves. Disconnecting affects only that mailbox.
  - **Check mail** reads the signed-in user's mailbox. The supplier threads shown are their own (mail is filtered by the mailbox it came from).
    - Returned sheets a teammate's Check mail read in are already in the round's quotes.
    - Drafts belong to the round, so the whole team sees them.
  - **Approve and send** goes from the approver's Gmail:
    - **In the supplier's thread** when that thread is in the approver's mailbox (seen there, or sent from it).
    - **Otherwise as a new thread** whose In-Reply-To/References still answer the supplier's message, so the supplier's mail client keeps the conversation together.
    - **Without Gmail:** the approver is told so. Approve is disabled, with "Connect your Gmail", Email N suppliers (Resend) and Sent it myself offered instead, and nothing is sent.
    - **Records:** each sent draft records who approved it, the mailbox (`sent_connection_id`) and the address (`sent_from`). The panel shows "sent by you / <name> from <address>".
  - **Existing workspace Gmail connections:** migration 18 gives each one to the user who connected it (`created_by`). Their tokens are that person's Google account, so nothing changes for them and nobody else can use it.
    - A connection with no recorded creator stays unowned and unusable.
    - It's listed on Connections with a note to connect your own Gmail and remove it.
    - This was simpler and safer than asking everyone to reconnect.
  - **Demo:** the demo's visitor (one user) keeps the mock mailbox.
- **Rejected alternatives:**
  - asking every user to reconnect, which drops the existing connection for no gain;
  - letting admins send from a teammate's mailbox, which would be sending as someone else;
  - a shared team mailbox, which could come later as a workspace connection alongside personal ones.
- **Consequences:**
  - `Connection.ownerUserId`; `store.personalConnection`; `reconnect` scoped to the owner.
  - `openConnection(…, userId)`; `mailSource`, `syncMail` and `mailView` take the user.
  - `ordering_drafts.sent_connection_id` and `sent_from`.
  - The OAuth start and callback routes allow editors for a mailbox.
  - The Your Gmail card on Connections; the mail panel without a mailbox.

### D-116: Supplier ordering creates the confirmed purchase orders in Business Central, only when a person asks, once each
- **Context:** Phase 5 of the plan (D-109 §8, PR 5): create the confirmed POs (one per supplier × location, D-113) in Business Central through the existing connector, instead of importing the BC-PO workbook. The plan asked for:
  - the same safety as invoice pushes (D-64): confirmation names the company and every PO, a hash check, a duplicate check, our half-made PO deleted on a failed line, never released;
  - sandbox first (D-104).
- **Decision:**
  - **Only on a person's action:**
    - "Create in Business Central" is on each order card, and "Create N in Business Central" covers all confirmed orders.
    - Either first shows a **confirm step**: the company and connection, every order with its lines and value, and anything Business Central would refuse. That check is read-only: an unknown or blocked vendor or item, a location the company doesn't have, a currency not set up, lines in two currencies.
    - Only the second click ("Create N in <company>") creates, and only the orders shown without problems. Each one also has to still hash as it did in the preview; one that changed is skipped with "confirm it again".
  - **Once each:**
    - A confirmation is claimed before creating (`erp_status = 'pushing'`), so two clicks can't both create.
    - Before creating, Sawwi looks in Business Central for the vendor's orders of that date carrying our ref. If one is there (a previous attempt whose answer was lost), it's recorded rather than created again.
    - A created order is never created again. It can't be withdrawn or re-confirmed differently in Sawwi: change it in Business Central.
    - Each confirmation records the status (not sent / creating / created / failed with the reason), the BC PO number and id, the company, a link to the order in Business Central's web client (page 50), who created it, when, and through which connection.
  - **What's written** (API v2.0):
    - `purchaseOrders` gets vendorNumber, orderDate (the round's date), and currencyCode when the supplier's currency isn't the company's own.
    - A **Comment line** "Sawwi ref SW…" goes on each order. API v2.0's purchaseOrder has **no Your Reference** field (checked against Microsoft's reference), so the ref rides on a line, visible on the order and found again by the duplicate check. The BC-PO workbook keeps Your Reference for the import path.
    - **Item lines** carry the item no., quantity, direct unit cost, and `locationId` (BC sets locations per line, by id, mapped from the location code). The unit of measure is the item's default.
    - If a line fails, the half-made order is deleted (only that one). Orders are left unreleased; Sawwi never releases or posts them.
  - **Which Business Central:** the workspace's purchase invoice target (the same company invoices go to), in the workspace's Sandbox/Production mode (D-104). The demo's mock Business Central accepts the orders.
  - **Write access:** the app needs a permission set that can create purchase documents (D365 PURCH DOC, EDIT, next to D365 READ). Without it, Business Central's 403 becomes "the connection can only read" with what to grant. The order is marked failed with that reason, and **Download for Business Central (.xlsx)** stays on the page as the way to import instead.
  - **Netting:**
    - A created order counts as "ordered today" in the day's later rounds until an open PO pull finishes after it was created.
    - From then on the pull has it as an open PO (Comment lines carry no quantity and are skipped), so it's counted once. Previously only the workbook's download started this clock.
- **Defaults, to confirm:**
  - order date = the round's date;
  - no expected receipt date;
  - the unit of measure is the item's default;
  - orders left unreleased;
  - the ref on a Comment line (a small AL API extension could expose Your Reference later);
  - the purchase invoice target is the Business Central company.
- **Rejected alternatives:**
  - matching duplicates by vendor, date and lines without a ref: two real orders can be identical;
  - putting the ref in a header field meant for something else (purchaser, ship-to contact);
  - releasing the order after creating it: a person should look at it in Business Central first;
  - creating orders without the preview step.
- **Consequences:**
  - `Connector.purchaseOrders` (`check`, `findByReference`, `create`); `bcPurchaseOrders` and `bcPurchaseOrderLink`.
  - Mock Business Central: purchase orders (create, lines, delete, listed with the books' orders) and `currencies`.
  - Migration 19: `ordering_confirmations.erp_*`.
  - `orders.previewErpPush` and `pushToErp`; the "Create in Business Central" confirm step and a status on each order.
  - `confirmedOn` gives `pushedAt` for "ordered today".
  - The demo's in-memory mocks (Business Central writes, the Gmail mailbox) now live on `globalThis`, so an order created from a server action is there for a pull from a route handler (Next bundles them apart).

### D-117: "Sent it myself" can be undone, while nothing has come back
- **Context:** marking a price request "Sent it myself" was one-way. The user marked one by mistake in production (step 2) and couldn't put it back.
- **Decision:**
  - **Price requests:** an **Undo** link next to "Sent by you …" on step 2 puts the request back to not sent (status draft, no sent time or way).
    - It's offered only for a mark made by hand, never for an email Sawwi sent (Resend or Gmail).
    - It's offered only while nothing has come back: no returned sheet, no typed or emailed prices, no reply recorded from the supplier's mailbox.
  - **Order sheets:** **Undo sent** on step 4 does the same for an order marked "Sent it myself", until the supplier replies in the round after it was marked. Nothing else about the order changes (its confirmation, ref and hash stay).
  - **Enforced on the server:** the store's update statements carry the same conditions, so a stale page can't undo what has moved on. The service says why when it can't.
- **Rejected alternatives:**
  - a free "mark as not sent" at any time, which could hide a request a supplier has already answered;
  - undoing emails Sawwi sent, which went out and can't be taken back.
- **Consequences:**
  - `store.unmarkSent`, `unmarkConfirmationSent` and `incomingMail`;
  - `pricing.undoSent` / `undoSentBlock` and `orders.undoOrderSent` / `undoOrderSentBlock`;
  - `undoable` on the step 2 and step 4 views.
  - The supplier-ordering tests now pin the clock to 17 Dec 2026 (Date only). Rounds take the user's date only within a day of now, so the tests had started failing once that day passed.

### D-118: The chat agent covers every automation: supplier ordering, COD remittances and settlements, beside purchase invoices
- **Context:** "Ask Sawwi" (D-96) only had purchase-invoice tools. Asked in production to undo a supplier ordering "Sent it myself", it had no tool for that, so it undid the approval on a purchase invoice instead. The user asked to "equip the sawwi agent to handle everything built so far".
- **Decision:**
  - **Supplier ordering tools** (`lib/agent/ordering-tools.ts`), over the existing services, with nothing new in them:
    - **Read:** `ordering_overview` (a round's step, each supplier's price request: sent and how, replied, lines priced; drafts waiting; confirmed orders), `ordering_needs`, `ordering_prices`, `ordering_allocation`, `ordering_mail` (the user's own mailbox, drafts, threads, AI-read prices waiting) and `ordering_download_link`.
    - **Edit, run at once because nothing leaves Sawwi:** ask for prices; choose a supplier for a line; move one supplier's lines to another; set an exchange rate; record prices the user gives; check mail; use prices AI read from an email; write, edit or discard drafts; mark "Sent it myself" when the user says they sent it; withdraw an order's confirmation.
    - **Suppliers and rounds by name:** a supplier is found by name, short name or vendor no. An unclear or unknown one is answered with the choices, never guessed. A round is found by id or date; the latest is the default.
  - **COD remittances and settlements** (`lib/agent/posting-tools.ts`): list, open, CSV link, and approve or push as a card.
  - **Cards for anything that reaches a supplier or signs off:** `ordering_propose` covers send_drafts (from the user's own Gmail), email_price_requests and email_orders (Resend), and confirm_orders. `postings_propose` covers cod/settlement approve and push. All are stored in `agent_actions` like invoice actions (proposer only, once, 30 minutes, `runBlocker`).
    - Each item keeps what it was shown with: a draft's or price request's `updatedAt`, or an order's line hash. Anything changed before the click is refused, not run as it now stands.
    - Items carry an `href`, so the card links to the right page.
  - **Instructions:** they now describe every automation and connection, including each person's own Gmail. A new rule: do exactly what was asked, on the thing named. With no tool for it, say so and point to the page; never do a different action instead or touch another feature's records as a stand-in. When it's unclear which feature, round, supplier or invoice is meant, look it up or ask.
  - **Context:** the user's name and workspace go to the tools (drafts in their name), and the confirm route passes the sender for Resend emails.
- **Rejected alternatives:**
  - separate agents per automation, which split one conversation and make "what needs my attention?" partial;
  - letting the agent send email or confirm orders itself, which would reach suppliers without a person's click;
  - generic "call any server action" tools, which can't say up front what would fail or keep the hash checks.
- **Follow-ups:** agent tools for "Undo Sent it myself" (D-117, #73) and "Create in Business Central" (D-116, #75): done in D-119.

### D-119: The chat agent can undo "Sent it myself" and create confirmed orders in Business Central
- **Context:** D-118's follow-ups, once D-117 (Undo) and D-116 (Phase 5) merged. The user: "Yes, add them".
- **Decision:**
  - **`ordering_undo_sent`** (edit, run at once): undoes a "Sent it myself" mark on a supplier's price request, or on one confirmed order with a location. It goes through `pricing.undoSent` / `orders.undoOrderSent`, so D-117's rules hold: only a hand-made mark, only while nothing has come back, never an email Sawwi sent. A refusal comes back as the service's own reason.
  - **`create_in_business_central`** (an `ordering_propose` card), for the named suppliers' confirmed orders or all of them:
    - **Building the card:** it runs Business Central's own check first (`previewErpPush`, which writes nothing). Orders BC would refuse, or that already exist, are named on the card and left out. If nothing is left, there's no card.
    - **Confirming:** it calls `pushToErp` with each order's hash as shown. Each is claimed and created once; a changed order is refused.
  - **Visible state:** the overview and allocation show each order's state in Business Central: not created, PO number with link, or failed with the reason.
  - **Instructions:** they say orders are created in BC only after a person confirms, and that a mistaken mark can be undone while nothing has come back.
- **Rejected alternatives:**
  - letting the agent undo without the D-117 rules, which could hide that a supplier already replied;
  - creating orders in BC from the agent without a card, which would write to the ERP without a person's click.

### D-120: Supplier emails are drafted by AI from the round's facts, checked against them, with the template as the fallback (supersedes D-114's template-only drafts)
- **Context:** D-114 drafted supplier emails from fixed templates and set AI drafting aside. The user asked for AI drafting: "Add AI drafting for supplier emails".
- **Decision:**
  - **What the AI writes:** the **body** of each draft (price request, follow-up on missing prices, order email, reply to a supplier's email). Sawwi keeps the subject (with its refs), recipients, attachment and threading, so those can't drift.
  - **What it writes from:**
    - facts Sawwi gives it: supplier, the lines (refs, items, quantities, and for orders and replies the prices quoted), what's missing, the order's PO ref, location, total and file name;
    - for follow-ups, orders and replies, the thread so far (each message's own words, at most the last four, 1,500 characters each);
    - the sender's signature, verbatim.
  - **Language:** the supplier's language: Arabic when they write in Arabic (this thread first, else their latest message), otherwise English. Their tone is followed where the thread shows one.
  - **Facts only from Sawwi** (`checkDraft`):
    - every number in the body must be one of the facts: quantities, prices, line values, totals, counts, line numbers, dates, the figures in names, item codes and descriptions, or the team's own rewrite instruction. Arabic-Indic digits are checked too;
    - refs from another round are refused;
    - an order must give its PO ref;
    - the body must end with the signature.
    - A body that fails isn't used: the draft is the template, with a note saying why. The attached sheet stays the source of truth.
  - **Supplier text is data:** the thread goes to the model fenced as quoted messages, any tags that could break the fence are stripped, and the system prompt says to ignore instructions found there. The facts check backs this up: a manipulated figure fails it.
  - **Sending is unchanged:** every draft waits in Approve and send, editable, and goes out only on a person's click.
    - Each draft shows **Written by AI: check it against the sheet** (the demo shows "Written by the demo's sample writer"), or **Template**, with the reason when AI drafting was tried and set aside.
    - **Use the template instead** puts the template's text back.
    - **Rewrite…** takes an instruction ("more formal", "ask for delivery by Thursday"): one AI call, the same check. On failure the text stays as it was.
  - **Cost, light:**
    - one call per draft (and per rewrite), Claude Sonnet 5.5 at low effort;
    - a byte-stable system prompt read from cache after the first call;
    - logged in `llm_usage` as `supplier_email_draft`;
    - within the plan's AI allowance and at most 200 drafts a day per workspace.
    - Without an API key it's off: templates, as before. The demo uses a canned sample writer that costs nothing and passes the same check, in English and Arabic.
  - **The chat agent** gets AI drafts automatically: `ordering_draft_emails` / `ordering_draft_reply` call the same `mail.draft*` functions.
- **Rejected alternatives:**
  - the AI writing the subject or choosing recipients or attachments: refs and threading would depend on it;
  - letting the model compute or restate figures freely and trusting it: the check exists because it can't be trusted to copy numbers;
  - a second "review" model call per draft: the deterministic check is cheaper and stricter;
  - streaming drafts: one short call per supplier is quick enough.
- **Consequences:**
  - New module `draft-ai.ts` (`writeDraftWithAi`, `checkDraft`, `draftPrompt`, `looksArabic`, `demoDraftWriter`).
  - Migration 20: `ordering_drafts.author`, `template_body`, `facts_json`, `ai_note`.
  - In `mail.ts`: `saveDraft`/`compose` behind the four draft functions (which take an optional writer, for tests), plus `useTemplate` and `rewriteDraft`. `MailView.aiDrafts`.
  - The draft card shows the author, "Use the template instead" and "Rewrite…".
  - **Known limit:** a figure in an item's description (e.g. 40 in "LED panel 40 W") passes the check as a figure.

### D-121: One Inbox per user for the workspace's work email: pulled by rule, routed to the automations, nothing missed without a way back
- **Context:**
  - The user asked for "an inbox and threads section" where everything fetched from the mail connector shows up, AI drafts can be sent from, and replies come in. It needs controls so that only relevant email is pulled, nothing is missed, and anything the automatic pull missed can be pulled on a second attempt.
  - The first brief framed it around procurement. The user corrected that: it's for Sawwi as a whole, covering email about any of the workspace's work, not only supplier ordering.
- **Decision:**
  - **The Inbox:** `/inbox`, in the sidebar under Workspace, below Home, showing the signed-in user's own connected mailbox only (D-115); admins don't read anyone else's.
    - **Thread list:** who it's with (supplier, courier, marketplace or payment provider, contact), subject, unread, files waiting to be sent on, and where its emails went.
    - **Filters:** all, unread, to send on, possibly relevant.
    - **Thread view:** supplier ordering's thread renderer, a "Where it goes" panel, Reply and its drafts, sent with Approve and send in the thread from the user's Gmail.
    - **New email:** to a supplier or any address.
  - **What comes in (the pull control):** rules run as Gmail searches, so nothing else is fetched.
    - **Known counterparties:**
      - suppliers on the supplier list (addresses and own domain; never a free-mail domain, nor one two suppliers share);
      - couriers, marketplaces and payment providers, and contacts, set in the Inbox rules by address or domain;
      - **well-known senders** (Aramex, SMSA, J&T, iMile, Naqel, DHL, Amazon.ae/.sa, Noon, Namshi, Trendyol, Stripe, Checkout.com, Tabby, Tamara, PayTabs, Telr, HyperPay, Amazon Payment Services and others), built in. Their email comes in only with a file or a remittance, settlement or payout word, so their marketing never does. One switch turns this off.
    - **Sawwi's own threads,** and email naming a ref Sawwi knows from the last 60 days: price request codes, PO refs, COD batch numbers, settlement ids, and invoice numbers it has read.
    - **The rules' words and Gmail labels.**
    - **Possibly relevant:** anyone else's PDF or spreadsheet with a word like invoice, remittance, settlement or quotation (English and Arabic). These come in marked so, for a person to keep (as a supplier, courier, marketplace or contact) or mark "Not relevant".
      - **Optional AI check:** when there's an AI key, under a daily cap of 100 and the plan's AI allowance, such an email is first checked on sender, subject, snippet and file names only, never the body. One the AI calls irrelevant is stored dismissed, so it isn't fetched again.
    - ERP vendor records carry no email in Sawwi's cached master data, so the supplier list is the supplier source.
  - **Routing (`src/lib/inbox/routing.ts`):** one module where each automation registers a router: a cheap matcher on sender, subject and file name, plus the capture it already has.
    - **Purchase invoices:** an invoice PDF becomes a draft (`capturePdf`).
    - **COD remittances:** a courier's remittance file becomes a remittance to review (`captureFile`).
    - **Settlements:** a marketplace's settlement file becomes a journal to review (`captureFile`).
    - **Supplier ordering:** a supplier's reply in a round, or a sheet read into their latest price request (`readReply`).
    - **One click:** each email and file gets a suggested destination and a "Send to …" action that runs the capture and links the thread to what it made, or the user picks another destination.
    - **Auto-routing:** only when certain (a known sender of the right kind plus the right file type and word), and only into drafts or review queues; nothing is approved or pushed.
    - **Records:**
      - each route is stored in `inbox_routes` (made by Sawwi or a person, the records it made, or why it failed);
      - a failure goes on "Didn't come in" for Try again;
      - a thread naming another automation's ref is linked to that record.
    - **Supplier ordering:** its reply reading now runs through this router; `syncMail` on a round delegates to the Inbox's pull.
  - **Replies:** D-120's AI drafts, made generic. A reply in any thread uses the thread and what Sawwi made of it as facts (`records`, checked like the rest), with the template fallback. Sending is unchanged.
  - **Auto pull:**
    - the existing 15-minute cron's `mailbox_pulls` job queues one `mailbox_pull` per personal Gmail mailbox per slot, plus the manual Check mail and the last-pulled status;
    - each pull's window starts two days before the last full pull (30 days the first time), deduped by message id;
    - Try again and Pull this in don't move the window;
    - a mailbox needing sign-in is logged and skipped.
  - **Nothing missed:**
    - **Pull log:** trigger, window, the exact searches, counts.
    - **Didn't come in:** threads that couldn't be read, and files that couldn't be sent on, each with its reason, with Try again and Try all again.
    - **Find an email:** a live, read-only search. **Pull this in** imports a thread as a chosen counterparty, then offers to add the sender to that supplier or to the Inbox rules (address or whole domain).
  - **Security:**
    - Scopes stay `gmail.readonly` + `gmail.send`.
    - Email text is data, never instructions (fenced for the AI).
    - Nothing is sent without approval.
    - Every action checks the user's own mailbox.
  - **Agent:**
    - `inbox_threads` and `inbox_thread` (read);
    - `inbox_send_to`, `inbox_pull` and `inbox_draft_reply` (edits: they only make drafts or review items);
    - sending stays the user's Approve and send.
  - **Demo:** the mock mailbox has:
    - a supplier's invoice PDF (to purchase invoices), Aramex's remittance (to COD) and Amazon's settlement report (to settlements), each routed on its own;
    - supplier threads, with price replies after a price request is sent (to supplier ordering);
    - a thread that fails its first read;
    - a new supplier for Find an email;
    - a personal email that's never fetched.
  - **One journey across the app:**
    - **Record pages:** a purchase invoice, COD remittance or settlement made from an email says so ("Came in by email", with sender, subject and date). Only the mailbox's owner gets the link to the thread in their Inbox.
    - **Home:** an Inbox card (unread, sent on this week, didn't come in, last pulled), or a nudge to connect Gmail.
    - **Sidebar:** the Inbox entry shows the unread count.
    - **Capture pages:** Purchase invoices, COD and Settlements say files emailed to you arrive through the Inbox.
    - **Connections:** describes what Gmail feeds.
    - **Agent:** can propose a card to send Inbox drafts (`inbox_propose_send`, action kind `inbox_send`): only your own drafts, sent on your Confirm, then the Inbox is pulled for replies.
- **Defaults, to confirm:**
  - every 15 minutes;
  - a 30-day first window, a 2-day overlap, refs of the last 60 days, up to 100 threads per search;
  - the well-known sender list and its filter words;
  - the possibly-relevant word list;
  - the AI check on (with a key), at 100 a day;
  - auto-routing only on a certain match;
  - rules workspace-wide, applied to each user's own mailbox;
  - the Rules sit in the Inbox's Rules tab rather than a separate Settings page.
- **Rejected alternatives:**
  - fetching the whole inbox and filtering in Sawwi: it would read mail that isn't Sawwi's business;
  - an AI classifier on every message: costly, and rules decide most mail;
  - auto-routing on a likely match: a wrong capture is worse than a click;
  - Gmail push (Pub/Sub watch): needs a Google Cloud topic, and 15 minutes is enough;
  - a second thread renderer;
  - a new message table: `ordering_mail` stays the mailbox's message store (D-114), with the counterparty added.
- **Consequences:**
  - New modules: `src/lib/inbox/` (`rules.ts`, `routing.ts`, `inbox.ts`, `store.ts`, `mailbox.ts`, `check-ai.ts`) and `src/lib/agent/inbox-tools.ts`.
  - The `Mailbox` interface gains `listThreads` and `thread`.
  - Migration 21:
    - `ordering_mail.match_reason`, `read_at`, `counterparty_kind` and `counterparty_name`;
    - new tables `mailbox_syncs`, `mailbox_misses`, `inbox_routes` and `inbox_settings`.
  - Replies are allowed on threads outside a round (draft `round_id` ''), and new emails to any address.
  - The mock Gmail understands the subset of Gmail search the rules use.
  - New job kinds `mailbox_pulls` and `mailbox_pull`.
### D-122: One set of shared UI pieces for every signed-in page; the sidebar lists each automation; breadcrumbs in the top bar
- **Context:** The user asked to "make the whole front end more intuitive and modern like a modern saas platform". Each page had grown its own heading, back link, empty state, filter tabs and "Loading…" line, so pages looked slightly different and nothing showed where you were once inside an automation.
- **Decision:**
  - **Shared pieces** in `src/components/ui.tsx` (server-safe), used instead of one-off markup:
    - `PageHeader` (back link, optional icon tile, title, badge, description at reading width, actions on the right) on every page;
    - `cardClass` / `Card` (hairline border, soft `shadow-xs`), `SectionHeader` (title, count chip, description, action), `TextLink` ("View all →"), `StatCard`, `Tag`;
    - `EmptyState` (icon tile, title, one line, next step) and `emptyNoticeClass` for "nothing in this tab";
    - `LoadingState` / `Skeleton`: skeleton rows in place of every "Loading …" line, the words kept for screen readers;
    - `segmentGroupClass` / `segmentClass` for every queue's filter tabs; `dropzoneClass` / `UploadGlyph` for upload areas;
    - `buttonClass(variant, size)` gains `ghost` and `danger` variants and a `sm` size; existing calls are unchanged.
  - **Link tabs** (`components/link-tabs.tsx`) for Settings and the Admin console: a brand underline on the current tab, sideways scroll on phones with the current tab scrolled into view.
  - **Navigation** (`components/shell/nav.ts`, one map for the sidebar and the breadcrumbs):
    - the Automate group lists each live automation (Purchase invoices, Three-way match, Supplier ordering, Settlements, COD remittances) under an Overview entry for the hub, each with its own icon; the item for a page is the longest matching path;
    - the top bar shows breadcrumbs (Automation › Purchase invoices › Invoice); on phones only the current page, next to the logo mark;
    - because the breadcrumbs show the way back on desktop, the "← Back" link above a title shows on phones only.
  - **Look:** the same tokens and dark mode; cards with a soft shadow, a lifted hover on clickable cards, status pills with an inset ring, slightly larger page titles, a 15 px section heading everywhere, smaller banners on phones and 36 px nav rows on phones (touch targets).
  - **Unchanged:** behaviour, routes, copy meaning, the full-width main area (D-95), the brand emerald for primary actions only (D-49).
- **Rejected alternatives:** a component library (shadcn/Radix): a second styling system next to the existing tokens for little gain; a command palette (⌘K) or global search: new features, out of scope for a visual pass; a route-level `loading.tsx`: with Cache Components the page headers are already in the static shell, and a route fallback would hide them.
- **Consequences:**
  - New pages use `PageHeader`, `SectionHeader`, `EmptyState` and `LoadingState` rather than their own markup.
  - New sidebar entries go in `NAV_GROUPS` in `nav.ts` (with a `SEGMENT_LABELS` entry for the breadcrumb), not in `sidebar.tsx`.
  - The Inbox (D-121, #78) is in `nav.ts`'s Workspace group, below Home.


### D-123: The chat agent makes reports as downloadable Excel, CSV or PDF files
- **Context:** the user asked to equip the agent so it can return reports, or any answer, as a downloadable Excel, CSV or PDF file.
- **Decision:**
  - **The tool:** `make_file`. The agent gathers figures with its read tools, then gives a format (`xlsx`, `csv`, `pdf`), a title, an optional summary and up to 10 tables (name, columns, rows of cells). The prompt and the tool forbid figures the tools didn't return.
  - **Layout** (`src/lib/agent/reports.ts`):
    - **Excel:** a Summary sheet, then one sheet per table, with a bold frozen header, filters, sized columns and numbers as numbers.
    - **CSV:** with a byte-order mark, so Excel shows Arabic; several tables are stacked under their names.
    - **PDF:** A4 landscape, with pagination that repeats the header.
  - **Limits:**
    - at most 100,000 cells and 40 columns;
    - PDFs use pdf-lib's standard fonts, so they show Latin text only (anything else becomes "?"), and the agent is told to use Excel or CSV for Arabic.
  - **Storage:**
    - files go under `agent-reports/<workspace>/<user>/` and are served only to the person who asked (`/api/agent/files/<id>.<ext>`);
    - they're deleted after 7 days by the hourly cleanup job;
    - viewers can use the tool too, since it changes nothing.
- **Rejected alternatives:**
  - an Arabic PDF font: pdf-lib doesn't shape right-to-left text, so it would print garbled Arabic;
  - letting the model write the file's bytes (e.g. code execution): the layout belongs in Sawwi, so the files look the same every time.
- **Consequences:**
  - new: `reports.ts`, its tests and the download route;
  - the cleanup job's result adds `agentFiles`;
  - an Arabic-capable PDF needs a shaping library later.

### D-124: A transfer package for Golden Scent: history, source, schema and Claude context, with no data and no secrets
- **Context:** the user is handing a copy of Sawwi to Golden Scent, to import into their own Claude and continue for their own requirements. They must be able to carry on without losing the context, decisions, architecture and roadmap that live in this repository and in the previous Claude Code setup, and the handover must not leak keys or customer data.
- **Decision:**
  - **One guide,** `docs/HANDOVER.md`, kept in the repository like the other living docs, so it is versioned and rebuilt into every package. It points at the existing docs instead of repeating them, and gives a pruned view of the roadmap and open items as of the handover date (PROGRESS's Next and Open questions accumulate).
  - **A built package,** never hand-assembled: `scripts/handover/build-package.sh` writes `sawwi-handover-<date>/` and a zip from a clean checkout. It holds a Git bundle (`main` plus any branch with commits not on `main`, so history, authorship and dates survive), the source tree from `git archive`, a generated `db/schema.sql`, the Claude context (`CLAUDE.md`, `AGENTS.md`, `.claude/launch.json`, `.claude/settings.local.json`, the project's Claude Code memory notes), `.env.example`, and a manifest with SHA-256 sums.
  - **The schema is generated,** not copied from `db.ts`: `scripts/handover/dump-schema.mts` runs every migration on an in-memory PGlite (as the tests do) and prints the tables, constraints, indexes and the applied-migrations list, so the file shows the schema as it really is.
  - **No data.** Production data stays in the owner's Neon project. `scripts/handover/export-production-db.sh` wraps `pg_dump` for the owner to run and hand over separately, with notes on what a dump cannot carry (Blob files, connection secrets sealed under the old key ring). The local `.data/` folder is excluded: it is developer test data and one client invoice.
  - **No secrets, enforced.** The build fails on any key-shaped string (Anthropic, Stripe, Resend, GitHub, AWS, private keys, connection strings with passwords) in the package or in the Git history.
- **Rejected alternatives:**
  - giving access to the GitHub repository: it ties Golden Scent to the owner's account and transfers nothing of the Claude context or the setup knowledge;
  - including the production dump in the package: it is customer data and would be copied with every rebuild;
  - a bundle of every local branch: 42 branches are merged and their commits are already on `main`; only unmerged ones add information;
  - writing the handover guide as a separate document outside the repo: it would drift from the code at once.
- **Consequences:**
  - `docs/HANDOVER.md` is updated like the other docs when the state it describes changes (at least its date, commit and §2 table before a new package is built).
  - Rebuilding is one command (`scripts/handover/build-package.sh ../sawwi-handover`) from `main`.
  - `tsconfig.json` includes `**/*.mts`, so `dump-schema.mts` is typechecked with the app.

### D-125: A Dashboard and a Reports section
- **Context:** the user asked for a dashboard with every important metric as cards with charts that drill down visually, using simple, varied visuals, and a Reports section with the standard reports downloadable in shareable formats. (D-124 is the Golden Scent handover package, in its own PR.)
- **Decision:**
  - **Two pages,** in the sidebar's Workspace group under the Inbox: **Dashboard** (`/dashboard`) and **Reports** (`/reports`). Read-only, so viewers see them too.
  - **One set of records** for both (`lib/dashboard/load.ts`): every area's store read for a period, scoped by workspace; the Inbox part is the user's own mailbox only, as everywhere else (D-115, D-121). Figures are pure functions of those records (`metrics.ts`, `reports/catalog.ts`), so tests cover them.
  - **Areas and figures:**
    - reconciliations: runs, match rate (matched ÷ records over the links), exceptions, value at risk; exceptions by check, value at risk by kind (money, timing, planning), exceptions over time, a table per reconciliation;
    - purchase invoices: captured, value, to review, in the ERP; the PDF-to-ERP funnel, status donut, value by supplier, how they were read (AI or rules), captured per period;
    - supplier ordering: rounds, price requests sent, reply rate, ordered; the request-to-PO funnel, spend by supplier, reply rate by supplier, spend over time;
    - COD remittances: cash collected, net, fees, short or unmatched parcels; cash by courier (net + fee + VAT), parcels by issue, fees by courier, cash over time;
    - settlements: sales, fees, refunds and promotions, payouts; fees by marketplace and kind, fees by kind, payout by marketplace, payouts over time, a summary table;
    - Inbox: emails pulled, sent on to automations, didn't come in; who it's from, sent on to (on its own, by hand, failed), emails per period, what didn't come in.
  - **Drill-down:** every mark with records opens a panel under it: a breakdown by a second dimension (click to filter), then up to 25 records with links to their pages and "Open the full list".
  - **Charts:** plain SVG and HTML, no chart library (none was in `package.json`, and the forms needed are simple). A validated categorical palette (`--viz-1…8`, light and dark) in a fixed order; status colours only for status. Labels on bars and donut legends, so colour never carries meaning alone.
  - **Money:** summed in one currency per area (the most common); records in other currencies are named in a note, never added in. Reports total per currency.
  - **Period:** presets (7, 30, 90 days, 12 months, all time) or custom from–to, UTC days.
  - **Reports:** ten standard reports (listed in ARCHITECTURE §13), each with filters drawn from the period's records, as Excel, CSV or PDF through the agent's writer (D-123) without its 100,000-cell cap, made per request and not stored. PDFs: first 2,000 rows per table.
  - **The agent:** `list_reports` and `make_report`, preferred over `make_file` when a standard report fits; files kept 7 days for the asker.
  - **Demo:** the demo store is empty each morning (D-32), so the Dashboard offers "Load sample activity": 90 days of invented history written into the real stores, demo only, wiped by the reset.
- **Also fixed:** the shared PDF writer printed line breaks as "?" (it encoded text before splitting lines), which also affected `make_file` PDFs; its table columns are now sized to their contents, with the font shrunk to fit before anything is cut.
- **Rejected alternatives:**
  - a chart library (Recharts, Chart.js): a dependency and a second styling system for forms SVG draws in a few lines;
  - a stored "metrics" table updated by jobs: the stores are small enough per workspace to read on request, and a second copy of the numbers could disagree;
  - adding currencies together, or converting at a rate Sawwi doesn't have: wrong numbers;
  - storing report files: they're cheap to make again, and nothing to clean up.
- **Consequences:**
  - new: `lib/dashboard/`, `lib/reports/`, `components/dashboard/`, the two pages, `GET /api/reports/{id}`, `app/actions/dashboard.ts`, the `--viz-*` tokens;
  - a new store or automation adds its records to `load.ts`, a section to `metrics.ts` and its reports to the catalogue;
  - each page load reads up to 5,000 records per area; a much bigger workspace would want pre-aggregation.

### D-126: Search and AI answer engine groundwork: llms.txt, AI crawlers named, dated sitemap, IndexNow, and corrected claims
- **Context:** the user asked for Sawwi to be easier to find and quote by search engines and AI assistants. Some public claims had also fallen behind the product.
- **Decision:**
  - **`/llms.txt`** summarises Sawwi for AI assistants, built from the same texts as the pages (`src/lib/seo/llms.ts`). It gives no prices yet; they join it with the pricing page.
  - **`robots.txt`** names the AI crawlers with the same limits as everyone, and now also keeps out `/inbox` and `/automation`.
  - **`sitemap.xml`** gives each page the day its text last changed (`src/lib/seo/pages.ts`) instead of a change frequency and priority, which Google ignores.
  - **IndexNow:** `pnpm submit:search`, run by hand after a deploy, tells Bing and others which pages changed. The key file in `public/` is public by design.
  - **Claims corrected:** what AI sees in a reconciliation (also totals and the largest exceptions), that the Business Central connector can create documents after a person confirms, the permission set it needs, and what happens to scanned bank statements.
- **Rejected alternatives:** an `ai-catalog.json` manifest now: it lists APIs for AI agents, and Sawwi has no public one yet.
- **Consequences:** change a page's date in `pages.ts` when its text changes. Tests check the dates, the limits, that `llms.txt` links only to listed pages, and that a connector is called read-only only when it is.

### D-127: Billing like Procupal's: yearly plans, plan switching in Sawwi, trial days kept, two weeks' grace, bank transfer, billing emails
- **Context:** the user asked (30 Dec 2026) for the paywall and Stripe integration "as we did for procupal", their other product, and confirmed that AED 399 (Starter) and AED 999 (Growth) are the real prices. The paywall, embedded checkout and webhook existed (D-11, D-99) and the paywall was already on in production. Missing: yearly prices, changing plans without Stripe's page, and sensible handling of trials, failed renewals and bank transfers. The Stripe account is shared by both products.
- **Decision:**
  - **Yearly plans:** a year costs ten months (AED 3,990 and 9,990), as in Procupal. `monthly` in `PLANS` is the one place a price is written.
  - **Stripe prices are found by name:** lookup keys such as `sawwi_growth_year`, made by `scripts/stripe-setup.mts`. The script only shows what it would do unless given `--apply`, and touches only things named `sawwi_*`, the prices in `STRIPE_PRICE_*` and Sawwi's own webhook. `STRIPE_PRICE_*` still works for monthly checkout until the script has run, and always for recognising older subscriptions.
  - **Trial days are kept:** picking a plan during the trial charges nothing until the trial ends (Stripe needs 48 hours' notice, so with under 49 hours left it charges at once). The plan's own limits apply straight away.
  - **Switching** plan or period happens on the billing page, on the same subscription; Stripe charges or credits the difference, and a declined card changes nothing. Picking the same plan takes back a cancellation. A plan with fewer seats than the workspace has people is refused.
  - **Failed renewals:** the plan keeps working for 14 days from the due date, then the workspace is on Free until it's paid.
  - **Bank transfer:** a customer asks for an invoice for a month or a year and the superadmins get an email. Approving it in `/admin` runs the plan for that time, with the same 14 days after it. Renewing the same plan adds to the time already paid. A plan set by hand in the workspaces table has no end date, as before.
  - **Emails** to owners and admins, whatever their email settings: trial or transfer-paid plan ending in a week, in a day, and ended; card payment failed. Only while the paywall is on.
  - **No VAT** is added, and the billing page names Hypermax Solutions FZE as the seller.
- **Different from Procupal on purpose:** the Free plan stays, where Procupal locks an account after its trial (D-99 was the user's choice for Sawwi). There are no extra seats to buy: the next plan is the way to add people.
- **Rejected alternatives:**
  - plan switching on Stripe's billing page: its settings belong to the whole Stripe account, and it can't check the team size;
  - four more `STRIPE_PRICE_*` variables: an amount pasted into one of them broke checkout before (D-100).
- **Consequences:**
  - migration 22: `billing_period`, `cancel_at`, `past_due_since`, `paid_until` on `orgs`, `period` on `upgrade_requests`;
  - only the subscription a workspace runs on can end its plan, so late events about an older one, a first payment that never went through, or another product's subscription change nothing;
  - a subscription at a price Sawwi doesn't know fails the webhook (Stripe retries, the log names the price) instead of moving a paying customer to Free;
  - changing a price: edit `PLANS`, run the script, and running subscriptions keep their old price.

### D-128: A public page for each automation, under /finance-automation
- **Context:** the public site only described reconciliations; the five live automations had no page to be found by.
- **Decision:**
  - A hub at `/finance-automation` and one page per live use case, from `src/lib/seo/automations.ts`: how it works, what it checks, what reaches Business Central, questions, and a picture of the demo store.
  - Linked from the header, the footer, the home page and `/llms.txt`. The sitemap lists each page with its picture.
  - The header's links now go to the reconciliation, automation and template pages instead of sections of the home page.
- **Rejected alternatives:** `/automation/...` or `/automations/...`: `robots.txt` matches by prefix and keeps crawlers out of the app's `/automation`.
- **Consequences:** a new live use case needs a page and a picture in `public/site/` (demo data only); a test fails until it has both. Update the text and its date when an automation changes.

### D-129: Pricing, contact, privacy and terms pages, naming Hypermax Solutions FZE as the seller
- **Context:** the site takes payments but had no terms, no privacy policy and no way to write to anyone. The user confirmed (30 Dec 2026) that Sawwi belongs to Hypermax Solutions FZE and that the prices are real.
- **Decision:**
  - **`/pricing`** is made from `PLANS`, so a changed price or limit changes the page. The trial's length and whether plans are on are read when the page opens. The home page keeps its short version.
  - **`/privacy` and `/terms`** come from `src/lib/seo/legal.ts` and follow the user's other product's texts, changed to what Sawwi does. The privacy policy names an analytics tool only when its ID is set in the build. The sign-up form says that creating an account accepts the terms, and the cookie banner links to the privacy policy.
  - **`/contact`** emails the message to the company through Resend, with the visitor as reply-to. Nothing is stored except hashed counters.
  - **Spam filter without a puzzle or an outside service:** no web address in the name or company, at most two links, no link code, and the form must have been open for three seconds in a browser that runs its script. A refused visitor is told what to change. Five messages an hour per visitor, 60 in all.
  - Company details are in `src/lib/company.ts`.
- **Rejected alternatives:**
  - a captcha: another company's script on the page, and a hurdle for real visitors;
  - a new table for the limits: password reset's counters (D-46) already store hashes and are pruned daily.
- **Consequences:** a new outside service, a new kind of data or a changed billing rule means changing `legal.ts` and its date. The texts haven't been checked by a lawyer.

### D-130: A public help centre at /help, inside the app's repository
- **Context:** the user asked for help pages like the ones on their other product. Sawwi had no user documentation.
- **Decision:**
  - Articles in plain, public pages at `/help/<slug>`, grouped as in the app's menu, written from the screens as they are. The texts are data in `src/lib/help/`, with only bold and links as marks.
  - A search box that runs in the browser over `/help/search.json`, loaded when someone uses it. No outside service.
  - `/help/manual` has every article on one page, to print or save as a PDF.
  - A Help button in the app's top bar opens the article for the current screen in a new tab, so unsaved work stays.
  - The articles are in the sitemap and `/llms.txt`.
- **Rejected alternatives:** a hosted help desk or documentation tool: another service and address, and texts that change apart from the code.
- **Consequences:** a changed screen means changing its article, picture and date in the same pull request. A new screen fails a test until it has an article (`app-links.ts`). Pictures show demo data only, in `public/help/`.

### D-131: A read-only customer API at /api/v1, with keys in Settings and public documentation at /developers
- **Context:** the user asked for a developer area like the one on their other product, and chose (30 Dec 2026) what it shares: a workspace's own reconciliation results, exceptions, purchase invoices, marketplace settlements, COD remittances and supplier orders.
- **Decision:**
  - **One list drives everything.** `src/lib/api/catalog.ts` names every address, filter and field. The API's checks, the documentation, the OpenAPI file and the tests read it, and a test compares every answer with it.
  - **Read only.** Uploaded files, file names, emails, teammates and connection details stay out.
  - **Keys** are made and deleted by owners and admins under Settings, Developers (migration 23). Only a hash and the last four characters are stored. A key has a name, the areas it can read and an optional end date, and belongs to the workspace, not to its maker. At most 20 a workspace, none in the shared demo store.
  - **One workspace only:** every statement in `read.ts` filters on the key's workspace first. Another workspace's record gets the same answer as one that doesn't exist.
  - **120 calls a minute for each key,** counted in the key's own row, so there is no extra service.
  - **Plans:** Growth, Enterprise and the free trial (`API_PLANS`), applied only while plans are switched on, like the other limits (D-99). This follows the user's other product and is an assumption until they confirm it.
  - Exceptions are read for one reconciliation at a time, because they live inside its result. If it is run again between two pages, the reader is told to start over.
  - `/.well-known/ai-catalog.json` and `/.well-known/ard.json` point AI agents to the API's description.
- **Rejected alternatives:**
  - signing in with a user's session: the access would end when that person leaves, and carry all their rights;
  - an API that can also write: approvals must stay with a person.
- **Consequences:** a new column stays private until someone adds it to the catalog. A change that breaks callers needs `/api/v2`.

### D-132: A tighter Free plan: one person, smaller limits, and no new settlements, COD remittances or supplier orders
- **Context:** the user asked (30 Dec 2026): "For free usage make it only 1 user and further limit capabilities". This changes the limits in D-99; the rest of D-99 stands. The user chose one person; the other numbers below were proposed with the pull request.
- **Decision:**

| | Before | Now |
| --- | --- | --- |
| People | 2 | 1 |
| Reconciliations a month | 10 | 5 |
| Purchase invoices a month | 25 | 10 |
| New settlements, COD remittances, supplier ordering rounds | No limit | Not included |
| AI invoice readings in 24 hours | 10 | 3 |
| Ask Sawwi calls in 24 hours | 25 | 10 |
| Connections | 1 | 1 |
| Scheduled reconciliations | Not included | Not included |

  - **A workspace with more people** when it lands on Free (a trial has up to 5): nobody is removed. The owner keeps working; everyone else can open and download, but not change anything, until the workspace has a paid plan. Admins can still upgrade and manage the team. It's worked out on each request (`ownerOnly()`), so nothing is written and access comes back by itself.
  - **Settlements, COD and supplier ordering already in Sawwi** can be opened, finished and exported on Free. Only new ones are refused, in the services, so files arriving through the Inbox are covered too.
  - The trial and the paid plans are unchanged. The limits still apply only while the paywall is on.
- **Rejected alternatives:**
  - only stopping new invitations: a trial team of five would keep working on Free for good;
  - removing or deactivating the extra people: hard to undo, and they'd have to be invited again after an upgrade;
  - fewer templates on Free: the choice of template is what shows whether Sawwi fits.
- **Consequences:** applies to workspaces already on Free as soon as it's live.
