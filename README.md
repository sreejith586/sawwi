# Sawwi

Reconciliation and automation for e-commerce sellers in the GCC: marketplace sellers, own webstores (Shopify,
Magento 1 & 2, WooCommerce, Salla, Zid) and companies selling directly to businesses.

Product and architecture plan: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Deploying: [docs/DEPLOY.md](docs/DEPLOY.md). Where things stand: [docs/PROGRESS.md](docs/PROGRESS.md). Why: [docs/DECISIONS.md](docs/DECISIONS.md). How to contribute (PRs, docs in every commit): [docs/PROCESS.md](docs/PROCESS.md). Handing the project over or picking it up cold: [docs/HANDOVER.md](docs/HANDOVER.md).

## Run locally

```bash
pnpm install
cp .env.example .env.local   # add ANTHROPIC_API_KEY (optional, see below)
pnpm dev                     # http://localhost:3000
```

Analytics is off unless `NEXT_PUBLIC_GA_MEASUREMENT_ID` (Google Analytics 4) or
`NEXT_PUBLIC_CLARITY_PROJECT_ID` (Microsoft Clarity) is set in `.env.local`; with neither, no script,
cookie or banner loads. Events go through `track()` in `src/lib/analytics/track.ts`; the catalogue is
in `docs/ARCHITECTURE.md` §12 (D-97). Vercel Web Analytics also counts page views on Vercel deployments, cookieless and with cleaned paths (D-98).

```bash
pnpm test        # unit + engine tests (never call the API)
pnpm typecheck
pnpm lint
pnpm build
```

## How a run works

1. Onboarding records the seller profile; the gallery shows templates that fit it.
2. Starting a template creates a run. Each uploaded file (CSV, TSV, XLSX or PDF, up to 25 MB; several
   files can go into one slot) is parsed, title rows are skipped, and every column is profiled (type,
   date format, currency). PDFs (bank statements, invoices, settlement statements) are turned into the
   same table in code, with no AI: embedded ZATCA e-invoice XML first, then the text layer, with a
   saved layout per bank, and balance and VAT checks before matching. Scanned (image-only) PDFs,
   up to 20 pages, are read by local OCR (`tesseract.js`, English and Arabic, on the server; nothing
   is sent out) and marked for review. Password-protected PDFs are refused. See ARCHITECTURE §8.
3. Columns are mapped to the template's canonical fields, cheapest first:
   - **Saved mapping** for this file layout (fingerprint of its headers): no AI, no questions.
   - **Known column names** (`src/lib/mapping/aliases.ts`) scored against headers and data types.
   - **Claude Haiku** (`src/lib/mapping/llm.ts`) for whatever is still unresolved, with a cached,
     byte-stable system prompt shared by every template and run. Skipped if no API key is set.
4. Anything uncertain becomes a one-click question in the chat: confirm a column, pick a column,
   day-first vs month-first dates, currency, or a cross-file key format difference (`#1001` vs `1001`).
5. Answers are saved per company and file layout, so the next run with the same exports asks nothing.
6. **Run reconciliation** joins the files per the template's `links` (`src/lib/templates/catalog.ts`) and
   evaluates every check's declarative `rule` (`src/lib/recon/match.ts`): unmatched rows, amount
   differences with tolerance, duplicates, ageing, row patterns, VAT rates. No AI tokens are used.
   Checks without a rule show as "Not run", never as passed.
7. The report has KPI tiles, a matching summary, and sortable, filterable check and exception tables.
   Every table downloads as Excel (`/api/runs/[id]/export`), filtered and sorted like the screen.

8. Above the report, an **analysis** (Claude Sonnet, written once per result from totals and the
   largest exceptions, then cached) says what's wrong and what to fix first. Without an API key, Sawwi
   writes it from rules.
9. The **chat** offers one-click follow-ups: what to fix first, breakdowns by key/month/SKU (with
   Excel), copyable email drafts to the marketplace/customer/supplier, and "explain this exception".
   Free-text questions use Claude Haiku. The AI only sees aggregates and a few exceptions, never files.
10. **No template fits?** Start a custom reconciliation from the gallery: name two files, confirm the
    key and amount columns with chips, and save it as your own template.
11. **Usage & cost** (Settings → Usage & cost) shows what the AI calls cost the workspace: tokens
    (input, cache read, cache write, output), cache hit rate and estimated cost by day, purpose, model
    and run, plus how many repeat runs asked nothing. Prices are in one table,
    `src/lib/usage/pricing.ts`, with a date. Superadmins see every workspace at `/admin/usage`.
12. **Schedules:** set a template to come due weekly or monthly. When it's due it appears under
    "Due now" on Home and on the Schedules page; Start opens that period's run, and saved mappings
    make a repeat ask nothing. No background jobs: due dates are worked out when the page loads.
