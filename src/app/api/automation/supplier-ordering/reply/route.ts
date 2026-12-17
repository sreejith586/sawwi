import { isDemoOrg } from "@/lib/demo/demo";
import { captureReply } from "@/lib/automation/supplier-ordering/pricing";
import { MAX_DEMAND_BYTES, OrderingError } from "@/lib/automation/supplier-ordering/service";
import { getCurrentSession, runBlocker } from "@/lib/saas/session";

// A supplier's returned price-request sheet (D-112): one multipart file (xlsx or CSV, ≤ 4 MB),
// the round, and optionally the price request it belongs to (Upload reply on a supplier's row).
// Without one, the sheet's line refs say whose it is.
export const maxDuration = 60;

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session) return Response.json({ error: "Log in again." }, { status: 401 });
  if (isDemoOrg(session.org.key)) return Response.json({ error: "Uploads are off in the live demo. Load the sample replies instead." }, { status: 403 });
  const blocked = await runBlocker("work");
  if (blocked) return Response.json({ error: blocked.message }, { status: 403 });
  const form = await request.formData().catch(() => undefined);
  const file = form?.get("file");
  const round = form?.get("round");
  const rfq = form?.get("rfq");
  if (!(file instanceof File) || typeof round !== "string") return Response.json({ error: "Choose the supplier's returned sheet to upload." }, { status: 400 });
  if (file.size > MAX_DEMAND_BYTES) return Response.json({ error: "The file is over 4 MB." }, { status: 413 });
  try {
    const r = await captureReply(session.org.key, round, { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }, typeof rfq === "string" && rfq ? rfq : undefined);
    return Response.json({ supplier: r.rfq.name, priced: r.priced, lines: r.lines, unmatched: r.unmatched, noPrice: r.noPrice, replaced: r.replaced });
  } catch (error) {
    if (!(error instanceof OrderingError)) console.error("Supplier ordering reply upload failed", error);
    return Response.json({ error: error instanceof OrderingError ? error.message : `${file.name}: Sawwi couldn't read this file.` }, { status: 400 });
  }
}
