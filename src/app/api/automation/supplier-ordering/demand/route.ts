import { isDemoOrg } from "@/lib/demo/demo";
import { captureDemand, MAX_DEMAND_BYTES, OrderingError } from "@/lib/automation/supplier-ordering/service";
import { getCurrentSession, runBlocker } from "@/lib/saas/session";

// The day's demand file in (D-110): one multipart file, Excel or CSV, at most 4 MB (under
// Vercel's request limit, so no Blob detour is needed for an export of this size).
export const maxDuration = 60;

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session) return Response.json({ error: "Log in again." }, { status: 401 });
  if (isDemoOrg(session.org.key)) return Response.json({ error: "Uploads are off in the live demo. Load the sample file instead, or sign up to use your own." }, { status: 403 });
  const blocked = await runBlocker("automation");
  if (blocked) return Response.json({ error: blocked.message }, { status: 403 });
  const form = await request.formData().catch(() => undefined);
  const file = form?.get("file");
  if (!(file instanceof File)) return Response.json({ error: "Choose the sleeping orders file to upload." }, { status: 400 });
  if (file.size > MAX_DEMAND_BYTES) return Response.json({ error: "The file is over 4 MB. Save it as CSV, or upload it in parts." }, { status: 413 });
  try {
    const round = await captureDemand(session.org.key, session.user.id, { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }, form?.get("date"));
    return Response.json({ roundId: round.id });
  } catch (error) {
    if (!(error instanceof OrderingError)) console.error("Supplier ordering demand upload failed", error);
    return Response.json({ error: error instanceof OrderingError ? error.message : `${file.name}: Sawwi couldn't read this file.` }, { status: 400 });
  }
}
