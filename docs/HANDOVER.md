# Handover: Sawwi → Golden Scent

_Written 2026-12-20 at commit `ce577c7` (main, after PR #82). This is the guide for a team that receives
a copy of Sawwi and continues it in their own Claude, Git host and cloud accounts. It says what Sawwi is,
where it stands, what the transfer package holds, how to import it, what you must create yourselves, and
what is still open. It does not repeat the other docs; it tells you which to read and in what order._

## 1. What Sawwi is

Sawwi is reconciliation and automation for e-commerce sellers in the GCC. A finance or operations team
uploads exports (CSV, Excel, PDF) or connects a system (Shopify, Magento 2, Business Central, QuickBooks
Online, Xero, NetSuite, Gmail), answers a few one-click questions, and gets:

- **Reconciliation:** 30 prebuilt templates (marketplace settlements, webstore vs ERP, COD, gift cards,
  stock, prices, purchasing, bank) run by a deterministic matching engine, with a report, Excel exports,
  an AI-written analysis and a follow-up chat. A custom two-file reconciliation covers anything else.
- **Automation:** documents in, reviewed ERP entries out. Live: purchase invoice capture (PDF, scan, phone
  photo, AI reading) with three-way match against Business Central purchase orders and goods receipts;
  marketplace settlements → journal entries; COD remittances → customer payments; supplier ordering
  (what to order, price requests by email, allocation, confirmed purchase orders created in Business
  Central); an Inbox that pulls each user's work email and routes it to the right automation.
- **Ask Sawwi:** a chat agent over every automation. It reads, edits, drafts, and proposes consequential
  actions as cards a person confirms. It also makes reports as Excel, CSV or PDF files.
- **Dashboard and Reports:** every area's figures as cards with charts that drill down to the records,
  and ten standard reports downloadable as Excel, CSV or PDF, also through the agent (D-125).
- **SaaS groundwork:** accounts, workspaces, roles, a Free plan and a paywall (off by default), Stripe
  checkout, a superadmin console, usage and cost tracking of every AI call, email through Resend,
  background jobs on Vercel Cron, public SEO pages, analytics behind a consent banner.

Two principles run through everything (D-2, D-3, D-4): **the LLM never matches rows** (code does), and
**AI is used cheapest-first and cached** (saved mappings → known column names → Haiku; prompt caching on
every call; every token logged with a price). Read `docs/ARCHITECTURE.md` §1–§5 first.

## 2. Where it stands (2026-12-20)

| Fact | Value |
| --- | --- |
| Commits on `main` | 251, in 81 merged pull requests (`gh pr list --state merged`) |
| Decisions recorded | D-1 to D-125 in `docs/DECISIONS.md` (append-only) |
| Database migrations | 21, in `src/lib/db.ts`; 53 tables including `schema_migrations` |
| Reconciliation templates | 30 (`src/lib/templates/catalog.ts`), all with demo data |
| Automations live | Purchase invoices, Three-way match, Marketplace settlements, COD remittances, Supplier ordering, Inbox, plus the Dashboard and Reports pages |
| Connectors | Shopify, Magento 2, Business Central (read and write), QuickBooks Online, Xero, NetSuite, Gmail (per user) |
| Tests | 55 Vitest files; CI runs test, typecheck, lint and build on every PR |
| Production | https://sawwiapp.ai on Vercel (Frankfurt) + Neon Postgres + private Vercel Blob. Stays with Hypermax; see §7 |
| Last merged work | PR #82: the Dashboard and the Reports section (D-125), after PR #80: the Inbox across the app and agent reports as files (D-121, D-123) |

**Phases 1–9 are built.** Phase 8 (email and SEO) is done even though the "Phase status" row in
`docs/PROGRESS.md` still says "In review" (its PRs #25, #26, #28 merged on 8 Nov). Phase 9 (Automation)
is the active area; supplier ordering's five planned phases are all merged (D-110 to D-116, PRs #67–#75).

**Not yet done against real systems.** Sawwi's connectors and AI paths were built against mocks and
synthetic data, and some have never run live. Treat these as the first things to verify with Golden
Scent's own tenants and keys (details in §10):

- a real Business Central **write** (purchase invoices, journals, payments, purchase orders);
- a live Gmail mailbox (Inbox pulls and supplier mail);
- the AI paths with a real key, end to end in the browser (analysis, chat agent, AI invoice reading,
  AI supplier emails); each was unit-tested with fake model clients and the reading path was checked on
  three client scans locally;
- Shopify, Magento 2, QuickBooks, Xero and NetSuite against live stores or sandboxes.

## 3. What the transfer package holds

The package is a folder (and a zip of it) built by `scripts/handover/build-package.sh` from a clean
checkout of `main`. Nothing in it is hand-edited.

| Path | What it is |
| --- | --- |
| `README.md` | Start here: contents and a ten-minute start. |
| `HANDOVER.md` | This document, copied from `source/docs/HANDOVER.md`. |
| `MANIFEST.md` | Every file with its SHA-256, and the commit the package was built from. |
| `repo/sawwi.bundle` | The full Git history: `main` and any branch with commits not yet on `main`. `git clone repo/sawwi.bundle sawwi` gives a normal repository with every commit, author and date. |
| `source/` | The working tree of `main` at the build commit (what `git archive` produces): code, docs, scripts, CI, PR template, `.env.example`, `CLAUDE.md`, `AGENTS.md`, `.claude/launch.json`. No `node_modules`, no `.next`, no `.data`, no `.env.local`. |
| `db/schema.sql` | The database schema as it exists after all migrations, generated from a fresh database by `scripts/handover/dump-schema.mts`. For reading and for DBAs; the app itself creates tables from `src/lib/db.ts`. |
| `db/README.md` | How the database works, how to get the schema, how to export and import production data. |
| `db/export-production-db.sh` | A `pg_dump` wrapper for whoever has the production connection string (see §6). |
| `claude/` | What Claude needs to carry on: `CLAUDE.md`, `AGENTS.md`, `launch.json`, `settings.local.json`, the project memory notes from the previous Claude Code setup (`claude/memory/*.md`), and `claude/README.md` on importing them. |
| `env/.env.example` | Every environment variable with a comment on what it does. No values. |

**Deliberately not included**

- **Secrets.** No `.env.local`, no API keys, no connection strings, no OAuth client secrets, no connector
  key ring. The package was scanned for key-shaped strings before zipping (`build-package.sh`).
- **Data.** No production database dump, no uploaded files, no local `.data/` folder. Production data
  belongs to Hypermax's Neon project and its customers; the local folder held a developer's test data
  and one client invoice. If a copy of production data is wanted, the owner of the Neon project runs
  `db/export-production-db.sh` and hands the dump over separately (§6). The app needs no data to start:
  it creates its schema on first request and has demo data for every template and automation.
- **Accounts.** Vercel project, Neon project, Blob store, domain, Stripe, Resend, Google Cloud, Intuit,
  Xero, GA4, Clarity, GitHub repository, Anthropic key. §7 lists what to create.

## 4. Importing into your Claude

Sawwi was built with Claude Code, and its working rules live in the repository, so Claude picks them up
the moment the folder is open.

### Claude Code (recommended)

1. Unzip the package. Create your repository from the bundle so the history comes with it:
   ```bash
   git clone repo/sawwi.bundle sawwi
   cd sawwi
   git remote remove origin
   git remote add origin <your Git host URL>
   git push -u origin main
   ```
   (`source/` is the same tree without history, for anyone who only wants to read the code.)
2. Open the `sawwi` folder in Claude Code (CLI: `claude` in the folder; desktop app: open the folder).
   Claude reads `CLAUDE.md` (which imports `AGENTS.md`) automatically. Those rules say: read
   `docs/PROGRESS.md`, `docs/DECISIONS.md` and `docs/ARCHITECTURE.md` first; every change goes through
   a pull request; docs are updated in every commit; only the product owner merges; descriptive branch
   names. Edit `CLAUDE.md` if your team works differently, but keep the "docs in every commit" rule:
   it is why the project's context survived 80 PRs and several parallel sessions.
3. Give Claude the memory notes. `claude/memory/*.md` are five short notes the previous setup kept
   outside the repository (product vision and scope, brand name history, the PR rule, branch naming, and
   one correction: "Remex" in meeting notes means Aramex). Claude Code's auto-memory is per machine, so
   either paste the facts you still want into your `CLAUDE.md`, or start with this prompt:

   > Read claude/memory/*.md from the handover package. Save as memory what is still true for us; drop
   > what only applied to Hypermax (the sawwiapp.ai domain, the Hypermax Vercel team).

4. A good first session:

   > Read CLAUDE.md, docs/HANDOVER.md, then docs/PROGRESS.md (Phase status, In flight, the first 150
   > lines of Recent changes, Next, Open questions), docs/ARCHITECTURE.md and the headings of
   > docs/DECISIONS.md. Summarise where Sawwi stands, list what was never tested live, and propose the
   > first three pull requests for Golden Scent.

   Then `pnpm install`, `pnpm test`, `pnpm dev`, and open http://localhost:3000. Click **Try the live demo**
   to see every reconciliation and automation with invented data and no keys.

5. Update `.claude/launch.json` if you use the desktop app's preview: it lists dev-server configurations
   on ports 3000, 3001, 3004, 3012 and 3016 that Claude's browser preview starts by name.

### claude.ai Projects (for non-engineers)

Create a Project and upload `HANDOVER.md`, `docs/ARCHITECTURE.md`, `docs/PROGRESS.md`,
`docs/DECISIONS.md`, `docs/DEPLOY.md` and `docs/plans/supplier-ordering.md` as project knowledge. That is
enough to discuss scope, decisions and the roadmap; building needs Claude Code on the repository.

## 5. Running it locally

Needs Node 24+ (CI uses 24; it was developed on 26) and pnpm 10 (`corepack enable` gives the pinned
`pnpm@10.28.0`). No database server, no cloud account.

```bash
pnpm install
cp .env.example .env.local
pnpm dev
```

Everything runs with an empty `.env.local`: the database is PGlite (Postgres in WebAssembly) under
`.data/pglite`, files go under `.data/files`, AI is replaced by rule-based fallbacks, email is printed to
the server log, and the live demo works. Add `ANTHROPIC_API_KEY` to turn the AI paths on, and
`SAWWI_CONNECTOR_KEYS=k1:$(openssl rand -base64 32)` to be able to add connections. `README.md` walks
through every feature; `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm build` are the checks CI runs.

## 6. Database

- **Schema is code.** `src/lib/db.ts` holds 21 numbered, append-only migrations. The first request after
  a deploy applies the missing ones under an advisory lock. Never edit a shipped migration; add the next
  one, additive, so the previous deployment keeps working during a rollout (D-38, `docs/DEPLOY.md`).
- **One dialect, two drivers.** `DATABASE_URL` (or `SAWWI_DATABASE_URL`) set → `pg` to a real Postgres
  (Neon in production). Unset → PGlite in-process; in tests, a fresh in-memory database per file.
- **SQL lives in store modules** (`*/store.ts`) with `?` placeholders numbered at run time. There is no ORM.
- **`db/schema.sql`** in the package is a readable snapshot of the result (tables, columns, constraints,
  indexes, and the `schema_migrations` rows). Regenerate it any time:
  `pnpm dlx tsx scripts/handover/dump-schema.mts > schema.sql`.
- **Production data** is in Hypermax's Neon project `neon-sawwi` (Frankfurt). The package has no copy.
  If Golden Scent should receive it, the Neon project's owner runs
  `DATABASE_URL=<pooled or direct Neon URL> db/export-production-db.sh` (needs `pg_dump`; on a Mac,
  `brew install libpq`) and hands over `sawwi-production-<date>.dump`. Restore into your own Postgres
  with `pg_restore --no-owner --no-privileges -d <your DATABASE_URL> <file>`. Two things do not travel:
  uploaded files (they are in the private Blob store; copy them with the Vercel Blob CLI or re-upload)
  and connection secrets (sealed under Hypermax's `SAWWI_CONNECTOR_KEYS`; connections must be re-added).
- **Demo data** needs no export: `Fill with demo data` on any run and the demo store's daily reset are
  generated by code (`src/lib/demo/`, `src/lib/connectors/mock/`).

## 7. External services to set up, and what does not transfer

Everything below is Hypermax's today and stays so. Golden Scent creates its own and sets the variables
(table and per-service steps in `docs/DEPLOY.md`; the variables with comments in `.env.example`).

| Service | Used for | Variables | Needed for |
| --- | --- | --- | --- |
| Anthropic API (Claude Console) | Mapping (Haiku), analysis and chat (Sonnet/Haiku), agent and invoice reading (Opus) | `ANTHROPIC_API_KEY`, `ANTHROPIC_WORKSPACE_ID` if the key is not workspace-scoped (D-50) | Every AI feature; fallbacks without it |
| Vercel (Pro) | Hosting, functions in `fra1`, cron every 15 min, Web Analytics, OIDC for Blob | project settings, `vercel.json` | Production (cron needs Pro) |
| Neon Postgres | The database | `SAWWI_DATABASE_URL` via the Vercel integration ("SAWWI" prefix) or `DATABASE_URL` | Production; preview branching per PR |
| Vercel Blob (private) | Uploaded files and generated reports | `BLOB_STORE_ID` via the integration, or `BLOB_READ_WRITE_TOKEN` | Production |
| A domain | Cookies, Stripe webhook, SEO | `APP_URL`, `EMAIL_FROM` | Production; defaults say sawwiapp.ai (§11) |
| Resend | Reminders, "ready to review", password reset | `RESEND_API_KEY`, `EMAIL_FROM` (verified domain) | Email; logged without it |
| Stripe | Card checkout for paid plans | `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`; run `scripts/stripe-setup.mts` for the prices (D-127) | Only if you sell plans; paywall is off by default |
| Google Cloud OAuth client + Gmail API | "Connect with Gmail" (Inbox, supplier ordering) | `SAWWI_GOOGLE_CLIENT_ID`, `SAWWI_GOOGLE_CLIENT_SECRET`, optional `SAWWI_GMAIL_SCOPES` | Inbox and supplier mail; restricted scopes need test users until Google verifies the app |
| Microsoft Entra app + Business Central | ERP reads and writes | entered per connection in Settings → Connections (tenant, environment, client id and secret); permission sets D365 READ and D365 PURCH DOC, EDIT | Three-way match, pushes, supplier ordering |
| Intuit, Xero developer apps | "Connect with QuickBooks / Xero" | `SAWWI_QUICKBOOKS_CLIENT_ID/SECRET`, `SAWWI_QUICKBOOKS_ENVIRONMENT`, `SAWWI_XERO_CLIENT_ID/SECRET` | Only if those connectors are used |
| Shopify, Magento 2, NetSuite | Read-only connectors | tokens entered per connection | Only if used |
| GA4, Microsoft Clarity | Product analytics behind a consent banner | `NEXT_PUBLIC_GA_MEASUREMENT_ID`, `NEXT_PUBLIC_CLARITY_PROJECT_ID` | Optional; nothing loads without them |
| GitHub Actions | CI; delete a PR's Neon preview branch when it closes | repo secret `NEON_API_KEY`, variable `NEON_PROJECT_ID` | CI runs with none; the cleanup workflow warns without them |
| Server-generated | Connector secrets at rest; cron auth; superadmin | `SAWWI_CONNECTOR_KEYS` (`k1:` + `openssl rand -base64 32`), `CRON_SECRET`, `SAWWI_SUPERADMIN_EMAILS` | Connections, background jobs, `/admin` |

After setting variables on Vercel, redeploy: running deployments keep the values they were built with.

## 8. Deploying

`docs/DEPLOY.md` is the runbook: what production needs, every variable, the Stripe webhook, Resend DNS,
analytics settings, shipping a change, rollback, restore, and known limits (Frankfurt region, Neon Free
plan branch limit, cron only on Pro). The health check is `/api/health`. The same runbook applies on
your own Vercel team; only the names change.

## 9. How the living docs work

Four documents are updated in every commit (`docs/PROCESS.md`), which is why a new session, human or
Claude, can pick the project up cold:

- **`docs/PROGRESS.md`:** phase status; the "In flight" table of branches and PRs; "Recent changes"
  newest first (the most reliable account of what each PR did and what was and was not tested); "Next";
  "Open questions"; "Known issues". The Next and Open questions sections accumulate: entries were added as
  they came up and not all were pruned when resolved. §10 below is a pruned view as of today.
- **`docs/DECISIONS.md`:** one entry per decision, D-1 to D-123, each with context, decision, rejected
  alternatives and consequences. Append-only; a superseded decision is marked, never rewritten (D-115
  supersedes part of D-114, D-120 part of D-114). When Claude proposes a change, ask it to cite or add a
  D-number.
- **`docs/ARCHITECTURE.md`:** how it works, by area, with file paths. §10 (Automation), §10a (Inbox) and
  §11 (chat agent) describe the areas most likely to be tailored.
- **`README.md`:** setup and a feature-by-feature walk-through with the relevant D-numbers.
- **`docs/plans/supplier-ordering.md`:** the plan supplier ordering was built from, with its thirteen
  open questions (§9 of that file). A model for planning the next automation.

## 10. Roadmap and open items, as of today

**Verify live first** (each has a mock, none has run against the real thing):

1. Business Central with Golden Scent's tenant: an Entra app with D365 READ and D365 PURCH DOC, EDIT;
   a sandbox environment first. Read paths (items, vendors, open POs, GRNs, sales orders, exchange rates),
   then writes: purchase invoices against POs (D-88), journals (D-71), customer payments (D-75), purchase
   orders (D-116). API v2.0 cannot set the Vendor Invoice No. on an order or link an invoice to receipt
   lines; a small AL extension (custom API page) would close that gap (open question in PROGRESS).
2. Gmail: a Google Cloud project with the Gmail API and OAuth client; then Inbox pulls (D-121) and
   supplier mail (D-114/D-115) with a real mailbox.
3. The AI paths with a real key: run analysis and chat, the chat agent, AI invoice reading on real scans
   (Arabic too), AI-drafted supplier emails.
4. Which systems Golden Scent actually exports from: the "sleeping orders" file for supplier ordering is
   expected from Aramex fulfilment (not "Remex"); its columns are unconfirmed (plan §9, Q13).

**Defaults waiting for a business owner's confirmation** (listed in PROGRESS → Open questions, with
their D-numbers): supplier ordering's netting and cut-off rules (D-110), what counts as a sleeping sales
order (D-111), one PO per supplier × location and the BC import shape (D-113), mail cadence and AI
limits (D-114, D-120), Inbox rules and windows (D-121), Free plan limits and prices (D-99), the AI
reading cap (D-89). Each is a constant or a setting, not a rebuild.

**Planned, not built:**

- scheduled connector pulls as a job kind (D-26, D-27), so a scheduled reconciliation fills itself;
- writes to QuickBooks, Xero and NetSuite (Automation pushes to Business Central only, D-80);
- the next connectors: Odoo or Amazon SP-API (needs a developer registration);
- Outlook as a mailbox next to Gmail (D-114);
- an Arabic-capable PDF for agent reports (pdf-lib cannot shape right-to-left text, D-123);
- the remaining Automation backlog, ranked in `src/lib/automation/use-cases.ts` ("Coming soon" cards);
- data residency: everything is in Frankfurt; decide before UAE or KSA customer data goes in (PDPL);
- a cloud KMS for the connector key ring (D-40 works with a Vercel variable today).

**Known issues:** three small ones at the end of PROGRESS (a dev-only navigation warning, a profiling
rule that reads small whole-number columns as IDs, and how "value at risk" adds quantity differences).

## 11. Tailoring for Golden Scent

- **Single company instead of SaaS.** The multi-tenant layer can stay and be invisible: the paywall is
  off by default, sign-ups can be closed in `/admin`, and `SAWWI_SUPERADMIN_EMAILS` names who runs it.
  Stripe and the Free plan are only reached while the paywall is on (`src/lib/saas/plans.ts`,
  `limits.ts`). The public demo store turns off with `SAWWI_DEMO=off`.
- **Business rules live in a few places.** Templates and their checks: `src/lib/templates/catalog.ts`
  (declarative specs, §3 of ARCHITECTURE). Automation use cases and ranking: `src/lib/automation/use-cases.ts`.
  Inbox routing and rules: `src/lib/inbox/rules.ts`, `routing.ts`. Supplier ordering's netting, pricing
  and confirmation rules: `src/lib/automation/supplier-ordering/`. AI prices: `src/lib/usage/pricing.ts`.
  Known column names for mapping: `src/lib/mapping/aliases.ts`.
- **Rebranding.** The name appears in about 220 source files, mostly as copy and as the `SAWWI_` prefix of
  environment variables (keep the prefix; renaming it touches every deployment). The places that matter:
  `src/lib/site.ts` (`DEFAULT_APP_URL`), `src/components/brand/logo.tsx` (mark and wordmark),
  `src/lib/email/send.ts` (default sender), `src/lib/seo/metadata.ts` and the marketing pages under
  `src/app/(marketing)/`, `src/app/layout.tsx` and the icons under `src/app/`. `grep -ri sawwi src` lists
  the rest. The brand name question (a Saudi company trades as "Sawwi") is in D-12 and D-43.
- **Keep the process.** PRs with CI, docs in every commit, append-only decisions. It costs a few minutes
  per change and is what makes the next handover, or the next Claude session, cheap.

## 12. Security notes

- No secret is in the repository or the package. `.env*` is git-ignored except `.env.example`.
  `scripts/handover/build-package.sh` fails if it finds a key-shaped string in what it is about to zip.
- Connection credentials are encrypted at rest under a named, rotatable key ring (D-40). A new
  deployment with a new ring cannot read connections sealed under the old one; their owners re-add them.
- Sessions are database-backed with only a token hash stored; passwords use scrypt (ARCHITECTURE §6a).
- Sample invoices, demo companies and demo emails are invented. The design partner's real scans were used
  only on a developer's machine and are not in the package.
- Self-hosted connector URLs go through a network guard that refuses private addresses (D-30).

## 13. Rebuilding the package

From a clean checkout of `main` with `pnpm install` done:

```bash
scripts/handover/build-package.sh ../sawwi-handover
```

It writes `../sawwi-handover/sawwi-handover-<date>/` and `sawwi-handover-<date>.zip`, prints the manifest,
and refuses to run with uncommitted changes. See the script header for what each step does.
