import { exportNeeds } from "@/lib/automation/supplier-ordering/service";
import { getCurrentSession } from "@/lib/saas/session";

// Step 1's Excel (D-109, D-110): ?round=<id>&step=needs → Needs_<date>[_R<n>].xlsx. Viewers can download.
export async function GET(request: Request) {
  const session = await getCurrentSession();
  if (!session) return Response.json({ error: "Log in again." }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const step = params.get("step") ?? "needs";
  if (step !== "needs") return Response.json({ error: "That download comes with a later step." }, { status: 404 });
  const out = await exportNeeds(session.org.key, params.get("round") ?? "");
  if (!out) return Response.json({ error: "That round no longer exists." }, { status: 404 });
  return new Response(out.data, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${out.name}"`,
      "Cache-Control": "no-store",
    },
  });
}
