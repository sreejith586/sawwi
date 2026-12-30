import type { MetadataRoute } from "next";
import { PUBLIC_PAGES } from "@/lib/seo/pages";
import { appUrl } from "@/lib/site";

// D-47, D-126: every public page with the day its text last changed. The app behind login isn't listed.
export default function sitemap(): MetadataRoute.Sitemap {
  const base = appUrl();
  return PUBLIC_PAGES.map((p) => ({ url: `${base}${p.path}`, lastModified: p.updated, ...(p.images ? { images: p.images.map((src) => `${base}${src}`) } : {}) }));
}
