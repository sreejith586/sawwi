import type { HelpArticle } from "./types";

const updated = "2026-12-30";

export const AUTOMATE: HelpArticle[] = [
  {
    slug: "automation-basics",
    nav: "How automations work",
    title: "How automations work",
    description: "The path every document takes in Sawwi: read, review, approve, then download or send to Business Central. Nothing is posted without a person.",
    intro: "Every automation follows the same path, so once you know one you know them all.",
    who: "Everyone can look. Owners, admins and editors can review, approve and send.",
    where: { label: "Automation", path: "/automation" },
    sections: [
      {
        h2: "From document to entry",
        steps: ["Add the document: upload it, or let it arrive through your [Inbox](inbox).", "Sawwi reads it and drafts the entry.", "Open the draft. A list called **To fix before approving** says what is missing.", "Choose **Approve**.", "Download the result, or choose **Push to Business Central** and confirm."],
      },
      {
        h2: "Nothing is posted for you",
        paras: ["What Sawwi writes to Business Central stays unposted, so your team checks and posts it there. Before anything is written, Sawwi shows what it will create and asks you to confirm."],
      },
      { h2: "Undo an approval", paras: ["Until an entry has been sent, **Withdraw approval** puts it back to review."] },
      {
        h2: "Other accounting systems",
        paras: ["Business Central is the only system Sawwi writes to today. For any other, choose **No ERP: CSV download only** and import the file yourself."],
      },
    ],
    related: ["purchase-invoices", "connect-business-central", "inbox"],
    updated,
  },
  {
    slug: "purchase-invoices",
    nav: "Purchase invoices",
    title: "Capture supplier invoices",
    description: "Upload supplier invoices as PDFs or phone photos, review what Sawwi read, approve them, then download or send them to Business Central.",
    intro: "Sawwi reads your suppliers' invoices into drafts, checks them and waits for your approval.",
    who: "Everyone can look. Owners, admins and editors can add, change and approve.",
    where: { label: "Purchase invoices", path: "/automation/purchase-invoices" },
    image: { src: "/site/purchase-invoices.webp", alt: "The purchase invoice list, with drafts to review and their checks" },
    sections: [
      {
        h2: "Add invoices",
        paras: ["Drop the PDFs on the box, or click to choose. Put one invoice in each PDF. You can add up to 50 at a time, each under 10 MB. On a phone you can photograph a paper invoice page by page."],
      },
      {
        h2: "Review a draft",
        steps: ["Open the invoice. The PDF is on the left and the form on the right.", "Check the supplier, number, dates, lines, VAT and totals.", "Pick the Business Central vendor and items if Sawwi didn't find them. It remembers your choice for next time.", "Look at **GRN and purchase order**, and confirm or correct the suggested match.", "Choose **Save and approve**."],
      },
      {
        h2: "The lists",
        table: {
          head: ["List", "What is in it"],
          rows: [
            ["To review", "Read, and waiting for a person"],
            ["Failed", "Sawwi couldn't read it, or Business Central refused it. Retry, or type it in from the PDF."],
            ["Approved", "Ready to download or send"],
            ["In ERP", "Already in Business Central"],
          ],
        },
      },
      {
        h2: "Send them to Business Central",
        paras: ["Choose the company under **Push to**, select the approved invoices and push them. An invoice with a confirmed purchase order is written against that order. Any other becomes an unposted purchase invoice."],
        note: "Sawwi refuses to send an invoice that is already in Business Central.",
      },
    ],
    faqs: [
      { q: "The reading is wrong. What can I do?", a: "Correct the form and save, or choose **Read again with AI**. You check the new reading before you approve." },
      { q: "Can several invoices be in one PDF?", a: "No. Split the PDF first, with one invoice in each file." },
    ],
    related: ["three-way-match", "automation-basics", "connect-business-central"],
    updated,
  },
  {
    slug: "three-way-match",
    nav: "Three-way match",
    title: "Match invoices to orders and receipts",
    description: "Check supplier invoices line by line against the purchase orders and goods receipts in Business Central before you pay.",
    intro: "This page checks every captured invoice against what you ordered and what you received. Lines with a problem come first.",
    who: "Everyone can look. Owners, admins and editors can match and confirm.",
    where: { label: "Three-way match", path: "/automation/three-way-match" },
    image: { src: "/site/three-way-match.webp", alt: "The three-way match page, listing supplier invoices with their orders and receipts" },
    sections: [
      { h2: "Before you start", paras: ["[Connect Business Central](connect-business-central), then choose it under **Push to** on the Purchase invoices page. Upload invoices there too: they appear here by themselves."] },
      {
        h2: "What it flags",
        bullets: ["a line that is on no open purchase order", "more billed than was received", "a price that differs from the order", "a receipt that belongs to another order"],
      },
      { h2: "Fix a match", steps: ["Open the invoice.", "Under **GRN and purchase order**, type the receipt number or the order number and choose **Pull**, or choose **Search all again**.", "Check each line, then choose **Confirm this match**."] },
      { h2: "Match again", paras: ["When orders or receipts have changed in Business Central, choose **Match again** to read them anew."] },
      { h2: "See all open orders", paras: ["Under **Open purchase orders**, choose a connection and **Pull open POs**. This works with Business Central, QuickBooks Online, Xero and NetSuite. You see what is ordered, received and still to be invoiced, and can download it."] },
    ],
    faqs: [{ q: "I don't use Business Central. Can I still do a three-way match?", a: "Yes, as a reconciliation. Choose the three-way match under [Templates](choose-a-template) and add the orders, receipts and invoices as files or from your connection." }],
    related: ["purchase-invoices", "supplier-ordering"],
    updated,
  },
  {
    slug: "supplier-ordering",
    nav: "Supplier ordering",
    title: "Order from suppliers",
    description: "Work out what to order, ask suppliers for prices, choose the best offer for each line, and create the purchase orders in Business Central.",
    intro: "Supplier ordering turns orders that wait for stock into confirmed purchase orders, in four steps.",
    who: "Everyone can look. Owners, admins and editors can work on a round.",
    where: { label: "Supplier ordering", path: "/automation/supplier-ordering" },
    image: { src: "/site/supplier-ordering.webp", alt: "Supplier ordering, showing what is left to order for each item and location" },
    sections: [
      {
        h2: "1. What to order",
        steps: ["Choose **Pull open sales orders**, or upload an Excel or CSV file of the orders waiting for stock. Sawwi calls these sleeping orders.", "Choose **Pull open POs**, so that goods already on order are taken off.", "Check the list. It shows what is left to order for each item and location."],
        paras: ["**Settings** on this step says how far back to count open orders, whether to take off stock, and which location names belong together."],
      },
      {
        h2: "2. Ask for prices",
        paras: ["Add your suppliers once, with their email address and vendor number. Choose **Ask suppliers for prices**. Each gets an Excel sheet with the lines to price. You can send it:"],
        bullets: ["from your own Gmail: choose **Draft price requests**, read each draft, then **Approve and send**", "from Sawwi, by email", "yourself: download the sheet and choose **Sent it myself**"],
      },
      { h2: "3. Pick suppliers", paras: ["Add the replies: upload the returned sheets, read them from your mail, or type prices in. Sawwi compares valid prices in one currency, with the exchange rates you set, and suggests the lowest for each line. You can move any line to another supplier. Then confirm the orders."] },
      { h2: "4. Send orders", paras: ["Send each supplier their order. Then choose **Create in Business Central**: Sawwi checks every order first and shows you what it will create. Or download the Business Central file and import it there."] },
    ],
    faqs: [
      { q: "Is this on every plan?", a: "On every plan except Free. On Free you can still open and finish the ones you have. See [Pricing](/pricing)." },
      { q: "I marked a request as sent by mistake.", a: "Choose **Undo sent**. This works until the supplier's reply has been added." },
      { q: "A supplier replied late.", a: "You can still add the reply. The comparison updates." },
      { q: "An order says \"Changed: confirm again\".", a: "Somebody moved a line after it was confirmed. Check the order and confirm it once more." },
    ],
    related: ["connect-gmail", "connect-business-central", "three-way-match"],
    updated,
  },
  {
    slug: "marketplace-settlements",
    nav: "Marketplace settlements",
    title: "Book marketplace settlements",
    description: "Turn an Amazon, Noon or other marketplace settlement report into one balanced journal, then download it or add it to Business Central.",
    intro: "Upload a settlement report and Sawwi drafts one journal: sales, refunds, fees and VAT on their accounts, and the payout on yours.",
    who: "Everyone can look. Owners, admins and editors can add, change and approve.",
    where: { label: "Settlements", path: "/automation/settlements" },
    image: { src: "/site/settlements.webp", alt: "The marketplace settlements page, with one journal for each settlement" },
    sections: [
      { h2: "Set your accounts once", paras: ["Open **Accounts and posting**. Choose where entries go under **Push to**, then an account for each kind of amount and for the payout. Say whether your sales include VAT. Choose **Save accounts**."] },
      { h2: "Add a report", paras: ["Drop the report on the box: Amazon's settlement flat file, or a statement from Noon or another marketplace, as CSV, Excel or PDF, up to 25 MB."] },
      { h2: "Review and approve", steps: ["Open the settlement.", "If an amount type says **Classify**, choose what it is. Sawwi remembers it for that marketplace.", "Check that debits and credits are equal and that the total is the payout.", "Choose **Save and approve**."] },
      { h2: "Send it on", paras: ["Choose **Download CSV**, or **Push to Business Central** to add the lines, unposted, to the journal batch you chose."] },
    ],
    faqs: [
      { q: "Is this on every plan?", a: "On every plan except Free. On Free you can still open and finish the ones you have. See [Pricing](/pricing)." },
      { q: "Is this the same as reconciling a settlement?", a: "No. This books the settlement. To find orders the marketplace didn't pay, run a settlement [reconciliation](run-a-reconciliation)." },
      { q: "Can I send a settlement in another currency?", a: "Only settlements in your company's local currency can go to Business Central. Download the others as CSV." },
    ],
    related: ["cod-remittances", "automation-basics"],
    updated,
  },
  {
    slug: "cod-remittances",
    nav: "COD remittances",
    title: "Apply cash-on-delivery remittances",
    description: "Match each parcel in a courier's cash-on-delivery report to its invoice, decide the exceptions, and prepare the customer payments.",
    intro: "Upload the courier's remittance report. Sawwi finds the invoice for each parcel and shows you the ones that need a decision.",
    who: "Everyone can look. Owners, admins and editors can add, decide and approve.",
    where: { label: "COD remittances", path: "/automation/cod" },
    image: { src: "/site/cod-remittances.webp", alt: "The COD remittances page, with couriers' remittances and the parcels to check" },
    sections: [
      { h2: "Set your accounts once", paras: ["Open **Accounts and batches**. Choose where entries go, the bank the courier pays into, the accounts for fees, VAT on fees and courier clearing, and the two batches. Choose the customer to use for cash with no invoice."] },
      { h2: "Add a report", paras: ["Drop the courier's file on the box, as CSV, Excel or PDF, up to 25 MB. It needs the tracking number (AWB), your order reference, the cash collected, the fee and the net amount."] },
      {
        h2: "Decide the exceptions",
        paras: ["For each parcel with a problem, choose under **Cash goes**:"],
        bullets: ["**Apply to invoice**: the cash pays the invoice shown", "**On account**: the cash is kept on the customer's account", "**Leave out**: the parcel isn't booked"],
      },
      { h2: "Approve and send", paras: ["Choose **Save and approve**. Then download the CSV, or push to Business Central. Sawwi adds one payment for each parcel and one journal for the money received and the fees, all unposted."] },
    ],
    faqs: [
      { q: "Is this on every plan?", a: "On every plan except Free. On Free you can still open and finish the ones you have. See [Pricing](/pricing)." },
      { q: "Sawwi didn't find an invoice that exists.", a: "Sawwi looks for the courier's order reference in the invoice's External Document No., its number and its order number. If you've added it since, choose **Match invoices again** under **Accounts and batches**." },
    ],
    related: ["marketplace-settlements", "automation-basics"],
    updated,
  },
];
