# Progress

_Updated in every commit. Newest first within each section._

## Phase status

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Onboarding, template catalogue, gallery | Done (364f854, 4551bc8) |
| 2 | Upload, file profiling, column mapping (cache → heuristics → Haiku → chips) | Done (fa9210f) |
| 3 | Deterministic matching engine, report with sort/filter, Excel export | Done (f8431b6, 99e0e5f) |
| — | UI refresh, sidebar, theme switch, accounts, workspaces, paywall, Stripe | Done (965a8b5 → cddff64) |
| — | Purchasing: 3-way PO/GRN/invoice match, supplier statement, import landed cost | Done (65d80c0) |
| 4 | Sonnet narrative, follow-up chat with one-click actions, email drafts, "no template fits" generic reco and save-as-template | Done (#2, 285587a) |
| 5 | PDF inputs: bank statements, invoices, settlement statements (ARCHITECTURE §8) | Done (#4, bd5c07c) |
| 6 | Usage/cost dashboard, scheduled runs, connectors (marketplace APIs, ERP, bank feeds) | Done (#5–#15): usage dashboard (D-25), scheduled runs (D-26), connector framework + Shopify, Business Central and Magento 2 (D-27–D-30), demo store with demo data for all 23 templates (D-31, D-32, D-36), chat sidebar (D-33, D-34, D-35). QuickBooks Online, Xero and NetSuite (D-80–D-85, #46). Live checks and open decisions below |
| 8 | Email through Resend (reminders, "ready to review" notices, password reset) and public SEO pages (D-44) | In review: email foundation, reminders and notices (D-45, #25); password reset (D-46, #26, based on #25); SEO pages (D-47, this PR, based on #26) |
| 7 | Go live on Vercel + Neon (D-37): Postgres everywhere (PGlite in dev/tests), private Blob uploads, connector keyring, Vercel deploy, jobs table + Vercel Cron | Done: live at sawwiapp.ai (D-43). Merged: scope (D-37, #16), Postgres everywhere (D-38, #17), files in private Blob (D-39, #18), connector key ring (D-40, #19), Vercel deploy (D-41, #20), docs (#21), jobs table + Vercel Cron (D-42, #22 → #24) |
| 9 | Automation, a peer of Reconciliation (D-60): purchase invoice capture → reviewable draft → CSV or Business Central draft; ranked backlog of other automations | In progress. Merged: purchase invoice capture, review queue, CSV and BC push, phone camera (D-60–D-67, #40); AI-assisted reading (D-68, D-69, #41); marketplace settlements → journal entries (D-70–D-73, #42). Merged: COD remittances → customer payments (D-74–D-77, #43). Merged: failed-invoice queue, Excel download, three-way match against Business Central POs and GRNs, AI reading once per PDF, chat agent (D-86–D-96, #47). Merged: three-way match workspace in Automation (D-101, #53). Merged: resizable PDF on the invoice review page (D-102, #54). Merged: "Pull open POs" (D-103, #56); invoice item picker fix (D-105, #57); Sandbox/Production mode per workspace (D-104, #58). Planned: supplier ordering (D-109, `docs/plans/supplier-ordering.md`); Phase 1, "What to order" (D-110, #67); demand from BC sales orders (D-111, #68); Phase 2, price requests (D-112, #69); Phase 3, allocate and export (D-113, #70); Phase 4, supplier mail through Gmail (D-114, #71); each user's own Gmail (D-115, #72); Phase 5, POs created in Business Central (D-116, #75); undo "Sent it myself" (D-117, #73); the chat agent covers every automation (D-118, #74); agent undo and Create in Business Central (D-119, in review) |

## In flight

| Work | Branch | PR | Owner |
| --- | --- | --- | --- |
| Tighter Free plan (D-132) | `free-plan-one-user` | this PR | Billing session |
| Customer API, keys and developer pages (D-131) | `developer-api` | this PR | Growth session |
| Help centre (D-130) | `help-centre` | #89 | Growth session |
| Pricing, contact, privacy and terms (D-129) | `pricing-contact-legal` | #88 | Growth session |
| Automation marketing pages (D-128) | `automation-marketing-pages` | #87 | Growth session |
| Search and AI visibility groundwork (D-126) | `search-visibility-groundwork` | #84 | Growth session |
| Handover package for Golden Scent (D-124) | `docs/handover-package-golden-scent` | this PR | Handover session |
| Billing: yearly plans, switching, trials, transfers (D-127) | `paywall-and-billing` | this PR | Billing session |
| UI polish (on request) | `ui-polish` | — | U/UX session |
| Handover package for Golden Scent (D-124) | `docs/handover-package-golden-scent` | #81 | Handover session |
| In-flight table brought up to date | `docs/progress-after-dashboard` | this PR | Dashboard and Reports session |

Merged on 20 Dec 2026: Dashboard and Reports (D-125, #82); the Inbox across the app and agent files (D-121, D-123, #80); modern UI (D-122, #79); AI-drafted supplier emails (D-120, #77); the Inbox (D-121, #78); each user connects their own Gmail (D-115, #72); undo "Sent it myself" (D-117, #73); Phase 5, POs created in Business Central (D-116, #75); the chat agent covers every automation (D-118, #74).

Merged on 17 Dec 2026: supplier ordering plan and prototype (D-109, #66); supplier ordering Phase 1, what to order (D-110, #67); demand from BC sales orders and the Aramex correction (D-111, #68); price requests and returned sheets (D-112, #69); pick suppliers, confirm, order sheets and BC PO workbook (D-113, #70); supplier mail through Gmail (D-114, #71); each user's own Gmail (D-115, #72).

Merged on 9 Dec 2026: invoice lines pushed to Business Central with `unitCost` (D-108, #64).

Merged on 8 Dec 2026: fix for invoice pages stuck on "Loading invoices…" (D-107, #62).

Merged on 2 Dec 2026: homepage channel chips link to their reconciliation pages (D-106, #60).

Merged on 1 Dec 2026: Pull open POs (D-103, #56); fix for the slow invoice page (D-105, #57); Sandbox/Production mode per workspace (D-104, #58).

Merged on 28 Nov 2026: free plan (D-99, #51); three-way match workspace (D-101, #53); Vercel Web Analytics with cleaned paths (D-98, #48); Google Analytics 4 and Microsoft Clarity (D-97, #50); purchase invoices, three-way match and the chat agent (D-86–D-96, #47); QuickBooks Online, Xero and NetSuite connectors (D-80–D-85, #46, rebased on #47).

Merged on 9 Nov 2026: COD remittances → customer payments (D-74–D-77, #43).

Merged on 8 Nov 2026: Neon preview database cleanup (D-59, #39); Phase 8 (#25, #26, #28), logo and wordmark (#27, #31), D-50 (#29), D-51 (#30), and the Magento ↔ Business Central stack D-52 to D-58 (#35, #32, #33, #34, #36, #37, #38).

## Recent changes

- **Tighter Free plan** (D-132, `free-plan-one-user`): Free is for one person, with 5 reconciliations and 10 purchase invoices a month, smaller AI allowances, and no new settlements, COD remittances or supplier orders. In a workspace with more people, only the owner can make changes and the others can look. The pricing page, home page, terms, emails and help articles say the same. No migration. **Next:** set up the plan prices in Stripe (`scripts/stripe-setup.mts`): on 30 Dec the live `STRIPE_PRICE_*` variables held amounts instead of price ids, so paying by card probably doesn't work until then. Then try one real card payment.
- **Customer API and developer pages** (D-131, `developer-api`, based on `help-centre`): a read-only API to a workspace's own results and finance records, keys under Settings, Developers, documentation at `/developers`, and a listing for AI agents. Migration 23 runs by itself on the first request after the deploy. **Next:** the user confirms which plans include it; one call with a real key on the live site; the Power Query example tried in Excel.
- **Help centre** (D-130, `help-centre`, based on `pricing-contact-legal`): articles for every screen at `/help`, with search, a one-page manual and a Help button in the app that opens the article for the current screen. **Next:** a developer area with a read-only API.
- **Pricing, contact, privacy and terms** (D-129, `pricing-contact-legal`, based on `automation-marketing-pages` and `paywall-and-billing`): four public pages linked from the header, footer, sign-up form and cookie banner. The contact form emails the company and has a spam filter. Plans and prices are in `/llms.txt`. **Open:** a lawyer's check of the two legal texts. **Next:** a help centre.
- **A public page for each automation** (D-128, `automation-marketing-pages`, based on `search-visibility-groundwork`): `/finance-automation` and five pages with demo pictures, linked from the header, footer, home page and `/llms.txt`, and listed in the sitemap. **Next:** pricing, contact, privacy and terms.
- **Search and AI visibility groundwork** (D-126, `search-visibility-groundwork`): `/llms.txt`, AI crawlers named in `robots.txt`, page dates in the sitemap, `pnpm submit:search` for IndexNow, and public claims corrected (what AI sees, what Sawwi writes to Business Central). Five new tests. **Next:** marketing pages for the automations, a help centre, a developer area.
- **Billing like Procupal's** (D-127, `paywall-and-billing`).
  - **Customers:** pay monthly or yearly (two months free); keep their trial days when they pick a plan early; switch plan or period, or take back a cancellation, on Settings → Plan & billing; or ask for an invoice and pay by bank transfer. After a failed renewal the plan works for two more weeks, then the workspace is on Free until it's paid.
  - **Emails:** trial or transfer-paid plan ending or ended, card payment failed, and a note to superadmins when someone asks for a plan.
  - **Admin:** approving a plan request runs it for the month or year paid; the workspaces table shows "Transfer · until …", and plans paid by card can't be changed by hand there.
  - **Fixed:** a first payment that never went through ended a running trial; a late event about an old subscription could end the current one; the admin page said no payment provider was connected.
  - **Tests:** 21 new in `src/lib/stripe/billing.test.ts`, against an in-memory stand-in for Stripe (`fixtures/mock-stripe.ts`).
  - **Checked in the browser** (production build, stand-in Stripe): trial, invoice request, checkout, return page, switching to Growth yearly, failed payment, cancellation, admin, home page prices, 375 px wide.
  - **Not covered:** Stripe itself. No real key was used, so Stripe's own payment form and a real card payment are untested.
  - **Waits for the user:** run `scripts/stripe-setup.mts` on the live Stripe account (docs/DEPLOY.md). Until then yearly plans can only be asked for by invoice, and monthly checkout needs valid `STRIPE_PRICE_*` as before.

- **Handover package for Golden Scent** (D-124, `docs/handover-package-golden-scent`).
  - `docs/HANDOVER.md`: what Sawwi is, where it stands on 20 Dec 2026, what the package holds and leaves out, importing into Claude Code, running locally, the database, every external service to set up and what does not transfer, the living docs, a pruned roadmap and open items, tailoring and rebranding pointers, security notes.
  - `scripts/handover/build-package.sh` builds the package from a clean `main`: a Git bundle with the full history, the source tree, a generated `db/schema.sql` (`dump-schema.mts`, on an in-memory PGlite), the Claude context (`CLAUDE.md`, `AGENTS.md`, launch and settings files, the project memory notes), `.env.example`, a manifest with SHA-256 sums, and a zip. It refuses uncommitted changes and fails on any key-shaped string in the tree or the history.
  - `scripts/handover/export-production-db.sh`: a `pg_dump` wrapper for the owner of the Neon project, if production data is to follow separately. The package itself carries no data and no secrets.
  - **Checked:** the package was built and the bundle cloned into a fresh folder; `pnpm install --frozen-lockfile`, `pnpm typecheck` and `pnpm test` passed in the clone; the secret scan found nothing.
- **Dashboard and Reports** (D-125, `feature/dashboard-and-reports`).
  - **Dashboard** (`/dashboard`, sidebar under Inbox): at a glance, then reconciliations, purchase invoices, supplier ordering, COD remittances, settlements and your Inbox, each as KPI tiles with sparklines and charts (bars, columns, stacked bars, donuts, funnels, lines, areas, tables). Every tile, bar, slice and point opens a breakdown and the records behind it, linked to their pages. Period: 7/30/90 days, 12 months, all time or from–to.
  - **Reports** (`/reports`): ten standard reports (reconciliation exceptions; runs and match rates; purchase invoice register; AP by supplier; ordering rounds and orders; price comparison by supplier; COD remittance summary; short or unmatched COD parcels; settlement summary by marketplace; Inbox activity), each with filters, as Excel, CSV or PDF (`GET /api/reports/{id}`).
  - **Agent:** `list_reports` and `make_report`.
  - **Demo:** "Load sample activity" fills the demo store with 90 days of history (demo only, wiped at the daily reset).
  - **Fixed:** PDFs from the shared writer (also `make_file`) printed line breaks as "?"; columns are now sized to their contents.
  - **Tests:** 13 new (`src/lib/dashboard/dashboard.test.ts`): the period, records, every section's figures and drill-downs on the demo history, every report, the file formats, the agent tools.
  - **Checked in the browser** (live demo, after Load sample activity): every section with numbers; drill-downs from a supplier bar, a week on the exceptions line and the "Sent on" tile, with links to the records; light and dark; 375 px wide. All 10 reports × 3 formats downloaded (200, named by report and period); the settlement PDF looked at page by page.
  - **Not covered:** a live chat turn using `make_report` (the demo has the assistant off; the tools are tested directly); very large workspaces (each page reads up to 5,000 records per area).

- **The chat agent makes files** (D-123).
  - `make_file` turns a report or answer into a downloadable Excel workbook, CSV or PDF, from figures its read tools returned. The agent links the download in its answer.
  - Files are kept 7 days and only the person who asked can download them. PDFs show Latin text only; Excel and CSV handle Arabic.
  - Tests: 3 new (`src/lib/agent/reports.test.ts`).
  - **Not tested:** a live chat turn with a real key (the demo has the assistant off).
- **Modern UI across the signed-in app** (D-122, `feature/modern-ui`). Look and navigation only: no behaviour, route or copy-meaning changes.
  - **Shared pieces** (`components/ui.tsx`, `components/link-tabs.tsx`): one page header, card, section header, stat tile, empty state, skeleton loading state, segmented filter tabs, drop zone and button set, used on every page instead of one-off markup.
  - **Navigation:** the sidebar lists each live automation under Automate (Overview, Purchase invoices, Three-way match, Supplier ordering, Settlements, COD remittances); the top bar shows breadcrumbs; the back link above a title is phone-only. One map for both in `components/shell/nav.ts`.
  - **Pages:** Home (stat tiles, recent list with icons, first-run steps), Automation hub (two-column cards, the whole card opens the automation), each automation's page and review header, Reconciliations, Templates, Schedules, Settings and Admin tabs, usage dashboard.
  - **Loading:** every "Loading …" line is now skeleton rows (words kept for screen readers).
  - **Phones:** logo mark plus page name in the top bar, scrollable tabs with the current one in view, smaller banners, 36 px nav rows.
  - **Checked in the browser** (live demo): Home, Automation, Purchase invoices queue and an invoice review, COD remittances, Supplier ordering, Templates, Schedules, Reconciliations, Settings (General, Usage, Connections), in light and dark and at 375 px wide; no console errors.
  - **Inbox** (D-121, #78, merged while this was in progress): rebased on it; its sidebar entry moved into `NAV_GROUPS` in `nav.ts` and its page header uses `PageHeader`.
  - **Not covered:** the marketing site and onboarding.
- **Inbox** (D-121, `feature/inbox`, stacked on #77).
  - **New:** **Inbox** in the sidebar under Workspace, below Home (`/inbox`), showing the user's own mailbox's work email, with neutral copy.
    - **Threads:** who it's with (supplier, courier, marketplace or payment provider, contact), unread, files to send on, and where its emails went.
    - **A thread** opens with supplier ordering's renderer, a **Where it goes** panel ("Send to …" per email and file), Reply and Approve and send.
    - **New email:** to a supplier or any address.
  - **Only the workspace's email**, by rules run as Gmail searches:
    - suppliers' addresses and domains;
    - couriers, marketplaces, payment providers and contacts from the Inbox rules;
    - well-known couriers, marketplaces and payment providers, only with a file or a remittance or settlement word;
    - Sawwi's threads and refs (price requests, PO refs, COD batches, settlement ids, invoice numbers);
    - words and labels;
    - **possibly relevant** email with a file and a word like invoice or remittance, optionally checked by AI on its sender, subject and snippet.
    - Nothing else is fetched.
  - **Routing** (`src/lib/inbox/routing.ts`): routers for purchase invoices, COD, settlements and supplier ordering.
    - A certain match (a known sender plus the right file) is sent on its own, into a draft or review queue only; anything else is one click.
    - Every route is recorded; a failure goes on "Didn't come in".
  - **Replies:** D-120's drafts, made generic. A reply uses the thread and what Sawwi made of it as facts.
  - **Auto pull:** every 15 minutes per personal mailbox (the existing cron), with a two-day overlap and dedupe.
  - **Nothing missed:**
    - **Pull log;**
    - **Didn't come in,** with Try again and Try all again;
    - **Find an email** and **Pull this in,** with an offer to add the sender to the supplier or the rules.
  - **Agent:** `inbox_threads`, `inbox_thread`, `inbox_send_to`, `inbox_pull`, `inbox_draft_reply`, and `inbox_propose_send` (a card to send Inbox drafts on your Confirm).
  - **Across the app:**
    - records made from an email show "Came in by email" (thread link for its owner);
    - Home has an Inbox card;
    - the sidebar shows unread;
    - capture pages and Connections point to the Inbox.
  - **Defaults to confirm:** listed in D-121.
  - **Code:**
    - migration 21;
    - `src/lib/inbox/`;
    - the `/inbox` page;
    - `Mailbox.listThreads`/`thread`;
    - job kinds `mailbox_pulls`/`mailbox_pull`;
    - demo emails with an invoice PDF, a remittance and a settlement report.
  - **Tests:** 5 new (`src/lib/inbox/inbox.test.ts`); the supplier ordering mail test now expects the Inbox's pull.
  - **Checked in the browser** (live demo):
    - Check mail now pulled 6 threads. The invoice, the Aramex remittance and the Amazon settlement each went to their automation on their own; the thread list and Where it goes show the records, linked.
    - Al Noor's thread showed on Didn't come in, and Try again brought it in. The personal email and the unknown sender weren't fetched.
    - Reply in the Aramex thread drafted a reply.
    - Find an email for desertlight.example found the catalogue email; Pull this in (as a contact) offered to add the sender to the rules.
  - **Not tested:**
    - a live Gmail mailbox (the searches follow Google's documented operators);
    - the AI check with a real key;
    - the cron on a deployment.
- **Supplier ordering: AI-drafted supplier emails** (D-120, `feature/supplier-ordering-ai-drafts`; supersedes D-114's template-only drafts).
  - **What's AI-written:** the body of price requests, follow-ups, order emails and replies, from the round's facts and the thread so far, in the supplier's language (Arabic or English). Subjects, recipients, attachments and threading stay Sawwi's.
  - **Facts check:** every figure in the text must be one of the round's, refs must be this round's, an order must give its PO ref, and the signature must be there; otherwise the draft is the template, with the reason. Supplier text reaches the model as quoted data only.
  - **Sending:** unchanged, every draft waits in Approve and send. Cards show "Written by AI: check it against the sheet" or "Template", with **Use the template instead** and **Rewrite…** (an instruction such as "more formal").
  - **Cost:** one Sonnet 5.5 call per draft, a cached system prompt, `llm_usage` purpose `supplier_email_draft`, within the plan allowance and 200 a day. Off without a key; the demo uses a free sample writer. The chat agent's draft tools get AI drafts through the same service.
  - **Code:** migration 20 (`ordering_drafts.author`, `template_body`, `facts_json`, `ai_note`); `draft-ai.ts`; `mail.ts` `compose`, `useTemplate` and `rewriteDraft`; draft card controls.
  - 7 new tests (`draft-ai.test.ts`).
  - **Checked in the browser** (live demo): Draft follow-ups wrote Gulf Lighting's reminder with the sample writer, listing the missing FAN-1200 Riyadh line (12). "Rewrite… more formal" changed the greeting; "Use the template instead" put the template back. No console errors.
  - **Not tested:** the real model, as there's no API key locally. Tests use fake writers, including ones returning wrong figures, throwing, and Arabic.
- **The chat agent can undo "Sent it myself" and create orders in Business Central** (D-119, `feature/agent-undo-and-bc-po-tools`).
  - **Undo:** "undo the sent mark for First Up" puts that supplier's price request (or one order) back to not sent, with the same rules as the page's Undo: only a hand-made mark, only before anything comes back.
  - **Create in Business Central:** a card for the confirmed orders, built from Business Central's own check. Orders BC would refuse or already has are named and left out. Confirming creates each once.
  - **State:** the agent sees each order's state in Business Central (not created, PO number, or failed).
  - 2 new tests (undo for the named supplier, refused once a sheet is back, viewers refused; a card that creates each confirmed order once, then isn't offered again).
- **The chat agent covers every automation** (D-118, `feature/agent-supplier-ordering-tools`, #74, merged 20 Dec 2026).
  - **Why:** asked to undo a supplier ordering "Sent it myself", the agent had no tool for it and undid a purchase invoice's approval instead.
  - **Supplier ordering:** it reads a round (step, each supplier's price request, replies, prices, who gets each line, orders, mail and drafts) and gives download links. It makes changes that stay in Sawwi: ask for prices, choose or move suppliers, exchange rates, typed prices, check mail, draft emails, mark "Sent it myself" when you say you did, withdraw a confirmation.
  - **Cards you confirm:** sending drafts from your own Gmail, emailing price requests or orders from Sawwi, confirming orders. Anything changed before you click is refused.
  - **COD remittances and settlements:** it lists and opens them, gives CSV links, and approves or pushes through a card.
  - **Instructions:** it now knows every automation and connection, and is told never to do a different action when it has no tool for what you asked.
  - 5 new tests (the demo round end to end through the agent, cards cancelled and confirmed, a change before the click refused, "Sent it myself" only for the named supplier, viewers read-only, COD and settlements).
  - **Next:** agent tools for "Undo Sent it myself" and "Create in Business Central" (D-119).
- **Supplier ordering, Phase 5: the confirmed POs created in Business Central** (D-116, `feature/supplier-ordering-phase-5-bc-po-push`, #75, merged 20 Dec 2026).
  - **New:** on Send orders, "Create in Business Central" on each order and "Create N in Business Central" for all.
    - Either shows a confirm step first: the company, every order with its lines and value, and anything BC would refuse (unknown or blocked vendor or item, missing location or currency). Nothing is created until "Create N in <company>".
    - Each order is created once: claimed, and looked for by its ref first.
    - Each card shows its status (not in BC / created as PO-7101 with a link / failed with the reason). A created order can't be withdrawn in Sawwi.
  - **In Business Central:** the order header (vendor, date, currency), a Comment line "Sawwi ref SW…" (API v2.0 has no Your Reference), and item lines with quantity, cost and location. Orders are left unreleased.
  - **Read-only connections:** a clear message on what to grant (D365 PURCH DOC, EDIT); the BC-PO workbook stays.
  - **Netting:** created orders count as ordered today until the next open PO pull, then as open POs.
  - **Defaults to confirm** (D-116): order date = round date; no expected receipt date; the item's default unit of measure; unreleased; the ref on a Comment line; the purchase invoice target is the Business Central company.
  - **Also fixed:**
    - the demo's in-memory mocks are shared between route handlers and server actions (an order created in the demo now shows up in its next open PO pull);
  - **Code:** migration 19 (`ordering_confirmations.erp_*`); `Connector.purchaseOrders`, `bcPurchaseOrders`; `orders.previewErpPush` / `pushToErp`; `PushConfirm`, `ErpStatus`; mock BC purchase orders and currencies.
  - 3 new tests (`erp-push.test.ts`).
  - **Checked in the browser** (live demo after a reset):
    - Sample → prices → confirmed 4 POs → "Create 4 in Business Central" showed the confirm step naming Sawwi Demo Trading LLC and each order.
    - Creating gave PO-7101 to PO-7104, shown on each card.
    - Pull open POs then read 11 open lines (4 + the 7 created), and the round re-netted to only SPK-900 (not in BC) left to order. No console errors.
  - **Not tested:** a real Business Central write. The writer follows API v2.0's documented fields, but it has only run against the mock.
- **Undo for "Sent it myself"** (D-117, `fix/supplier-ordering-undo-sent-myself`, #73).
  - **Step 2:** an Undo link next to "Sent by you …" puts a price request marked sent by mistake back to not sent. It's offered only for a hand-made mark (never an email Sawwi sent) and while nothing has come back (no sheet, no prices of any kind, no reply in the mailbox).
  - **Step 4:** "Undo sent" does the same for order sheets until the supplier replies.
  - The server enforces the same rules.
  - **Also:** the supplier-ordering tests pin the clock; they had started failing after 17 Dec 2026 because rounds take the user's date only within a day of now.
  - 3 new tests (`undo-sent.test.ts`).
  - **Not checked in the browser:** it's a link on existing rows, and the tests cover both the rules and the store's own refusal.
- **Each user connects their own Gmail** (D-115, `feature/gmail-per-user-mailbox`, #72, merged; supersedes D-114's one mailbox per workspace).
  - **Settings → Connections** has a **Your Gmail** card (Connect your Gmail / Connect again / Disconnect), for anyone who isn't a viewer. Owners and admins see teammates' mailboxes and can disconnect one. Personal mailboxes don't count toward the plan's connectors.
  - **Check mail** reads your own mailbox and shows your own threads.
  - **Approve and send** goes from the approver's Gmail: in the supplier's thread when it's in their mailbox, else a new thread that still answers the supplier's message.
  - **Without Gmail:** Approve is disabled, with Connect your Gmail, Email N suppliers or Sent it myself offered instead.
  - **Records:** each sent email records who sent it and from which address ("sent by you / <name> from <address>").
  - **Migration 18:** existing workspace Gmail connections go to the user who connected them. One with no recorded creator stays unused and is listed for removal.
  - 1 new test (two users, two mailboxes: connect, reconnect, someone else's mailbox refused, no-mailbox approval refused, sent-by recorded, thread handling across mailboxes).
  - **Checked in the browser** (live demo): the mail panel shows "Your mailbox: purchasing@sawwi-demo.example". Approving an order email listed it as "sent by you from purchasing@sawwi-demo.example". No console errors.
  - **Not checked in the browser:** the Your Gmail card in a real workspace (needs Google's app keys; covered by typecheck and the service tests).
- **Supplier ordering, Phase 4: supplier mail through Gmail** (D-114, `feature/supplier-ordering-phase-4-gmail`, #71, merged 17 Dec 2026).
  - **New:** Gmail on Settings → Connections ("Connect with Gmail": read and send only). The demo has a mock mailbox whose suppliers answer.
  - **Supplier email** on steps 2 and 4:
    - **Check mail** reads the threads with the round's suppliers and shows them per supplier.
    - Returned sheets attached to replies are read in, with no upload.
    - Prices written in an email are read by AI and wait under the message for **Use these N prices**.
    - Draft price requests, follow-ups on missing prices, order emails and replies. Each waits in **Approve and send**, can be read and edited, and goes out only when approved, in the supplier's thread, with its file named for the supplier.
  - **Defaults to confirm** (D-114):
    - Gmail first (Outlook later), sending from the connected address;
    - Check mail as a button (no background polling), last 30 days;
    - AI only for prices written in an email, Sonnet 5.5, once per message, up to 100 a day, checked by a person;
    - no AI-written drafts.
  - **Not yet:** AI reading of PDF/odd-layout quote attachments.
  - **Code:** migration 17 (`ordering_mail`, `ordering_drafts`, `ordering_rfqs.thread_id`); `connectors/gmail.ts`, `connectors/mock/gmail.ts`, `lib/email/mime.ts`; `supplier-ordering/mail.ts`, `mail-ai.ts`, `mail-demo.ts`, `mail.tsx`; `Connector.mailbox`.
  - 5 new tests (`mail.test.ts`).
  - **Checked in the browser** (dev server, live demo after a reset):
    - Sample → Ask suppliers for prices → Draft price requests made 3 drafts, and nothing was sent.
    - Approved each: the suppliers answered in their threads. Coolbreeze's and Gulf Lighting's returned sheets were read in (6/6, 5/6, with the part quantity and expired price flagged). Al Noor's USD prices written in the email were shown for checking and used with one click.
    - Confirmed 4 POs (SAR 45,474). Draft order emails made 4 drafts; approving Coolbreeze Jeddah's sent it in its price-request thread and marked the order Emailed.
    - The Connections page lists the demo mailbox. No app console errors.
    - Not checked: a live Google sign-in and real Gmail; that needs the Google Cloud setup in DEPLOY.md and the user's own account.
- **Supplier ordering, Phase 3: "Pick suppliers" and "Send orders"** (D-113, `feature/supplier-ordering-phase-3-allocate-export`, #70, merged 17 Dec 2026).
  - **Step 3** (`?step=pick`): one row per line, one column per supplier with its price in SAR (USD and others converted at rates set on the page; USD 3.75 by default). The lowest valid price wins, with the rest split to the next cheapest when the cheapest is short.
    - Flags: tie, split, short, minimum, expired, no price, no rate.
    - A line can go all to one supplier or "not today", and "Move all of X's lines to Y" moves the lines Y priced.
    - Totals per supplier and for the day. `Allocation_<date>.xlsx`. "Confirm N units".
  - **Step 4** (`?step=orders`): one card per supplier × location (a PO), with its ref (`SW261217-1-01`), lines, value and `PO_<date>_<vendor no.>-<short name>_<location>.xlsx`.
    - Each card has Email (sheet attached, replies to the sender), Sent it myself, and Withdraw. A changed line shows "Changed: confirm again".
    - Below: carried to tomorrow, a preview of the BC file, `Orders_<date>.xlsx`, and "Download for Business Central" (`BC-PO_<date>.xlsx`: Purchase Headers and Purchase Lines, to import; pushing to BC stays Phase 5).
  - **Netting:** a later round the same day takes off what earlier rounds confirmed ("ordered today"), until an open PO pull after the BC download.
  - **Defaults to confirm** (D-113):
    - one PO per supplier × location (Q5);
    - BC config-package layout with our ref as the PO no. and Your Reference (Q6);
    - ties to the supplier with more lines (Q8);
    - no reply deadline (Q9);
    - backorders through netting (Q11);
    - USD at 3.75.
  - **Code:** migration 16 (`ordering_confirmations`, `ordering_rounds.overrides_json`, `bc_exported_at`); `allocate.ts`, `orders.ts`, `orders.tsx`; `poEmail`; `net()` takes `orderedToday`.
  - 8 new tests (`orders.test.ts`).
  - **Checked in the browser** (dev server, live demo, the Phase 2 round with sample replies):
    - Step 3: LED-40 Riyadh split Gulf 25 + Coolbreeze 25; Al Noor's USD prices shown in SAR at 3.75; SAR 21,810 over 3 POs.
    - Confirmed → step 4 with SW261217-1-01 to -03 and the BC preview. All six downloads answer with their names.
    - Sending AC-18K to Al Noor withdrew Gulf's confirmation ("Changed: confirm again") and added Al Noor's USD order (SAR 8,415) to confirm. No console errors.
    - Not checked: a real email through Resend, and importing the workbook into a real Business Central (the layout is the open question Q6).
- **Supplier ordering, Phase 2: "Ask for prices"** (D-112, `feature/supplier-ordering-phase-2-price-requests`, #69, merged 17 Dec 2026).
  - **New:** a supplier list (from Business Central's vendors or typed in), then "Ask suppliers for prices" on step 1. It freezes what's left to order (ERP items only) and makes one price request per active supplier; a new demand file that day starts round 2.
  - **Step 2** (`?step=prices`) has a row per supplier: its `RFQ_<date>_<vendor no.>-<short name>.xlsx`, how it was sent ("Email N suppliers" with the sheet attached and replies to the sender, or "Sent it myself"), its reply, lines priced and status.
  - **Replies:** a returned sheet is read by its line refs (or item no., then barcode), via the drop zone or the supplier's "Upload reply". Prices can be typed in per supplier. "Worth knowing" flags part quantities, minimums above the need, expired prices and other currencies. "Download prices (Excel)" gives `Prices_<date>.xlsx`.
  - **Defaults to confirm** (D-112): item no. and barcode both go to suppliers; every active supplier gets every line; email from Sawwi with the sender as reply-to; workspace currency SAR.
  - **Code:** migration 15 (`ordering_suppliers`, `ordering_rfqs`, `ordering_quotes`, `ordering_rounds.rfq_json`); `rfq.ts`, `pricing.ts`, `prices.tsx`; the reply route; `sendEmail` takes reply-to and attachments.
  - 9 new tests (`pricing.test.ts`).
  - **Checked in the browser** (dev server, live demo):
    - The sample file → Ask suppliers for prices → step 2 with 6 lines and 3 suppliers, SPK-900 listed as not asked.
    - Sample replies loaded: Al Noor 6/6 in USD, Coolbreeze 6/6, Gulf Lighting 5/6 with a part quantity and an expired price. A price typed for Gulf's last line saved.
    - All four downloads answer with their names (`Prices_2026-12-17.xlsx`, `RFQ_2026-12-17_V0001-Coolbreeze.xlsx`, …). Step 1 now shows "Go to prices". No console errors.
    - Not checked: a real email through Resend (no key locally; tests use a fake sender), and an upload in a non-demo workspace in the browser (covered by tests).
- **Supplier ordering: demand pulled from Business Central** (D-111, `feature/supplier-ordering-bc-sales-orders`, #68, merged 17 Dec 2026).
  - **New:** "Pull open sales orders" on step 1, next to the file upload. It reads the sales order lines in Business Central that haven't shipped (outstanding = quantity − shipped), per item and the line's location, read-only, through the workspace's connection in its Sandbox or Production mode.
  - The lines become the same item × location demand as an uploaded file, so netting, the dashboard and `Needs_<date>.xlsx` are unchanged. The upload stays for Aramex/Infor exports. A new setting, "Sales orders count as sleeping after" (0–7 days), holds back new orders.
  - **Defaults to confirm** (D-111): every status counts; reserved or picked lines aren't excluded (the API doesn't show them); BC stock isn't taken off (the API gives it per item, not per location); locations map through Settings → location names.
  - **Corrected:** "Remex" was a mis-hearing in the meeting transcript; the system is Aramex. The plan, D-109 to D-111, PROGRESS and the code now say Aramex. Whether its export is Aramex fulfilment's report is a new open question.
  - **Code:** `Connector.openSalesOrders` (Business Central), `supplier-ordering/sales-orders.ts`, `pullSalesOrdersAction`. The mock sales order lines now carry RUH/JED locations.
  - 4 new tests: the BC reader, outstanding and minimum age, the demo pull replacing the day's file, and Sandbox/Production mode.
  - **Checked in the browser** (dev server, live demo, Business Central sandbox mock):
    - "Pull open sales orders" read 2 orders → CBL-25 Jeddah 30 and LED-40 Riyadh 20, both to order, with the stock notice. It replaced the day's sample-file round.
    - The Excel downloads as `Needs_2026-12-17.xlsx`. No horizontal scroll at 375 px; no console or server errors.
    - Not checked: a live Business Central tenant's sales orders.
- **Supplier ordering, Phase 1: "What to order"** (D-110, `feature/supplier-ordering-phase-1`, #67, merged 17 Dec 2026).
  - **New:** a Supplier ordering card on Automation and `/automation/supplier-ordering`. Upload the day's sleeping-orders file (Excel or CSV); Sawwi merges it per item and location and takes off stock on hand (from the file), supplier invoices for goods not received yet, and open purchase order lines from the newest "Pull open POs", within a cut-off (30 days by default). The table shows needed, in stock, invoiced on the way, open PO and to order per item × location, with a coverage bar, filters, search and the orders and invoices behind each line. "Download Excel" gives `Needs_<date>.xlsx`. Settings: cut-off, stock on/off, default location, location names. Steps 2–4 show as "Coming next".
  - **Changed:** "Pull open POs" now reads each Business Central PO line's location code (migration 14 adds the column). The mock Business Central has two locations, RUH and JED.
  - **Defaults chosen for open questions, waiting for the user to confirm** (D-110): demand from the uploaded export; stock from the file's own column; 30-day cut-off; items matched by item no., then barcode.
  - 12 new tests; the migration test now expects 14.
  - **Checked in the browser** (dev server, live demo, Business Central sandbox mock):
    - "Pull open POs" read 4 lines; "Load the sample file" gave 9 rows → 7 lines: 231 needed, 78 covered, 153 to order; Ceiling fan, Jeddah: 45 needed, 5 in stock, 20 on PO-7003, 20 to order; SPK-900 shown "Not in ERP".
    - The breakdown opens under a line. The Excel downloads as `Needs_2026-12-17.xlsx`. The Automation card reads "2026-12-17: 7 of 7 lines to order · 153 units". No horizontal scroll at 375 px; no console or server errors.
    - Not checked in the browser: "invoiced, on the way" with real reads (the demo's sample invoices all have goods receipts, so they count as received; covered by tests); a real upload (the demo takes none; covered by tests); a live Business Central.
- **Plan: supplier order placement** (D-109, `docs/supplier-ordering-plan`, #66, merged 17 Dec 2026; plan only, no code).
  - **What:** `docs/plans/supplier-ordering.md`: the daily round (demand → net need → price requests → replies → lowest-price allocation → confirmations → BC PO workbook), the netting rule, data model, edge cases, five PRs and twelve open questions. Built from the 17 Dec 2026 call with Maha and the user's description.
  - **Prototype:** a clickable mockup with invented data (four steps: what to order, ask for prices, pick suppliers, send orders; a middle ground the user asked for: the full per-item breakdown, prices with the winner marked and totals kept, secondary detail in quieter text, one main button per step; an Excel download of each step's result; every order sheet's file name carries the supplier's code and short name): <https://claude.ai/artifact/Mn5TzkMSoYUQLUEi5yZosi>.
  - **Next:** answers to the plan's open questions, then PR 1 (round, demand upload and netting dashboard, read only).
- **Pushing a standalone purchase invoice to Business Central works** (D-108, `fix/bc-invoice-line-unit-cost`, #64, merged 9 Dec 2026).
  - **Fixed:** pushing an invoice as an unposted purchase invoice failed on a real Business Central with "The property 'directUnitCost' does not exist on type 'Microsoft.NAV.purchaseInvoiceLine'". Lines now send the price as `unitCost`, the name BC uses on invoice lines. Found in the CRONUS sandbox test; the failed push left nothing in BC. The mock BC now refuses the wrong name too, so tests catch it.
- **Invoice pages no longer stick on "Loading invoices…"** (D-107, `fix/local-time-hydration`, #62, merged 8 Dec 2026).
  - **Fixed:** Purchase invoices and Three-way match stayed on "Loading invoices…" once vendors and items had been read from Business Central. The time shown ("Vendors and items read …", "pulled …") was formatted in UTC on the server and in local time in the browser, and the mismatch stopped the page rendering. Times now show in the viewer's local time without a mismatch, with the UTC time as a tooltip; the same fix covers pushed and approved times on purchase invoices, settlements and COD remittances, and the run report.
- **Homepage channel chips link to their pages** (D-106, `fix/homepage-channel-chip-links`, #60, merged 2 Dec 2026).
  - **Fixed:** "Noon", "Amazon", "Shopify", "Magento", "Tabby", "Tamara" and "your bank and ERP" in the homepage's "Works with exports from" strip now open their `/reconciliation/...` page. Clarity showed visitors tapping "Noon" with nothing happening. Channels without a page are plain text, no pill.
- **Sandbox and Production mode per workspace** (D-104, `feature/sandbox-production-mode`, #58, merged 1 Dec 2026).
  - **New:** every connection is marked Sandbox or Production (detected when added, changeable by owners and admins), and each workspace works in one mode. In Sandbox mode imports, matching, "Pull open POs" and pushes use sandbox connections only, so nothing reaches the live ERP; in Production mode, production ones only. The server refuses the other mode's connections too.
  - **Where you are:** a green "Production" or amber "Sandbox" badge in the top bar, and an amber "Sandbox mode" strip above every page. Switch in Settings → Connections (with a confirmation).
  - **Upgrade:** migration 13 tags existing connections from their names and keeps a workspace with only sandbox connections in Sandbox mode, so nothing changes on deploy. A workspace's first connection sets its mode.
  - 6 new tests (detection, first connection, what's offered in each mode, the server refusing the other mode without flagging the connection). The accounting test marks its QuickBooks sandbox.
  - **Checked in the browser** (dev server, a new local workspace): Settings → Connections shows "Production mode" with counts; switching to Sandbox asks to confirm, then the amber "Sandbox mode" strip and the "Sandbox" badge show on every page; no horizontal scroll at 375 px; no server errors. Not checked in the browser: the per-connection Sandbox/Production picker with a real connection (covered by tests), and a live ERP.
- **Fix: opening a purchase invoice froze the page** (D-105, `fix/invoice-review-item-picker`, #57, merged 1 Dec 2026).
  - **Cause:** every invoice line had a dropdown of the whole Business Central item master and G/L accounts. With thousands of items, a 30-line invoice built hundreds of thousands of options.
  - **Fix:** a search box per line that shows at most 30 matches as you type (code first, then name), with arrow keys and Enter.
  - 2 new tests, including search over 50,000 items.
  - **Checked in the browser** (dev server, live demo, GLS-2342): line 1 shows LED-40; typing "fan" on line 2 and Enter picks FAN-1200; the list isn't clipped by the table; 10 `<option>` elements on the whole page. Not checked: the user's own workspace and item master (Claude in Chrome wasn't connected).
- **Pull open POs** (D-103, `feature/pull-open-pos`, #56, merged 1 Dec 2026).
  - **New:** a "Pull open POs" button wherever open purchase orders matter, when an ERP is connected (Business Central, QuickBooks Online, Xero or NetSuite):
    - the three-way match workspace gets an "Open purchase orders" panel: lines, orders and vendors, lines received but not invoiced, value still to invoice; searchable, filterable, paged list; CSV download;
    - a reconciliation's PO slot (three-way match template) can take every open PO line as its file, whatever its date; it maps with no questions.
  - **Large volumes:** read page by page in ~20-second steps driven by the browser, saved as they come, with a running count and Stop. Resumes where it stopped; one step at a time per pull; up to 200,000 lines. The table pages and searches on the server.
  - **Code:** `openPurchaseOrders` on the four ERP connectors; `lib/connectors/open-pos.ts` and `open-pos-store.ts`; migration 12; `/api/open-pos`, `/api/open-pos/{id}`, `/api/open-pos/{id}/export`, `/api/runs/{id}/open-pos`.
  - 7 new tests (each reader against its mock, resuming from a cursor, stepping, replacing, locking, failure, workspace wipe, run slot mapping).
  - **Checked in the browser** (dev server, live demo): Business Central pull → 4 lines, 4 POs, 2 vendors, 1 received not invoiced, AED 28,600 to invoice; filter and search; CSV (header + 4 rows); QuickBooks pull → 1 line, received "Not tracked"; three-way match run → "Pull open POs" on the PO slot imported 4 lines, 8 of 8 fields mapped; no horizontal scroll at 375 px; no console or server errors. Not checked: a live ERP, or a pull large enough to span several steps in the browser (covered by tests with one page per step).
- **Resizable invoice PDF** (D-102, `feature/pdf-resize-handle`).
  - **New:** on the purchase invoice review page, a handle between the PDF and the draft (large screens). Drag it, or focus it and use the arrow keys, to give the PDF 20–75% of the width; double-click to reset. The width is remembered in this browser for every invoice.
  - **Code:** `pdf-split.tsx` beside the review page; the PDF stops taking pointer events while dragging so the viewer can't swallow the drag.
  - Checked in the browser on the live demo: drag to 28% saved and kept, double-click restored the default split.
- **Three-way match in Automation** (D-101, `feature/automation-three-way-match`).
  - **Why:** the match shipped in #47 as a panel on a single invoice's review page, shown only with Business Central connected, so it couldn't be found in production.
  - **New:** a "Three-way match" use case on the Automation page (with counts) and its workspace at `/automation/three-way-match`: tiles, tabs (Needs attention, Matched, No PO, Not checked, All), one row per invoice with its POs, GRNs and lines matched, a line-by-line check, "Resolve" to the review page and "Match again".
  - **Built on** the PO/GRN links already on each purchase invoice draft (`three-way.ts`, pure); no new capture, table or migration.
  - 7 new tests (line and invoice grading, and GLS-2360 against the mock Business Central).
  - **Checked in the browser** (dev server, live demo, all five sample invoices loaded): the Automation card reads "0 with exceptions · 2 to confirm · 1 matched · 1 on no PO"; the board shows GLS-2360 Matched (PO-7002, GRN PRC-8002), GLS-2307 and GLS-2342 To confirm, CAS-55188 No PO, ANP-0419 Not checked; "Lines" shows "50 of 500 received"; "Match again" reports 0 updated; no horizontal scroll at 375 px; no console or server errors. Not checked: a live Business Central tenant.
  - **Line totals:** the purchase invoice review page's Lines table and the board's line-by-line check now end with the number of items and the total quantity (invoiced, and received · open on the board).
- **Fix: uploads failing on scans, and checkout** (D-100, `fix/production-upload-and-checkout`).
  - **Scans:** 1022825.pdf ran the capture function out of memory in OCR (Vercel log), and the page said only "Check your connection". With the AI on, scans now go straight to the AI. OCR runs only without it, or when the AI can't read the scan, one page at a time, freeing its memory after each page: 3.1 GB → 2.2 GB peak on that file.
  - **Upload errors** now say when Sawwi stopped mid-read, or why the storage upload was refused.
  - **Checkout:** `STRIPE_PRICE_STARTER` in production holds an amount, not a Stripe Price ID, so Stripe refused every Starter checkout. Non-IDs are now ignored and logged. **Waits for the user:** set `STRIPE_PRICE_STARTER` (and check `STRIPE_PRICE_GROWTH`) to the `price_…` IDs from Stripe, then redeploy.
  - 3 new tests.
- **Free plan** (D-99, `feature/free-plan`, #51).
  - **The plan:** Free, with no card:
    - 10 reconciliations and 25 purchase invoices a month;
    - 2 teammates and 1 connection;
    - no schedules, all templates;
    - 10 AI invoice readings and 25 Ask Sawwi calls a day.
  - **Where workspaces land:** a trial that ends now drops to Free instead of being blocked, and so does a cancelled or unpaid Stripe subscription. Sign-up still starts the 14-day trial.
  - **Enforced in one place on the server** (`lib/saas/limits.ts`): runs, invoice captures, invites, connections (form and "Connect with …"), schedules, AI readings and every Ask Sawwi model call. Like the paid limits, it applies only once the paywall is on; the platform AI caps apply always.
  - **Fixed on the way:** finishing a run already started no longer counts against the monthly run limit. Settlement and COD captures no longer count as reconciliations.
  - **UI:**
    - Limit messages are plain and link to Plan & billing.
    - The billing page shows usage against all six limits and the Free card.
    - Public pricing lists Free next to the paid plans; in early access it says Free will stay.
    - The plan banner shows a reached monthly limit.
  - **Analytics:** a new `plan_limit_hit` event (`limit`, `plan`; categories only).
  - **Tests:** 14 new: the plan rules, and database-backed checks of trial → Free, each limit, the paywall switch and unchanged paid plans. The Stripe fallback test now expects `free`.
  - **Checked in the browser** (dev server, a local database seeded with a workspace whose trial ended yesterday, 10 runs this month, paywall on):
    - the banner names the Free run limit and links to Plan & billing;
    - "Schedule" is refused with the plain message and link;
    - "Start reconciliation" lands on Plan & billing with the run-limit notice;
    - the billing page shows "Free", "Your trial ended …" and all six usage bars;
    - pricing lists Free with "Start free, no card".
    No console or server errors. Not checked live: Stripe checkout from Free (no test keys locally; the checkout code is unchanged).
- **Vercel Web Analytics** (D-98, #48, Vercel's PR, rebased on #50).
  - Cookieless page views next to GA4 and Clarity.
  - Sent through a `beforeSend` filter, so Vercel gets the same routes as GA4 (`/runs/:id`), never a query string, token or record ID.
  - The component is renamed `VercelAnalytics` to avoid clashing with D-97's `Analytics`.
  - 2 new tests.
  - **Waits for the user:** switch on Web Analytics for the project in Vercel's dashboard.
- **Analytics: Google Analytics 4 and Microsoft Clarity** (D-97, `feature/analytics-clarity-ga`, #50, merged 28 Nov 2026).
  - **Off by default:** loads only when `NEXT_PUBLIC_GA_MEASUREMENT_ID` or `NEXT_PUBLIC_CLARITY_PROJECT_ID` is set. With neither: no script, cookie or banner.
  - **One typed `track(event, params)`** sends to both (gtag event; Clarity event plus tags). 34 events cover landing and SEO CTAs, sign-up, log in and out, demo, onboarding steps, connectors, reconciliation runs, purchase invoices (upload, AI read, retry, link PO/GRN, confirm match, approve, push, Excel/CSV), settlements and COD, Ask Sawwi (message, card proposed, confirmed, cancelled), settings, upgrade clicks and every error alert. The list is in ARCHITECTURE §12.
  - **Page views** on every App Router navigation, with routes only (`/runs/:id`), no query strings.
  - **Server-side moments** that redirect (sign-up, log in, log out, demo, onboarding done, run started) are sent on the next page through a 60-second cookie.
  - **Privacy:** parameters are categories, counts and flags; anything else is dropped at runtime. Clarity masks the whole signed-in app, onboarding, auth and checkout, plus the chat panel, invoice review and tables on their own. Clarity doesn't load on `/reset-password` or on a connector sign-in's return (its address names the account).
  - **Consent banner (Consent Mode v2),** the user's choice: GA4 cookieless and Clarity without cookies until "Accept". "Cookie settings" in the footer and Settings.
  - **No CSP** exists, so none changed; DEPLOY.md lists the domains for one, and the GA4/Clarity admin settings to make (turn off GA4's automatic history page views, site search, form and download tracking).
  - 31 new tests (helper, no-ID no-op, consent, sanitising, paths, flash cookie).
  - **Checked in the browser** (dev server with test IDs): banner → Accept updates both tools' consent; `cta_click` (try_demo, hero), `demo_start` and `logout` via the flash cookie, page views on client navigation with `:id` paths, `invoice_upload` (sample), `invoice_approve`, `invoice_export` (xlsx, single), `error_shown` (area `/login`), and Cookie settings reopening the banner. Found and fixed during the check: `<script id="clarity">` shadowed `window.clarity`; React's dev double effect sent two page views; Next re-encoded the flash cookie.
  - **Waits for the user:** create the GA4 property and Clarity project, set the two env vars in Vercel, and make the admin settings in DEPLOY.md.

- **QuickBooks Online, Xero and NetSuite connectors** (D-80–D-85, `feature/accounting-connectors`, #46, merged 28 Nov 2026). Read-only. Their reports fill the same template slots as Business Central's and use its column names, so they map with no questions.
  - **"Connect with …" sign-in (D-81)**, new for QuickBooks and Xero: an owner or admin signs in at the provider and picks the company. The state is checked against a short-lived cookie bound to the workspace. Tokens are encrypted like other secrets; rotated refresh tokens are saved back on every renewal. Signing in again to the same account replaces its tokens instead of adding a second connection.
  - **QuickBooks Online (D-82):** invoices (status from the open balance), invoice lines, credit memos, purchase order lines, bill lines (with the PO number looked up) and products and services.
  - **Xero (D-83):** the same six reports; posted documents only; one organisation per connection; granular read-only scopes.
  - **NetSuite (D-84):** token-based auth (account ID, consumer key and secret, token ID and secret, pasted), SuiteQL. Nine reports, adding sales order lines, item fulfillments and item receipts, so it fills order → delivery → invoice and the full three-way match.
  - **Demo (D-85):** one invented distributor served by three mocks in each provider's own JSON shape. They are listed as built-in demo sources after the existing ones, so earlier demo results don't change. NetSuite's three-way match finds the planted price and short-receipt exceptions on PO-7702.
  - SEO coverage lists the three connectors on the templates they fill.
  - 20 new tests (`accounting.test.ts`); 2 updated (demo source list, three-way match connectors). No live provider called.
  - **Waits for the user:**
    - register Sawwi's apps at developer.intuit.com (production keys need Intuit's app assessment) and developer.xero.com, with the redirect URIs in docs/DEPLOY.md, and set the four variables in Vercel;
    - then a live check on a QuickBooks sandbox company, a Xero demo company and a NetSuite sandbox (role with token login, REST web services and SuiteAnalytics Workbook). Confirm the Xero scope for purchase orders and the SuiteQL field names listed in D-83 and D-84.
- **Purchase invoices: Failed queue, Excel download, three-way match against POs and GRNs, AI reading once per PDF** (D-86–D-96, `feature/purchase-invoice-po-match`, #47, merged 28 Nov 2026). For a client whose Saudi suppliers send scanned Arabic tax invoices with barcodes as item codes and no PO numbers.
  - **Failed (D-86):** an invoice Sawwi can't read is kept with its PDF and the reason, under a new Failed tab, with Retry (one or many) and Type in. A failed push is recorded on the invoice too, with Retry push. Migration 9.
  - **Excel (D-87):** Invoices and Lines sheets, for selected, approved or one invoice. The CSV gains five PO columns at the end.
  - **Three-way match (D-88):**
    - lines are matched to the vendor's open PO lines with goods received and not invoiced;
    - the review page shows invoice and PO lines side by side, with the GRNs, a per-line picker, Link PO (pull a PO by number) and Confirm;
    - a suggested match must be confirmed, unless the printed PO agrees on every line;
    - pushing sets the PO lines' quantity to invoice and price, never posts, and puts back what it changed if a write fails;
    - the user enters the Vendor Invoice No. and posts in Business Central (API v2.0 has no field for it on the order).
    - Mock Business Central and a new demo sample (GLS-2360 against PO-7002).
  - **The client's 15 sample invoices** (5 suppliers, 428 lines, SAR 266,595.30) were transcribed and checked by hand into an Excel for the user. They are not in the repo.
  - **Checked in the browser:**
    - demo: the suggested PO-7002 match with Confirm; Link PO refusing another vendor's PO-7004 and then pulling PO-7002;
    - a local test workspace: three of the client's scans uploaded with no AI key. One was read by OCR with its supplier name garbled; two went to Failed. Retry counted tries; Type in showed the scan beside an empty form; the Excel downloaded.
    - No server errors.
  - **AI reading, first live run (D-89):**
    - fixed the D-69 schema the API refused (18 nullable fields, limit 16);
    - each PDF is read by AI once and the reading reused; paid calls are capped per PDF and per workspace per day;
    - item codes are kept clean (code only, alphanumeric allowed), with a barcode check-digit warning;
    - added bulk "Read with AI".
    - The client's 002946, 6641 and 4272 read by AI match the hand transcription line for line.
  - **Chat agent (D-96):** "Ask Sawwi" becomes an agent (Opus 5.5 with tools) for purchase invoices. It looks things up, explains blockers, fixes GRN/PO matches and line coding, and proposes approve, push, AI reading, retry and delete as cards the user confirms. Checked live on the client's invoices: summary, edits, a match card and a four-invoice approve card confirmed, Excel link; USD 0.52 for 15 calls.
  - **Full-width work area (D-95):** the app's main column no longer stops at 72rem on wide screens; Settings and template pages keep a reading width.
  - **Mock BC sandbox (D-94):** `SAWWI_MOCK_BC_SANDBOX` points local workspaces at a JSON file of vendors, items, POs and GRNs, served by the mock tenant. Built from the client's 15 invoices (kept in `.data`, not in git), with exceptions planted: all 15 matched GRN and PO, every exception was caught, and 002946 was pushed against PO-260101.
  - **Bulk upload progress (D-93):** three invoices read at a time, with a progress bar, time so far, time left, and each file's state. Checked in the browser.
  - **All 15 of the client's invoices read by AI** (27 Nov 2026), compared with the hand transcription by script: **428 of 428 lines identical** (barcode, quantity, price, net) and all headers (VAT no., number, date, net, VAT, total). Cost USD 1.70 in all, 3¢ to 30¢ an invoice by length; 22 s to 3 min each. Line 14 of 1022825 (torn by a fold) was read the same by both, but still needs a check against the paper.
  - **GRN matching (D-92):** Sawwi suggests the GRN whose items and quantities match the invoice, from the vendor's receipts of the last 180 days, and takes the PO line from that GRN's order. **Link GRN** pulls a receipt by number, refusing another vendor's. The review page shows invoice, GRN and PO side by side with pickers. Checked in the demo: GLS-2360 → GRN PRC-8002 (500 received against 300 invoiced, flagged) → PO-7002; PRC-8001 refused (vendor V0001).
  - **Excel number formats:** whole numbers no longer show a trailing dot ("37."); number columns use General, and line numbers a whole-number format.
  - **Standard Excel export (D-91):** "Export N to Excel" for the selected invoices. It has standard invoice columns first; line VAT is worked out from the invoice's rate where it isn't printed, and labelled. Checked on the client's three AI-read invoices: 61 lines in one file.
  - **Bulk download (D-90):** each tab downloads as one Excel or CSV. Business Central gets invoices through the API push only (user decision); no BC import from Excel.
  - **AI cost, measured:** about USD 0.05 for a one-page invoice with 5 lines and USD 0.17 for a three-page one with 52 lines (Opus 5.5). Mostly output tokens; a repeat read of the same PDF costs nothing (D-89).
  - **Not checked:** a live push against a Business Central sandbox.
  - 10 new tests (329 in all).

- **Fix: scanned PDFs failed in production** (D-79, `fix/ocr-vercel-trace`). After #44, the demo's scanned sample ANP-0419 still showed "Something went wrong. Try again." The OCR worker's core, its dependencies and the `4.0.0_best_int` language data weren't in the deployed functions. `next.config.ts` now adds them to every route's trace with `outputFileTracingIncludes`. A route's traced files alone, copied to an empty folder, now OCR a scanned invoice. Still to check: the scanned sample on production after the deploy.
- **Fix: PDF uploads failed in production** (D-78, #44, merged). Every PDF on sawwiapp.ai showed "Sawwi couldn't open this PDF", for example CAS-55188.pdf on the demo account. pdf.js loads its worker from a path only known at runtime, so Vercel never deployed `pdf.worker.mjs`. `read.ts` now imports the worker by name and gives it to pdf.js through `globalThis.pdfjsWorker`. The build's trace for the upload route now includes the worker. The real error is logged when a PDF still can't be opened. A regression test opens a PDF with the worker path broken. Checked on production on 10 Nov 2026: the CAS-55188 sample reads, with its totals check passing.

- **COD remittances → customer payments applied to invoices** (D-74–D-77, `feature/automation-cod-remittances`, #43). The third Automation use case, now live on `/automation`.
  - **Reading:** courier remittance reports (Aramex, SMSA, J&T, Quiqup, iMile, Naqel or any other; CSV, Excel or PDF). Columns are found by name, and totals rows are left out.
    - VAT on the fee is worked out from the net when the report has none (D-76).
    - A missing currency is the company's own.
    - One draft per batch.
  - **Matching:** each parcel's order reference is matched to a posted sales invoice: External Document No., then invoice number, then order number.
    - Open invoices are read once per batch; the rest are looked up to tell "already paid" from "no invoice".
    - Flags: short or over collected, no invoice, already paid, an AWB or invoice already in another batch.
    - Sawwi applies only the clear cases. Every other parcel needs a decision: apply, on account (default COD customer) or leave out.
  - **Out:**
    - one customer payment per parcel, applied to its invoice;
    - one general journal for the money side: Dr bank (net), Dr COD fees, Dr input VAT, Cr courier clearing (collected). The payment batch's balancing account should also be courier clearing;
    - cash left out stays in clearing, and the screen says so;
    - CSV with both.
  - **Review:** same queue as before, with single and bulk approve (hash-bound), push, and "Match invoices again" (keeps decisions where nothing changed).
  - **Business Central (D-75):** new capability `customerPayments`: open invoices, invoice lookup, customers, payment batches, duplicate check, and unposted `customerPayments` with `appliesToInvoiceNumber`.
    - Payments go first, then the journal lines; if the journal fails, the payments are deleted.
    - Payment sign (negative = received) and `appliesToInvoiceNumber` on create are to be confirmed on a sandbox.
  - **Mock BC:** the store company gains November COD invoices PSI-W1031–W1036 (W1035 paid), customers WEB and COD-UNAPPLIED, payment batch CODRCPT, bank 1020, clearing 1170 and COD fees 6150. It checks an applied invoice is open and belongs to the customer.
  - **Demo samples (D-77):** an Aramex batch (paid in full, 10.00 short, never invoiced, already paid) and an SMSA batch (another layout, a repeated parcel).
  - Migration 8. 9 new tests.
  - **Checked in the browser** (demo, localhost):
    - both samples loaded and matched: Aramex had 3 flagged and 2 to decide; SMSA's repeated parcel was caught;
    - accounts and default customer set once;
    - decided on-account and leave-out, then save and approve;
    - pushed: 5 customer payments in CODRCPT and 4 journal lines in DEFAULT, unposted; journal AED 1,798.00 each side;
    - CSV (5 payments + 4 lines); phone width has no sideways scroll; no server errors.
    - Fixed during the check: a report with no currency column now takes the company's currency.
  - **Waits for the user:**
    - a live push to a BC sandbox (permission set D365 CASH RECEIPT or D365 JOURNALS, EDIT), to confirm the payment sign and invoice application;
    - a real Aramex, SMSA or J&T remittance export.

- **Marketplace settlements → journal entries** (D-70–D-73, merged as #42 on 9 Nov 2026). The second Automation use case, now live on `/automation`.
  - **Reading:** settlement reports in Amazon's long flat file layout (V2: a summary row, then one row per amount with type and description) or a wide layout (a column per fee: Noon, generic marketplaces), as CSV, TSV, Excel or PDF. A file with several settlements gives one journal each.
  - **Classifying:** amount names go into buckets (sales, shipping, promotions, refunds, commission, fulfilment, storage, advertising, VAT on fees, output VAT, reimbursements, other fees, reserve):
    - a built-in dictionary handles Amazon's CamelCase names, Noon's columns and the demo's;
    - unknown names are classified once by the user and remembered per marketplace, including for that marketplace's other waiting settlements.
  - **Journal:**
    - one line per bucket on its G/L account, and the payout on a clearing (or bank) account;
    - it balances when the amounts add up to the stated payout;
    - up to a cent per row of rounding is booked to Other fees; more blocks approval;
    - optional output VAT split ("sales include VAT at n%").
  - **Accounts and posting:** mapped once per workspace on the queue page (picked from Business Central's accounts, or typed for CSV-only), with the push target and journal batch.
  - **Review:** the same queue as purchase invoices (D-66): every settlement's period, posting date, amount types, payout and checks; single and bulk approve; CSV; push.
    - The review page shows each amount type and where it goes, next to the journal (debits and credits) and its checks.
    - Approval covers the draft, accounts, VAT split, batch and target; a settings change voids it.
  - **Business Central (D-71, D-72):**
    - new connector capability `journals` (accounts, journal batches, find a document, add lines): unposted journal lines in the chosen batch;
    - if a line fails, the lines that push added are deleted;
    - it checks the batch and posted G/L entries for the settlement's document number first;
    - a settlement in a currency other than the company's goes to CSV only.
  - **Mock BC:** the store company gains a chart of accounts, a DEFAULT batch, journal line writes, and a posted entry for S-2026-10-A.
  - **Demo (D-73):** settlements push to the store company. Two samples: the generic marketplace's October settlements, and an Amazon.ae flat file with a refund, FBA fees, VAT on fees, storage, ads and "Liquidations" to classify.
  - Migration 7. 14 new tests.
  - **Checked in the browser** (demo, localhost):
    - loaded both samples and mapped the accounts once; both generic settlements became ready;
    - classified Liquidations, then save and approve; pushed the Amazon journal: 9 lines, AED 1,436.50 each side;
    - bulk approve 2;
    - bulk push: S-2026-10-B added with 6 lines; S-2026-10-A refused, "already in Business Central (posted on 2026-10-14)";
    - CSV export; phone width shows no sideways scroll; no server errors.
    - Fixed during the check: the "debits = credits" check now waits until every category is classified (it read as "doesn't add up" before).
  - **Waits for the user:** a live push to a BC sandbox. The app needs a journal permission set, e.g. D365 JOURNALS, EDIT. Also: whether API v2.0 journal lines accept a currency for non-local-currency settlements.

- **Phase 9: Automation, starting with purchase invoices** (D-60–D-67 merged as #40 on 8 Nov 2026; D-68 and D-69 in `feature/purchase-invoice-ai-reading`).
  - **Automation section** next to Reconciliation. The sidebar is grouped into Workspace, Reconcile and Automate. `/automation` shows purchase invoices, plus eight more use cases ranked by value and marked "Coming soon":
    1. marketplace settlements → journals;
    2. COD remittances;
    3. gateway and BNPL payouts;
    4. supplier credit notes;
    5. ad and SaaS bills with reverse-charge VAT;
    6. supplier statements → payment proposals;
    7. landed cost;
    8. vendors from TRN certificates.
  - **Purchase invoices:** upload PDFs (text, scans, ZATCA e-invoices; no AI). Each becomes a draft with supplier, TRN, invoice number and date, due date, currency, lines and totals.
  - **Review queue** (D-66, asked for by the user): every draft's extracted data, checks and blockers in one table. Rows expand to their lines. Single and bulk approve, CSV and push.
  - **Single invoice page:** the PDF (scan or text) beside an editable form, with checks live.
  - **AI-assisted reading** (D-69, the user's call: "no compromise in accuracy"):
    - when the rules fall short (failed check, missing fields, unreadable scan, low OCR confidence) or on "Read again with AI", Claude Opus 5.5 reads the PDF at high effort;
    - its reading goes through the same checks, and is kept unless it checks worse;
    - fields the two readers disagree on are listed for review, and the draft is marked "Read by AI";
    - usage shows on the usage dashboard (migration 6 adds `org_key` to `llm_usage`);
    - off in the demo.
  - **Approve and push by the same person** is fine (D-68, the user's call).
  - **Phone camera** (D-67, asked for by the user): "Take a photo", then "Add another page" for each next page (or Gallery), with rotate, reorder and remove per page, as in Daftar. The pages become one PDF in the browser, read by local OCR like a scan.
  - **Out:** approved drafts download as CSV (D-65) or push to Business Central as unposted purchase invoices, behind a confirmation that names each invoice (D-64).
  - **Matching** (D-62): vendor by memory, TRN or exact name; item by memory, SKU, GTIN or exact name. A supplier's item codes, vendor and payment terms are remembered from pushed or exported drafts (D-61).
  - **Duplicates** (D-63): the same file opens its draft; the same supplier and number is flagged; an invoice already in BC is refused at push and shown when opened.
  - **Connectors gain writes:** `Connector.purchaseInvoices` (Business Central only). BC's own total is read back. A half-made draft is deleted if a line fails. `liveDeps` and the fixed host apply.
  - **Mock BC:** accepts draft writes and has vendors, items and accounts for the trading company.
  - **Demo:** four sample invoices:
    - one matched by TRN and SKU that needs a G/L account for delivery;
    - one with supplier item codes, matched by name and learned;
    - GLS-2307, already in BC as PI-9003;
    - an OCR'd scan.
  - Migrations 5 and 6. 28 new tests; 2 updated (migration list, the trading company now has items).
  - **Checked in the browser** (localhost):
    - demo: loaded 3 samples; coded the delivery line; save and approve; pushed CAS-55188 → draft PI-1004 in the mock BC;
    - bulk-selected 2 and approved the 1 that could be;
    - bulk push of GLS-2307 refused as PI-9003;
    - CSV and PDF downloads;
    - a normal workspace: uploaded a PDF through the file input; with no ERP it is "Ready to approve";
    - phone camera flow: two page photos (page 2 sideways, rotated in the page list) → one PDF → read by OCR as DOS-7781, AED 3,297.00, totals checked, "Ready to approve"; the page list clears after a read and stays if the read fails (fixed during the check);
    - phone width shows no sideways scroll; no console or server errors.
    - A fieldset overflow at narrow desktop widths was found and fixed.
  - **Waits for the user:**
    - a live push to a BC sandbox: the Entra app needs a purchase-document permission set, e.g. D365 PURCH DOC, EDIT;
    - one live AI reading of a real supplier invoice with the production key, to see accuracy and cost on a real document (tests use a fake reader).
- **Vercel previews failing; preview databases now deleted when a PR closes** (D-59, `ci/neon-preview-cleanup`).
  - Every preview of a new git branch since 7 Nov failed within a second with `Resource provisioning failed`. The Neon integration's 10-branch Free plan was full of databases from previews of merged PRs. The user deleted them on 8 Nov.
  - New workflow `.github/workflows/neon-preview-cleanup.yml` deletes `preview/<branch>` in Neon when its PR closes.
  - The `NEON_API_KEY` secret and `NEON_PROJECT_ID` variable are set in GitHub (8 Nov). The first real run is this PR's own close, which should delete `preview/ci/neon-preview-cleanup`.
- **Multi-store, multi-currency store invoices vs. ERP** (D-58, `feature/magento-multi-currency`, PR 7 of the stack, based on PR 6; scenario 10, added by the user).
  - New template `web-erp-fx`: each store view's invoices at the base value Magento recorded against Business Central's local-currency amount (tolerance 1.00). It also flags invoices in the wrong currency, invoices not posted, and stores missing from Business Central (by Global Dimension 1).
  - Magento connector: new `invoice_currencies` report (store view, currencies, recorded rate). Business Central connector: new `web_sales_invoices_fx` report, with local currency worked out from the exchange rates table on the posting date (API v2.0 documents have no currency factor).
  - Demo: KSA (SAR) and Oman (OMR) store views; the template fills in one click and finds its 8 planted exceptions. The Oman order is also "not synced" in the invoices template, and the payouts template now matches per provider and currency, so the SAR and OMR cash-on-delivery sales show with no payouts.
  - 2 new tests, 5 updated.

- **Gift cards and store credit roll-forward** (D-57, `feature/magento-gift-cards`, PR 6 of the stack, based on #36; scenario 9, added by the user).
  - New template `web-gift-cards` (Adobe Commerce only): each gift card and store credit balance should roll forward (opening + issued − redeemed − expired = closing) against the redemptions on orders. Flags breaks, over-redeemed and negative balances, and redemptions with no issuance.
  - Magento connector: new `gift_card_balances` report (`/V1/giftcardaccounts`, from each account's balance history) and `gift_card_redemptions` report (gift cards and store credit used on orders). Store credit balances come from the admin's export; Adobe Commerce documents no REST list for them.
  - Engine: `compare.unmatchedAsZero` and `row_match.key`/`value`.
  - Demo: the template fills in one click and finds its 6 planted exceptions; other demo results are unchanged. 2 new tests.

- **Webstore sales by payment method vs. payouts and bank** (D-56, `feature/magento-payouts-by-method`, PR 5 of the stack, based on PR 4).
  - New template `web-payouts-by-method`: Magento sales per payment provider (card, PayPal, Apple Pay, Tabby, COD…) against each provider's payouts before fees, and each payout against the bank. It shares the payouts file and payouts-to-bank link with "Bank statement vs. expected payouts", whose results are unchanged.
  - Magento connector: new `payment_totals` report (payable orders per provider and method, net of online refunds).
  - Demo: a payouts file named by provider; the template fills in one click and finds its 5 planted exceptions. 2 new tests (one keeps every template's summary within the 160-character page description; "Returns vs. invoiced items" was 163 and is trimmed).

- **Store prices vs. ERP prices** (D-55, `feature/magento-bc-prices`, PR 4 of the stack, based on PR 3).
  - New template `web-erp-prices`: each Magento SKU's price against Business Central's unit price, plus special prices past their end date and special prices above the regular price.
  - Magento connector: new `product_prices` report (simple, virtual and downloadable products, special price and dates). Business Central: the `items` report from PR 3. Price list lines aren't in Business Central's standard API, so they aren't read (D-55).
  - Engine: `date_outside` may leave out `from`.
  - Demo: the template fills in one click and finds its 4 planted exceptions. 1 new test.

- **Store stock vs. ERP inventory** (D-54, `feature/magento-bc-stock`, PR 3 of the stack, based on PR 2).
  - New template `web-erp-stock`: Magento's sellable quantity per SKU (summed over in-stock sources) against Business Central's item inventory. Flags overselling, stock hidden from the store, and SKUs Business Central doesn't know.
  - Magento connector: new `source_items` report (Multi-Source Inventory, current stock). Business Central connector: new `items` report (inventory and unit price), the first undated report.
  - Demo: the store company's items and two Magento sources; the template fills in one click and finds its 3 planted exceptions.
  - From the browser check: stock gaps are valued at quantity × unit price (a `value` expression on `compare`), "Explain" says "units" for quantity checks, and generated text keeps acronyms ("ERP", "VAT", "GRN") instead of lower-casing them. A remembered column mapping now also maps fields a template gained after it was saved, by name and without questions.
  - 1 new test, 2 extended. A new SEO test checks each connector page lists every template its connector fills, with no duplicates; it found the Business Central page missing "B2B invoices vs. payment release", now listed.

- **Store refunds vs. ERP credit notes** (D-53, `feature/magento-bc-credit-memos`, PR 2 of the stack, based on PR 1).
  - New template `web-erp-credit-memos`: every Magento credit memo should be a posted Business Central credit memo, once, for the same amount and VAT. Matched on the order number.
  - Magento connector: new `credit_memos` report (totals, with shipping and adjustment refunds). Business Central connector: new `web_sales_credit_memos` report.
  - Demo: a 15.00 goodwill refund on order 108 (store credit, no items); the store company posts 103's refund twice, leaves 106's as a draft and posts 108's as 20.00. The template fills in one click and finds its 6 planted exceptions; the other demo results are unchanged.
  - 2 new tests, 2 extended.

- **Store invoices vs. ERP posted invoices** (D-52, `feature/magento-bc-invoices`, PR 1 of the Magento ↔ Business Central stack).
  - New template `web-erp-invoices`: every Magento invoice should be a posted Business Central invoice, once, with the same total, VAT and customer e-mail. Flags orders never synced, orders posted twice, total, VAT and customer differences; "posted without a store invoice" is listed for review.
  - Magento connector: new `invoices` report (order number and customer e-mail looked up from the orders). Business Central connector: new `web_sales_invoices` report (posted invoices with a store order number in External Document No., with the sell-to e-mail).
  - Engine: new `text_mismatch` rule (a text field differs between matched records).
  - Demo: a second Business Central company, "Sawwi Demo Store LLC", holds the demo store's books and is its own demo source, so the B2B demo results are unchanged. The template fills in one click and finds its 8 planted exceptions.
  - Public Magento 2 and Business Central pages list the new template, report and an FAQ. 5 new tests.

- **Larger wordmark** (`feature/larger-wordmark`): "sawwiapp" next to the logo mark is 20px in headers (was 16px) and 18px in the footer (was 14px), at the user's request. The mark stays 28px and 24px.
- **Light by default; theme switching only inside the app** (D-51, `feature/light-default-theme`).
  - With nothing saved, the theme is light (it used to follow the OS). "System" and "Dark" are still in Settings and the account menu.
  - The switch is gone from the homepage, public pages, log in, checkout and onboarding, and those pages are always light.
  - Checked in the browser: with dark saved, the homepage stays light; going into the app (client navigation and full reload) turns it dark; going back turns it light; the Settings switch applies and saves; with nothing saved the app is light.

- **AI in production was failing** (D-50, `fix/anthropic-workspace-header`). Every summary, chat answer and AI column mapping returned a 400, because the API key isn't scoped to a workspace. Found by asking the chat a question on a test run in production.
  - All clients now come from `anthropicClient()`, which sends `anthropic-workspace-id` when `ANTHROPIC_WORKSPACE_ID` is set. 2 new tests.
  - **Done by the user (2026-11-07):** a new workspace-scoped key and `ANTHROPIC_WORKSPACE_ID` are set in Vercel, and production was redeployed. The chat now answers in production; checked with a question on a test run.
- **New logo and app icons** (D-48, #27, merged).
  - The mark is two sheets, with the front one ticked, on a theme-aware tile, next to a `sawwiapp` wordmark. It replaces the black "S" square in the marketing header, footer, auth, checkout, onboarding, sidebar and phone top bar.
  - New `favicon.ico`, `icon.svg` and `apple-icon.png` replace Next's default favicon. The link-preview image and the email header use the new mark too, and the email button is emerald.
  - The logo is kept clearly apart from sawwi.ai's blue star and joined "ww" wordmark.
- **Dropdowns** (same branch): every select gets its own chevron, inset 10px from the right edge, with 32px of right padding so text never runs under it (`globals.css`).
- **Brand emerald as a quiet accent** (D-49, same branch): focus rings, text selection, selected chips, the active sidebar item, progress markers, landing-page eyebrows and feature icons. Primary (call-to-action) buttons are emerald; the landing page's bottom CTA band stays black. Secondary buttons and status colours are unchanged.
- **SEO pages** (D-47, Phase 8 PR 3, based on #26).
  - Nine public reconciliation pages: Magento 2, Dynamics 365 Business Central, Shopify, Amazon and Noon settlements, bank, payment gateway, COD and BNPL. Plus a hub at `/reconciliation` and a public template catalogue with a page per template, built from the seeded specs.
  - Connector claims are checked in a test against each connector's report list. Pages say "connector" only where one exists and "upload" everywhere else. Checks not calculated yet are shown as "listed for review".
  - `sitemap.xml`, `robots.txt`, canonical URLs on `sawwiapp.ai`, OpenGraph/Twitter cards with a generated preview image, and JSON-LD (`SoftwareApplication`, `BreadcrumbList`, `FAQPage`, `ItemList`).
  - A shared footer links every public page; the landing page gets a "By system" row.
  - 5 new tests.
  - Checked in the browser with an audit script across 15 pages: one h1 each, no heading skips, no images without alt, titles ≤ 65 characters and descriptions ≤ 161, canonical, OG and Twitter on every page. A phone-width check showed no horizontal scroll. Unknown slugs return 404.
  - **The user's part:** after merging, add `sawwiapp.ai` to Google Search Console and Bing Webmaster Tools (a DNS TXT record) and submit `https://sawwiapp.ai/sitemap.xml`.
- **Password reset** (D-46, Phase 8 PR 2, #26, based on #25).
  - "Forgot your password?" on the login page opens `/forgot-password`. It always gives the same answer, so nobody learns whether an email has an account.
  - The emailed link holds a 256-bit token, stored only as a hash. It works once, for an hour.
  - Resetting signs the user out everywhere and voids their other links.
  - Rate-limited in the database: 3 requests an hour per email (silently), 10 per address.
  - Migration 4. 3 new tests.
  - Checked in the browser: request → link from the log → new password → log in; a used link shows "expired".
- **Email through Resend: reminders and "ready to review"** (D-44, D-45, Phase 8 PR 1, #25).
  - Phase 8 scope recorded (D-44): email through Resend, then password reset, then SEO pages, as three stacked PRs.
  - `src/lib/email/`: Resend's REST API when `RESEND_API_KEY` is set, a log line otherwise. Each email is a `send_email` job whose key is the message, also sent as Resend's idempotency key, so retries never send twice.
  - **Reminders:** an hourly job emails owners, admins and editors once when a schedule comes due and nobody has started it.
  - **"Ready to review":** after a reconciliation, everyone else in the workspace gets the exception count and value and a link, sent right after the response.
  - **Settings → Email:** each person switches reminders and notices on or off.
  - **Designed emails:** a branded HTML layout (logo, card, figure tiles, a button), checked at desktop and phone width, with a plain-text copy alongside. `scripts/send-test-email.ts` sends a sample of each.
  - Migration 3 (`email_prefs`). 8 new tests with a fake Resend; nothing calls the live API.
  - **The user's part** (docs/DEPLOY.md → Email): `RESEND_API_KEY` is set in Vercel and Resend receiving is on (the user, 2026-11-07). Left: confirm `sawwiapp.ai` shows "Verified" in Resend (DNS records), optionally set `EMAIL_FROM`, and redeploy after merging.
- **Primary domain `sawwiapp.ai`** (D-43, #23, merged).
  - `DEFAULT_APP_URL`, `.env.example` and `docs/DEPLOY.md` use `https://sawwiapp.ai`.
  - The runbook now covers the Stripe webhook destination (Your account, Snapshot, eight events).
  - **The user's part:** in Vercel, set `sawwiapp.com`, the `www` hosts and `sawwi.hypermaxsolutions.com` to redirect to `sawwiapp.ai`; set `APP_URL=https://sawwiapp.ai`; point the Stripe webhook at `https://sawwiapp.ai/api/stripe/webhook`; redeploy.
- **Background jobs** (D-42, #22 → merged to `main` as #24).
  - A `jobs` table, run every 15 minutes by Vercel Cron through `/api/cron/tick` (protected by `CRON_SECRET`).
  - Jobs are queued once per key, claimed safely, retried with backoff, and listed in Admin.
  - First jobs: the demo store's midnight reset, cleanup of abandoned uploads, and pruning old jobs.
  - 6 new tests.
  - **Needs** `CRON_SECRET` in Vercel (Secret).
- **Production is live again** (2026-11-07). The user approved merging the Phase 7 stack (#16–#20) in this session. Before the merge, every production page failed, because `main` used SQLite and Vercel's disk is read-only.
  - Production `/api/health` reports the database ok, the files ok on Blob, and the region `fra1`.
  - The live demo reconciles end to end in production: 9 of 10 matched, 5 exceptions, AED 779.
  - Production environment variables were set by the user (connector key ring, superadmin, app URL, Anthropic, Stripe).
- **Vercel deploy** (D-41, #20, merged).
  - Functions are pinned to `fra1`, next to Neon.
  - `/api/health` checks the database and the file store.
  - The `pg` SSL warning is quieted.
  - `docs/DEPLOY.md` is the runbook.
  - Checked on #18's preview: the live demo runs end to end on Neon and Blob (5 exceptions, AED 779).
- **Connector key ring** (D-40, #19, merged).
  - Connection tokens use envelope encryption under named master keys from `SAWWI_CONNECTOR_KEYS`, active key first.
  - Superadmins rotate them from Admin → Connection secrets.
  - The old single key and old secrets keep working.
  - 4 new tests, including a full rotation through the database.
- **Files in a private Vercel Blob store** (D-39, #18, merged).
  - Normalized tables live in Blob on Vercel and in `.data/files` locally.
  - With Blob on, uploads go from the browser straight to Blob, past Vercel's 4.5 MB request limit, using a short-lived token scoped to the run. The server then parses them and deletes the raw copies.
  - The demo reset deletes its runs' files.
  - 9 new tests use a mocked Blob SDK, and the local path was checked in the browser.
  - **Fix:** uploads, setup answers and column remaps now check role, plan and trial (`runBlocker()`), so Viewers can no longer change a run.
  - **Needs:** a live upload test on a preview. The Blob store is connected, through OIDC (`BLOB_STORE_ID`), with no long-lived token.
- **Postgres everywhere** (D-38, #17, merged).
  - `node:sqlite` is gone. Production will use Neon through `pg` (`DATABASE_URL`). Locally and in tests, Sawwi runs PGlite, an in-process Postgres, so no install is needed.
  - Every store function is now async, and so are its callers. Tables are created by numbered migrations in `src/lib/db.ts`.
  - Lint now fails on a missed `await`.
  - All 203 tests pass, plus 4 new database-layer tests. The suite also ran against a real Postgres 17 through `pg`.
  - Checked in the browser: the live demo, a demo-data fill, a reconciliation, and the runs, usage and connections pages.
  - Local data from before this change (`.data/sawwi.db`) is no longer read.
  - Neon is connected to the Vercel project with the "SAWWI" prefix, so `SAWWI_DATABASE_URL` is read as well as `DATABASE_URL`.
- **Phase 7 scope: go live on Vercel + Neon** (D-37, #16, merged). Six PRs, in order:
  1. this scope;
  2. Postgres everywhere (Neon in production, PGlite in dev and tests, async stores);
  3. uploads in private Vercel Blob, sent from the browser straight to Blob (Vercel's 4.5 MB request cap);
  4. a connector keyring with rotation;
  5. Vercel deploy config, health check and runbook;
  6. a jobs table + Vercel Cron.
- **Demo data for every template; Phase 6 done** (D-36, #15, merged). Made-up files for the last 7 templates: customer statement, supplier statement, price list, RMA log, post-dated cheque register and bank, payouts and bank, import shipments, customs and freight bills. They refer to the demo company's and demo store's own documents, so all 23 templates fill with one click in the demo store and find their planted exceptions. A test fails if a template is added without demo data. 8 new tests.
- **Chat panel opens by default on run pages** (D-34, #14, merged).
  - Where the panel can dock (64rem and up), a reconciliation opens it. A direct visit opens it before first paint.
  - Leaving the run restores your own open/closed choice; narrow screens keep it closed.
  - One header: the run's status ("Ask about this result", "AI off") sits under "Ask Sawwi" instead of in a second header.
  - Also fixes the run's chat sometimes not landing in the panel after a direct visit.
- **Canned questions in a fresh chat** (D-35, same branch).
  - On a reconciliation: "What files do I need?", "What does this reconciliation check?", "How are the files matched?" and "Where do I find these exports?". They're answered from the template by rules, with no AI and no tokens, even before any upload.
  - Unasked ones stay listed until there's a report.
  - The general panel offers four questions about Sawwi, with links.
  - 6 new tests.
- **Chat in a resizable right sidebar** (D-33, #13, merged).
  - "Ask Sawwi" is now a right-hand panel that mirrors the left nav: docked from 64rem, a drawer on narrow screens.
  - Drag its left border to resize it (300 to 720 px). Double-click resets the width, and arrow keys work too. The width and whether it's open are remembered.
  - On a reconciliation, that run's chat lives in the panel and the page uses the full width.
  - A waiting question opens the panel, or puts a dot on the chat button.
  - 3 new tests.
- **Public demo store** (D-32, #12, merged). "Try the live demo" on the landing and login pages opens one shared workspace with invented data, no account needed. Demo data now exists only there: the developer switch `SAWWI_CONNECTOR_MOCK` is gone. **Marketplace demo data** was added: one invented seller, so all 8 marketplace templates fill and find their planted exceptions, 16 templates in total. In the demo, uploads are off, connections are read-only and no AI is called. It **resets every day at 00:00 UTC** on the first request after midnight, wiping only the demo's data. 17 new tests.
- **Demo data fill** (D-31, #11, merged). In demo mode (`SAWWI_CONNECTOR_MOCK`), a run page offers **Fill with demo data**. It connects the mocked Business Central and Magento sources plus a new credential-free "Demo data" source (made-up gateway, Tabby, courier, warehouse and bank files), then imports every empty slot for October 2026. Eight templates fill completely and find their planted exceptions: orders vs gateway, BNPL, COD, refunds vs returns, courier freight, cash application, order → delivery → invoice and the three-way match. None of it is available in production. 11 new tests.
- **Magento 2 connector** (D-30, #10, merged). Magento 2 / Adobe Commerce REST with an integration token. Three reports, all mapping by name:
  - orders, for orders vs gateway, COD and BNPL;
  - credit memo lines, for refunds vs returns;
  - shipments with tracking numbers and weight in kg, for courier freight.

  A **mock store** with invented data drives the tests and a browser demo. A full orders-vs-gateway test reconciles Magento orders against a made-up card settlement and finds the 3 planted exceptions. New **network guard** for every live connector request: https, public addresses only, no redirects. The connection form no longer shows the wrong source after a submit. 13 new tests.
- **Business Central connector** (D-29, #9, merged), for the design partner. Microsoft Dynamics 365 Business Central online, API v2.0, client-credentials sign-in through Microsoft Entra. Eight read-only reports (sales invoices, invoice lines, credit memos, open order lines, shipment lines; open PO lines, receipt lines, purchase invoice lines) with fixed columns that map onto the B2B and three-way-match templates by name, with no AI and no questions. A **mock tenant** with an invented company and planted exceptions drives the tests and, with `SAWWI_CONNECTOR_MOCK=business-central`, a full browser demo (connect → import → reconcile). Run pages now suggest the report made for that template's slot first. 14 new tests; no live tenant called.
- **Phase 6, part 3b: connectors built** (D-28, #8, merged). A connector framework with credentials encrypted per workspace (`SAWWI_CONNECTOR_KEY`) and an import history. The first connector is **Shopify orders** (Admin GraphQL, read-only). Owners and admins manage connections in Settings → Connections; each run slot has "Import from a connection". Imports go through the same mapping and engine as an upload. 10 new tests with synthetic Shopify responses; no live calls.
- **Phase 6, part 3: connectors plan** (D-27, ARCHITECTURE §9, docs only, #7, merged). A connector emits the same table as an upload, so mapping and matching don't change. Recommended order: Shopify or Odoo, then Amazon SP-API, then Salla/Zid, gateways, other ERPs, and bank feeds via an open-banking aggregator. The plan covers encrypted credentials, and pulls per schedule period through slot bindings. It needs a job runner (user to approve).
- **Phase 6, part 2: scheduled runs** (D-26, #6, merged). Schedule a template weekly or monthly from its page. When it comes due it shows in **Due now** on Home and on the new **Schedules** page. Start creates that period's run (once; reused on a second click), and saved mappings make a repeat ask nothing. Pause, resume and delete are available, and the schedules table sorts, filters and exports to Excel. Due dates are computed on read; there's no job runner. 10 new tests.
- **Phase 6, part 1: usage and cost dashboard** (D-25, #5, merged). Settings → Usage & cost: estimated cost, tokens, cache hit rate and "repeat runs that asked nothing", a cost-per-day chart, and breakdowns by day, purpose, model and run with sort, filter and Excel. `/admin/usage` adds every workspace and a by-workspace view. Prices in one dated table (`src/lib/usage/pricing.ts`). No new LLM calls; 12 new tests.
- **Docs:** the PDF plan (#3) is merged, so it's out of the in-flight table.
- **Phase 5, PDF inputs (#4, bd5c07c), merged** (plan D-20; build D-21 to D-23, ARCHITECTURE §8): any slot takes `.pdf`, and several files at once. ZATCA UBL XML attachments, then the text layer (statements, invoices, settlement tables; wrapped narration, multi-page tables, carried-forward and total lines, Arabic digits and RTL), with the ZATCA QR as fallback. Statement metadata is shown next to the file. Balance and VAT checks run before matching; a failure holds the run with a chat question and a banner in the preview. Layout recipes are saved per workspace (`pdf_layouts`). Password-protected PDFs are refused with a message. 25 new tests with synthetic fixture PDFs (golden tables for text PDFs, key fields for OCR).
- **Scanned PDFs: local OCR** (D-24, the user's decision on D-20): image-only pages (up to 20) are OCR'd on the server with `tesseract.js` (English + Arabic, bundled language data, nothing sent out). The OCR text goes through the same table reader, layout memory and checks; OCR files are marked (confidence, low-confidence rows) and a scan with nothing to check against holds the run.
- **Phase 4 (#2, 285587a):** merged.
  - An analysis above each report, written by Sonnet from a digest of totals, per-check counts and the 8 largest exceptions. It is cached per result and falls back to a rule-based summary.
  - A follow-up chat on the run page with chips: fix first, breakdowns by key/month/SKU with Excel, copyable email drafts, and explain an exception. Free text goes to Haiku.
  - A "no template fits" two-file reconciliation, with save-as-template per workspace and "Your templates" in the gallery.
  - New tables `run_narratives` and `custom_templates`, plus `messages.payload_json`. 75 tests.
  - Decisions D-15 to D-19.
  - Fix: the custom reco no longer proposes a free-text column (e.g. a bank "Narrative") as the matching key. Identifier-like columns win, and "txn ref" / "transaction ref" are now known reference headers.
  - Fix (all templates): "Which column…?" chips no longer offer a column that a later answer has already taken. An open "Is X the …?" question whose X has since been taken becomes a fresh "Which column…?" question.
- **PR process (#1, 62052b3):** merged. `main` is branch-protected and CI must pass.
- **Process:** PR-based workflow, CI, PR template and living docs (`CLAUDE.md`, `docs/PROCESS.md`, `docs/DECISIONS.md`, this file).
- **Purchasing templates (65d80c0):** "Purchasing & suppliers" group with 3 templates (23 in total). Onboarding now asks "buy from suppliers on POs?" and "import stock?". Engine: `value` expression on row rules, and `by` fields on duplicate checks.
- **Repo:** `main` pushed to https://github.com/sreejith586/sawwi.git.

## Next

0. **Phase 8:** email (#25), password reset (#26), SEO pages (D-47, this PR). Merge in that order. Then submit the sitemap in Google Search Console.
   - Resend: the key is in Vercel. Confirm `sawwiapp.ai` is verified in Resend, then redeploy after merging (docs/DEPLOY.md).
   - After merging, check Admin → Background jobs for `schedule_reminders` and `send_email`.
   - **Still open from Phase 7:** sign in to a real account on production and upload a file over 4.5 MB. That's the one path not yet run against the real Blob store.
1. Try Phase 4 with `ANTHROPIC_API_KEY` set. The AI path (analysis, emails, explain, free text) has only run against fallbacks so far.
2. Test Phase 5 (PDF inputs) on real anonymised statements and invoices, text and scanned.
3. **Live check of the Business Central connector** with the design partner's tenant: an Entra app registration + client secret, the app enabled in BC with a read-only permission set (D-29). Then the Shopify live check with the user's store.
4. **Live check of the Magento 2 connector** with a real store: an integration token with read-only Sales and Stores resources (D-30). Include Sales → Operations → Invoices for the new invoices report (D-52).
   - With the design partner: confirm their Magento↔BC sync writes the Magento order number to External Document No. and the shopper's e-mail to Sell-to E-mail, or the web templates need a different key (D-52).
5. Scheduled connector pulls, as a new job kind on the jobs table (D-26, D-27, D-42). Not chosen for Phase 8.
6. **Accounting connectors (D-80–D-85):** register the Intuit and Xero apps and set their keys, then live-check QuickBooks, Xero and NetSuite on sandboxes.

## Open questions

- **Aramex, not "Remex" (supplier ordering):** if Aramex is the courier or 3PL running the warehouses, is the sleeping-orders export Aramex fulfilment's unfulfilled-orders report? Which columns does it have? (Plan §9, Q13.)
- **Supplier ordering Phase 5 (D-116), to confirm and set up:** order date = round date, no expected receipt date, item's default unit of measure, orders left unreleased, Sawwi ref on a Comment line (API v2.0 has no Your Reference; a small AL API extension could add it); the purchase invoice target is the Business Central company. The Business Central app needs D365 PURCH DOC, EDIT next to D365 READ to create orders. A real BC write is untested.
- **Inbox (D-121), to confirm:** every 15 minutes; 30-day first window, 2-day overlap; refs of the last 60 days; up to 100 threads per search; the well-known sender list; the possibly-relevant words; the AI check at 100 a day; auto-routing only on a certain match; rules workspace-wide, in the Inbox's Rules tab.
- **Supplier ordering AI drafts (D-120), to confirm:** Sonnet 5.5 at low effort; 200 AI drafts a day per workspace; language from the supplier's own messages (Arabic or English, English by default); figures in item descriptions pass the check.
- **Supplier ordering Phase 4 (D-114, per user since D-115), to confirm and set up:** Gmail first (Outlook later); each user sends from their own Gmail; Check mail as a button, last 30 days; AI only for prices written in an email (Sonnet 5.5, once per message, ≤ 100/day, checked by a person); drafts are templates. For a live connection: a Google Cloud project with the Gmail API, an OAuth consent screen (restricted scopes `gmail.readonly`, `gmail.send`: test users until Google verifies the app), a Web client with redirect `APP_URL/api/connections/oauth/gmail/callback`, and `SAWWI_GOOGLE_CLIENT_ID` / `_SECRET`.
- **Supplier ordering Phase 3 defaults (D-113), to confirm:** one PO per supplier × location (Q5); BC import as Purchase Headers/Lines with our ref as No. and Your Reference, blank UoM and Expected Receipt Date (Q6; a sample of their import would settle it); ties to the supplier with more lines, no preferred suppliers (Q8); no reply deadline (Q9); backorders via netting (Q11); USD 3.75 and other rates set by hand; carried lines not re-added to demand.
- **Supplier ordering Phase 2 defaults (D-112), to confirm:** item no. and barcode both on the supplier sheet (Q4); every active supplier gets every line (Q7); email from sawwi@sawwiapp.ai with the sender as reply-to, replies uploaded (Q10); workspace currency SAR; codes not in BC aren't sent for pricing.
- **Supplier ordering from BC sales orders (D-111), to confirm:** which orders count as sleeping (now: every status, any age unless the minimum age is set; reserved or picked lines not excluded); whether BC stock should come off (now: no, it isn't per location in the API); how BC location codes map to Riyadh and Jeddah (Settings → location names).
- **Supplier ordering Phase 1 defaults (D-110), to confirm:** demand from the uploaded sleeping-orders export; stock on hand from the file's own column; 30-day cut-off for open POs and invoices; file codes matched to BC items by item no., then barcode.
- **Supplier ordering (D-109):** thirteen questions (the 13th added with the Aramex correction) in `docs/plans/supplier-ordering.md` §9, among them: demand source, whether stock is subtracted, open-PO cutoff (10 or 30 days), item code sent to suppliers, one PO per supplier × location, and BC's import format.
- **Free plan limits (D-99, D-132):** one person is the user's choice (30 Dec 2026). The other numbers were proposed with D-132 and are in `src/lib/saas/plans.ts`.
- **Barcodes in the client's BC:** are they in the item's GTIN field (Sawwi matches on it, D-62) or kept as Item References (Sawwi would need to read those too)?
- **Purchase invoices against POs (D-88), for the client's BC partner:**
  - Is the client on Business Central or Dynamics 365 Finance & Operations? Sawwi's connector is Business Central only.
  - API v2.0 can't set the Vendor Invoice No. on an order or link an invoice to receipt lines. Should Sawwi ship a small AL extension (an API page) so the push leaves nothing to type in BC?
  - Do the client's items carry the suppliers' barcodes as GTIN (or item references)? Matching depends on it.
  - A live check needs a sandbox with these vendors, items and some released POs with posted receipts, and an app with D365 READ and D365 PURCH DOC, EDIT.
- **AI reading in production:** checked locally on three of the client's scans (D-89). Set `ANTHROPIC_API_KEY` (and `ANTHROPIC_WORKSPACE_ID` if the key isn't workspace-scoped) in Vercel to switch it on there. Is 200 AI invoice readings per workspace per day the right cap (`SAWWI_AI_INVOICES_PER_DAY`)?

- **Multi-currency with the design partner (live check):** do their web invoices carry the Magento store view code in Global Dimension 1, and do they ever change the currency factor on a document? Sawwi works out local currency from BC's exchange rates table, because API v2.0 documents don't carry it (D-58).

- **Adobe Commerce gift cards (blocked on a live store):** confirm where Commerce's REST API returns a gift card account's balance history. Until then the gift card report stops with a clear message if it's missing, and store credit balances are uploaded (D-57). Does the design partner run Adobe Commerce or Magento Open Source?

- **Business Central price lists:** the price template compares Magento with BC's item unit price. Checking promotions against BC price list lines needs a small custom API page (AL extension) in the tenant, since API v2.0 has none (D-55). Does the design partner want that?

- **Demo store:** shared by all visitors (they can see each other's runs until the daily reset), with uploads and AI off. Do you want a private sandbox per visitor, or a small AI quota in the demo, instead?
- **Data residency:** the database and functions are in Frankfurt (D-41). Do UAE or KSA (PDPL) customers need their data kept in-country? Decide before real customer data goes in.
- **Neon plan:** Free for now. Upgrade before real customer data (storage, compute hours, restore window).
- **Vercel plan:** the team is on a Pro trial. Keep Pro after the trial (commercial use, cron).
- **Email replies:** the sender is `sawwi@sawwiapp.ai` (set by the user). With Resend receiving on, replies land in Resend. Should they go to a support inbox instead (a `reply-to`)?
- **Shopify live test:** needs a store and a custom-app token from the user. Should Sawwi also get a public Shopify app (OAuth, one-click install)?
- **Business Central live test:** needs the design partner's IT to register an Entra app and enable it in BC (D-29). Which environment (Sandbox first?) and company? Do they want customer/vendor ledger entries too? Those need a small AL extension (custom API page), since API v2.0 has none.
- **Magento live test:** which store? On 2.4.4+ the merchant must allow integration tokens as Bearer tokens (or we add OAuth 1.0a signing). Magento 1 stays upload-only.
- **Next connector:** Odoo (easy, free trial) or Amazon SP-API (most valuable, needs a developer registration, which only the user can start).
- **QuickBooks, Xero and NetSuite writes:** Automation pushes drafts, journals and payments to Business Central only. Should purchase invoices, settlement journals and COD payments also push to QuickBooks bills / journal entries / payments, Xero bills / manual journals / payments, or NetSuite? Each needs write scopes and its own sandbox check (D-80).
- **Production key management:** built (D-40): a key ring in a sensitive Vercel variable, rotated from Admin. Add a cloud KMS (AWS or GCP) later?
- **Scheduled runs:** the run is created on Start rather than pre-created (D-26), so unused schedules don't use plan runs. Is that what you want?
- **Real PDF samples:** anonymised Emirates NBD, ADCB, Al Rajhi and SNB statements and Noon/Amazon invoices, to tune the header vocabulary and layouts. Arabic PDFs are so far tested only with synthetic positioned text, and Arabic OCR not on a real scan.
- **Brand / trademark:** stay "Sawwi" or rename (see D-12)?
- **Anthropic API key:** not configured yet, so neither the Haiku mapping path nor the Phase 4 Sonnet/Haiku writing has run live. Rule-based fallbacks cover both meanwhile.
- **Real sample exports** (Magento 1, Odoo, marketplace settlements) to test mappings against.

## Known issues

- Dev-only "instant navigation" warnings on client navigation from the gallery to a template page. The production build is fine; investigated, no fix found yet.
- Small files of whole numbers (e.g. 5 invoice lines, all with different quantities) profile the quantity column as an ID, so mapping asks one confirm question. This is a general profiling rule, not specific to PDFs. Connectors avoid it by writing decimals with 2 places (D-29).
- "Value at risk" adds quantity differences into money totals for quantity checks (D-13), except where a check prices them with a `value` expression, as the stock template does (D-54).
