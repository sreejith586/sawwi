import { getCurrentSession } from "@/lib/saas/session";
import { parseReportQuery, renderReportFile, ReportNotFound } from "@/lib/reports/run";

// A report from the Reports section (D-125) as Excel, CSV or PDF, for the signed-in workspace. Read-only,
// so every member can download, viewers included. Made fresh on each request; nothing is stored.

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getCurrentSession();
  if (!session) return new Response("Log in again.", { status: 401 });
  const { id } = await params;
  try {
    const f = await renderReportFile(session.org.key, session.user.id, parseReportQuery(id, new URL(request.url).searchParams));
    const ascii = f.fileName.replace(/[^\x20-\x7e]/g, "_");
    return new Response(new Uint8Array(f.body), {
      headers: { "Content-Type": f.mime, "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.fileName)}`, "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    if (e instanceof ReportNotFound) return new Response(e.message, { status: 404 });
    throw e;
  }
}
