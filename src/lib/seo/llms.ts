import { RESOURCES } from "@/lib/api/catalog";
import { HELP_ARTICLES } from "@/lib/help";
import { COMPANY } from "@/lib/company";
import { PLANS, priceText } from "@/lib/saas/plans";
import { TEMPLATES } from "@/lib/templates/catalog";
import { AUTOMATIONS, AUTOMATIONS_BASE } from "./automations";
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
    "## Plans", "",
    ...PLANS.filter((p) => p.public).map((p) => `- ${p.name}: ${p.monthly === null ? p.price : `${priceText(p, "month")} or ${priceText(p, "year")}`}. ${p.features.join(", ")}.`), "",
    `A new workspace starts with a free trial, without a card. When it ends, the workspace moves to the Free plan. Details: [Pricing](${origin}/pricing).`, "",
    "## Automations", "",
    ...AUTOMATIONS.map((a) => `- [${a.name}](${origin}${AUTOMATIONS_BASE}/${a.slug}): ${a.description}`), "",
    "## Reconciliation by system", "",
    ...SOLUTIONS.map((s) => `- [${s.name}](${origin}/reconciliation/${s.slug}): ${s.description}`), "",
    "## Reconciliation templates", "",
    ...TEMPLATES.map((t) => `- [${t.title}](${origin}/reconciliation-templates/${t.id}): ${t.summary}`), "",
    "## Help", "",
    ...HELP_ARTICLES.map((a) => `- [${a.title}](${origin}/help/${a.slug}): ${a.description}`), "",
    "## Developers", "",
    `A read-only REST API gives a workspace its own ${RESOURCES.map((r) => r.title.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())).join(", ")}. It needs a key that a workspace owner or admin makes. It is part of the Growth and Enterprise plans and of the free trial.`, "",
    `- [Getting started](${origin}/developers): keys, pages, limits, errors and code examples`,
    `- [API reference](${origin}/developers/reference): every address, filter and field`,
    `- [OpenAPI file](${origin}/api/v1/openapi.json)`, "",
    "## Company", "",
    `Sawwi is a product of ${COMPANY.legalName}, a company in the United Arab Emirates.`, "",
    `- [Contact](${origin}/contact): ask a question or talk about the Enterprise plan`,
    `- [Privacy policy](${origin}/privacy)`,
    `- [Terms of service](${origin}/terms)`, "",
  ].join("\n");
}
