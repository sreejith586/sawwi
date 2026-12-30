/** One searchable part of the help centre: an article's introduction, or one of its headings with the text below it. */
export type HelpEntry = { slug: string; article: string; id?: string; heading?: string; text: string };
export type HelpHit = { href: string; article: string; heading?: string; excerpt: string };

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[’]/g, "'");
const flat = (s: string) => norm(s).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const FILLER = new Set(["a", "an", "the", "to", "of", "in", "on", "for", "is", "it", "i", "do", "does", "can", "how", "my", "what", "with", "and", "or", "new", "not", "has", "have", "are", "you", "me", "we", "why", "where", "when"]);

/** Words people type for things the help centre calls by another name. */
const SAME: Record<string, string> = { user: "team", member: "team", colleague: "team", people: "team", staff: "team", vendor: "supplier", login: "sign", logon: "sign", po: "order", grn: "receipt", subscription: "plan", price: "plan", dynamics: "central", outlook: "gmail", mail: "email", adobe: "magento", quickbook: "quickbooks", courier: "cod", delete: "deleted", export: "download" };

const stem = (w: string) => (w.length > 4 ? w.replace(/(ies|es|s|al|e|y)$/, "") : w.length > 3 ? w.replace(/s$/, "") : w);

/** The entries that fit best, at most three from one article. Rare words count for more than common ones. */
export function searchHelp(entries: HelpEntry[], query: string, limit = 8): HelpHit[] {
  const words = flat(query).split(" ").filter((w) => w && !FILLER.has(w));
  if (!words.length) return [];
  const terms = words.map((w) => { const x = SAME[w.replace(/s$/, "")]; return x && x !== w ? [stem(w), stem(x)] : [stem(w)]; });
  const parts = entries.map((e) => ({ e, article: " " + flat(e.article), heading: " " + flat(e.heading ?? ""), text: " " + flat(e.text) }));
  const has = (s: string, term: string[]) => term.some((w) => s.includes(" " + w));
  const weight = terms.map((t) => Math.log(1 + parts.length / (1 + parts.filter((p) => has(p.article, t) || has(p.heading, t) || has(p.text, t)).length)));
  const hits = parts.flatMap(({ e, article, heading, text }, at) => {
    let score = 0, found = 0;
    terms.forEach((t, i) => {
      const s = (has(article, t) ? (e.heading ? 4 : 7) : 0) + (has(heading, t) ? 6 : 0) + (has(text, t) ? (e.heading ? 1 : 3) : 0);
      if (s) found++;
      score += s * weight[i];
    });
    return found ? [{ e, at, score: score * (found / terms.length) ** 2 }] : [];
  }).sort((a, b) => b.score - a.score || a.at - b.at);
  const seen = new Map<string, number>();
  return hits.filter(({ e }) => { const n = seen.get(e.slug) ?? 0; seen.set(e.slug, n + 1); return n < 3; }).slice(0, limit)
    .map(({ e }) => ({ href: `/help/${e.slug}${e.id ? `#${e.id}` : ""}`, article: e.article, heading: e.heading, excerpt: excerpt(e.text, terms.flat()) }));
}

function excerpt(text: string, stems: string[]) {
  const low = text.toLowerCase();
  const found = stems.map((w) => low.indexOf(w)).filter((i) => i >= 0);
  const at = found.length ? Math.min(...found) : 0;
  const from = at < 60 ? 0 : text.indexOf(" ", at - 50) + 1;
  const cut = text.slice(from, from + 130);
  const more = from + 130 < text.length;
  return (from ? "… " : "") + (more ? cut.slice(0, cut.lastIndexOf(" ")) + " …" : cut);
}
