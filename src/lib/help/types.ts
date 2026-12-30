/**
 * The help centre's articles (D-130). Text may use **bold** for the words on a button or field and
 * [words](slug) to link to another article (or [words](/path) to another page). Nothing else: a small
 * parser reads it, not Markdown.
 */
export type HelpSection = {
  h2: string;
  paras?: string[];
  steps?: string[];
  bullets?: string[];
  table?: { head: string[]; rows: string[][] };
  /** A point people miss, shown in a box. */
  note?: string;
};

export type HelpArticle = {
  slug: string;
  /** Short name for the menu: the screen's own name where the article is about one. */
  nav: string;
  title: string;
  /** For search engines and the lists. At most 160 characters. */
  description: string;
  intro: string;
  /** Who can do what the article describes. */
  who: string;
  where?: { label: string; path?: string };
  /** Demo data only. */
  image?: { src: string; alt: string };
  sections: HelpSection[];
  faqs?: { q: string; a: string }[];
  related: string[];
  updated: string;
};

export type HelpGroup = { title: string; description: string; articles: HelpArticle[] };
