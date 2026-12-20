import { mimeOf, readReport } from "@/lib/agent/reports";
import { getCurrentSession } from "@/lib/saas/session";

// A file the chat agent made (D-122): only for the workspace and person who asked for it.

export async function GET(request: Request, { params }: { params: Promise<{ file: string }> }) {
  const session = await getCurrentSession();
  if (!session) return new Response("Log in again.", { status: 401 });
  const { file } = await params;
  const found = await readReport(session.org.key, session.user.id, file);
  if (!found) return new Response("That file is gone (they're kept for 7 days) or isn't yours. Ask the assistant to make it again.", { status: 404 });
  const asked = new URL(request.url).searchParams.get("name") ?? "";
  const name = (asked.replace(/[^\p{L}\p{N}._-]+/gu, "-").slice(0, 80) || "report").replace(/\.(xlsx|csv|pdf)$/i, "") + `.${found.ext}`;
  const ascii = name.replace(/[^\x20-\x7e]/g, "_");
  return new Response(new Uint8Array(found.body), {
    headers: { "Content-Type": mimeOf(found.ext), "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`, "Cache-Control": "private, no-store" },
  });
}
