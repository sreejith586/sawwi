# Plan: supplier order placement (Automation)

_Status: PR 1 (step 1, "What to order") built (D-110, D-111); PR 2 (step 2, "Ask for prices") built (D-112); PR 3 (steps 3–4, "Pick suppliers" and "Send orders") built (D-113); PR 4 (supplier mail through Gmail) built (D-114, D-115); PR 5 (creating the POs in Business Central) built on `feature/supplier-ordering-phase-5-bc-po-push` (D-116). Clickable prototype with invented data: <https://claude.ai/artifact/Mn5TzkMSoYUQLUEi5yZosi> (private to the owner until shared)._

## 1. The job today

Sources: the user's description and the 17 Dec 2026 call with Maha (Granola, "Order automation and supplier pricing workflow with Maha").

Every day the purchasing team:

1. pulls "sleeping" (unfulfilled) customer orders from Infor and Aramex, split by warehouse: **Riyadh** and **Jeddah**. (The meeting transcript heard "Remex"/"RMX"; the user corrected it to **Aramex**.)
2. fills in missing item names, classifications and prices from the ERP (a QuickSight sync);
3. merges the raw lines into a summary: one line per item per location;
4. checks stock in the warehouse and, **by hand**, what is already on the way from earlier days' POs;
5. sends the same order sheet to a fixed list of suppliers for pricing (an Excel sheet that emails them);
6. puts each supplier's reply (quantity they can supply + cost) back into the sheet; the sheet marks the **lowest price per item and location**;
7. sends each supplier its PO; short deliveries are tracked in a backorder (BO) summary.

Everything runs in linked Excel sheets with VLOOKUPs. The bottleneck is step 4: a PO says what was ordered, but what is actually coming is only known when the supplier's **invoice** arrives and is checked against the PO. The PO is then created in Business Central by hand.

The plan replaces the sheets with one screen per step in Sawwi. The team never opens Excel, except to send a supplier its sheet and to import POs into BC.

## 2. What Sawwi already has to build on

| Need | Existing piece |
| --- | --- |
| Open PO lines from BC, by item, with received and invoiced quantities | "Pull open POs" (D-103): `Connector.openPurchaseOrders`, `open-pos.ts`, `open_po_lines`, resumable pull |
| What suppliers have invoiced but not yet delivered | Purchase invoice capture, AI reading and PO/GRN links (D-60–D-69, D-88, D-92, D-101) |
| Reading a supplier's reply that isn't a clean sheet | The invoice AI reader (`ai.ts`, structured output, once per file, `aiGuard` caps; D-69, D-89) |
| Reading Excel/CSV | `parseUploads` (Phase 2) |
| Item master, vendors, barcodes (GTIN) | `erp_master_data` cache, `cleanSku`, `isGtin` (D-62, D-89) |
| Writing Excel | `lib/excel/sheet.ts` `workbook()` (D-87) |
| Email out | Resend email foundation (D-45) |
| Never touching the live ERP by mistake | Sandbox/Production mode per workspace (D-104) |
| Review → approve (hash) → export/push | The pattern every Automation use case uses (D-64, D-66) |

New code lives in `src/lib/automation/supplier-ordering/` and `/automation/supplier-ordering`, as a fourth live card on the Automation page (replacing nothing in the backlog).

## 3. The daily cycle

```
Demand in ─► Net need ─► Price requests (RFQ) ─► Supplier replies ─► Allocate (lowest price) ─► Confirm ─► Order sheets + BC PO export
  (07:00)    (dashboard)   (one sheet, N suppliers)   (upload / email / AI)    (per item × location)     (per supplier × location)
```

One **round** per workspace per day (a second round the same day is allowed: "top-up round"). Each step is a tab of the round, and the round's status moves: `draft → rfq_sent → pricing → allocated → confirmed → exported` (→ `pushed` later).

### 3.1 Demand in

- **Phase 1:** upload the sleeping-orders export (Aramex/Infor raw Excel), as many files as they have. Columns are mapped once with the existing mapping step (cache → heuristics → chips) and remembered. Lines are merged per item × location; the item is resolved to a BC item number (item no. → GTIN → item references; never fuzzy, as D-62).
- Unresolved items are listed at the top ("12 lines not matched to a BC item") with a picker, like invoice lines (D-105).
- **Built (D-111):** "Pull open sales orders" reads Business Central's sales order lines not yet shipped (outstanding = quantity − shipped) per item and the line's location, read-only, in the workspace's mode. It gives the same item × location demand as a file, and the upload stays as the fallback for Aramex/Infor. Still open: which orders count as sleeping (status, minimum age, reserved or picked lines); whether BC stock should come off; how BC locations map to Riyadh and Jeddah.
- **Later:** Infor, if Azad can expose it.

