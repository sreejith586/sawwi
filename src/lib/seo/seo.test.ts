import { HELP_ARTICLES } from "@/lib/help";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONNECTORS } from "@/lib/connectors/registry";
import { slotFit } from "@/lib/connectors/slot-fit";
import { TEMPLATES } from "@/lib/templates/catalog";
import robots, { AI_CRAWLERS } from "@/app/robots";
import { GET as llms } from "@/app/llms.txt/route";
import { INDEXNOW_KEY } from "@/lib/site";
import sitemap from "@/app/sitemap";
import { CONNECTOR_COVERAGE, connectorsFor } from "./coverage";
import { faqPage, jsonLdString } from "./jsonld";
import { USE_CASES } from "@/lib/automation/use-cases";
import { AUTOMATIONS, AUTOMATIONS_BASE } from "./automations";
import { SOLUTIONS } from "./solutions";

describe("SEO pages (D-47)", () => {
  it("only claims connectors that have a report for that template's slot", () => {
    for (const [connectorId, templates] of Object.entries(CONNECTOR_COVERAGE)) {
      const connector = CONNECTORS.find((c) => c.id === connectorId);
      expect(connector, connectorId).toBeDefined();
      for (const [templateId, slots] of Object.entries(templates)) {
        const template = TEMPLATES.find((t) => t.id === templateId);
        expect(template, templateId).toBeDefined();
        for (const [slotKey, reportId] of Object.entries(slots)) {
          expect(template!.sources.some((s) => s.key === slotKey), `${templateId}/${slotKey}`).toBe(true);
          const report = connector!.reports.find((r) => r.id === reportId);
          expect(report, `${connectorId}:${reportId}`).toBeDefined();
          expect(slotFit(report!.slots, templateId, slotKey), `${connectorId}:${reportId} → ${templateId}/${slotKey}`).toBeGreaterThan(0);
        }
      }
    }
    expect(connectorsFor(TEMPLATES.find((t) => t.id === "p2p-three-way-match")!).map((c) => c.id)).toEqual(["business-central", "quickbooks", "xero", "netsuite"]);
  });

  it("every page points at real templates, unique slugs, and short enough titles", () => {
    const slugs = new Set<string>();
    for (const s of SOLUTIONS) {
      expect(slugs.has(s.slug)).toBe(false);
      slugs.add(s.slug);
      for (const id of s.templates) expect(TEMPLATES.some((t) => t.id === id), `${s.slug}: ${id}`).toBe(true);
      for (const r of s.related) expect(SOLUTIONS.some((o) => o.slug === r), `${s.slug} → ${r}`).toBe(true);
      expect(`${s.title} · Sawwi`.length, s.slug).toBeLessThanOrEqual(65);
      expect(s.description.length, s.slug).toBeLessThanOrEqual(160);
      expect(s.faqs.length).toBeGreaterThan(0);
      expect(new Set(s.templates).size, `${s.slug}: a template listed twice`).toBe(s.templates.length);
      if (s.dataIn.connector) {
        expect(Object.keys(CONNECTOR_COVERAGE)).toContain(s.dataIn.connector);
        // A connector's page lists every template its connector fills.
        for (const id of Object.keys(CONNECTOR_COVERAGE[s.dataIn.connector])) expect(s.templates, `${s.slug} should list ${id}`).toContain(id);
      }
    }
    // The ones the brief named.
    for (const slug of ["magento-2", "dynamics-365-business-central", "shopify", "amazon-settlement", "noon-settlement", "bank", "payment-gateway", "cash-on-delivery", "bnpl"]) expect(slugs).toContain(slug);
  });

  it("keeps every template's summary short enough for its page description", () => {
    for (const t of TEMPLATES) expect(t.summary.length, t.id).toBeLessThanOrEqual(160);
  });

  it("never claims reviews, ratings or customers", () => {
    const text = JSON.stringify(SOLUTIONS).toLowerCase();
    for (const word of ["review", "rating", "trusted by", "customers love", "testimonial", "award"]) {
      // "review" appears only as "listed for review"/"to review": no reviews of Sawwi.
      if (word === "review") expect(text).not.toMatch(/\breviews\b|\breviewed by\b/);
      else expect(text).not.toContain(word);
    }
  });

  it("lists every public page in the sitemap on sawwiapp.ai, and keeps the app out of robots", () => {
    const urls = sitemap().map((u) => u.url);
    expect(urls).toContain("https://sawwiapp.ai/reconciliation/magento-2");
    expect(urls).toContain("https://sawwiapp.ai/reconciliation/dynamics-365-business-central");
    expect(urls.filter((u) => u.includes("/reconciliation-templates/"))).toHaveLength(TEMPLATES.length);
    expect(urls.every((u) => u.startsWith("https://sawwiapp.ai"))).toBe(true);
    const r = robots();
    expect(r.sitemap).toBe("https://sawwiapp.ai/sitemap.xml");
    expect(JSON.stringify(r.rules)).toContain("/runs");
  });

  it("escapes JSON-LD so it can't close its script tag", () => {
    const out = jsonLdString(faqPage([{ q: "</script><b>", a: "x" }]));
    expect(out).not.toContain("</script>");
    expect(JSON.parse(out).mainEntity[0].name).toBe("</script><b>");
  });

  it("dates every sitemap page, and none in the future", () => {
    const pages = sitemap();
    expect(new Set(pages.map((p) => p.url)).size).toBe(pages.length);
    for (const p of pages) {
      expect(p.lastModified, p.url).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(new Date(p.lastModified!).getTime()).toBeLessThanOrEqual(Date.now());
    }
  });

  it("gives AI crawlers the same limits as everyone, covering the whole app", () => {
    const rules = robots().rules as { userAgent: string | string[]; disallow: string[] }[];
    expect(rules).toHaveLength(2);
    expect(rules[1].userAgent).toEqual(AI_CRAWLERS);
    expect(rules[1].disallow).toEqual(rules[0].disallow);
    for (const path of ["/inbox", "/automation", "/dashboard", "/settings"]) expect(rules[0].disallow).toContain(path);
    // robots.txt matches by prefix: no rule may hide a public page.
    for (const { url } of sitemap()) for (const d of rules[0].disallow) expect(new URL(url).pathname.startsWith(d), `${url} blocked by ${d}`).toBe(false);
  });

  it("llms.txt links only to pages in the sitemap", async () => {
    const res = llms();
    expect(res.headers.get("content-type")).toContain("text/plain");
    const links = [...(await res.text()).matchAll(/\]\((https:[^)]+)\)/g)].map((m) => m[1]);
    const urls = new Set(sitemap().map((u) => u.url));
    expect(links.length).toBe(AUTOMATIONS.length + SOLUTIONS.length + TEMPLATES.length + HELP_ARTICLES.length + 4 + 3);
    // The OpenAPI file isn't a page, so it isn't in the sitemap.
    for (const l of links) expect(urls.has(l) || l.endsWith("/api/v1/openapi.json"), l).toBe(true);
  });

  it("only calls a connector read-only when it can't create documents", () => {
    for (const s of SOLUTIONS) {
      const c = CONNECTORS.find((x) => x.id === s.dataIn.connector);
      if (c) expect(Boolean(s.dataIn.writes), s.slug).toBe(Boolean(c.purchaseOrders));
    }
  });

  it("has one page for every live automation, with a picture and text that fits (D-128)", () => {
    expect(AUTOMATIONS.map((a) => a.useCase).sort()).toEqual(USE_CASES.filter((u) => u.status === "live").map((u) => u.id).sort());
    const urls = sitemap().map((u) => u.url);
    for (const a of AUTOMATIONS) {
      expect(`${a.title} · Sawwi`.length, a.slug).toBeLessThanOrEqual(65);
      expect(a.description.length, a.slug).toBeLessThanOrEqual(160);
      expect(urls).toContain(`https://sawwiapp.ai${AUTOMATIONS_BASE}/${a.slug}`);
      expect(existsSync(`public${a.image.src}`), a.image.src).toBe(true);
      for (const r of a.related) expect(AUTOMATIONS.some((o) => o.slug === r), `${a.slug} → ${r}`).toBe(true);
    }
  });

  it("the IndexNow key file matches the key", () => {
    expect(existsSync(`public/${INDEXNOW_KEY}.txt`)).toBe(true);
    expect(readFileSync(`public/${INDEXNOW_KEY}.txt`, "utf8").trim()).toBe(INDEXNOW_KEY);
  });
});