13. **Connections** (Settings → Connections, owners and admins): connect a Shopify store (read-only
    Admin API token), Microsoft Dynamics 365 Business Central (Entra app: tenant, environment, client
    ID and secret; reading needs D365 READ, and creating draft invoices or supplier ordering's purchase
    orders also needs D365 PURCH DOC, EDIT: D-64, D-116), a Magento 2 store (integration access token), NetSuite (token-based auth: account ID,
    consumer key/secret, token ID/secret), or QuickBooks Online and Xero with **Connect with …** (sign-in
    at the provider; needs Sawwi's app keys in `SAWWI_QUICKBOOKS_CLIENT_ID` / `SAWWI_QUICKBOOKS_CLIENT_SECRET`
    and `SAWWI_XERO_CLIENT_ID` / `SAWWI_XERO_CLIENT_SECRET`, with `APP_URL/api/connections/oauth/<provider>/callback`
    registered as the redirect URI; `SAWWI_QUICKBOOKS_ENVIRONMENT=sandbox` for Intuit's sandbox). **Connect with Gmail**
    (supplier ordering's mailbox, D-114) needs `SAWWI_GOOGLE_CLIENT_ID` / `SAWWI_GOOGLE_CLIENT_SECRET` from a Google Cloud
    OAuth client with the same callback pattern (`…/oauth/gmail/callback`) and the Gmail API enabled. Then use "Import from a connection" on a run's file slot to pull that period's data
    instead of uploading a file. Secrets are encrypted at rest under a key ring, `SAWWI_CONNECTOR_KEYS`
    (in `.env.local`: `SAWWI_CONNECTOR_KEYS=k1:` followed by the output of `openssl rand -base64 32`), rotated from
    Admin → Connection secrets (D-40); without it, connections are switched off.
14. **Live demo store**: "Try the live demo" on the login and landing pages opens a shared workspace with
    invented data for all 30 templates (two Business Central companies, a Magento store, a distributor's books in
    QuickBooks Online, Xero and NetSuite, a marketplace seller,
    and their gateway, courier, warehouse, bank, customs and statement files). Start any reconciliation, click **Fill with demo data**, then
    **Run reconciliation**. No account needed; uploads and AI calls are off there, and it resets every
    day at 00:00 UTC. Turn it off with `SAWWI_DEMO=off`.
15. **Automation → Purchase invoices** (D-60–D-66): upload supplier invoice PDFs (text, scans, ZATCA
    e-invoices), up to 50 at a time, or on a phone photograph an invoice page by page. Each becomes a draft: supplier, TRN, invoice number and dates,
    currency, lines and totals, read by rules first. Where the rules fall short, Claude Opus 5.5 reads the PDF, and its reading is checked
    and compared with the rules' (needs `ANTHROPIC_API_KEY`; off in the demo). A review queue shows them all with their checks, for
    approving one at a time or in bulk. Each invoice also has a review page with its PDF next to an
    editable form. Approved drafts download as Excel or CSV (D-87), or push to Business Central after a
    confirmation: against the purchase order and its goods receipts (GRNs) where Sawwi found or the user linked
    the PO and the user confirmed the match, otherwise as unposted purchase invoices (D-88). Invoices Sawwi
    can't read, or couldn't push, wait under Failed for a retry or to be typed in (D-86). Each PDF is read by AI at most once (plus one
    re-read on request), and AI readings are capped per workspace per day (`SAWWI_AI_INVOICES_PER_DAY`, D-89). Vendors and items are matched to Business Central's, and choices are
    remembered per supplier. In the demo store, try the five sample invoices against the mock Business
    Central (GLS-2360 is invoiced against PO-7002). Locally, `SAWWI_MOCK_BC_SANDBOX` points any workspace at a mock
    Business Central sandbox built from a JSON file of vendors, items, POs and GRNs (D-94; see `src/lib/connectors/mock/sandbox.ts`).
    With AI on, **Ask Sawwi** (the chat panel) works on purchase invoices for you (D-96): ask what needs attention, have it fix
    GRN/PO matches and line coding, and confirm the approvals, pushes and AI readings it lines up as cards. To push to a real tenant, the connection's Entra app needs a permission set that can create
    purchase documents (e.g. D365 PURCH DOC, EDIT). Re-make the sample PDFs with
    `pnpm dlx tsx scripts/make-purchase-invoice-samples.mts`.
16. **Automation → Three-way match** (D-101): every supplier invoice from Purchase invoices, matched line by line to the
    vendor's open purchase orders and goods receipts (GRNs) in Business Central. Lines on no order, billed above what was
    received, or at a different price are listed first; "Resolve" opens the invoice to fix and confirm the match. In the
    demo store, the GLS-2360 sample matches PO-7002 and GRN PRC-8002.
17. **Automation → Marketplace settlements** (D-70–D-73): upload settlement reports (Amazon flat files, Noon or any
    marketplace's CSV, Excel or PDF), map each kind of amount to a G/L account once, and get one balanced journal per
    settlement. Review and approve them, then download CSV or add them to a Business Central journal batch, unposted.
    In the demo store, try the two sample reports.
18. **Automation → COD remittances** (D-74–D-77): upload a courier's cash-on-delivery remittance report. Every parcel is
    matched to its sales invoice and its cash applied, and parcels collected short, never invoiced, already paid or remitted
    twice are flagged for a decision. The courier's fees and the bank go into a journal. Review and approve, then download CSV or
    add the payments and journal to Business Central, unposted. In the demo store, try the Aramex and SMSA samples.

Local data lives in `.data/`, which is git-ignored: the database (`.data/pglite`, an in-process
Postgres, D-37) and files (`.data/files`; a private Vercel Blob store when one is connected (`BLOB_STORE_ID`) or `BLOB_READ_WRITE_TOKEN` is set, D-39). Set `DATABASE_URL` to use a real Postgres instead (e.g. a Neon
branch); tables are created on first use. The SQLite file from before Phase 7 (`.data/sawwi.db`) is
no longer read: local data starts empty, so use the live demo or sign up again.
