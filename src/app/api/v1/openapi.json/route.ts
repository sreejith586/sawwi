import { openApi } from "@/lib/api/openapi";
import { appUrl } from "@/lib/site";

/** Open to everyone, also to tools that run in a browser: it describes the API and holds no records. */
export function GET() {
  return Response.json(openApi(appUrl()), { headers: { "access-control-allow-origin": "*", "cache-control": "public, max-age=3600" } });
}
