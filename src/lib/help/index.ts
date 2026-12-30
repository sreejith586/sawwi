import { ACCOUNT } from "./account";
import { AUTOMATE } from "./automate";
import { CONNECT } from "./connect";
import { RECONCILE } from "./reconcile";
import type { HelpEntry } from "./search";
import { START } from "./start";
import type { HelpArticle, HelpGroup } from "./types";
import { WORK } from "./work";

// The help centre (D-130), in menu order. It is long: client components get the parts they need as props.
export const HELP_GROUPS: HelpGroup[] = [
  { title: "Getting started", description: "What Sawwi does, and how to set it up.", articles: START },
  { title: "Reconcile", description: "Compare files and find what is missing or wrong.", articles: RECONCILE },
  { title: "Automate", description: "Turn documents into entries you approve.", articles: AUTOMATE },
  { title: "Inbox, assistant and reports", description: "Email, questions and figures.", articles: WORK },
  { title: "Connections", description: "Let Sawwi read from your systems.", articles: CONNECT },
  { title: "Account and problems", description: "Team, plan, email, data and quick fixes.", articles: ACCOUNT },
];

export const HELP_ARTICLES: HelpArticle[] = HELP_GROUPS.flatMap((g) => g.articles);
export const helpArticle = (slug: string) => HELP_ARTICLES.find((a) => a.slug === slug);

export const HELP_UPDATED = HELP_ARTICLES.map((a) => a.updated).sort().at(-1)!;

/** Address of a heading on its page: "Set the rules" → set-the-rules. */
export const headingId = (h: string) => h.toLowerCase().replace(/['"]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Text without the marks for bold and links. */
export const plain = (t: string) => t.replace(/\*\*/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");

/** Everything the search box looks through: each article's introduction, headings and questions. */
export const helpEntries = (): HelpEntry[] =>
  HELP_ARTICLES.flatMap((a) => [
    { slug: a.slug, article: a.title, text: plain(`${a.intro} ${a.description}`) },
    ...a.sections.map((s) => ({ slug: a.slug, article: a.title, id: headingId(s.h2), heading: s.h2, text: plain([...(s.paras ?? []), ...(s.steps ?? []), ...(s.bullets ?? []), ...(s.table?.rows.map((r) => r.join(": ")) ?? []), s.note ?? ""].filter(Boolean).join(" ")) })),
    ...(a.faqs ?? []).map((f) => ({ slug: a.slug, article: a.title, id: "questions", heading: plain(f.q), text: plain(f.a) })),
  ]);