### 3.2 Net need (the netting rule)

Per item × location:

```
to order = max(0,
    needed                       demand from sleeping orders
  − in stock                     BC item inventory at that location (setting: count it or not)
  − invoiced, on the way         supplier invoice lines in Sawwi not yet received in BC
  − on open PO, not invoiced     open PO lines (≤ cutoff days old): ordered − received − invoiced-in-Sawwi
  − already ordered today        lines confirmed in earlier rounds that aren't in BC yet)
```

Rules that stop double counting:

- An invoice line **linked to a PO line** (D-88) counts once, as "invoiced, on the way"; its quantity is taken off that PO line's open quantity. An invoice line with no PO counts on its own.
- An invoice line counts until BC shows its goods received (the GRN, D-92) or it's older than the cutoff. Then it's "in stock" or gone.
- **Cutoff:** open PO lines older than N days (setting; 10 or 30, to be confirmed with the warehouse) are left out and listed separately ("old open POs: 14 lines, not counted").
- "Already ordered today" stops a second round, or tomorrow's round before the BC import, from ordering the same units again.
- Each number on the dashboard links to the lines behind it (which POs, which invoices).

### 3.3 Price requests (RFQ)

- One price-request sheet per round, the same lines for every supplier (as today), saved as one file per supplier named for it (see File names below). Columns **we** fill: line ref (hidden key), our item no., international barcode (GTIN), supplier's own code when known, description, location, quantity, unit of measure. Columns the **supplier** fills: unit price, currency, quantity they can supply, MOQ, price valid until, remarks.
- Which suppliers get it: the round's supplier list (setting), optionally narrowed per item category later.
- **Phase 1:** download the sheet and send it yourself, or "Email to N suppliers" through Resend with the sheet attached and a reply-to address. **Later:** the sheet as a link to a small supplier page where they type prices (no file).

### File names

Every sheet that goes to or comes from one supplier carries the supplier in its name, so a downloaded or emailed file is never mixed up:

```
<kind>_<round date>[_R<n>]_<vendor no.>-<short name>[_<location>].xlsx
```

- `kind`: `RFQ` (price request) or `PO` (order confirmation).
- `round date`: ISO date; `_R2`, `_R3` only for a second or third round the same day.
- `vendor no.`: the BC vendor number as is (letters, digits and hyphens).
- `short name`: a setting per supplier, defaulting to the name in CamelCase without legal suffixes (Trading, LLC, Co., Est.) and spaces, at most 20 characters: Al Noor Trading → `AlNoor`.
- `location`: when the sheet is for one location. Order confirmations always are; the price request covers every location, so it has none.

Examples: `RFQ_2026-12-17_V-10021-AlNoor.xlsx`, `PO_2026-12-17_V-10021-AlNoor_Riyadh.xlsx`, `PO_2026-12-17_R2_V-10078-RedSea_Jeddah.xlsx`. The Business Central workbook covers every supplier: `BC-PO_2026-12-17.xlsx`. A returned sheet keeps its supplier's line refs, so Sawwi doesn't depend on the name it comes back with.

### 3.4 Supplier replies

Three ways in, all landing as **quotes** on the round's lines:

1. **The returned sheet** (xlsx/csv): mapped by line ref, then item no., then barcode. No AI.
2. **Any other file** (PDF quote, a sheet in their own layout, a photo): read by the AI with the same reader, guards and once-per-file cache as purchase invoices, into a quote schema (item code, barcode, description, price, currency, qty, MOQ, validity). Every AI-read line is shown for checking before it counts.
3. **Emailed replies (Phase 4):** an inbound address per workspace (Resend inbound) or a Microsoft 365 / Gmail mailbox connection; attachments go through 1 or 2.

Typing a price by hand is always possible. Each quote keeps its source file.

### 3.5 Allocate

- Per item × location, the **lowest valid price** wins: same currency after conversion, not expired, quantity > 0, MOQ ≤ quantity needed.
- If the cheapest supplier can't supply all of it, the rest goes to the next cheapest (a split).
- The team can move any line to another supplier with one click, line by line or "all of supplier X's lines". The reason is kept ("manual").
- Flags on each line: tie, split, short (no supplier can cover it), MOQ above the need, expired price used, price well above the last PO price (later), no price.

