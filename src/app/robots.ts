import type { MetadataRoute } from "next";
import { appUrl } from "@/lib/site";

const APP_PATHS = ["/api/", "/home", "/inbox", "/dashboard", "/reports", "/automation", "/onboarding", "/templates", "/runs", "/schedules", "/settings", "/admin", "/checkout", "/forgot-password", "/reset-password"];

// The API needs a key, but its description is public (D-131). The longer path wins over "/api/".
const ALLOW = ["/", "/api/v1/openapi.json"];

// Welcomed by name, so nobody has to guess whether AI search and assistants may read the public pages (D-126).
// A crawler that finds its own name ignores the "*" rule, so both carry the same limits.
export const AI_CRAWLERS = [
  "GPTBot", "OAI-SearchBot", "ChatGPT-User", // OpenAI
  "ClaudeBot", "Claude-SearchBot", "Claude-User", // Anthropic
  "Google-Extended", "Applebot", "Applebot-Extended", "Bingbot",
  "PerplexityBot", "Perplexity-User", "DuckAssistBot", "MistralAI-User",
  "Meta-ExternalAgent", "Meta-ExternalFetcher", "Amazonbot", "CCBot",
];

// D-47: public pages are crawlable; the app behind login, the API and the auth flows aren't.
// Preview deployments ask not to be crawled at all.
export default function robots(): MetadataRoute.Robots {
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production") return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: [
      { userAgent: "*", allow: ALLOW, disallow: APP_PATHS },
      { userAgent: AI_CRAWLERS, allow: ALLOW, disallow: APP_PATHS },
    ],
    sitemap: `${appUrl()}/sitemap.xml`,
    host: appUrl(),
  };
}
