import { helpEntries } from "@/lib/help";

/** The texts the help search looks through; the page asks for them when someone uses the search box. */
export function GET() {
  return Response.json(helpEntries(), { headers: { "Cache-Control": "public, max-age=3600", "X-Robots-Tag": "noindex" } });
}
