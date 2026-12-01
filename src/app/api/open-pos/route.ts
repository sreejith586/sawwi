import { startPull } from "@/lib/connectors/open-pos";
import { ConnectorError } from "@/lib/connectors/types";
import { getCurrentSession, runBlocker } from "@/lib/saas/session";

// "Pull open POs" (D-103): starts a pull of every open purchase order line of an ERP connection.
// The browser then calls POST /api/open-pos/{id} until it's done.
export async function POST(request: Request) {
  const blocked = await runBlocker("work");
  if (blocked) return Response.json({ error: blocked.message }, { status: 403 });
  const session = (await getCurrentSession())!;
  const body = (await request.json().catch(() => ({}))) as { connectionId?: unknown };
  const connectionId = typeof body.connectionId === "string" ? body.connectionId : "";
  try {
    const pull = await startPull(session.org.key, connectionId, session.user.id);
    return Response.json({ pull: { id: pull.id, status: pull.status, lines: pull.lines } });
  } catch (error) {
    if (error instanceof ConnectorError) return Response.json({ error: error.message }, { status: 400 });
    throw error;
  }
}
