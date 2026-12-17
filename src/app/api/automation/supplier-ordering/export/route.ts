import { exportAllocation, exportBc, exportOrder, exportOrders } from "@/lib/automation/supplier-ordering/orders";
import { exportPrices, exportRfq } from "@/lib/automation/supplier-ordering/pricing";
import { OrderingError } from "@/lib/automation/supplier-ordering/service";
import { exportNeeds } from "@/lib/automation/supplier-ordering/service";
import { getCurrentSession } from "@/lib/saas/session";

// Supplier ordering's Excel downloads (D-109 "Excel at every step"). Viewers can download.
//   ?round=<id>&step=needs   → Needs_<date>[_R<n>].xlsx (step 1, D-110)
//   ?rfq=<id>&step=rfq       → RFQ_<date>[_R<n>]_<vendor no.>-<short name>.xlsx (step 2, D-112)
//   ?round=<id>&step=prices  → Prices_<date>[_R<n>].xlsx (step 2, D-112)
//   ?round=<id>&step=allocation → Allocation_<date>[_R<n>].xlsx (step 3, D-113)
//   ?order=<id>&step=po      → PO_<date>[_R<n>]_<vendor no.>-<short name>_<location>.xlsx (step 4)
//   ?round=<id>&step=orders  → Orders_<date>[_R<n>].xlsx (step 4)
//   ?round=<id>&step=bc      → BC-PO_<date>[_R<n>].xlsx (step 4; confirmed orders only)
export async function GET(request: Request) {
  const session = await getCurrentSession();
  if (!session) return Response.json({ error: "Log in again." }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const step = params.get("step") ?? "needs";
  const orgKey = session.org.key;
  let out;
  try {
    out = await pick(step, orgKey, params);
  } catch (error) {
    if (error instanceof OrderingError) return Response.json({ error: error.message }, { status: 409 });
    throw error;
  }
  if (out === null) return Response.json({ error: "That download comes with a later step." }, { status: 404 });
  if (!out) return Response.json({ error: "That round, order or price request no longer exists." }, { status: 404 });
  return new Response(out.data, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${out.name}"`,
      "Cache-Control": "no-store",
    },
  });
}

async function pick(step: string, orgKey: string, params: URLSearchParams) {
  const round = params.get("round") ?? "";
  if (step === "needs") return exportNeeds(orgKey, round);
  if (step === "rfq") return exportRfq(orgKey, params.get("rfq") ?? "");
  if (step === "prices") return exportPrices(orgKey, round);
  if (step === "allocation") return exportAllocation(orgKey, round);
  if (step === "po") return exportOrder(orgKey, params.get("order") ?? "");
  if (step === "orders") return exportOrders(orgKey, round);
  if (step === "bc") return exportBc(orgKey, round);
  return null;
}
