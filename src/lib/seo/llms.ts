import { TEMPLATES } from "@/lib/templates/catalog";
import { SOLUTIONS } from "./solutions";

// A plain-text summary for AI assistants that look for one (https://llmstxt.org, D-126), made from the
// same texts as the pages. Say only what Sawwi does today.
export function llmsText(origin: string): string {
  return [
    "# Sawwi", "",
    "> Reconciliation and finance automation for e-commerce sellers in the UAE, Saudi Arabia and the GCC.", "",
    "Sawwi matches marketplace settlements, payment gateway, cash-on-delivery and buy-now-pay-later payouts, ERP documents and bank statements against orders and invoices, and lists what is missing, short or duplicated with its value. Files are uploaded as CSV, Excel or PDF, or read through a connector.", "",
    "Matching is done by a rules engine, never by AI. AI helps map columns, writes the summary of a result, reads purchase invoices the rules can't, and drafts supplier emails. A person approves an invoice, order or payment before it leaves Sawwi.", "",
    "Connectors: Shopify, Magento 2 / Adobe Commerce, Microsoft Dynamics 365 Business Central, QuickBooks Online, Xero and Oracle NetSuite. There is no connector for Amazon, Noon, Tabby, Tamara or banks: upload their reports.", "",
    "## Automations", "",
    "- Purchase invoices: supplier invoice PDFs and phone photos become drafts to review, then Excel, CSV or unposted purchase invoices in Business Central",
    "- Three-way match: supplier invoices against Business Central purchase orders and goods receipts, line by line",
    "- Supplier ordering: what to order, price requests by email, supplier choice, and purchase orders created in Business Central",
    "- Marketplace settlements: one balanced journal per settlement, as CSV or unposted lines in Business Central",
    "- Cash-on-delivery remittances: each parcel matched to its invoice, as CSV or unposted customer payments in Business Central", "",
    "## Reconciliation by system", "",
    ...SOLUTIONS.map((s) => `- [${s.name}](${origin}/reconciliation/${s.slug}): ${s.description}`), "",
    "## Reconciliation templates", "",
    ...TEMPLATES.map((t) => `- [${t.title}](${origin}/reconciliation-templates/${t.id}): ${t.summary}`), "",
  ].join("\n");
}
