import { existsSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PUBLIC_PAGES } from "@/lib/seo/pages";
import { APP_HELP, helpFor } from "./app-links";
import { HELP_ARTICLES, headingId, helpArticle, helpEntries } from "./index";
import { searchHelp } from "./search";

const texts = (a: (typeof HELP_ARTICLES)[number]) => [
  a.intro,
  ...a.sections.flatMap((s) => [...(s.paras ?? []), ...(s.steps ?? []), ...(s.bullets ?? []), ...(s.table?.rows.flat() ?? []), s.note ?? ""]),
  ...(a.faqs ?? []).map((f) => f.a),
];

describe("help centre (D-130)", () => {
  it("has unique addresses, texts that fit, pictures that exist and one heading per address", () => {
    expect(new Set(HELP_ARTICLES.map((a) => a.slug)).size).toBe(HELP_ARTICLES.length);
    for (const a of HELP_ARTICLES) {
      expect(["manual", "search.json"], a.slug).not.toContain(a.slug);
      expect(`${a.title} · Sawwi`.length, a.slug).toBeLessThanOrEqual(65);
      expect(a.description.length, a.slug).toBeLessThanOrEqual(160);
      if (a.image) expect(existsSync(`public${a.image.src}`), a.image.src).toBe(true);
      const ids = a.sections.map((s) => headingId(s.h2));
      expect(new Set(ids).size, a.slug).toBe(ids.length);
    }
  });

  it("links only to pages that exist, with every mark closed", () => {
    const pages = new Set(PUBLIC_PAGES.map((p) => p.path));
    for (const a of HELP_ARTICLES) {
      for (const r of a.related) expect(helpArticle(r), `${a.slug} → ${r}`).toBeDefined();
      for (const t of texts(a)) {
        expect((t.match(/\*\*/g) ?? []).length % 2, t).toBe(0);
        for (const [, to] of t.matchAll(/\]\(([^)]+)\)/g)) expect(to.startsWith("/") ? pages.has(to.split("#")[0]) : Boolean(helpArticle(to)), `${a.slug} → ${to}`).toBe(true);
      }
    }
  });

  it("every screen of the app has its article", () => {
    const pages = (dir: string, path = ""): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? pages(`${dir}/${e.name}`, `${path}/${e.name}`) : e.name === "page.tsx" ? [path] : []));
    const screens = pages("src/app/(app)").filter((p) => !p.startsWith("/admin"));
    expect(screens.length).toBeGreaterThan(15);
    for (const p of screens) expect(helpFor(p.replace("[id]", "abc")), p).not.toBe("/help");
    for (const slug of Object.values(APP_HELP)) expect(helpArticle(slug), slug).toBeDefined();
    expect(helpFor("/runs/abc")).toBe("/help/read-a-report");
    expect(helpFor("/automation/cod/abc")).toBe("/help/cod-remittances");
    expect(helpFor("/admin")).toBe("/help");
  });

  it("finds articles by the words people use", () => {
    const top = (q: string) => searchHelp(helpEntries(), q).map((h) => h.href.split("#")[0]);
    for (const [q, slug] of [
      ["invite a colleague", "team-and-access"],
      ["forgot password", "sign-in-and-password"],
      ["cancel subscription", "plan-and-billing"],
      ["connect shopify", "connect-shopify"],
      ["upload vendor invoice", "purchase-invoices"],
      ["missing email", "inbox"],
      ["delete my data", "your-data"],
    ])
      expect(top(q).slice(0, 3), q).toContain(`/help/${slug}`);
    expect(top("xyzzy")).toEqual([]);
  });
});
