# Sawwi — Product & Architecture Plan

Sawwi is a reconciliation platform for finance, operations and logistics teams across verticals
(E-commerce, Trading, Manufacturing, FMCG, Logistics). You upload files, answer a few one-click
questions, and get back a reconciliation report, an analysis of it, and suggested follow-up actions.

> **Current scope (v1): E-commerce sellers: marketplace, own webstore (D2C), and direct B2B (selling to
> other businesses via a B2B portal, wholesale or a sales team).**
> Other industries (Trading, Manufacturing, FMCG, Logistics) are deferred until these two are
> handled end to end. The rest of this document keeps them for reference only.

## 1. User journey

1. **Onboarding**: the user picks their industry, organisation type, department and role (chips,
   no free text). This profile filters the template catalogue.
2. **Template gallery**: shows the recos that apply to that profile, ranked by industry and role.
3. **Run a template**: the template lists the source slots it needs (e.g. "Marketplace settlement
   report", "Sales invoice register"). The user drops files into those slots.
4. **Clarify**: Sawwi profiles the files and asks only what it could not work out, using yes/no
   and single-select chips (e.g. "Is `Ord_Ref` the same as `Order ID`?  [Yes] [No]").
5. **Run**: the deterministic engine does the matching, and the LLM writes the narrative.
6. **Report and chat**: you get matched, unmatched and partial results, the variances and the root
   causes. Follow-up chips include "Draft email to marketplace", "Raise debit note list",
   "Export exceptions" and "Re-run with tolerance ±₹1".
7. **No template fits**: Sawwi asks 3–5 chip questions (what is being compared, the key and amount
   fields, the tolerance), shows a generic two-source form, and offers to **save it as a template**.

## 2. Core principle: the LLM never matches rows

Matching is done by code (DuckDB/Polars): joins, fuzzy keys, tolerances, many-to-one, and date windows.
The LLM only sees **schemas, samples and aggregates**, never whole files. This keeps cost flat no matter
how big the files get, and the results stay auditable and reproducible.

| Step | Done by | Model |
|---|---|---|
| File profiling (headers, types, formats, sample rows) | Code | — |
| Column → canonical field mapping | Cache first, then LLM | Haiku 5.5 |
| Clarifying questions (structured JSON chips) | LLM | Haiku 5.5 |
| Matching and rules | Code (TypeScript engine, `src/lib/recon`) | — |
| Exception reason classification | Cache first, then rules, then LLM in batch | Haiku 5.5 |
| Report narrative, chat and email drafts | LLM | Sonnet 5.5 (Haiku for simple chat) |
| New-template design (no template found) | LLM | Sonnet 5.5 |

## 3. Template = declarative spec (JSON/YAML)

```yaml
id: ecom.marketplace.settlement_vs_orders
industries: [ecommerce]
roles: [finance, accounts_receivable]
sources:
  orders:     { canonical: [order_id, sku, qty, invoice_amount, order_date] }
  settlement: { canonical: [order_id, settled_amount, commission, fees, tcs, tds, settlement_date] }
match:
  keys: [{ left: orders.order_id, right: settlement.order_id, normalize: [trim, upper] }]
  cardinality: one_to_many
  amount: { left: invoice_amount, right: "settled_amount + commission + fees + tcs + tds", tolerance: 1.0 }
exceptions: [missing_in_settlement, short_paid, excess_commission, returned_not_credited]
outputs: [summary, exceptions_by_reason, ageing]
```

Templates, saved mappings and answers are stored per org. A user-created template uses the same spec.

## 4. Starter template catalogue (seeded)

### v1 catalogue: GCC sellers/brands (Marketplace + Webstore + Direct B2B + Purchasing), 30 templates

Perspective: a **seller/brand** selling on marketplaces and/or its own webstore in the GCC.
Currencies: AED, SAR, KWD, QAR, BHD, OMR (multi-currency and FX are handled throughout).
Tax: VAT (UAE 5%, KSA 15%, etc.), plus KSA ZATCA e-invoice fields where relevant.
Marketplace and provider names are examples; every template works from uploaded files, whatever the source.

**Marketplace seller (e.g. Amazon.ae/.sa, Noon, Namshi)**
1. Marketplace settlement/payout statement vs. order and sales invoice register
2. B2B marketplace invoices vs. payment released (short-pay, held and reserve amounts)
3. Returns vs. invoiced items: customer returns, failed delivery/RTO, refund deductions, missing restock
4. Commission and fee validation vs. rate card (referral %, fulfilment fees, closing fees, shipping)
5. Marketplace-fulfilled inventory (FBA/FBN-style): sent vs. received vs. sold vs. returned vs. lost, with reimbursement claims
6. Damage/lost claims raised vs. reimbursements received
7. Advertising/promotion deductions vs. campaign invoices
8. VAT reco: output VAT on sales vs. marketplace invoices; input VAT on marketplace fee invoices

**Own webstore / D2C (e.g. Shopify, Magento 1 & Magento 2 / Adobe Commerce, WooCommerce, Salla, Zid)**
9. Orders vs. payment gateway settlements (e.g. Checkout.com, Tap, PayTabs, Telr, Stripe): fees, refunds, chargebacks
10. COD: delivered orders vs. courier COD remittance (e.g. Aramex, SMSA, iMile)
11. BNPL settlements (e.g. Tabby, Tamara) vs. orders
12. Courier freight invoice vs. shipments and contracted rates (weight and zone disputes)
13. Refunds issued vs. returns physically received
24. Store invoices vs. ERP posted invoices (e.g. Magento 2 → Business Central): not synced, posted twice, total, VAT or customer differs (D-52; the customer check is the engine's `text_mismatch` rule, which compares a text field across matched records, ignoring case and blanks)
25. Store refunds (credit memos) vs. ERP credit notes: not posted, posted twice, amount or VAT differs (D-53)
26. Store stock vs. ERP inventory per SKU: overselling, stock hidden from the store, SKUs unknown to the ERP (D-54; gaps valued at quantity × unit price through a `compare` rule's `value` expression, where `diff` is left minus right)
27. Store prices vs. ERP prices per SKU: wrong price, special price past its end date, special price above the regular price (D-55; `date_outside` may leave out `from`)

**Direct B2B (own B2B portal, wholesale, sales team)**
15. Customer payments vs. open invoices (cash application: short pays, overpayments, unapplied cash)
16. Customer ledger vs. customer statement / balance confirmation (shown when credit terms are given)
17. Sales orders vs. deliveries (POD) vs. invoices (unbilled deliveries, invoiced-not-delivered)
18. Invoiced prices vs. customer price list / contract
19. Customer returns (GRN/RMA) vs. credit notes
20. Post-dated cheques (PDC) register vs. bank clearing (shown when customers pay by cheque)

**Common to marketplace and webstore**
14. Bank statement vs. expected payouts (marketplace, gateway, BNPL, courier COD), including FX differences
28. Webstore sales by payment provider vs. provider payouts (before fees) vs. bank credits; shares the payouts slot and payouts-to-bank link with 14 (D-56)
29. Gift cards and store credit roll-forward (Adobe Commerce): opening + issued − redeemed − expired = closing per account, against order redemptions; over-redeemed, negative, redeemed with no issuance (D-57; `compare.unmatchedAsZero`, `row_match.key`/`value`)
30. Multi-store, multi-currency store invoices vs. ERP: base value at Magento's recorded rate vs. the ERP's local-currency amount, wrong currency, invoices not posted, stores missing from the ERP (D-58)

### Deferred industries (reference only)

**E-commerce / marketplace (original, region-neutral list)**
- Marketplace settlement vs. order/invoice register (payment release)
- B2B marketplace invoices vs. payment received (short-pay, held, reserve release)
- Returns (customer return and RTO) vs. invoiced items, and credit/refund received
- Commission and fee validation against the rate card (category %, fixed fee, shipping slabs)
- Payment gateway / COD remittance vs. orders delivered
- Tax collected at source by marketplace (e.g. TCS/TDS) vs. tax-portal statements
- Ads/promotion deductions vs. campaign invoices

**Finance (all industries)**
- Bank statement vs. ledger (BRS)
- AR cash application: receipts vs. open invoices
- AP 3-way match: PO vs. GRN vs. vendor invoice
- Vendor statement vs. vendor ledger
- Intercompany balance reconciliation
- GST/VAT: purchase register vs. supplier filings (e.g. GSTR-2B)
- Credit card / expense statements vs. claims

**Trading / Manufacturing**
- Stock: physical/WMS vs. book inventory
- Production consumption vs. BOM standard
- Customer/distributor ledger confirmation

**FMCG**
- Distributor scheme/claim reconciliation (trade promotions)
- Primary vs. secondary sales
- Damages/expiry claims vs. returns received

**Logistics**
- Freight/carrier invoice vs. shipment manifest and contracted rates
- COD collected vs. remitted by courier
- Weight discrepancy (declared vs. charged)

## 5. Token-cost and caching strategy

Most runs repeat the same template every week or month with new files, so we cache aggressively,
in layers. The cheapest one comes first:

1. **Schema-fingerprint mapping cache (no LLM call).** Fingerprint each uploaded file as
   `hash(sorted headers + inferred types + date/number formats)`. If we have seen that fingerprint
   for this org and template, we reuse the saved mapping and skip both the mapping and questions steps.
   Repeat runs should usually make **zero** LLM calls before the report.
2. **Answer memory.** Every clarification answer is saved against (org, template, fingerprint), so
   Sawwi never asks the same question twice. Answers act as rules the next time.
3. **Exception-reason cache.** We normalise exception patterns (e.g. "settlement short by exactly
   commission delta on category X") and cache the reason classification. Only new patterns go to the LLM.
4. **Anthropic prompt caching** for the calls that remain. Prompts are ordered *most static → most dynamic*:
   `tools` → system prompt (Sawwi persona + reco rules) → template spec + glossary → org profile and
   saved mappings → **cache breakpoint** → this run's summary stats → user turn.
   Use the 1-hour cache TTL for chat sessions and bursty month-end runs. Chat history grows by
   appending only, so each turn reads the earlier turns from cache.
   Never put timestamps, run IDs or reordered JSON before the breakpoint, because any change there
   makes the cache miss.
5. **Compact payloads.** Send the LLM aggregates (counts, sums, top-N exceptions, ≤20 sample rows)
   as compact CSV or TSV, not JSON, and never the raw files.
6. **Batch API** for work that doesn't need an instant answer (bulk exception classification,
   scheduled recurring recos). This trades latency for a large discount.
7. **Model routing.** Haiku by default. Escalate to Sonnet only for narrative reports, ambiguous
   mappings Haiku flags as low-confidence, and new-template design.
8. **Structured outputs** (JSON schema / tool use) for mappings and questions, so we don't pay for
   retries or parsing failures.

Track per-run tokens (input, cache read, cache write, output) from day one so cache hit rate is visible.

**Usage dashboard (Phase 6, D-25).** Settings → Usage & cost reads `llm_usage` joined to `runs` (a call belongs to its run's workspace) and shows estimated cost, tokens, cache hit rate (cache read ÷ all prompt tokens) and the share of repeat runs that asked nothing (no chip question, no mapping call), with a cost-per-day chart and breakdowns by day, purpose, model and run. Every breakdown sorts, filters and downloads as Excel (`/api/usage`). Superadmins get the same across workspaces at `/admin/usage` (`/api/admin/usage`). Prices live in `src/lib/usage/pricing.ts` (per million tokens, dated, cache writes at the 1-hour TTL); the maths is pure in `src/lib/usage/aggregate.ts`. The page makes no LLM calls and is readable by viewers.

## 6. Stack

_Current:_ Next.js 16, TypeScript, Tailwind v4, Postgres (Neon in production via `pg`, PGlite locally and in tests; D-37, D-38), an in-memory TS matching engine (D-5, D-6), exceljs and the Anthropic SDK. The original plan is below, kept for reference.

- **Next.js 16 (this repo):** UI, auth, API routes / server actions
- **Postgres**: orgs, users, templates, mappings, answers, runs, exceptions (built in Phase 7 with raw SQL in store modules, no ORM; D-38)
- **DuckDB** (Node bindings, server-side): the matching engine over uploaded CSV/XLSX/Parquet (replaced by the TS engine, D-5)
- **Object storage** (S3/R2): uploaded files and generated reports (XLSX/PDF)
- **Anthropic SDK:** Haiku 5.5 / Sonnet 5.5, prompt caching, Batch API
- **Job queue** (e.g. Inngest/BullMQ): long-running recos and scheduled repeat runs

**Dates and numbers on screen (D-107):** the server renders in UTC and the browser in the viewer's zone, so a client component never formats a date with `toLocaleString()`: it uses `<LocalTime iso=... />` (`components/local-time.tsx`), which renders UTC (`lib/time.ts`) on the server and while hydrating, then local time. Numbers are formatted with `"en-US"`. Either mismatch fails React's hydration (error #418).

**Signed-in UI (D-122):** every page under `src/app/(app)/` is built from the shared pieces in `components/ui.tsx` (`PageHeader`, `cardClass`/`Card`, `SectionHeader`, `StatCard`, `EmptyState`, `LoadingState`/`Skeleton`, `segmentClass`, `dropzoneClass`, `buttonClass`) and `components/link-tabs.tsx` (Settings and Admin tabs), on the colour tokens in `globals.css` (light and dark). The sidebar groups and the top bar's breadcrumbs both come from `components/shell/nav.ts`; each live automation has its own sidebar entry.

## 6a. Accounts, workspaces and paywall (SaaS groundwork)

- **Public:** `/` intro page, `/signup`, `/login`, `/forgot-password`, `/reset-password` (D-46), and the SEO pages `/reconciliation/*` and `/reconciliation-templates/*` with `sitemap.xml`, `robots.txt` and `opengraph-image` (D-47). `src/proxy.ts` guards only the routes in its matcher, so these need no change there. Everything else needs a session (`src/proxy.ts` does an optimistic cookie check; `src/lib/saas/session.ts` re-validates against the DB in every page, action and route).
- **Accounts:** email + scrypt password, DB-backed sessions (only the token hash is stored). Each sign-up creates a workspace (`orgs`) whose fixed `key` files its runs, mappings and members; the business profile lives on the workspace. Invited emails join the inviting workspace on sign-up or login.
- **Roles:** owner / admin (team, profile, plan) / editor (run reconciliations) / viewer (read reports only).
- **Paywall:** plans and limits in `src/lib/saas/plans.ts`, with the rules in `entitlement()`. Off by default (early access); a superadmin turns it on in `/admin`. Blocked workspaces keep read access to existing reports. What can't be paid by card is asked for, and a superadmin approves it.
- **Free plan (D-99, limits from D-132):** no card. A trial that has ended is on Free (`effectivePlan()`, nothing written), and a Stripe subscription that stops drops to `free`. Free is for one person and allows 5 reconciliations and 10 purchase invoices a month, 1 connection, no schedules, no new settlements, COD remittances or supplier orders, and 3 AI invoice readings and 10 Ask Sawwi calls in any 24 hours.
- **One person on Free (D-132):** in a workspace on Free, everyone but the owner gets `access: "viewer"` from `getCurrentSession()`, worked out on each request and never written. `session.role` keeps their real role, and decides who can change the plan and the team.
- **Limit enforcement (D-99):** one place, `src/lib/saas/limits.ts`. It reads the usage (`billingState()`) and the paywall switch, calls `entitlement(state, paywall, action)` and sends `plan_limit_hit` on a refusal.
  - `runBlocker(action)` calls it for signed-in work: `run` (starting a reconciliation), `invoice`, `schedule`, or `work` (anything else new, which checks only role and suspension).
  - `automation` guards new settlements, COD remittances and supplier ordering rounds, in the services themselves, so files arriving through the Inbox are covered too. Existing ones can be opened and finished.
  - Invites and connections call `blockFor()` with `invite` and `connector`.
  - `capturePdf` (each new invoice), `aiGuard` (AI readings) and the agent loop (each model call) call `planBlock()`. A plan's AI allowance applies before the platform caps (`SAWWI_AI_INVOICES_PER_DAY`, `SAWWI_AGENT_CALLS_PER_DAY`), so the tighter one wins.
  - Limit messages end with "Upgrade in Plan & billing", which `LimitText` (`components/billing/limit-text.tsx`) links to the billing page. The billing page lists usage against every limit (`usageRows()`).
- **Card payments (Stripe):** `/checkout/[plan]` embeds Stripe Checkout (`ui_mode: embedded_page`, subscription mode) with card, Apple Pay / Google Pay and Link. Prices are found in Stripe by lookup key (`sawwi_<plan>_<month|year>`, made by `scripts/stripe-setup.mts`; monthly falls back to `STRIPE_PRICE_*`) and cached for five minutes (`cardOffers()`); one Stripe Customer per workspace. `/checkout/return` verifies the session belongs to the workspace and applies the plan at once; `/api/stripe/webhook` (signature-verified) keeps it in sync for renewals, failed payments, cancellations and portal changes. "Manage billing" opens Stripe's billing portal. Checkout is offered only while the paywall is on; Enterprise stays a request.
- **Subscriptions, trials and transfers (D-127):** `purchase()` (`lib/stripe/checkout.ts`) decides whether someone can buy a plan, for the checkout page and both actions. `switchPlan` changes the running subscription. `syncSubscription()` re-reads a subscription and writes its plan, period, cancellation and failed renewal to `orgs`; only the workspace's current subscription can end its plan. `effectivePlan()` moves an unpaid plan (`past_due_since`, or `paid_until` for bank transfers) to Free 14 days after it was due, without writing anything. The hourly `billing_notices` job sends the ending notices (`lib/email/billing.ts`).
- **Superadmin:** granted only via `SAWWI_SUPERADMIN_EMAILS`. Console at `/admin`: paywall, trial length, open sign-ups, plan requests, workspaces (plan, trial, suspend), users and AI usage across workspaces, with Excel exports.
- **Storage:** Postgres (D-38). `src/lib/saas/store.ts` holds all SQL for this; tables are created in `src/lib/db.ts`.

## 6b. Database (Phase 7, D-37, D-38)

- **One dialect, two drivers.** `src/lib/db.ts` opens `pg` (a pooled connection to Neon, closed cleanly on Vercel via `attachDatabasePool`) when `DATABASE_URL` is set (or `SAWWI_DATABASE_URL`, its name under the Vercel integration's "SAWWI" prefix), and PGlite (Postgres compiled to WASM, in-process) otherwise: `.data/pglite` in development, a fresh in-memory database per test file under Vitest. On Vercel, a missing `DATABASE_URL` is an error rather than a silent local database.
- **API.** `getDb()` returns `all`, `get`, `run` (→ `{ changes }`) and `tx(fn)`, all async. Store modules keep `?` placeholders; `toPositional` numbers them for Postgres. COUNT/SUM (int8, numeric) come back as JS numbers.
- **Schema.** Numbered, append-only migrations in `db.ts`, recorded in `schema_migrations` and applied on first use under an advisory lock, so cold-starting instances don't race. Columns stay `TEXT` (ISO dates, JSON strings) as in the SQLite schema; JSON is read with `::jsonb` where SQL needs it.
- **Guard rails.** The type-aware lint rules `no-floating-promises`, `no-misused-promises` and `await-thenable` fail on a missed `await`, since a Promise is always truthy.

## 6c. Files (Phase 7, D-39)

- **Store.** `src/lib/files/storage.ts`: a private Vercel Blob store when one is connected (`BLOB_STORE_ID`: the SDK signs in with the deployment's short-lived Vercel OIDC token) or a read-write token is set (`BLOB_READ_WRITE_TOKEN`, or `SAWWI_`-prefixed), `.data/files/` otherwise; on Vercel, no store is an error. Keys are built on the server: `runs/<run>/<slot>.csv` is a slot's normalized table (what `run_files.stored_path` holds and every later step reads); `incoming/<run>/<slot>/<n>-<random>.<ext>` is a raw browser upload waiting to be parsed. Reads skip the CDN cache, so a replaced file is never stale. Blobs are private: nothing is reachable by URL without the token.
- **Uploads.** Vercel caps a function's request body at 4.5 MB, below the 25 MB upload limit. With Blob on, the run page uploads each file straight to Blob (`@vercel/blob/client`, multipart above 5 MB) using a presigned URL from `/api/runs/[id]/uploads` (`handleUploadPresigned` + `issueSignedToken`). That route checks the run belongs to the workspace, runs `runBlocker()`, refuses the demo store, and signs a 10-minute `put`-only token for one path in the run's `incoming/` folder, limited to the upload types and 25 MB. The page then posts `{ slot, uploads }` to `/api/runs/[id]/files`, which only accepts that run's slot folder, re-checks the total size, parses, and deletes the raw copies whatever happens. Locally, files are posted as multipart form data, as before.
- **Deleting.** The demo store's daily reset deletes its runs' `runs/` and `incoming/` folders. Raw uploads abandoned between the two requests are cleaned up by the jobs runner (Phase 7, PR 6).

## 6d. Deployment (Phase 7, D-41)

Vercel project `hypermax-solutions/sawwi`, functions in `fra1` (`vercel.json`) next to the Neon database. `/api/health` reports whether the database and file store answer. Everything else (what production needs, environment variables, shipping, rollback, restore) is in `docs/DEPLOY.md`.

## 6e. Background jobs (Phase 7, D-42)

- `jobs` table (migration 2): kind, unique key, payload, status (queued → running → done / failed), run-after time, attempts, lock expiry, result or last error.
- `src/lib/jobs/store.ts`: queue by key (a duplicate key is a no-op), claim due jobs with `FOR UPDATE SKIP LOCKED` (a running job whose lock expired is taken again), finish, fail with retry, prune.
- `src/lib/jobs/runner.ts`: `tick()` queues the periodic jobs for the current period (keys like `demo_reset:2026-11-07`, `cleanup_incoming:2026-11-07T10`, `mailbox_pulls:2026-11-07T10:15` for the Inbox's per-mailbox pulls, D-121), then runs due jobs in batches of 5 within a 45 s budget. Failures retry after 1 and 2 minutes, and fail for good after 3 attempts; an unknown kind fails at once. Handlers are idempotent.
- Jobs: `demo_reset` (D-32, also still checked on each demo request), `cleanup_incoming` (raw uploads over an hour old, D-39), `prune_jobs` (done jobs over 30 days), `schedule_reminders` (hourly, D-45) and `send_email` (one per message, D-45).
- `runJobsNow(keys)` claims and runs only those jobs; a request uses it from `after()` to send an email it just queued without waiting for the next tick. A handler error with `retryable: false` fails the job at once.
- `/api/cron/tick` is called every 15 minutes by Vercel Cron (`vercel.json`), with `Authorization: Bearer $CRON_SECRET` checked in constant time. Admin shows the last 15 jobs.
- Next on this: scheduled connector pulls (D-27) as a new job kind.

## 6f. Email (Phase 8, D-44, D-45)

- **Transport.** `src/lib/email/send.ts`: Resend's REST API with `RESEND_API_KEY`, a log line without it (with the body only off Vercel). Sender `EMAIL_FROM`, default `Sawwi <sawwi@sawwiapp.ai>`. Each request carries the job key as `Idempotency-Key`. 429/5xx are retryable; other errors aren't.
- **Design.** `templates.ts` renders every email into one HTML layout (`layout()`: logo, card, heading, paragraphs, figure tiles, a button, footer; tables and inline styles, light palette from `globals.css`) plus a plain-text copy. `scripts/send-test-email.ts` sends one of each to an address, run by hand with a key.
- **Queue.** `src/lib/email/queue.ts`: `queueEmail(key, payload)` adds a `send_email` job (template name, data, recipient, and the user and topic to re-check). `sendSoon(keys)` sends them from `after()`. `deliver.ts` re-checks the recipient's switch, renders (`templates.ts`, pure) and sends.
- **Who gets what.** `src/lib/email/store.ts` holds the SQL: `email_prefs` (migration 3: reminders, notices; no row = on) and `recipients(orgKey, roles, topic)`, which leaves out suspended workspaces, deactivated teammates and anyone with that topic off.
- **Reminders** (`reminders.ts`): the hourly `schedule_reminders` job reads each workspace's schedule rows (`schedules/view.ts`, the same due maths as the Schedules page) and queues one email per due period (no run yet, due in the last 7 days) for each owner, admin and editor: key `email:reminder:<schedule>:<period>:<user>`. The demo store is skipped.
- **"Ready to review"** (`notices.ts`): `reconcileRun` queues one email per other member of the workspace, any role (key `email:ready:<run>:<user>`), with the exception count and value, rows matched and the report link, and sends them right after the response.
- **Password reset** (D-46): `/forgot-password` → `requestPasswordReset` (`src/lib/saas/reset.ts`; SQL in `reset-store.ts`, tables `password_resets` and `reset_requests`, migration 4) → a `reset` email with `/reset-password?token=…` → `resetPassword` uses the token once, sets the password, voids other links and deletes the user's sessions → `/login?reset=1`. Rate limits are counted in the database by hashed email (3 an hour, silently) and hashed IP (10 an hour, with an error).
- **Settings → Email** (`/settings/email`): each person's own switches, any role. The demo store sends nothing.

## 6g. Public pages and SEO (Phase 8, D-47)

- **Routes** (`src/app/(marketing)/`, with the shared header and `MarketingFooter`): `/reconciliation` (hub), `/reconciliation/[slug]` (nine pages from `src/lib/seo/solutions.ts`), `/reconciliation-templates` and `/reconciliation-templates/[id]` (one per seeded template). All are static, prerendered from `generateStaticParams`.
- **Automation pages** (D-128): `/finance-automation` and `/finance-automation/[slug]`, one per live use case, from `src/lib/seo/automations.ts`, with demo pictures in `public/site/`.
- **Pricing, contact and legal pages** (D-129): `/pricing` from `lib/saas/plans.ts`; `/privacy` and `/terms` from `src/lib/seo/legal.ts` (`LEGAL_UPDATED` is their date); `/contact` posts to `sendContact` (`app/actions/contact.ts`), whose rules, spam filter and limits are in `src/lib/contact.ts`. The message is emailed to `COMPANY.email` (`src/lib/company.ts`) and not stored.
- **Help centre** (D-130): `/help`, `/help/[slug]` and `/help/manual`, from the articles in `src/lib/help/`. `search.ts` ranks the entries of `/help/search.json` in the browser. `app-links.ts` maps each app screen to its article for the Help button in the top bar.
- **Customer API** (D-131): `GET /api/v1/<path>`, read only, with a Bearer key from Settings, Developers. `src/lib/api/catalog.ts` lists what it gives out; `keys.ts` stores and counts keys (`api_keys`, migration 23), `query.ts` checks the filters, `read.ts` reads one workspace's records, `serve.ts` answers. `/developers`, `/developers/reference` and `/api/v1/openapi.json` are made from the catalog. To add a field: add it to the catalog and to `read.ts`; a test fails until they agree. `src/lib/seo/ard.ts` is the listing for AI agents under `/.well-known/`.
- **Facts from code:** template pages render the spec's sources, checks (ruled ones as checks, the rest as "listed for review") and outputs (`components/marketing/template-details.tsx`). `src/lib/seo/coverage.ts` says which connector fills which slot, and `seo.test.ts` checks it against each connector's reports.
- **Metadata:** `pageMetadata()` (`src/lib/seo/metadata.ts`) sets the title, description, canonical, OpenGraph and Twitter cards with the shared image (`app/opengraph-image.tsx`). `metadataBase` is `APP_URL`. JSON-LD helpers are in `src/lib/seo/jsonld.ts` (`SoftwareApplication`, `BreadcrumbList`, `FAQPage`), rendered by `components/marketing/json-ld.tsx`.
- **Crawling:** `app/sitemap.ts` (every public page with its date, from `src/lib/seo/pages.ts`), `app/robots.ts` (app routes and reset pages disallowed, AI crawlers named; previews disallow everything) and `/llms.txt` (`src/lib/seo/llms.ts`). `pnpm submit:search` tells IndexNow engines after a deploy (D-126).

## 7. Build phases

Status: see `docs/PROGRESS.md` (kept current) and `docs/DECISIONS.md`. Phases 1–7 done (Phase 6: usage dashboard §5, scheduled runs, connectors and the demo store §9, chat panel; Phase 7, D-37: live on Vercel + Neon with Postgres everywhere, private Blob uploads, a connector key ring and the jobs table). Phase 8 (D-44) is in progress: email through Resend (§6f: reminders, "ready to review" notices, password reset) and public SEO pages for the reconciliations Sawwi covers (§6g). Phase 3 = deterministic matching engine (`src/lib/recon/`) running each template's links and check rules, report UI with sort/filter, Excel export of every table. Phase 4 (PR #2) is merged; its notes follow. PDF inputs (§8, PR #4) are merged.

Phase 4 (`src/lib/insights/`):
- **Analysis above the report.** Claude Sonnet 5.5 writes a headline, up to four findings and three next steps from a digest (`digestText`: totals, per-check counts/values and the 8 largest exceptions by key, never rows). Fetched after the report renders, then cached per result in `run_narratives`, so re-opening a run costs nothing. No API key, or a viewer opening an uncached run: the rule-based summary (`ruleNarrative`), not cached so a later key still writes one.
- **Chat panel (D-33).** The run's chat is portalled into the app shell's right-hand panel (`components/shell/chat-panel.tsx`, `#chat-panel-slot`), opened from the top bar. It docks from 64rem, can be resized by dragging its left border (or with the arrow keys) between 300 and 720 px, and is a drawer on narrow screens. Open state and width are kept on `<html>` (`data-chat`, `--chat-width`) and restored before paint (`lib/chat-panel.ts`). Run pages open it by default where it docks, without saving that as the user's choice (D-34). A fresh chat lists canned questions (D-35): on a run, the `about` intent answers them from the template by rules (`src/lib/insights/about.ts`); in the general panel, fixed answers. A waiting setup question opens it, or marks the chat button with a dot.
- **Follow-up chat** on the run page, chips first: "What should I fix first?" (ranked by value × severity in code, zero tokens), "Break down <check> by key/month/SKU/…" (grouped in code from the rows behind each exception; Excel at `/api/runs/[id]/breakdown`), "Draft email to <counterparty>" (Sonnet, from one check's aggregates and its 15 largest items; copyable), "Explain <exception>" (Haiku 5.5, from that exception's own rows; also an Explain button per exception row), and free text (Haiku, digest + earlier follow-ups). Every AI answer has a code-written fallback. Messages live in `messages` with a `payload_json` card (email, breakdown, fix list).
- **Prompt caching.** Every call sends the same two system blocks with `cache_control` (1h): fixed instructions shared by all runs, then the run digest shared by every turn on that run. Sonnet calls use the server-side refusal fallback (`fallbacks: "default"`). Usage is logged per purpose (`narrative`, `email_draft`, `explain`, `chat`).
- **No template fits.** The gallery's "Start a custom reconciliation" names the two files (preset chips or free text) and picks a tolerance; the run uses the generic two-file spec (`src/lib/templates/custom.ts`: key + amount, optional date/description; missing either side, amount mismatch, duplicates). Its fields are always confirmed with chips (`confirmColumns`), with no AI guess. "Save as a reusable template" stores the spec per workspace (`custom_templates`) and copies the confirmed mappings, so the next run with the same exports asks nothing. Saved templates show under "Your templates" in the gallery. `src/lib/runs/templates.ts` resolves catalogue, generic and saved templates for every run.
- Chat and analysis actions keep `getOwnedRun` + `runBlocker()`; downloads are read-only like the other exports.

Phase 6, scheduled runs (D-26, `src/lib/schedules/`):
- A schedule is a template + cadence per workspace (`schedules` table): weekly on a weekday, or monthly on a day of the month (29–31 clamp to the month end), in UTC. Editors add one from the template page.
- Due state is computed when a page loads (`due.ts`, pure). There is no job runner. The first due date is the first occurrence on or after creation. A schedule is due when its latest occurrence has no run, in progress when that period's run has no report yet, and up to date once it has one. Paused schedules are never due.
- **Due now** (Home, and `/schedules` in the sidebar) lists due schedules. Start (`startScheduledRun`) checks `runBlocker()`, creates an ordinary run tagged with `runs.schedule_id` and `runs.schedule_period`, and opens it; a second click opens the same run. The mapping cache makes a repeat with the same exports ask nothing. Runs are created only on Start, so they count toward the plan's monthly runs only when used.
- Pause, resume and delete need edit rights. Viewers see schedules and the Excel export (`/api/schedules`).
- Emailed reminders (D-45, §6f): the hourly sweep mails owners, admins and editors once per due period. Later: connector-triggered runs (a pulled file goes into the period's run).

Decision (Phase 3): matching runs in TypeScript in memory rather than DuckDB. Uploads are capped at 25 MB (~200k rows), which in-memory joins handle in well under a second, and it avoids a native binary in deployment. Revisit DuckDB if volumes grow.


1. Onboarding, template catalogue (seeded specs) and gallery UI
2. Upload, file profiling, mapping (cache + Haiku), chip-question chat
3. DuckDB matching engine executing template specs, plus exceptions
4. Report UI and export; narrative and follow-up chat; email drafts
5. Generic reco when no template fits, and save-as-template
6. PDF inputs: bank statements, invoices and settlement statements as PDF (§8)
7. Usage/cost dashboard, scheduled runs, connectors (marketplace APIs, ERP, bank feeds)
8. Go live: Postgres (Neon), object storage (Vercel Blob), key management, deploy (Vercel), job runner (D-37; the repo's Phase 7)
9. Email (Resend: reminders, notices, password reset) and SEO pages (D-44; the repo's Phase 8)
10. Automation: documents → reviewed ERP entries, starting with purchase invoices (§10, D-60; the repo's Phase 9)

## 8. PDF inputs

GCC bank statements, supplier and marketplace invoices and settlement statements often arrive only as PDF. Any slot accepts `.pdf` next to CSV, TSV and XLSX. A PDF becomes the same `{ headers, rows }` table that `parseUpload` (`src/lib/files/parse.ts`) returns for a CSV, so profiling, the mapping cache, chips and the engine are unchanged. Everything here is code; this step makes no LLM calls and sends nothing off the server (D-2, D-21, D-24).

**Order, cheapest and most exact first** (`src/lib/pdf/index.ts`):

1. **Embedded ZATCA e-invoice XML.** KSA invoices are PDF/A-3 with the UBL 2.1 XML attached. When an attachment is UBL (`Invoice` / `CreditNote`), Sawwi reads number, date, seller and buyer with VAT numbers, PO reference, currency, net, VAT, total and every line (`src/lib/pdf/zatca.ts`, with a small XML reader in `xml.ts`). Credit notes come out negative.
2. **Text layer** (`pdfjs-dist`, legacy build, in Node; no native binary, pages are never rendered; its worker is imported by name and handed over as `globalThis.pdfjsWorker` so Vercel's file tracing deploys it, D-78). Text items keep their positions (`read.ts`) and become words, then lines grouped by y (`layout.ts`). The header line is the one whose cells best match a vocabulary of English and Arabic column names (date, value date, narration, reference, debit, credit, amount, balance, qty, unit price, SKU, net, VAT, total…), with tightly set labels split apart. Column x-bands come from the header cells widened by the data under them (whitespace channels across the rows), so right-aligned amounts and long narrations land in the right column. Then, per page:
   - rows start at a date (or an amount, for tables without dates); lines in between are wrapped narration and fold into the row above;
   - repeated headers on later pages, page footers ("Page 2 of 3"), "balance brought/carried forward", opening/closing balance and total rows are set aside, not returned as rows;
   - statement metadata (issuer, account, IBAN, period, currency, opening and closing balance, printed totals) is kept apart from the rows and shown next to the file;
   - Arabic-Indic digits (٠–٩, ۰–۹) and Arabic separators (٫ ٬) are normalised, bidi marks are dropped, and Arabic text is put in reading order (RTL runs inside LTR lines and vice versa). Arabic headers list columns right to left;
   - amounts are normalised: `1,234.50 DR` and `(1,234.50)` are negative; a single signed Amount column (or Amount + Dr/Cr) also gets Debit and Credit columns.
   The PDF is then classified: **statement** (balance + debit/credit/amount columns), **invoice** (invoice wording + an invoice number; header fields by label, the line table, and the subtotal/VAT/total block), or any other **table** (settlement and payout statements).
3. **Local OCR for scanned pages (D-24).** When a PDF has no text layer, the scan on each page (the largest image, decoded by pdf.js itself, so no page rendering or canvas is needed) is OCR'd on the server by `tesseract.js` (WebAssembly, English + Arabic, `src/lib/pdf/ocr.ts`). The language data comes from the `@tesseract.js-data/eng` and `/ara` npm packages (`4.0.0_best_int`), copied to a local temp folder, and is never fetched from a CDN. The worker thread's code, the tesseract cores and this language data are added to every function's trace in `next.config.ts` (`outputFileTracingIncludes`), because the tracer can't follow the paths they're loaded from (D-79). Page images never leave the server and nothing goes to Claude. The OCR words carry positions and confidence and go through the same table reader, layout memory and checks as a text PDF. Guards: up to 20 scanned pages per file, decoded and OCR'd one page at a time with pdf.js's page images released after each, one recognition at a time, and the worker ended after each job, because its WebAssembly memory only grows (about 2 GB per Arabic page, D-100); specks with no letters or digits dropped. The result is marked as OCR (method, average confidence, low-confidence rows) on the file card, in the chat and in a banner over the preview. A scan with no balance or VAT figures to check against holds the run with a question, like a failed check.
4. **ZATCA QR (TLV) fallback.** When an invoice's text lacks the total, VAT or seller VAT number, or a scan has no readable text, QR images on the first and last page are decoded in pure JS (`jsqr`) and the base64 TLV (seller, VAT number, timestamp, total, VAT) fills the gaps.

**Table shape.** Statements and other tables keep their own column names, so the header fingerprint (and with it the saved mapping) is stable from one month to the next. Invoices get fixed column names that the known-header heuristics map (`Invoice number`, `Supplier`, `PO number`, `Amount excl. VAT`, `VAT`, `Total incl. VAT`…). The slot decides the grain: slots with SKU, quantity, unit price or line amount fields get one row per invoice line, others one row per invoice (D-22).

**Layout memory** (`pdf_layouts`, per workspace). After a text-layer read, the recipe (issuer key from the top lines of page 1 without digits, header tokens, column names, roles and x-bands) is saved. The next PDF from the same issuer finds its header by the saved tokens and reuses the column roles, even if its header words aren't in the vocabulary. The file card shows "PDF layout remembered". With the mapping cache, a repeat statement from the same bank asks nothing.

**Checks before matching** (`statement.ts`, `invoice.ts`):
- statements: opening + credits − debits = closing; rows add up to printed totals; every printed running balance follows from the one before, including carried/brought-forward lines between pages. A one-off misprint is reported once, and after a missing row the walk re-syncs on the printed figures;
- invoices: lines add up to the subtotal; qty × unit price = line amount; VAT = rate × net, at the printed rate or the GCC standard rate it matches (5% UAE and Oman, 15% KSA, 10% Bahrain), and flagged if it isn't the workspace's country rate; net + VAT = total.
Results show under the file (✓/✕ with figures). A failed check is posted in the run chat as a question ("Use these rows anyway?" / "I'll upload a corrected file") that holds the run until the user continues or replaces the file, and the Preview data tab shows a red banner above the extracted rows (D-23).

**Several files into one slot.** The drop zone takes several files at once (up to 50, 25 MB in total). Each is read on its own and the tables are stacked with a `Source file` column first and the union of the columns (`parseUploads`). A month of supplier invoices becomes one row per invoice, or per line.

**Refused, with a message:** password-protected PDFs; PDFs over 200 pages; scans over 20 pages; scans OCR can't read ("upload a clearer scan, at least 200 dpi…"); and files that aren't readable PDFs. While a PDF upload runs longer than a moment, the drop zone says "Reading scanned pages…".

**Storage.** How each PDF was read (kind, method, pages, metadata, checks, rows set aside) is stored with the run's other checks (`run_checks`, key `pdf_<slot>`, via `store.setPdfInfo`) and served in the run view. The extracted table is stored as CSV like any upload, so preview and Excel export work unchanged.

**Tests:** `src/lib/pdf/pdf.test.ts` and `src/lib/runs/pdf-ingest.test.ts` generate synthetic PDFs (`src/lib/pdf/fixtures/make.ts`, with `pdf-lib` and `qrcode` as dev dependencies): a one-page statement, a three-page statement with carried-forward lines and repeated headers, a misprinted statement, a text invoice, a ZATCA PDF/A-3 with UBL XML and QR, a QR-only invoice, a password-protected file, and scanned (image-only) versions of the statements and the invoice rendered with Liberation Sans through `pureimage`. Text PDFs have golden tables; OCR tests assert the key fields and checks, so they tolerate OCR noise. Arabic and RTL reading is tested on positioned text items, because the standard PDF fonts can't draw Arabic, and there is no Arabic scan fixture yet: the fixture renderer can't shape Arabic script. The Arabic OCR data loads in every OCR test. Real anonymised samples are still wanted (Emirates NBD, ADCB, Al Rajhi and SNB statements; Noon and Amazon invoices).

## 9. Connectors (planned, Phase 6 part 3, D-27)

Status: **framework, the Shopify orders connector (D-28), the Business Central connector (D-29), the Magento 2 connector (D-30) and the QuickBooks Online, Xero and NetSuite connectors (D-80–D-85) are built**; the rest of this section is the plan. Each connector needs real accounts and credentials, so live checks wait for the user, who connects with their own account. An agent never enters real credentials, and tests never call a provider.

**What's built (D-28, `src/lib/connectors/`).**
- `types.ts`: a `Connector` has credential fields, reports, `parseCredentials`, `test` (one cheap read-only call) and `pull(report, window)`, which returns a `ParsedTable`. `fetch` and `sleep` are injected, so tests replay synthetic responses (`fixtures/shopify.json`).
- `shopify.ts`: Admin GraphQL `2026-10`, `orders` query paged by cursor (250 a page), backoff on HTTP 429/5xx and `THROTTLED`, readable errors for 401/403/`ACCESS_DENIED`. The store must be `*.myshopify.com`, so a connection can't point the server at another host. Auth is an Admin API token from a custom app with `read_orders` (`read_all_orders` for orders older than 60 days). It returns 15 fixed columns ("Order", "Created at", "Financial status", "Payment gateway", "Total", "Total refunded", …), which the known-header heuristics map onto the webstore orders slot with no AI.
- `crypto.ts` (D-40): envelope encryption. Each secret is sealed (AES-256-GCM) with its own random data key, which is wrapped by a named master key from `SAWWI_CONNECTOR_KEYS` (`id:key,…`, first active; the older single `SAWWI_CONNECTOR_KEY` counts as `k0`). Format `v2.<keyId>.…`; v1 secrets from D-28 still open. The workspace and provider are bound in as associated data, so a secret copied to another workspace won't decrypt. Without a key, connections can't be added. `keyring.ts` reports which key each secret is under and re-wraps them under the active key; superadmins run it from Admin → Connection secrets after adding a new key, then remove the old one.
- `store.ts`: `connections` (encrypted secret, status, last error, last import) and `connection_syncs` (every import, with its window, run, slot, rows and status).
- `service.ts`: `addConnection` (validate, test, encrypt) and `pullIntoRun`. `pullIntoRun` pulls, writes CSV and calls `ingestFiles` on the slot, so it's the same path as an upload: the mapping cache, chips and checks all apply. Auth or scope failures mark the connection "Needs attention"; an empty period doesn't.
- UI: Settings → Connections lets owners and admins add or remove a connection; everyone sees the list and the import history (sort, filter, Excel at `/api/connections/syncs`). On a run, each file slot has "Import from a connection" with a period (default: last month, UTC), offered to editors and up. It posts to `/api/runs/[id]/pull` behind `runBlocker()`.
- `business-central.ts` (D-29): Dynamics 365 Business Central online, API v2.0, client-credentials OAuth (tenant, environment, client ID, secret, optional company). Twelve reports, each a small spec (entity, date field, `$expand` for lines, fixed columns): sales invoices / invoice lines / credit memos, open sales order lines, shipment lines, open purchase order lines, receipt lines, purchase invoice lines, and posted sales invoices (D-52) and credit memos (D-53) for web orders: only documents with an External Document No., the store's order number, plus the sell-to e-mail; posted web invoices in document and local currency (D-58: API v2.0 documents carry no currency factor, so LCY = amount × the `currencyExchangeRates` rate in force on the posting date; the store comes from Global Dimension 1), and items with inventory and unit price (D-54), which has no date field, so it's pulled without `$filter` whatever the window. Paging follows `@odata.nextLink` (API host only); 429/5xx back off; Entra `AADSTS…` codes and BC 401/403/404 become readable messages. Invoice lines get "Delivery note no." from the order's shipments when that is unambiguous. Report slot hints may name `template/slot`, ranked first on the run page (`slot-fit.ts`).
- `mock/`: in-process stand-ins with invented October 2026 data: a Business Central tenant (Entra token, companies, `$filter`/`$expand`, paging), a Magento store at a reserved `.example` address (search criteria, paging), and one distributor's books served as a QuickBooks sandbox company, a Xero organisation and a NetSuite sandbox account (D-85, `accounting-data.ts`; the NetSuite mock verifies each request's OAuth 1.0a signature). Tests use them, and the demo store's built-in sources (`demo:<id>`) pull from them through `demoDeps`, which refuses any other host. The mock tenant has two companies with data: "Sawwi Demo Trading LLC" (B2B and purchasing) and "Sawwi Demo Store LLC", the demo Magento store's books (D-52). Each is its own demo source; a source can be limited to some of its connector's reports (`reports`, `demoSourceOffers`), so the web reports come only from the store company and the B2B demo results don't change.
- `magento.ts` (D-30): Magento 2 / Adobe Commerce REST `/rest/V1` with an integration token (Bearer). Reports: orders, invoices (order number and customer e-mail looked up from the internal ID, D-52), credit memos as totals with shipping and adjustment refunds (D-53), stock per SKU and source from Multi-Source Inventory `inventory/source-items` (current, not filtered by date, sorted by SKU and source for stable paging; only in-stock sources are sellable; D-54), invoices by store view and currency (store view codes from `store/storeViews`, `base_to_order_rate`, D-58), Adobe Commerce gift card accounts rolled forward from their balance history, and gift card and store credit redemptions on orders (D-57), sales by payment method (payable orders totalled per provider and method, net of online refunds; provider from the method code, D-56), product prices of simple, virtual and downloadable products with special price and dates from `custom_attributes`, checked as of the period's end or today if earlier (D-55), credit memo lines (order number looked up likewise), shipments with one row per tracking number (weight in kg via `store/storeConfigs`). Search criteria on `created_at` (UTC, whole days), paging stopped at `total_count`.
- `demo.ts`, `demo-fill.ts`, `mock/demo-files.ts`, `mock/marketplace-files.ts`, `mock/finance-files.ts` (D-31, D-32, D-36): all 30 templates have demo data; the demo store's built-in sources: two Business Central companies and the Magento store from the mocks plus a credential-free "Demo data" source with made-up files (a marketplace seller's sales, settlements, fees, ads, returns, claims and stock; card and Tabby settlements; courier, warehouse and bank files; customer and supplier statements, a price list, RMAs, cheques, payouts and imports, `mock/finance-files.ts`). All 30 templates have demo data (D-34). "Fill with demo data" on the run page (`/api/runs/[id]/demo-fill`) fills every empty slot for October 2026. Only the demo workspace sees any of it.
- **OAuth sign-in** (D-81, `oauth.ts`, `oauth-flow.ts`, `/api/connections/oauth/[provider]/start` and `/callback`): a connector with `oauth` has no form; "Connect with …" sends an owner or admin to the provider with a random state kept in a short-lived httpOnly cookie bound to the provider and workspace. The callback checks it, swaps the code for tokens (`complete`), tests and saves the connection, replacing the tokens of an existing connection to the same account. Access tokens are reused until 2 minutes before expiry; a refresh rotates the refresh token, which `deps.saveCredentials` (set by `service.ts` for saved connections) seals and stores again. Sawwi's app keys are `SAWWI_QUICKBOOKS_CLIENT_ID/_SECRET` and `SAWWI_XERO_CLIENT_ID/_SECRET`; the redirect URI is `APP_URL/api/connections/oauth/<provider>/callback`.
- `quickbooks.ts` (D-82): QuickBooks Online Accounting API v3, OAuth. Query endpoint, 1,000 rows a page, GET only. Reports: invoices (status from Balance), invoice lines, credit memos, purchase order lines, bill lines (PO number looked up from `LinkedTxn`), products and services. Realm ID digits only; production or sandbox host fixed per connection (`SAWWI_QUICKBOOKS_ENVIRONMENT`).
- `xero.ts` (D-83): Xero Accounting API 2.0, OAuth, one organisation per connection (`xero-tenant-id`), granular read-only scopes (`SAWWI_XERO_SCOPES` overrides). Reports: sales invoices and lines, credit notes, purchase order lines, bill lines and items; posted documents only (`Statuses=AUTHORISED,PAID`), paged to `pagination.pageCount`, 429 honours `Retry-After`.
- `netsuite.ts` (D-84): NetSuite SuiteQL over REST with token-based auth (OAuth 1.0a HMAC-SHA256 signed per request; account ID, consumer key/secret, token ID/secret). Nine reports, one query each: invoices, invoice lines, credit memos, sales order lines, item fulfillment lines, purchase order lines, item receipt lines, vendor bill lines, inventory items. Dates formatted in SQL, item lines only, signs undone with ABS. Host from the validated account ID only.
- `net-guard.ts` (D-30): every live request (all connectors) must be https to a public host name whose addresses are all public; redirects are refused. `liveDeps` applies it; mocked URLs skip it.
- Not built yet: scheduled pulls (needs a job runner), other OAuth apps (Shopify public app, Amazon LWA), token revocation on disconnect, Automation writes to QuickBooks/Xero/NetSuite, KMS key management, BC ledger entries (need a custom API page), and the other sources below.

**Public demo store (D-32, `src/lib/demo/`).** "Try the live demo" (landing and login pages, `startDemo`) signs the visitor into one shared workspace, key `_sawwi_demo`, as an Editor with no usable password. It has invented data only: built-in sources, uploads off, connections read-only, and no AI calls (`llmAvailable(orgKey)` is false). A banner shows when it next resets. `getCurrentSession` calls `resetDemoIfDue()` for the demo workspace: the first request after 00:00 UTC deletes every row under the demo key, and its runs' rows and uploads (`demo/store.ts`, generic over tables with `org_key` / `run_id`), then records the time in `demo_state`. `SAWWI_DEMO=off` turns it off.

**Principle: a connector is just another way a file arrives.** A connector pulls a report from a source's API and turns it into the same `{ headers, rows }` table that `parseUpload` returns. From there the path is unchanged: `ingestFiles` → profile → fingerprint → mapping cache → chips → engine (D-3, D-5). No connector code touches matching, and nothing new goes to the LLM (D-2). Each connector and report type emits a fixed set of column names, so its fingerprint is stable. After the first run's mapping is confirmed, every later pull maps from the cache and asks nothing.

**Which sources first.** Ranked by value to GCC sellers, ease of getting API access, and whether a free test account exists:

| Order | Source | Feeds templates | API and auth | Notes |
| --- | --- | --- | --- | --- |
| 1 | **Shopify** | Orders vs gateway, refunds vs returns, bank vs payouts | Admin GraphQL API, OAuth (custom or public app), read-only scopes `read_orders`, `read_shopify_payments_payouts` | Free development stores. Payouts and balance transactions only for Shopify Payments; other gateways come from the gateway connector |
| 2 | **Odoo** | Ledger side of bank, customer, supplier and B2B recos | JSON-RPC / XML-RPC with a per-user API key (Odoo 14+) | Free trial or self-hosted Docker for testing. Read-only user. `account.move.line`, `sale.order`, `purchase.order`, `stock.picking` |
| 3 | **Amazon SP-API** | Settlement vs orders, fees vs rate card, returns, FBA inventory, reimbursements | Reports API (`GET_V2_SETTLEMENT_REPORT_DATA_FLAT_FILE_V2`, order and FBA reports), Login with Amazon OAuth, seller authorises the app | Needs a registered developer profile and app review (weeks). Highest value for marketplace sellers. Amazon.ae and .sa share the EU/ME endpoint |
| 4 | **Salla / Zid** | Webstore orders vs gateway/COD/BNPL (KSA) | OAuth partner apps (Salla Partners, Zid apps), REST | Needs a partner account per platform |
| 5 | **Payment gateways**: Stripe, Checkout.com, Tap, PayTabs | Orders vs gateway settlements, fees, chargebacks | API keys (restricted, read-only) or OAuth (Stripe Connect) | Stripe has free test mode; the others need a merchant account |
| 6 | **Zoho Books**, SAP B1 | Ledger side, like Odoo | OAuth REST (Zoho); Service Layer for SAP B1 | One at a time, as customers ask. **Dynamics 365 Business Central (D-29), QuickBooks Online, Xero and NetSuite (D-80–D-85) are built** |
| 7 | **Bank feeds** | Bank vs payouts (template 14), cash application | Through an open-banking aggregator (Lean Technologies or Tarabut in UAE/KSA; UAE Open Finance and SAMA open banking), or MT940 / CAMT.053 statements dropped on SFTP | Licensed aggregators sit between Sawwi and the bank, so Sawwi never holds bank logins. Until then, PDF and CSV statements (§8) cover it |
| — | **Noon, Namshi, Trendyol** | Marketplace templates | Partner APIs are limited or invite-only; check per marketplace | Until access exists: forward the emailed report to a per-workspace inbox address, or keep uploading |

My recommendation is to build **Shopify or Odoo first**. Both have free test accounts and simple auth, so they prove the whole pipeline (connect, pull, map, reconcile, schedule) cheaply. **Amazon SP-API** should come next: it is the most valuable source, but it is gated by app review, so start its developer registration in parallel.

**Credentials and auth.**
- Only an owner or admin can connect or disconnect a source, from Settings → Connections. They sign in on the provider's own page (OAuth), or paste a key the provider issued into a form. The app never asks for a password to another service.
- Scopes are read-only, and as narrow as each provider allows.
- New table `connections`, per workspace: provider, account label, scopes, status, last sync, error. Secrets go in a separate `connection_secrets` row encrypted at rest with AES-256-GCM. Envelope encryption under a named, rotatable master key from `SAWWI_CONNECTOR_KEYS` (D-40); a cloud KMS can later supply the master key instead. Secrets are never sent to the browser, logged or shown again; the UI shows only "Connected as …".
- Refresh tokens are rotated on use. Disconnecting revokes the token at the provider where possible, then deletes the secret. A failed refresh marks the connection "Needs reconnecting" and pauses its syncs.

**Sync model: pull, per period, idempotent.**
- A **binding** links a schedule's slot (D-26) to a connection and report type, e.g. "Settlement vs. sales invoices → settlement slot ← Amazon settlement report; orders slot ← Odoo invoices".
- When a scheduled period comes due, a **sync job** pulls each bound slot for the period's date window and writes the result as CSV, stored like an upload with source metadata. It then calls `ingestFiles` on that period's run, which it creates if needed, behind the same `runBlocker()` check as the Start button. When every slot is filled and nothing needs an answer, it runs the reconciliation and puts the result in Due now / Home as "Ready to review". Anything that needs a human (a new layout, a failed check) stays as a chip question, exactly as for an upload.
- Idempotency is keyed on (connection, report type, window), or on the provider's report id. Re-pulling a window replaces that slot's file rather than appending. Cursors and pull history go in `connection_syncs`.
- Rate limits are respected with backoff. Large windows are paged. A pull is capped at the upload limits (25 MB, ~200k rows); over that, the period is split.

**Infrastructure needed (ask before adding).** Syncs need to run without a user on the page, which the app can't do today (D-26):
- (a) a `jobs` table in the database, plus a cron hitting a protected route (Vercel Cron or any external cron), which is the smallest option;
- (b) a hosted queue such as Inngest;
- (c) a separate worker process.
Any of these also enables the emailed reminders that D-26 deferred.

**Open purchase orders, any number of them (D-103).** Business Central, QuickBooks Online, Xero and NetSuite each have an `openPurchaseOrders` reader (`types.ts`): an async generator of pages of `OpenPoLine`s with an opaque cursor to the next page (BC: the `@odata.nextLink`, 200 orders a page; QuickBooks: `STARTPOSITION`; Xero: `page`, approved orders only; NetSuite: the SuiteQL offset). `lib/connectors/open-pos.ts` drives a pull:
- `POST /api/open-pos` starts one (`runBlocker("work")`); the browser then calls `POST /api/open-pos/{id}` until it isn't `running`. Each step reads for ~20 s, then hands back. Each page's lines and the cursor go into `open_po_lines` and `open_po_pulls` in one transaction (migration 12), so a pull resumes where it stopped and never times out a function, whatever the size.
- A lease (`lease_until`) lets only one step read a pull at a time. Over 200,000 lines the pull fails with a message. A failed pull drops its lines; the last finished pull stays.
- Only the newest finished pull per connection is kept. Lines carry `org_key`, so a workspace wipe (and the demo's reset) removes them.
- Reading: `GET /api/open-pos/{id}` pages, searches (PO, vendor, item) and filters (received not invoiced, not yet received) on the server, with a summary; `/export` streams CSV.
- Used by: the three-way match workspace ("Open purchase orders" panel) and any run slot the PO report is made for (`po`), through `POST /api/runs/{id}/open-pos`, which writes the pull as that slot's file with the PO report's column names, so it maps with no questions. Logged in `connection_syncs` as `open_purchase_orders`.

**Sandbox and production (D-104).** `connections.environment` is `sandbox` or `production`, detected on connect (`environment.ts`) and editable; `workspace_modes.mode` is the workspace's mode (migration 13). `store.activeConnections()` is what every picker lists (import sources, open-PO sources, push targets); `openConnection` and `pullIntoRun` refuse the other mode with `ModeMismatchError`. The layout shows `EnvironmentBadge` in the top bar and `EnvironmentBanner` in Sandbox mode; the switch is `ModeSwitch` in Settings → Connections.

## 10. Automation (Phase 9, D-60–D-110)

Reconciliation checks work after it's done; Automation does the work: a document in, a reviewed ERP entry out. The section sits beside Reconciliation in the sidebar (Reconcile / Automate groups). `/automation` lists the use cases from `src/lib/automation/use-cases.ts`: the live one, then the backlog ranked by value and marked "Coming soon" (D-60).

**Purchase invoices** (`src/lib/automation/purchase-invoices/`, `/automation/purchase-invoices`):

1. **Capture** (`service.capturePdf`). Upload PDFs, up to 50 at a time and 10 MB each. With Blob on, they go from the browser straight to Blob under a per-workspace incoming folder (`incoming.ts`, D-39). Each file gets its own request to `/api/automation/purchase-invoices`, three at a time, with a progress panel (`components/automation/upload-progress.tsx`: bar, time left from the average so far, each file's state; D-93). The file's SHA-256 finds a re-upload, which opens the existing draft (D-63). The PDF goes through Phase 5's `extractPdf` (§8) at line grain, with the workspace's layout memory, and the result is `PdfTable.invoice` (an `InvoiceDoc`, now with a due date) plus `issuer`. `draft.ts` turns it into a `Draft` (ISO dates, read day first; a one-line draft when there's no line table). The PDF is kept (`automation/purchase-invoices/<id>.pdf`) for review. No LLM (D-61).
   **AI-assisted reading** (D-69, `ai.ts`): when the rules fall short (`aiReasons`: a failed check, a missing number, date, total, supplier or lines, incomplete lines, QR only, OCR below 85%), or on "Read again with AI", Claude Opus 5.5 reads the PDF at effort `high` with structured output (`ExtractionSchema`). The prompt says to copy what is printed and never compute. The AI's reading is kept unless it checks worse. Blank fields are filled from the rules' reading, and fields the two read differently are listed for review (`compareReadings`). Usage is logged as `invoice_extraction` with the workspace's `org_key`. Off in the demo and without a key. With the AI on, a scan goes to the AI without OCR first (`ocr: false`, `ScanNotRead`). It's OCR'd only if the AI can't be used or can't read it (D-100). Tests inject a fake `AiReader`.
   **Phone camera** (D-67): below `md`, `components/automation/photo-pages.tsx` takes one photo per page ("Add another page", Gallery, rotate, reorder, remove; up to 10). `photo.ts` makes each page upright, grayscale and contrast-stretched, as a JPEG. `photo-pdf.ts` writes them into one multi-page PDF. That PDF uploads like any other and is read by OCR.
2. **Match** (`matching.ts`, D-62). With a push target chosen, vendors, items and direct-posting G/L accounts are read from the ERP and cached an hour per connection (`erp_master_data`). Vendor: supplier memory → TRN → exact normalised name (legal suffixes dropped). Line: memory → SKU = item no. → GTIN → exact item name. Never fuzzy. A due date missing from the invoice comes from remembered payment terms.
3. **Review** (D-66). The queue lists every draft with what was read, the vendor and how it matched, line coding, totals checks, blockers and duplicate warnings. A row expands to its lines. Tabs: To review, Approved, In ERP, All. Select rows to approve, download CSV or push in bulk. `/automation/purchase-invoices/[id]` shows the PDF beside an editable form (header, vendor, lines with an item or account picker, totals), with the checks run live in the browser (`reviewDraft` is browser-safe). Statuses: `needs_review` (something blocks), `ready`, `approved` (an approval holds a hash of the content and target), `pushing`, `pushed`. Saving an edit withdraws an approval.
4. **Out.**
   - CSV (`/api/automation/purchase-invoices/export`, D-65): one row per line, header repeated.
   - Push (D-64): through `Connector.purchaseInvoices`. Only Business Central has it (`bcPurchaseInvoices`: `masterData`, `findExisting`, `createDraft`). The push confirmation names the company and every invoice, and sends each draft's hash. `pushMany` re-checks approval, hash and blockers, claims the row (`pushing`) and asks BC for the same vendor invoice number, then creates the header and lines, reads BC's total back, and records the BC number. If a line fails, it deletes its own half-made draft. Live calls go through `liveDeps` (`assertPublicUrl`) and the fixed API host. Reviewed vendor, item and terms choices become supplier memory (`supplier_profiles`) on push or export.
   - **Against purchase orders** (D-88, `orders.ts`): once the vendor is known, `linkOrders` reads the vendor's order lines with goods received and not invoiced, and their receipts (GRNs), through `Connector.purchaseInvoices.openOrderLines` (by vendor, or one order by number). `matchOrders` links each item line to one, narrowed to a printed PO number if any.
     - When every line links, the draft posts "against the purchase order" (`postTo`).
     - Sawwi's suggestion needs `poConfirmed` from a person, unless the printed PO agrees on every line.
     - The review page's `po-match.tsx` shows invoice and PO lines side by side. It re-runs `matchOrders` / `pickOrderLine` in the browser after Link PO (`orderLinesAction` → `pullOrder`) or a pick.
     - `reviewDraft` blocks: over-invoicing, two lines on one order line, unconfirmed matches, and a standalone invoice for received goods unless the user chose it.
     - `pushMany` calls `prepareOrderInvoice`. It checks vendor, item and open quantity, PATCHes `invoiceQuantity`, `receiveQuantity` (0) and `directUnitCost` on the order lines, and restores them if a write fails. It never posts. The ERP record is `{ mode: "order", number: <orders> }`.
     - A second invoice on an order line still set up for an unposted one is refused (`pendingOnSameLines`).
   - **GRNs** (D-92): `receiptsFor` reads the vendor's posted receipts of the last 180 days (and one linked by `grnNumber`) through `Connector.purchaseInvoices.receipts`. `matchOrders(draft, openLines, receipts)` gives each item line a `grn` first (the receipt that agrees best on items and quantities), then the PO line from that GRN's order. `pickGrn` and `grnOptionsFor` back the review page's GRN picker. `pullReceipt` is "Link GRN" (refuses another vendor's receipt). `matchDataFor` returns both PO lines and receipts for the page.
   - **Three-way match workspace** (D-101, `three-way.ts`, `/automation/three-way-match`): `lineMatch` and `threeWay(draft, { erp, pushedToOrder })` grade each stock line and the invoice (matched / to confirm / exceptions / no PO / not checked) from the draft's `po` and `grn` links alone, with no ERP call. The Automation card and the board use it; "Match again" is `refreshErpAction` (`rematch`).
   - **Mock sandbox** (D-94, development only): with `SAWWI_MOCK_BC_SANDBOX` set to a JSON file (`connectors/mock/sandbox.ts`), `pushTargets` adds `sandbox:business-central` and `openConnection` answers it with the mock tenant serving that file's company (`sandboxBooks`). Off in production and in the demo.
   - **Failed** (D-86): `capturePdf` keeps a PDF it can't read as status `failed` with `failure` (stage, message, attempts; migration 9 adds `failure_json`). `retryRead` / `retryMany` read the kept PDF again; saving a typed-in draft or a successful read clears it. Push failures are recorded with stage `push` on the still-approved invoice. The queue's Failed tab lists both.
   - **AI spend** (D-89): `readInvoice` reuses a PDF's earlier AI reading from `ai_invoice_readings` (per workspace, file hash and model; migration 10) unless forced. `aiGuard` refuses a paid call past `AI_CALLS_PER_FILE` (2), past `AI_MAX_PAGES` (15), or past `SAWWI_AI_INVOICES_PER_DAY` (default 200, counted from `llm_usage`). `rereadMany` is the queue's bulk "Read with AI".
   - **Item codes** (D-89): `cleanSku` keeps one whole code token (alphanumeric allowed; a grouped numeric barcode is joined) and moves other text to the description. It runs on the rules' reading, the AI's and typed edits. `isGtin` backs a warning on codes that aren't valid barcodes when the supplier uses them.
   - **Excel** (D-87, `excel.ts`): `capturesWorkbook` writes Invoices and Lines sheets (standard columns first, line VAT from the invoice rate where not printed, D-91) through `lib/excel/sheet.ts`'s multi-sheet `workbook()`; `/api/automation/purchase-invoices/export?format=xlsx`; `?scope=all|open|failed|approved|pushed` exports a whole tab (D-90).
5. **Duplicates** (D-63): same file (hash), same supplier and normalised invoice number in Sawwi (warning; refused once one is pushed), and already in BC (checked when a draft opens and refused at push). A same-supplier, same-date, same-total draft is a soft warning.

**Tables** (migration 5): `purchase_invoices`, `supplier_profiles`, `erp_master_data` (deleted with its connection), `automation_prefs` (the chosen push target; `"none"` for CSV only). All are keyed by `org_key`, so the demo reset clears them; it also deletes the kept PDFs and the mock BC's in-memory drafts.

**Access:** capture, approve and push go through `runBlocker()` (role, plan, trial). Viewers can see everything and download, but change nothing. The demo store takes no uploads: it has five sample invoices (GLS-2360 is against PO-7002) (`samples.ts`, PDFs as base64 in `samples-data.ts`, drawn by `fixtures/samples.ts`) and pushes to the mock Business Central, which now accepts draft purchase invoice writes, `eq` filters, and vendors, items and accounts.

**Tests:** `purchase-invoices.test.ts` covers the draft model, matching, BC writes against the mock (deep insert, cleanup on failure, read-only 403, host pinning), and the demo flow end to end: capture, re-upload, approve and withdraw, push with a hash, refusal of an invoice BC already has, learning a supplier's item code, an OCR'd scan, and bulk approve plus CSV; photos made into one- and two-page PDFs and read by OCR.

**Marketplace settlements** (`src/lib/automation/settlements/`, `/automation/settlements`, D-70–D-73):

1. **Read** (`parse.ts`): any settlement report through `parseUploads` (CSV, TSV, Excel, PDF). The layout is detected:
   - **long:** Amazon's flat file (V2). The summary row gives the period, deposit date and stated payout; then one row per amount; a refund's amounts are named apart ("Refund · …");
   - **wide:** every numeric column that isn't an ID, quantity, rate, date or net becomes an amount type, and the net column sums to the payout.
   Amounts are summed per settlement and amount type. The marketplace is guessed from a marketplace column or the file name.
2. **Classify** (`buckets.ts`): an ordered dictionary of patterns. Names are split on CamelCase and lower-cased. The `Bucket`s run from sales to reserve, plus "Not posted". The user's classifications are remembered per marketplace (`settlement_settings.categories`).
3. **Journal** (`journal.ts`, browser-safe):
   - each bucket's total is a line on its account, with the sign flipped (+ debit), and the payout is a debit on the payout account;
   - checks: the amounts add up to the stated payout (rounding up to a cent a row goes to Other fees), and debits equal credits once everything is classified;
   - the optional output VAT split takes rate/(100+rate) out of sales, shipping, promotions and refunds;
   - CSV: one row per line.
4. **Review, approve, push** (`service.ts`): the same statuses and hash-bound approval as purchase invoices. The hash covers the draft, accounts, VAT split, batch and target, and changing any of them voids an approval (`refreshStatuses`).
   - Push uses `Connector.journals` (`bcJournals`): `journals`, `journals({id})/journalLines` (POST; DELETE to roll back its own lines) and `generalLedgerEntries` for the duplicate check (`documentNumber` = settlement ID, at most 20 characters).
   - A settlement in a currency other than the company's local one is CSV only.
   - Accounts and journal batches are cached an hour per connection (`erp_master_data`, key `<connection>#journals`).
5. **Tables** (migration 7): `settlement_journals` (unique per workspace, marketplace and settlement ID) and `settlement_settings` (accounts, classifications, VAT split, batch, target).
6. **Demo:** pushes go to the mock store company (`demo:business-central-store`). It has a chart of accounts, a DEFAULT batch and a posted S-2026-10-A. Samples are in `samples.ts`.

**COD remittances** (`src/lib/automation/cod/`, `/automation/cod`, D-74–D-77):

1. **Read** (`parse.ts`): any courier report through `parseUploads`. Columns are found by name: AWB, order reference, collected, fee, VAT, net, batch, date, currency, courier. Totals rows are skipped, parcels are grouped by batch, and VAT on the fee is inferred from the net when it's a standard rate (D-76). The courier is guessed from a column, the file name or the batch ID.
2. **Match** (`match.ts`): the order reference against the ERP's posted invoices: External Document No., then number, then order number.
   - Open invoices come from `openInvoices`, and unmatched references from `lookupInvoices` (paid or none).
   - AWBs and applied invoices in the workspace's other batches are flagged as duplicates.
   - Only an open, non-duplicate match gets the "apply" action automatically.
   - "Match invoices again" (`rematch`) keeps a user's decision where the parcel's invoice is unchanged.
3. **Review** (`remittance.ts`, browser-safe):
   - one customer payment per parcel not left out: negative amount, applied to its invoice or on account (the invoice's customer, or the default COD customer);
   - general journal lines: bank +net, fees +fee, input VAT +VAT, clearing −collected for every parcel. Cash left out stays in clearing;
   - checks: per-parcel arithmetic and the batch total; flags for short, over, no invoice, paid and duplicate;
   - CSV with both kinds of row.
4. **Push** (`service.ts`): approval and hash as for the other use cases. The hash covers the draft, accounts, default customer, both batches and the target.
   - `Connector.customerPayments` (`bcCustomerPayments`) writes `customerPaymentJournals({id})/customerPayments` first, then `Connector.journals` writes the general journal lines.
   - A failure in the second step deletes the payments the first step created.
   - Duplicates are checked in the payment batch, in the general batch's unposted lines and in posted G/L entries, by document number = batch ID.
5. **Tables** (migration 8): `cod_remittances` (unique per workspace, courier and batch) and `cod_settings`. The ERP cache key is `<connection>#cod`.
6. **Demo:** the store company's November COD invoices, customers, CODRCPT batch and bank, clearing and fee accounts. Samples are in `samples.ts`.

**Supplier ordering** (`src/lib/automation/supplier-ordering/`, `/automation/supplier-ordering`, D-109, D-110, D-112, D-113; all four steps):

1. **Demand** (`demand.ts`, pure): the day's sleeping-orders export (Excel or CSV, `POST /api/automation/supplier-ordering/demand`, ≤ 4 MB). Columns found by name; raw lines merged per item × location; stock on hand kept once per line, not summed. The demo loads `samples.ts` instead (`loadSampleDemandAction`).
   **Or from Business Central** (D-111, `sales-orders.ts`): "Pull open sales orders" (`pullSalesOrdersAction` → `service.pullSalesOrders`) reads `Connector.openSalesOrders` (BC: `salesOrders?$expand=salesOrderLines`, location codes from `locations`) in one request, in the workspace's mode. `demandFromSalesOrders` turns lines with quantity − shipped > 0 into the same `ParsedDemand`, marked `source: erp`, leaving out orders younger than `salesMinAgeDays`.
2. **Supply** (`service.ts`):
   - the newest finished "Pull open POs" from a connection still present (D-103), whose lines now carry a location code (BC reads `locations` once per pull);
   - the purchase invoices Sawwi has read: item lines with no GRN and no PO link, not failed (`invoiceSupply`);
   - the purchase invoice target's item list for matching codes (`masterData`, D-62).
3. **Netting** (`netting.ts`, pure, browser-safe): codes → item no. or GTIN; location text → code via Settings names; unreceived invoices set against the same vendor's open PO lines for the item first; cut-off by order and invoice date; default location for supply without one; `to order = needed − in stock − invoiced − open PO − ordered today`. Each line keeps the PO and invoice lines behind it.
4. **Rounds** (`store.ts`, migration 14): `ordering_rounds` holds the merged demand and the netting result as JSON, one per workspace per day in Phase 1 (a new file replaces it). `ordering_settings` holds the cut-off, stock on/off, default location and location names; saving them re-nets the open round.
5. **Out:** `GET /api/automation/supplier-ordering/export?round=…&step=needs` → `Needs_<date>[_R<n>].xlsx` (`excel.ts`, `workbook()`); names from `files.ts`, which also builds the supplier-coded names of later steps.
6. **Step 2, ask for prices** (D-112, migration 15):
   - **Suppliers** (`pricing.ts`, `ordering_suppliers`): picked from BC vendors (`vendorOptions`, cached master data) or typed in; the demo seeds the mock BC's three.
   - **Asking** (`askForPrices`): `rfq.ts` `rfqLines` freezes what's left to order on ERP items into `ordering_rounds.rfq_json`, the round goes `draft → pricing`, and each active supplier gets an `ordering_rfqs` row with a five-character code.
   - **Out:** `excel.ts` `rfqWorkbook` writes the supplier's sheet (line refs `<code>-<nnn>`, their columns shaded). `emailRfqs` sends it through `sendEmail`, now with recipients, reply-to and attachments, and the `rfqEmail` template. It sends at once, not as a job.
   - **Replies:** `POST /api/automation/supplier-ordering/reply` → `captureReply`: `parseUpload` → `parseReply` (columns by name) → supplier from line refs, the file name or the row → `quotesFromReply` (ref, then item no., then barcode, with location when needed) → `replaceQuotes`. `saveQuotes` takes typed prices; `loadSampleReplies` sends the demo's replies through the same reading. `quoteNotes` lists part quantities, minimums, expiry and foreign currency.
   - **Excel:** `export?rfq=…&step=rfq` (`RFQ_…`) and `export?round=…&step=prices` (`Prices_…`).
   - **Page:** `prices.tsx` (`?step=prices`) holds the supplier rows, the editor per supplier, the notes and the suppliers panel (also on step 1 before asking).
7. **Steps 3 and 4, pick suppliers and send orders** (D-113, migration 16):
   - **Allocation:** `allocate.ts` `allocate` takes the frozen lines, each supplier's quotes, the rates (`fxRates` setting) and the team's choices (`ordering_rounds.overrides_json`). It gives per line the offers in the workspace's currency, the picks (lowest, split, manual), the short quantity and the flags. `orderGroups` makes one order per supplier × location, with a hash of its lines.
   - **Service:** `orders.ts` `allocationView` adds suppliers, PO refs, file names and confirmations (current when the hash still matches). `chooseSupplier` and `moveSupplierLines` change the choices; `confirm` and `withdraw` act on `ordering_confirmations`.
   - **Downloads:** `excel.ts` `allocationWorkbook`, `orderWorkbook`, `ordersWorkbook` and `bcWorkbook` (Purchase Headers and Lines), through `export?step=allocation|po|orders|bc`. `exportBc` records `bc_exported_at`.
   - **Email:** `emailOrders` sends each order sheet as `rfqEmail` does, with the new `poEmail` template.
   - **Ordered today:** `service.compute` passes confirmations from the day's other rounds into `net()` as `orderedToday`, until a pull finishes after their BC download.
   - **Page:** `orders.tsx`: `PickStep` (`?step=pick`) and `OrdersStep` (`?step=orders`).
8. **Supplier mail** (D-114, migration 17):
   - **Connector:** `connectors/gmail.ts` connects with Google OAuth (`gmail.readonly` + `gmail.send`) and implements `Connector.mailbox`: `threads(query)` through `threads.list` and `threads.get?format=full` → `MailMessage`; `attachment`; and `send(raw, threadId)` through `messages.send`. `lib/email/mime.ts` builds the raw message: text, attachment, and In-Reply-To/References.
   - **Mode and demo:** `openConnection` skips the Sandbox/Production check for mailboxes. The demo source `demo:gmail` is answered by `connectors/mock/gmail.ts`, whose responder (`supplier-ordering/mail-demo.ts`) plays the demo's suppliers.
   - **Service, `supplier-ordering/mail.ts`:**
     - `mailSource(orgKey, userId)` gives the demo's mock, or the user's own Gmail (D-115: `connections.owner_user_id`; `openConnection` opens a mailbox for its owner only). `syncMail` and `mailView` read and show that user's mailbox. `approveAndSend` sends from the approver's: in the thread if it's in their mailbox, else a new thread with In-Reply-To. It records `sent_connection_id` / `sent_from`.
     - `syncMail` searches the suppliers' addresses (30 days, 60 threads) and saves new messages to `ordering_mail`, linked to supplier and round (by thread, RFQ code or PO ref in the subject). A new reply's sheets go through `captureReply`; body prices go through `mail-ai.ts` `readMailWithAi`, guarded and once per message, then `quotesFromReply`, and are stored on the message.
     - `useEmailPrices` turns a checked reading into quotes (source `ai`).
     - `draftPriceRequests`, `draftFollowUps`, `draftOrders` and `draftReply` write `ordering_drafts`. `editDraft` and `discardDraft` change them.
     - AI drafts (D-120): each `draft*` builds `DraftFacts` (lines, prices, refs, location, total, file, thread, language) and the template, then `compose` calls the writer once (`draft-ai.ts` `writeDraftWithAi`; the demo's `demoDraftWriter`; none without a key, over the plan allowance or the 200/day cap). It keeps the AI body only if `checkDraft` passes (every figure a fact, refs the round's, PO ref, signature), else the template with `ai_note`. The draft stores `author`, `template_body` and `facts_json`; `useTemplate` and `rewriteDraft(instruction)` work from those.
     - `approveAndSend` is the only sender: it makes the file now, checks the order's hash, claims the draft, sends in the thread, and marks the RFQ or confirmation emailed.
   - **Page:** `mail.tsx` `MailPanel` on steps 2 and 4: draft buttons, Check mail, the Approve and send queue (read, edit, discard, approve), and threads per supplier with read sheets and AI readings ("Use these N prices") and Reply.
9. **Creating the POs in Business Central** (D-116, migration 19):
   - **Connector:** `Connector.purchaseOrders` on Business Central (`bcPurchaseOrders`):
     - `check` is read-only: vendors, items, locations and currencies against each order;
     - `findByReference` looks for the vendor's orders of the date with a "Sawwi ref" Comment line;
     - `create` posts the header (vendor, date, currency unless LCY), a Comment line with the ref, and Item lines with `locationId`, and deletes the order on a failed line. It never releases.
   - **Service, `orders.ts`:** `previewErpPush` lists the current confirmations with their problems and writes nothing. `pushToErp` takes the approved `{confirmationId, hash}` pairs; for each it re-checks, claims (`erp_status`), finds or creates, and records the number, link, company, user and time in `ordering_confirmations.erp_*`.
   - **Target:** the purchase invoice target (`currentTarget`), through `openConnection`, so the workspace's mode applies.
   - **Netting:** `confirmedOn` gives `pushedAt`; "ordered today" ends at the first pull after it.
   - **Page:** `orders.tsx` has the `PushConfirm` step and `ErpStatus` on each card.
   - **Mock:** the mock Business Central accepts purchase orders and lists them with its own, and has `currencies`. The demo's mock state is on `globalThis`.
10. **Mail:** a supplier's reply in a round is read through the Inbox's supplier ordering router; `mail.syncMail` delegates to the Inbox's pull (section 10a).
11. **Page** (`workspace.tsx`): four-step header (each step links once prices are asked for), sources (file, open POs with the shared `PullOpenPos`, invoices), settings, tiles, filters, search, the item table with a coverage bar and a per-line breakdown, the Excel button. Viewers see and download; edits need edit rights; starting a round goes through `runBlocker()`.

**Tests:** `erp-push.test.ts` (D-116): the demo (preview names the company and orders; nothing before confirming; create one, then all, the first not twice; withdraw refused; after a pull the orders are open POs counted once; before a pull, ordered today), and a workspace (problems for an unknown item and location shown and skipped; header with USD on an AED company, Comment line with the ref, item line with locationId; the BC link; a lost answer found by its ref, not created twice; a changed order refused; a read-only app told so, the workbook still there). The supplier-ordering test files pin the clock to 17 Dec 2026. `mail.test.ts` (D-114): raw messages, the Gmail connector against the mock (offline sign-in, kept refresh token, scope check, message shape, HTML to text), the demo end to end (older threads outside the round, drafts that send nothing, edit, approve each in a new thread, replies read: two sheets in and Al Noor's body read and used by a person, a follow-up in its thread, order drafts in the RFQ threads, one sent, a changed order refused, a reply draft, wipe), and a workspace (a Sandbox Gmail connection in a Production workspace, the RFQ sheet sent through it, the AI reader called once per message, nothing counting until used). `orders.test.ts` (D-113): conversion and lowest price, splits and short, expired/minimum/no-rate skipped, ties, choices (minimum ordered, not today), groups and hash, PO refs, the demo end to end (allocation from sample replies, a choice, confirm, a change withdrawing it, re-confirm, all four downloads, BC workbook columns, "ordered today" in round 2 and its end after a pull, no demo email, wipe), and a workspace (no-rate blocks confirming, rates cleaned, order email with reply-to and attachment, sent ones not resent, EUR currency code). `pricing.test.ts` (D-112): lines asked, line refs, price and date cells, reply matching by ref, item and barcode, notes, supplier input, the demo end to end (ask, sheets, a filled sheet read back, the wrong supplier refused, sample replies, typed prices, Prices Excel, no demo email, wipe) and a workspace (email with reply-to and attachment, sent myself, a supplier added later, a sheet matched by file name). `supplier-ordering.test.ts`: the file reader, the netting rule (invoice counted once, cut-off, locations, stock switch, item and location matching), file names, BC lines with locations, and the demo flow end to end (pull, sample, numbers, settings re-net, Excel sheets, replace, workspace scoping, wipe).

## 10a. Inbox (D-121)

Each user's own mailbox (D-115), with only the email about the workspace's work. Code in `src/lib/inbox/`; migration 21.

- **Mailbox** (`mailbox.ts`): `mailSource` and `openMailbox`, the demo's mock or the user's own Gmail; `InboxError`.
- **Rules** (`rules.ts`, pure):
  - `counterpartyIndex` holds suppliers (addresses and own domains), couriers, marketplaces and contacts from the rules, and the built-in `WELL_KNOWN` senders.
  - `inboxQueries` builds the Gmail searches, all `after:` the window:
    - counterparties;
    - well-known senders, with a file or remittance-word filter;
    - refs;
    - words;
    - labels;
    - possibly relevant (file plus word).
  - `classifyThread` decides thread, ref, counterparty, rule or candidate, and what it's tied to.
- **Store** (`store.ts`):
  - messages in `ordering_mail` (match reason, counterparty, read state);
  - `mailbox_syncs` (the pull log) and `mailbox_misses` (Didn't come in);
  - `inbox_routes` (where each email or file went);
  - `inbox_settings` (the rules; the demo has its own defaults);
  - refs from supplier ordering, COD, settlements and purchase invoices.
- **Routing** (`routing.ts`):
  - a registry of routers (`id`, `label`, `takes: file | email`, `match`, `route`) for purchase invoices, COD, settlements and supplier ordering; a new automation adds one (`registerRouter`);
  - `suggestionsFor` picks one destination per file and per email;
  - `routeTo` fetches the attachment, runs the capture, and records the route (or the failure, as a miss).
- **Engine** (`inbox.ts`):
  - **`pullMailbox`:** the window is the last full pull minus two days (30 days the first time); it lists thread ids per search, then reads each thread on its own (`takeThread`). Each thread is saved with reason and counterparty, linked to a ref's record, possibly checked by AI (`check-ai.ts`), and its certain destinations are routed (`autoRoute`). A failure goes to the misses, and there's one log row per pull.
  - **Other functions:** `retryMiss`/`retryAllMisses`, `sendTo`, `findEmails`, `pullThisIn`, `addSenderToSupplier`/`addSenderToRules`, `inboxView`, `openThread`, `setThread` (dismiss or keep), `threadFacts` (for replies), `queueMailboxPulls`/`runMailboxPull` (the jobs runner's `mailbox_pulls` and `mailbox_pull`).
- **Replies:**
  - `mail.draftReply` adds `threadFacts` (counterparty and the routed records' facts) to D-120's facts, and `checkDraft` allows their figures;
  - `mail.draftNewEmail` writes to a supplier or any address;
  - the drafts live in `ordering_drafts` and are sent by Approve and send.
- **Page:** `/inbox` (`app/(app)/inbox`):
  - **Threads,** reusing `mail.tsx`'s `Thread` and `DraftCard`, with the Where it goes panel;
  - **Didn't come in;**
  - **Find an email;**
  - **Pull log;**
  - **Rules.**
  - Actions are in `actions/inbox.ts`.
- **Agent:** `agent/inbox-tools.ts` (`inbox_*`); `actions.proposeInboxSend` makes an `inbox_send` card.
- **Elsewhere in the app:**
  - `components/email-source.tsx` on the record pages (`emailSourceOf`, from `inbox_routes`);
  - Home's Inbox card (`inboxSummary`);
  - the sidebar's unread count (`inboxUnread`, via the layout's `CountedNavItems`).

## 11. Chat agent (D-96, D-118)

"Ask Sawwi" outside a reconciliation is an agent over the workspace's automations, where AI is on (otherwise the fixed questions of D-35): purchase invoices, supplier ordering, COD remittances and marketplace settlements (D-118).

- **Loop** (`lib/agent/agent.ts`, `/api/agent`): Claude Opus 5.5 at effort `medium`, with tools, cached instructions, server-side refusal fallback, and `drop_block` for thinking bound to older instructions. One user message is at most `MAX_STEPS` (10) model calls. Events stream as NDJSON: `step`, `text`, `proposal`, `changed` (the page refreshes), `done` (the conversation to keep), `error`. The browser keeps the conversation in sessionStorage and sends it back whole; tools always run on the server as the signed-in user.
- **Tools** (`lib/agent/tools.ts`, one byte-stable list): read, edit (run at once, nothing leaves Sawwi) and propose (a card the user confirms). Viewers get the read tools only.
  - Purchase invoices: read (`workspace_overview`, `list_invoices`, `get_invoice`, `download_link`); edit (`link_grn`, `link_po`, `match_again`, `code_line`, `set_post_to`, through `purchase-invoices/assist.ts` and `saveEdits`); `propose_action`.
  - Supplier ordering (`lib/agent/ordering-tools.ts`): read (`ordering_overview`, `ordering_needs`, `ordering_prices`, `ordering_allocation`, `ordering_mail`, `ordering_download_link`); edit (ask for prices, choose or move suppliers, exchange rates, typed prices, check mail, use email prices, draft/edit/discard emails, mark "Sent it myself" or undo it (`ordering_undo_sent`, D-119), withdraw a confirmation); `ordering_propose`. Suppliers are found by name, short name or vendor no., rounds by id or date.
  - COD remittances and settlements (`lib/agent/posting-tools.ts`): `postings_list`, `postings_get`, `postings_download_link`, `postings_propose`.
- **Actions** (`lib/agent/actions.ts`, `agent_actions`, migration 11): invoices: approve (also confirming a suggested match), confirm_match, push (with each invoice's hash), read_with_ai, retry_failed, delete. Supplier ordering: send_drafts (the user's own Gmail), email_price_requests, email_orders, confirm_orders, create_in_business_central (BC's check first, then `pushToErp` with each order's hash; D-119). COD and settlements: approve, push. Each item keeps what it was shown with (hash or `updatedAt`), so a change before the click is refused. Proposed by the agent, decided by the user at `/api/agent/actions/[id]` (proposer only, once, 30 minutes, `runBlocker`). The table is the audit trail.
- **Limits:** `SAWWI_AGENT_CALLS_PER_DAY` per workspace (default 400, counted from `llm_usage` purpose `agent_chat`); conversations over 600,000 characters end.


- **Files on request (D-123):** the `make_file` tool calls `agent/reports.ts`, which checks the spec and lays out xlsx (exceljs), csv (papaparse) or pdf (pdf-lib). It stores the file at `agent-reports/<org>/<user>/<id>.<ext>`, and `/api/agent/files/[file]` serves it to that user only. The cleanup job deletes these files after 7 days.

## 12. Analytics (D-97)

Google Analytics 4 and Microsoft Clarity, each switched on by its env var (`NEXT_PUBLIC_GA_MEASUREMENT_ID`, `NEXT_PUBLIC_CLARITY_PROJECT_ID`). With neither, nothing loads: no script, cookie, banner or flash cookie.

- **One helper:** `track(event, params)` (`lib/analytics/track.ts`) sends a gtag event and a Clarity event plus a Clarity tag per parameter. Events and their parameters are typed in `lib/analytics/events.ts`; `sanitizeParams` keeps only numbers, booleans and short slugs, so free text can't get through even by mistake.
- **Loading** (`components/analytics/analytics.tsx`, in the root layout): the gtag and Clarity queues are set up in code on first use, consent defaults first; `next/script` then loads only the two tags. Clarity isn't loaded on `/reset-password` (its URL holds the token) or on a page whose address carries `connected`, `error` or `token` (a connector sign-in's return names the account), because it records the full address.
- **Page views:** sent on every App Router navigation (`usePathname`) with `send_page_view: false` in the config. Paths are normalised (`lib/analytics/path.ts`): record IDs become `:id`, custom templates `:custom`, query strings and fragments are dropped. The page title is the route, and the referrer is the previous route (or only another site's origin).
- **Server-side moments** (sign-up, log in, log out, demo, onboarding done, a run started) end in a redirect, so the server action calls `flashEvent()` (`lib/analytics/flash-server.ts`). It leaves the event in a 60-second `sawwi_ae` cookie, which the next page sends and deletes.
- **Clicks on public pages** are server-rendered, so links carry `ctaAttrs(cta, location)` (`data-track-cta`) and one document listener sends `cta_click`. The billing portal button uses `data-track-upgrade`.
- **Errors shown to the user** are the app's `role="alert"` elements: a MutationObserver sends `error_shown` with the route only, never the message.
- **Consent (Consent Mode v2):** a banner asks once (`localStorage` `sawwi-analytics-consent`). Until "Accept", GA4's `analytics_storage` is denied (cookieless pings) and Clarity's `consentv2` is denied (no cookies). Ad storage, ad user data and ad personalisation are always denied; Google signals and ad personalisation are off. "Cookie settings" in the public footer and in Settings asks again.
- **Masking:** `data-clarity-mask="True"` on the whole signed-in app, onboarding, sign-in forms and checkout, and again on the chat panel, the purchase invoice review and every data table, so they stay masked if the shell's mask is ever lifted. Public pages are recorded as they are.
- **Vercel Web Analytics** (D-98): `VercelAnalytics` (`components/analytics/vercel-analytics.tsx`, in the root layout) adds Vercel's cookieless page views on Vercel deployments. Its `beforeSend` (`lib/analytics/vercel.ts`) sends the `normalizePath` route only, like GA4. Vercel gets no custom events; `track()` doesn't call it.
- **No CSP** is set today (`next.config.ts`, `proxy.ts`); docs/DEPLOY.md lists the domains to allow if one is added.

### Events

Every event also carries GA4's page fields (route only). Counts are numbers of invoices, files or items; never amounts.

| Event | Parameters | Sent when |
| --- | --- | --- |
| `page_view` | `page_path`, `page_location`, `page_title` (all the normalised route) | Every page, including client-side navigation (GA4 only; Clarity follows navigation itself) |
| `cta_click` | `cta`: start_free, log_in, try_demo, see_how, choose_plan, open_app, plan_upgrade, template_catalogue; `location`: header, hero, pricing, footer, closing, seo_page, auth, plan_banner, limit_message | A marked call to action on the landing, SEO and auth pages, the plan banner, or the upgrade link in a plan limit message |
| `sign_up` | `invited` (bool) | An account is created (server, flash) |
| `login` | — | A successful log in (server, flash) |
| `logout` | — | Sign out (server, flash) |
| `demo_start` | — | "Try the live demo" signs in to the demo store (server, flash) |
| `onboarding_step` | `step`: about, channels, marketplace, webstore, b2b; `step_number`; `step_count` | "Next" on a first-run onboarding step |
| `onboarding_complete` | `channel_count`; `marketplace`, `webstore`, `b2b` (bools) | The first business profile is saved (server, flash) |
| `connector_connect` | `provider` (connector id, e.g. shopify; `oauth` for a "Connect with …" sign-in) | A connection is tested and saved, or a sign-in comes back connected |
| `connector_connect_failed` | `provider` | Adding a connection fails |
| `connector_disconnect` | `provider` | A connection is removed |
| `connector_import` | `outcome`: ok, failed; `kind`: report, open_pos; `location`: run, three_way_match, supplier_ordering; `lines` (count) | "Import from a connection" on a run, or "Pull open POs" (D-103, D-110) |
| `reconciliation_start` | `template_kind`: catalogue, custom, generic; `template` (catalogue id only) | A run is started (server, flash) |
| `reconciliation_upload` | `file_count`; `file_type`: pdf, csv, excel, mixed; `outcome` | Files uploaded to a run slot |
| `reconciliation_run` | `outcome`: ok, failed; `rerun` (bool) | "Run reconciliation" / "Run again" |
| `reconciliation_chat` | `intent`: fix_first, breakdown, email, explain, ask, about… | A question to a run's chat |
| `invoice_upload` | `count`, `ok_count`, `failed_count`; `source`: pdf, photo, sample | Purchase invoice PDFs, phone photos or a demo sample are read |
| `invoice_ai_read` | `count`, `ok_count`; `location`: queue, review | "Read with AI" (bulk or one) |
| `invoice_retry` | `count`, `ok_count`; `location` | Retry of failed readings |
| `invoice_link` | `kind`: po, grn, rematch; `outcome` | Link PO, Link GRN or "match again" |
| `invoice_match_confirm` | — | Confirm a suggested PO/GRN match |
| `invoice_approve` | `count`, `ok_count`; `location` | Approve (bulk or one) |
| `invoice_push` | `count`, `ok_count`, `failed_count`; `outcome`: ok, partial, failed; `location` | Push to Business Central |
| `invoice_export` | `format`: xlsx, csv; `scope`: selected, tab, single; `count` | Excel or CSV download |
| `invoice_delete` | — | A draft is deleted |
| `automation_approve` | `automation`: settlements, cod; `count`, `ok_count` | Settlement or COD batch approved |
| `automation_push` | `automation`; `count`, `ok_count`, `failed_count`; `outcome` | Settlement or COD batch pushed |
| `automation_export` | `automation`; `format`: csv | Settlement or COD CSV download |
| `agent_message_sent` | `source`: typed, suggestion; `turn` | A message to Ask Sawwi (never its text) |
| `agent_action_proposed` | `action`: approve, confirm_match, push, read_with_ai, retry_failed, delete; `count` | The agent shows an action card |
| `agent_action_confirmed` | `action`; `count`, `ok_count`, `failed_count` | The user confirms a card |
| `agent_action_cancelled` | `action`; `count` | The user cancels a card |
| `settings_change` | `setting`: business_profile, email_prefs, theme, member_invite, member_access, member_status, member_remove, schedule_create, schedule_pause, schedule_delete, push_target, workspace_mode, connection_environment, analytics_consent; `value` (a category, e.g. dark, weekly, editor) | A setting is changed |
| `plan_upgrade_click` | `plan` (plan id); `action`: checkout, request, portal | Subscribe, Choose/Talk to us, or Manage billing |
| `plan_limit_hit` | `limit`: runs, invoices, members, connectors, schedules, automations, ai_reads, agent_calls; `plan` (plan id, e.g. free) | The server refuses something because of a plan limit (D-99). Sent from `lib/saas/limits.ts` through the flash cookie; skipped where there's no response to carry it |
| `error_shown` | `area` (normalised route) | Any error alert (`role="alert"`) appears |

## 13. Dashboard and Reports (D-125)

Two read-only pages in the sidebar's Workspace group, for every member (viewers included). Both read the same records for a period and never invent a figure: every number is a stored value or a sum of stored values.

**The period** (`src/lib/dashboard/range.ts`): presets 7 days, 30 days (default), 90 days, 12 months, all time, or a custom from–to, in UTC days with both ends included. `?range=`, `?from=`, `?to=` on both pages, the report route and the agent's `make_report`. Time charts group by day up to a month, by week (from Monday) up to six months, by month beyond.

**Records** (`src/lib/dashboard/load.ts`, `records.ts`): one query per store, scoped by workspace and period, capped at 5,000 rows an area:

| Area | Store | Dated by |
| --- | --- | --- |
| Reconciliations | `runs` + `run_results` (match rate from the links, exceptions and value per check; exception rows only for the exceptions report) | started |
| Purchase invoices | `purchase_invoices` | captured |
| Supplier ordering | `ordering_rounds`, `ordering_rfqs`, `ordering_quotes`, `ordering_confirmations` | round date |
| COD remittances | `cod_remittances` (each parcel's issue: short, over, no invoice, invoice already paid, already remitted, left out, needs a decision) | captured |
| Settlements | `settlement_journals` (amounts summed by bucket) | captured |
| Inbox | `ordering_mail` (incoming), `inbox_routes`, `mailbox_misses`, for the signed-in user's own mailbox only | sent / routed |

**Dashboard** (`/dashboard`, `src/lib/dashboard/metrics.ts`, `components/dashboard/charts.tsx`): "At a glance" (one headline tile per area), then one section per area: KPI tiles with sparklines, and charts: horizontal bars, columns, stacked bars, donuts, funnels, lines and areas, and small tables. Every tile, bar, slice, segment and period with records is a button that opens a drill-down under it: a breakdown by a second dimension (click a row to filter) and the records behind it, each linking to its page, with "Open the full list". Money adds up one currency per area (the one most of its records are in); a note says when others are left out. Supplier orders use the workspace's ordering currency (`value_local`). Charts are plain SVG and HTML (no chart library), coloured with the `--viz-1…8` tokens (a fixed categorical order validated for colour-blind separation, stepped separately for dark) and the status colours.

**Reports** (`/reports`, `src/lib/reports/catalog.ts`, `run.ts`, `GET /api/reports/{id}`): a catalogue of standard reports, each with a description, what's in the file, its filters (options from the period's records) and Excel, CSV and PDF buttons. Each card is a plain GET form to the route, which builds the file on request with the agent's report writer (`renderReport` in `lib/agent/reports.ts`, D-123) and stores nothing. Reports: reconciliation exceptions; runs and match rates; purchase invoice register (with a count per status); accounts payable by supplier (with what's not yet in the ERP by due date); supplier ordering rounds and orders; price comparison by supplier; COD remittance summary; short or unmatched COD parcels; settlement summary by marketplace (each kind of amount, VAT and payout); Inbox activity. Totals are per currency. PDFs show the first 2,000 rows of a table, Latin text only, with columns sized to their contents.

**Agent:** `list_reports` and `make_report` (`lib/agent/tools.ts`) list the catalogue and make one for a period and filters; the file is stored like `make_file`'s (7 days, this user only).

**Demo:** the demo store starts empty each day, so the Dashboard offers "Load sample activity" there (`demo-activity.ts`, `app/actions/dashboard.ts`): 90 days of invented runs, invoices, rounds, remittances, settlements and Inbox email written into the real stores (ids `hist-…`), deterministic per day and wiped by the daily reset.
