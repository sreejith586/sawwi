import { csvChunks, csvFileName } from "@/lib/connectors/open-pos";
import { getPull } from "@/lib/connectors/open-pos-store";
import { getCurrentSession } from "@/lib/saas/session";

// A finished pull as CSV (D-103), streamed a few thousand lines at a time.
export async function GET(_request: Request, ctx: RouteContext<"/api/open-pos/[id]/export">) {
  const { id } = await ctx.params;
  const session = await getCurrentSession();
  if (!session) return Response.json({ error: "Log in again." }, { status: 401 });
  const pull = await getPull(session.org.key, id);
  if (!pull || pull.status !== "done") return Response.json({ error: "Pull the open purchase orders again." }, { status: 404 });
  const chunks = csvChunks(id);
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await chunks.next();
      if (next.done) controller.close();
      else controller.enqueue(encoder.encode(next.value));
    },
  });
  return new Response(body, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${csvFileName()}"`, "Cache-Control": "no-store" },
  });
}
