import { appUrl } from "@/lib/site";
import type { Faq } from "./solutions";

// Structured data for search engines (D-47): what Sawwi is, page breadcrumbs, and FAQs where a
// page has them. Facts only: no ratings, reviews or offers we don't make.

const abs = (path: string) => `${appUrl()}${path === "/" ? "" : path}`;

export function softwareApplication(description: string, offers?: { name: string; price: number; url: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Sawwi",
    url: abs("/"),
    applicationCategory: "BusinessApplication",
    applicationSubCategory: "Reconciliation software",
    operatingSystem: "Web browser",
    description,
    areaServed: ["AE", "SA", "KW", "QA", "BH", "OM"],
    ...(offers && { offers: offers.map((o) => ({ "@type": "Offer", name: o.name, price: o.price, priceCurrency: "AED", url: abs(o.url) })) }),
  };
}

export function faqPage(faqs: Faq[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };
}

export function breadcrumbs(items: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.name, item: abs(it.path) })),
  };
}

/** Safe inside a <script> tag: no "</script>" or HTML comment can close it early. */
export const jsonLdString = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c");

/** A help article. */
export function techArticle(a: { title: string; description: string; path: string; updated: string }) {
  return {
    "@context": "https://schema.org",
    "@type": "TechArticle",
    headline: a.title,
    description: a.description,
    dateModified: a.updated,
    inLanguage: "en",
    mainEntityOfPage: abs(a.path),
    publisher: { "@type": "Organization", name: "Sawwi", url: abs("/") },
  };
}