### 3.6 Confirm and export

- Confirmations are grouped **per supplier × location** (one BC PO each, as BC POs carry one Location Code; to confirm).
- Confirm per supplier or all at once. A confirmation holds a hash of its lines, like approvals today; changing a line after it withdraws it.
- Out:
  - a **supplier order sheet** (xlsx) per confirmation, named for its supplier and location (`PO_2026-12-17_V-10021-AlNoor_Riyadh.xlsx`), and "Email confirmations";
  - the **Business Central PO workbook** (§5);
  - what nobody could supply is **carried to tomorrow** (it's still needed, so it comes back as demand; the dashboard shows "carried 2 days").

## 4. The screens

Four steps, named in plain words, each with a one-line status under its name and one main button at the bottom, and an Excel download of its result (below). The main numbers are bold; supporting detail stays on screen in smaller, grey text (the prototype shows them):

1. **What to order:** five tiles (needed, already coming, to order today, ordered today, still short) and one row per item × location: **Needed** · in stock · invoiced, on the way · open PO · **To order** · priced · **Ordered today**, with a slim coverage bar (full width = needed) and a status. Under the item name: location, item no. and barcode. Filters: all, ordering today, covered, no price. The netting rule is spelled out under the table. Main button: **Ask suppliers for prices**.
2. **Ask for prices:** what was sent (lines, units, suppliers, time), one row per supplier with its vendor no., email and **price-request file name**, sent, reply (sheet, email or PDF), lines priced, how it was read (sheet columns or AI), status; a drop zone for replies and a short "worth knowing" list (part quantities, foreign currency, minimums, expired prices). Main button: **Compare prices**.
3. **Pick suppliers:** one row per line to order, one column per supplier with its price; the winner is marked ✓ with the quantity ordered, the cheapest valid price is labelled "lowest", and quantity available, minimums, expiry and currency show under each price. Each row says who it's ordered from and flags tie, split, short, MOQ or expired. Totals per supplier and for the day underneath. Main button: **Confirm N units**.
4. **Send orders:** one card per supplier × location (vendor no., Sawwi PO ref, lines with prices, value, units, and its **order-sheet file name**), the day's totals and what's carried to tomorrow, and a preview of the Business Central file with its BC columns. Main button: **Download for Business Central (.xlsx)**.

**Excel at every step.** Every step that changes or produces data has its own "Download Excel" of that step's result, as it stands on screen (filters aside, manual changes included), through the existing `lib/excel/sheet.ts` `workbook()` (D-87):

| Step | Download | File |
| --- | --- | --- |
| 1 What to order | netted needs: every column of the table, plus a sheet of the open PO and invoice lines behind "invoiced" and "open PO" | `Needs_<date>.xlsx` |
| 2 Ask for prices | the price-request sheets, one per supplier | `RFQ_<date>_<vendor>-<short>.xlsx` (§3, File names) |
| 2 Ask for prices | every reply's prices merged in one sheet (supplier, line, price, currency, SAR, qty, MOQ, valid until, source) | `Prices_<date>.xlsx` |
| 3 Pick suppliers | prices side by side and the allocation, with manual moves and the reason for each line | `Allocation_<date>.xlsx` |
| 4 Send orders | all confirmations in one workbook, and each supplier's order sheet | `Orders_<date>.xlsx`, `PO_<date>_<vendor>-<short>_<location>.xlsx` |
| 4 Send orders | the Business Central PO workbook | `BC-PO_<date>.xlsx` |

A second round the same day adds `_R2` after the date, as in File names. Downloads send the same analytics event as the other Automation exports (D-97).

Search and location filter come with the real build; the prototype leaves them out.

## 5. Business Central export, then push

**Phase 1 (Excel):** a workbook BC can import, with a **Purchase Headers** sheet (one row per PO: Sawwi ref, Vendor No., Location Code, Order Date, Expected Receipt Date, Currency Code, Your Reference = round id) and a **Purchase Lines** sheet (Sawwi ref, Type = Item, No., Location Code, Quantity, Unit of Measure Code, Direct Unit Cost). Column names follow BC's Purchase Header (38) / Purchase Line (39) fields so it fits a configuration package; the exact layout their BC team imports today is an open question, and the sheet's columns are a setting if it differs.

**Phase 5 (push):** "Create in Business Central" through the same connection as "Pull open POs": a `purchaseOrders` writer on the BC connector (API v2.0 `purchaseOrders` + `purchaseOrderLines`, where the price **is** `directUnitCost`, D-108). Same safety as invoice pushes (D-64): confirmation names the company and every PO, hash check, duplicate check by Your Reference, delete our half-made PO on a failed line, never release. Needs write permission (D365 PURCH DOC, EDIT), so it waits until read-only use has been trusted for a while (as agreed in the call). Sandbox first (D-104).

After a push or import, the next "Pull open POs" finds the new POs and the "already ordered today" bucket empties itself (matched by Your Reference).

## 6. Data model (migration 14)

| Table | Holds |
| --- | --- |
| `ordering_settings` | per workspace: locations (code ↔ name), open-PO cutoff days, count stock yes/no, supplier list, item code field sent to suppliers, FX rates, BC export column layout |
| `ordering_suppliers` | BC vendor no. + name, emails, currency, active, optional categories |
| `ordering_rounds` | id, org_key, date, seq, status, cutoff used, snapshot ids (demand upload, open-PO pull), created_by |
| `ordering_demand_lines` | round, source file/line, raw item code, item no. (resolved), location, qty |
| `ordering_round_lines` | round, item no., location, needed, in stock, invoiced, open PO, ordered today, to order, override qty + reason (one row per item × location; the netting snapshot, so a round never changes under you) |
| `ordering_rfqs` | round, supplier, status (`draft`, `sent`, `replied`, `declined`), sent at, sheet file |
| `ordering_quotes` | rfq, round line, unit price, currency, price in local currency, qty, MOQ, UoM, valid until, source (`sheet`, `ai`, `manual`, `email`), file, needs-check |
| `ordering_allocations` | round line, supplier, qty, unit price, reason (`lowest`, `split`, `manual`, `tie`), by, at |
| `ordering_confirmations` | round, supplier, location, lines hash, status (`confirmed`, `sent`, `exported`, `pushed`), BC PO no. |

All keyed by `org_key` (demo reset clears them). Netting reads `open_po_lines` and `purchase_invoices` (+ their PO/GRN links); nothing new is stored about them.

## 7. Edge cases

- **Partial pricing:** a supplier prices some lines → only those lines get its quotes. A line nobody priced is "no price" and carries over. A supplier who sends nothing by a cut-off time (setting) is marked "no reply"; the round can be allocated without it.
- **Partial quantity:** "can supply 30 of 50" → split to the next cheapest; nobody left → short, carried over.
- **Ties:** the supplier already getting more lines in this round wins (fewer POs), then the last supplier used for the item; flagged "tie" for a person to confirm.
- **MOQ:** above the need → skipped by default and flagged; choosing it orders the MOQ (shown as "orders 100 for 80 needed").
- **Price validity:** expired quotes are greyed and not picked unless chosen. A quote without a date is valid for the round's day.
- **Units of measure:** quotes per carton vs per piece are converted with the item's units of measure in BC (Item Unit of Measure; API v2.0 may need a small API page for it, to check); unknown conversions block the line until set.
- **Currency:** quotes in another currency are converted with the workspace rate (or BC's exchange rates, as D-58) for comparison only; the PO keeps the supplier's currency.
- **Item codes:** suppliers price against the code we send; invoices come with the international barcode. Sawwi pulls all codes it can (item no., GTIN, item references, vendor item no.) and matches on each in turn, never fuzzy.
- **Same item, two locations:** separate lines, separate allocations; a supplier gets one PO per location.
- **Demand changes mid-day:** a new upload starts a top-up round; the first round's confirmed lines count as "ordered today".
- **Late invoice for an old PO:** still counted once (it's linked to the PO line), so nothing is ordered twice.
- **A supplier replies twice:** the later reply replaces the earlier one's quotes, with a note; history kept.
- **Large rounds:** hundreds of lines × several suppliers is small; the table pages and searches like open POs.

## 8. Phased PRs

Each PR ships with tests, docs and a browser check, like the rest of Phase 9.

1. **Round, demand and netting dashboard** (read only). Settings, demand upload, netting from open POs + purchase invoices, dashboard tab, demo data. _This alone replaces steps 1–4 of today's sheet._ **Built (D-110)**, with these differences from this plan: demand columns are found by name (as COD reports) rather than through the mapping step; open PO lines now carry their BC location code; one round a day, which a new file replaces; the netting is kept as JSON on the round (no `ordering_round_lines` / `ordering_demand_lines` tables yet); the supplier list moves to PR 2, where it's first used.
2. **Price requests and returned sheets.** RFQ sheet download, Resend email with attachment, returned-sheet upload and mapping, quotes, manual entry. **Built (D-112)**, with these differences: the line ref is a visible first column (a supplier's own copy loses hidden ones); no unit-of-measure or supplier's-own-code column yet (PR 3 checks BC's units of measure); the prices Excel has no SAR column, since conversion comes with comparing in PR 3; the frozen lines are JSON on the round, not `ordering_round_lines`; emails go straight out, not through the job queue (they carry a file). Defaults chosen for Q4, Q7 and Q10 are in D-112.
3. **Compare, allocate, confirm, export.** Allocation rules and flags, one-click moves, confirmations with hash, supplier order sheets, BC PO workbook, carry-over. **Built (D-113)**, with these differences: exchange rates are a setting (USD 3.75 by default), not BC's rates; the allocation is worked out from quotes and choices each time (no `ordering_allocations` rows); carried lines aren't added to tomorrow's demand (the sleeping orders still hold them); "ordered today" lasts until an open PO pull after the BC workbook's download. Defaults chosen for Q5, Q6, Q8, Q9 and Q11 are in D-113.
4. **AI and email replies.** AI reading of PDF/odd-layout quotes (reusing the invoice reader), inbound email or mailbox connection. **Built (D-114)** as a Gmail connection: threads per supplier, returned sheets in replies read in, prices written in an email read by AI (once per message, checked by a person before they count), and drafts (price requests, follow-ups, orders, replies) sent only after a person approves each, in the supplier's thread. Differences: AI reading of PDF/odd-layout quote attachments isn't in yet (they're listed for typing in); Gmail first, Outlook later; Check mail is a button, no push.
5. **Create POs in Business Central.** `purchaseOrders` writer, sandbox first, then production with write permission. **Built (D-116)**: "Create in Business Central" per order or for all, after a confirm step that lists what BC would refuse; claimed, duplicate-checked and created once; status, BC PO number and link per order; the workbook stays for read-only connections. Difference: API v2.0's purchaseOrder has no Your Reference, so the Sawwi ref goes on a Comment line on the order (the workbook keeps Your Reference).

Later: demand straight from BC/Infor, supplier portal page, price history and "price jumped" flags, scheduled rounds (jobs table, D-42), Ask Sawwi actions ("move all Red Sea lines to Gulf Beauty").

## 9. Open questions

1. **Demand source:** is the Aramex/Infor sleeping-orders export the right input for Phase 1, or can BC give us the same lines (sales order lines not shipped)?
2. **Stock:** subtract BC stock on hand from the need, or are sleeping orders already net of stock? Per location?
3. **Open-PO cutoff:** 10 or 30 days (warehouse team)?
4. **Item code sent to suppliers:** main SKU, international barcode or both (Khalid)? Do the client's items keep barcodes in GTIN or Item References?
5. **POs per location:** one BC PO per supplier × location, or one PO per supplier with a location per line?
6. **BC import format:** which layout does their BC team import today (configuration package, Edit in Excel on purchase lines, a partner tool)? A sample file would settle it.
7. **Supplier list:** the same suppliers for every item, or per brand/category? Does any supplier get only part of the sheet?
8. **Ties and preferences:** any preferred supplier per brand that should win a tie or a small price difference?
9. **Reply deadline:** what time of day do they allocate, with or without late suppliers?
10. **Emails:** send from Sawwi (sawwi@sawwiapp.ai with their reply-to), or keep sending from their own mailbox and only upload replies?
11. **Backorders:** when a supplier delivers less than confirmed, should the gap come back automatically (it will, via netting, once the invoice and GRN are in), or does the team want a separate BO list like today's?
12. **Where it runs:** the call proposed building it in Maha's own GitHub/Vercel setup. Is this a Sawwi feature (this plan) or prompts for an in-house build, or both?
13. **Aramex's role:** if Aramex is the courier or 3PL running the Riyadh and Jeddah warehouses, the sleeping-orders export may be Aramex fulfilment's unfulfilled-orders report (perhaps from the Infor WMS Aramex runs) rather than an ERP export. Which report is it, which columns does it have (our SKU or Aramex's, a warehouse or site code), and can Sawwi read it from Aramex directly later? This doesn't change Phase 1: the upload reads columns by name, so either export works once its item and location columns are known.
