import { stepPull } from "@/lib/connectors/open-pos";
import { getPull, queryLines, summarise, type LineFilter } from "@/lib/connectors/open-pos-store";
import { ConnectorError } from "@/lib/connectors/types";
import { canRun, getCurrentSession } from "@/lib/saas/session";

// One step of a pull (D-103): reads pages for up to ~20 seconds, saves them, and says how far it
// got. Called again until the status isn't "running".
export const maxDuration = 60;

export async function POST(_request: Request, ctx: RouteContext<"/api/open-pos/[id]">) {
  const { id } = await ctx.params;
  const session = await getCurrentSession();
  if (!session) return Response.json({ error: "Log in again." }, { status: 401 });
  if (!canRun(session.access)) return Response.json({ error: "Viewers can't pull purchase orders." }, { status: 403 });
  try {
    const pull = await stepPull(session.org.key, id);
    return Response.json({ pull: { id: pull.id, status: pull.status, lines: pull.lines, error: pull.error } });
  } catch (error) {
    if (error instanceof ConnectorError) return Response.json({ error: error.message }, { status: 404 });
    throw error;
  }
}

const FILTERS: LineFilter[] = ["all", "to_invoice", "to_receive"];

// A page of a finished pull's lines: ?q= searches PO, vendor and item; ?filter=, ?offset=.
export async function GET(request: Request, ctx: RouteContext<"/api/open-pos/[id]">) {
  const { id } = await ctx.params;
  const session = await getCurrentSession();
  if (!session) return Response.json({ error: "Log in again." }, { status: 401 });
  const pull = await getPull(session.org.key, id);
  if (!pull || pull.status !== "done") return Response.json({ error: "Pull the open purchase orders again." }, { status: 404 });
  const params = new URL(request.url).searchParams;
  const filter = FILTERS.find((f) => f === params.get("filter")) ?? "all";
  const offset = Number(params.get("offset")) || 0;
  const [page, summary] = await Promise.all([queryLines(id, { q: params.get("q") ?? "", filter, offset, limit: 50 }), params.get("summary") ? summarise(id) : undefined]);
  return Response.json({ ...page, offset, summary }, { headers: { "Cache-Control": "no-store" } });
}
