import type { Faq } from "./solutions";

// The public automation pages (D-128): one per live automation. Copy says only what Sawwi does today;
// a test checks that every page is a live use case and every live use case has a page.

export type AutomationPage = {
  slug: string;
  /** The use case in lib/automation/use-cases.ts. */
  useCase: string;
  name: string;
  title: string;
  description: string;
  h1: string;
  lede: string;
  /** Demo data only; in public/site. */
  image: { src: string; alt: string };
  steps: { title: string; body: string }[];
  checks: { heading: string; items: string[] };
  /** What it writes, and what it leaves to people. */
  output: { heading: string; paragraphs: string[] };
  faqs: Faq[];
  related: string[];
  updated: string;
};

export const AUTOMATIONS: AutomationPage[] = [
  {
    slug: "purchase-invoice-capture",
    useCase: "purchase-invoices",
    name: "Purchase invoices",
    title: "Purchase invoice capture for Business Central",
    description: "Turn supplier invoice PDFs, scans and phone photos into checked drafts, approve them, then export to Excel or CSV or send them to Business Central.",
    h1: "Purchase invoice capture",
    lede: "Upload your suppliers' invoices and review drafts instead of typing them in. Sawwi reads the supplier, tax number, dates, lines, VAT and totals, checks them, and waits for your approval.",
    image: { src: "/site/purchase-invoices.webp", alt: "The purchase invoice queue in Sawwi, with drafts to review and their checks" },
    steps: [
      { title: "Add the invoices", body: "Upload up to 50 PDFs at a time, including scans and ZATCA e-invoices, or photograph a paper invoice page by page on your phone." },
      { title: "Review the drafts", body: "Each invoice opens with its PDF next to an editable form. Approve one at a time, or several together." },
      { title: "Send them on", body: "Download the approved invoices as Excel or CSV, or send them to Business Central after a confirmation." },
    ],
    checks: {
      heading: "What Sawwi checks before you approve",
      items: ["Lines, VAT and totals add up", "The invoice hasn't been captured before", "The supplier and items exist in Business Central, when it is connected", "The purchase order and goods receipt it belongs to, when Sawwi can find them"],
    },
    output: {
      heading: "What reaches Business Central",
      paragraphs: [
        "An invoice with a confirmed purchase order is written against that order. Any other invoice becomes an unposted purchase invoice. Sawwi never posts: your team does that in Business Central.",
        "Sawwi remembers the supplier and item choices you make, so the next invoice from the same supplier needs fewer corrections.",
      ],
    },
    faqs: [
      { q: "Does AI read the invoices?", a: "Only when needed. Rules read each invoice first. Where they fall short, AI reads the PDF, and its reading is checked and compared with the rules' reading. A person approves every invoice." },
      { q: "Can it read scanned invoices and photos?", a: "Yes. Scanned PDFs work, and on a phone you can photograph an invoice page by page. Invoices Sawwi can't read wait in their own list, to retry or type in." },
      { q: "Do I need Business Central?", a: "No. Without it you can still capture, review and approve invoices, and download them as Excel or CSV. Business Central is the only system Sawwi can send invoices to directly today." },
    ],
    related: ["three-way-match", "supplier-ordering"],
    updated: "2026-12-30",
  },
  {
    slug: "three-way-match",
    useCase: "three-way-match",
    name: "Three-way match",
    title: "Three-way match for Business Central",
    description: "Match supplier invoices to Business Central purchase orders and goods receipts line by line, and see overbilled, unordered and mispriced lines before you pay.",
    h1: "Three-way match: order, receipt and invoice",
    lede: "Know that you ordered it, received it and agreed the price before you pay for it. Sawwi compares every supplier invoice with your purchase orders and goods receipts in Business Central.",
    image: { src: "/site/three-way-match.webp", alt: "The three-way match page in Sawwi, listing supplier invoices with their orders and receipts" },
    steps: [
      { title: "Capture the invoice", body: "Invoices come from Sawwi's purchase invoice capture, so nothing is uploaded twice." },
      { title: "See the match", body: "Sawwi finds the open order and goods receipt for each line, even when the invoice prints no order number." },
      { title: "Fix or confirm", body: "The invoices with problems come first. Open one to correct the link, or confirm that the match is right." },
    ],
    checks: {
      heading: "What it flags",
      items: ["Lines that are on no open purchase order", "More billed than was received", "A price more than 0.5% away from the order", "A goods receipt that belongs to another order", "Items that don't exist in Business Central"],
    },
    output: {
      heading: "After the match",
      paragraphs: ["Once a person has confirmed the match and approved the invoice, Sawwi can write the invoiced quantities and prices to the purchase order in Business Central. It doesn't post the order. Partial deliveries are normal: Sawwi shows how much of the order has arrived."],
    },
    faqs: [
      { q: "What if the supplier doesn't print the order number?", a: "Sawwi suggests an order from the vendor, the items and the quantities received but not yet invoiced. A person confirms the suggestion. You can also type an order number to link it yourself." },
      { q: "Does it work with QuickBooks, Xero or NetSuite?", a: "This page needs Business Central. For the others, use the three-way match reconciliation: it takes orders and invoices from their connectors or from uploaded files." },
    ],
    related: ["purchase-invoice-capture", "supplier-ordering"],
    updated: "2026-12-30",
  },
  {
    slug: "supplier-ordering",
    useCase: "supplier-ordering",
    name: "Supplier ordering",
    title: "Supplier ordering and price comparison",
    description: "Work out what to order, ask suppliers for prices, compare them in one currency, and create the confirmed purchase orders in Business Central.",
    h1: "Supplier ordering, from shortage to purchase order",
    lede: "Turn the orders waiting for stock into confirmed supplier orders. Sawwi takes off what is already on the way, collects prices, and suggests the cheapest valid supplier for each line.",
    image: { src: "/site/supplier-ordering.webp", alt: "Supplier ordering in Sawwi, showing what is left to order for each item and location" },
    steps: [
      { title: "What to order", body: "Upload the orders waiting for stock, or pull open sales orders from Business Central. Sawwi takes off open purchase orders, invoiced goods still on the way, and stock when your file lists it." },
      { title: "Ask for prices", body: "Each supplier gets an Excel sheet to fill in. Upload the sheets that come back, read them from your connected Gmail, or type prices in." },
      { title: "Choose and order", body: "Sawwi compares valid prices in one currency and suggests who gets each line. You can change it, then confirm the orders." },
    ],
    checks: {
      heading: "What the comparison takes into account",
      items: ["Exchange rates you set", "How much each supplier can deliver, splitting a line when needed", "Minimum order quantities", "Prices that have expired", "Lines nobody priced"],
    },
    output: {
      heading: "Where the orders go",
      paragraphs: [
        "Download an order sheet for each supplier, or create the purchase orders in Business Central. Sawwi first shows the company, every order and anything Business Central would refuse, and creates each order once. It doesn't release them.",
        "Emails to suppliers can be drafted by AI from the figures of the round. Each draft waits for a person to approve it before it is sent.",
      ],
    },
    faqs: [
      { q: "Does AI choose the supplier?", a: "No. The lowest valid price wins by rule, and you can move any line to another supplier before you confirm." },
      { q: "Which mailbox can I connect?", a: "Gmail. Each person connects their own. Without it, you can download the sheets and send them yourself." },
      { q: "Do I need Business Central?", a: "Yes. Items are matched to your Business Central item list, and open purchase orders are read from it. The orders can also be downloaded as Excel." },
    ],
    related: ["purchase-invoice-capture", "three-way-match"],
    updated: "2026-12-30",
  },
  {
    slug: "marketplace-settlement-accounting",
    useCase: "marketplace-settlements",
    name: "Marketplace settlements",
    title: "Marketplace settlement journal entries",
    description: "Turn Amazon, Noon and other marketplace settlement reports into one balanced journal each: sales, refunds, fees, VAT and payout, ready to review and post.",
    h1: "Marketplace settlements as journal entries",
    lede: "Upload the settlement report and get a balanced journal, with sales, refunds, fees and the VAT on them on the right accounts and the payout on your clearing account.",
    image: { src: "/site/settlements.webp", alt: "The marketplace settlements page in Sawwi, with one journal for each settlement" },
    steps: [
      { title: "Upload the report", body: "Use Amazon's settlement flat file, or the statement from Noon or another marketplace, as CSV, Excel or PDF." },
      { title: "Map the amounts once", body: "Choose the account for each kind of amount. Sawwi remembers it for your workspace." },
      { title: "Approve the journal", body: "Review one journal for each settlement, then download it as CSV or add it to a Business Central journal." },
    ],
    checks: {
      heading: "What blocks a wrong entry",
      items: ["Amounts that don't add up to the payout", "Amount types Sawwi doesn't know yet", "A settlement that was already captured", "A document number already used in Business Central"],
    },
    output: {
      heading: "What reaches Business Central",
      paragraphs: ["The lines are added unposted to the journal batch you choose, so your team checks and posts them. Settlements in a currency other than your company's local currency can only be downloaded as CSV today."],
    },
    faqs: [
      { q: "Does Sawwi connect to Amazon or Noon?", a: "No. Download the report from Seller Central or the Noon seller portal and upload it." },
      { q: "Is this the same as settlement reconciliation?", a: "No. This books the settlement in your accounts. The reconciliation compares it with your own sales, to find orders that were never paid or were paid short. Sawwi does both." },
    ],
    related: ["cod-remittances", "purchase-invoice-capture"],
    updated: "2026-12-30",
  },
  {
    slug: "cod-remittances",
    useCase: "cod-remittances",
    name: "COD remittances",
    title: "COD remittance posting for couriers",
    description: "Match every parcel in a courier's cash-on-delivery remittance to its sales invoice, flag short or missing cash, and prepare the customer payments.",
    h1: "Cash-on-delivery remittances, applied to invoices",
    lede: "Upload the courier's remittance report. Sawwi finds the invoice for every parcel, applies the cash that was collected, and shows you the parcels that need a decision.",
    image: { src: "/site/cod-remittances.webp", alt: "The COD remittances page in Sawwi, with couriers' remittances and the parcels to check" },
    steps: [
      { title: "Upload the remittance", body: "Reports from Aramex, SMSA, J&T, Quiqup, iMile or another courier work, as CSV, Excel or PDF." },
      { title: "Decide the exceptions", body: "For a parcel with no open invoice, choose whether to keep the cash on account or leave the parcel out." },
      { title: "Approve the batch", body: "Download CSV, or add the payments and the courier's fees to Business Central, unposted." },
    ],
    checks: {
      heading: "What it flags",
      items: ["Less cash collected than the invoice is for", "Parcels that were never invoiced", "Invoices that are already paid", "Parcels remitted twice"],
    },
    output: {
      heading: "What reaches Business Central",
      paragraphs: ["Sawwi prepares one customer payment for each parcel, applied to its invoice, and one journal for the money received, the courier's fees and the VAT on them. Both stay unposted until your team posts them."],
    },
    faqs: [
      { q: "How does Sawwi find the invoice?", a: "By the order reference in the courier's report. It looks for it in the invoice's External Document No., then the invoice number, then the order number in Business Central." },
      { q: "Is this the same as COD reconciliation?", a: "No. This applies the cash to invoices. The reconciliation compares your orders with the courier's deliveries and remittances, to find delivered orders that were never remitted." },
    ],
    related: ["marketplace-settlement-accounting", "purchase-invoice-capture"],
    updated: "2026-12-30",
  },
];

export const automationBySlug = (slug: string) => AUTOMATIONS.find((a) => a.slug === slug);

export const AUTOMATIONS_BASE = "/finance-automation";
