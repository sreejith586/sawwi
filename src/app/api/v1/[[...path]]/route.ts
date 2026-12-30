import { problem, serveApi } from "@/lib/api/serve";

/** The customer API (D-131). What it gives out is in src/lib/api/catalog.ts; the documentation is at /developers. */
export async function GET(request: Request, { params }: RouteContext<"/api/v1/[[...path]]">) {
  return serveApi(request, (await params).path ?? []);
}

const readOnly = async () => problem("method_not_allowed", "The API only reads. Use GET", { allow: "GET, HEAD" });
export { readOnly as POST, readOnly as PUT, readOnly as PATCH, readOnly as DELETE };
