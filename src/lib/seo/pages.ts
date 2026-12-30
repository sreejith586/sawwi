import { DEVELOPERS_UPDATED } from "@/lib/api/catalog";
import { HELP_ARTICLES, HELP_UPDATED } from "@/lib/help";
import { TEMPLATES } from "@/lib/templates/catalog";
import { AUTOMATIONS, AUTOMATIONS_BASE } from "./automations";
import { LEGAL_UPDATED } from "./legal";
import { SOLUTIONS } from "./solutions";

// Every public page search engines should list, with the day its text last changed (D-126).
// The sitemap is made from this list. Change a date only when the page's text changes.

const SOLUTIONS_UPDATED = "2026-11-08";
const CATALOGUE_UPDATED = "2026-11-08";
/** Pages edited since then. */
const EDITED: Record<string, string> = { "magento-2": "2026-12-30", "dynamics-365-business-central": "2026-12-30", bank: "2026-12-30" };

const solutionDate = (slug: string) => EDITED[slug] ?? SOLUTIONS_UPDATED;

export const PUBLIC_PAGES: { path: string; updated: string; images?: string[] }[] = [
  { path: "", updated: "2026-12-30" },
  { path: "/reconciliation", updated: SOLUTIONS_UPDATED },
  ...SOLUTIONS.map((s) => ({ path: `/reconciliation/${s.slug}`, updated: solutionDate(s.slug) })),
  { path: AUTOMATIONS_BASE, updated: AUTOMATIONS.map((a) => a.updated).sort().at(-1)! },
  ...AUTOMATIONS.map((a) => ({ path: `${AUTOMATIONS_BASE}/${a.slug}`, updated: a.updated, images: [a.image.src] })),
  { path: "/reconciliation-templates", updated: CATALOGUE_UPDATED },
  ...TEMPLATES.map((t) => ({ path: `/reconciliation-templates/${t.id}`, updated: CATALOGUE_UPDATED })),
  { path: "/help", updated: HELP_UPDATED },
  { path: "/help/manual", updated: HELP_UPDATED },
  ...HELP_ARTICLES.map((a) => ({ path: `/help/${a.slug}`, updated: a.updated, images: a.image && [a.image.src] })),
  { path: "/developers", updated: DEVELOPERS_UPDATED },
  { path: "/developers/reference", updated: DEVELOPERS_UPDATED },
  { path: "/pricing", updated: "2026-12-30" },
  { path: "/contact", updated: "2026-12-30" },
  { path: "/privacy", updated: LEGAL_UPDATED },
  { path: "/terms", updated: LEGAL_UPDATED },
  { path: "/signup", updated: SOLUTIONS_UPDATED },
  { path: "/login", updated: SOLUTIONS_UPDATED },
];
