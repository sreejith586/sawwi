import { llmsText } from "@/lib/seo/llms";
import { appUrl } from "@/lib/site";

export function GET() {
  return new Response(llmsText(appUrl()), { headers: { "content-type": "text/plain; charset=utf-8" } });
}
