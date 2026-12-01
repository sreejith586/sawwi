import { ingestIntoRun } from "@/lib/connectors/open-pos";
import { ConnectorError } from "@/lib/connectors/types";
import { getOwnedRun } from "@/lib/runs/access";
import { RunInputError } from "@/lib/runs/engine";
import { buildRunView } from "@/lib/runs/view";
import { runBlocker } from "@/lib/saas/session";

// Puts a finished "Pull open POs" (D-103) into a run slot as its file, like an upload. It's new
// work on a run, so it goes through runBlocker() like importing a report does.
export const maxDuration = 120;

export async function POST(request: Request, ctx: RouteContext<"/api/runs/[id]/open-pos">) {
  const { id } = await ctx.params;
  const owned = await getOwnedRun(id);
  if (!owned) return Response.json({ error: "Run not found." }, { status: 404 });
  const blocked = await runBlocker("work");
  if (blocked) return Response.json({ error: blocked.message }, { status: 403 });

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const str = (k: string) => (typeof body[k] === "string" ? (body[k] as string) : "");
  try {
    const { rows } = await ingestIntoRun(owned.run, str("slot"), str("pullId"), { countries: owned.profile.countries });
    return Response.json({ view: await buildRunView(id), rows });
  } catch (error) {
    if (error instanceof ConnectorError || error instanceof RunInputError) {
      return Response.json({ error: error.message, view: await buildRunView(id) }, { status: 400 });
    }
    throw error;
  }
}
