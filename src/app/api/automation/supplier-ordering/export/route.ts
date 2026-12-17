import { exportPrices, exportRfq } from "@/lib/automation/supplier-ordering/pricing";
import { exportNeeds } from "@/lib/automation/supplier-ordering/service";
import { getCurrentSession } from "@/lib/saas/session";

// Supplier ordering's Excel downloads (D-109 "Excel at every step"). Viewers can download.
//   ?round=<id>&step=needs   → Needs_<date>[_R<n>].xlsx (step 1, D-110)
//   ?rfq=<id>&step=rfq       → RFQ_<date>[_R<n>]_<vendor no.>-<short name>.xlsx (step 2, D-112)
//   ?round=<id>&step=prices  → Prices_<date>[_R<n>].xlsx (step 2, D-112)
export async function GET(request: Request) {
  const session = await getCurrentSession();
  if (!session) return Response.json({ error: "Log in again." }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const step = params.get("step") ?? "needs";
  const orgKey = session.org.key;
  const out =
    step === "needs"
      ? await exportNeeds(orgKey, params.get("round") ?? "")
      : step === "rfq"
        ? await exportRfq(orgKey, params.get("rfq") ?? "")
        : step === "prices"
          ? await exportPrices(orgKey, params.get("round") ?? "")
          : null;
  if (out === null) return Response.json({ error: "That download comes with a later step." }, { status: 404 });
  if (!out) return Response.json({ error: "That round or price request no longer exists." }, { status: 404 });
  return new Response(out.data, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${out.name}"`,
      "Cache-Control": "no-store",
    },
  });
}
