import Link from "next/link";
import { ENV_LABEL } from "@/lib/connectors/environment";
import { getWorkspaceMode, listConnections } from "@/lib/connectors/store";
import { isDemoOrg } from "@/lib/demo/demo";
import { getCurrentSession } from "@/lib/saas/session";

// Where the workspace is working (D-104): a strip above every page in Sandbox mode, and a badge in
// the top bar in either mode, once the workspace has a connection. The demo has its own banner.

async function modeFor(): Promise<{ mode: "production" | "sandbox"; other: number } | undefined> {
  const session = await getCurrentSession();
  if (!session || isDemoOrg(session.org.key)) return undefined;
  const [mode, connections] = await Promise.all([getWorkspaceMode(session.org.key), listConnections(session.org.key)]);
  if (connections.length === 0 && mode === "production") return undefined;
  return { mode, other: connections.filter((c) => c.environment !== mode).length };
}

export async function EnvironmentBanner() {
  const m = await modeFor();
  if (!m || m.mode !== "sandbox") return null;
  return (
    <div role="status" className="border-b border-warn/30 bg-warn-soft px-4 py-2 text-center text-xs leading-relaxed text-warn sm:px-8 sm:text-sm">
      <strong>Sandbox mode.</strong> Imports, matching and pushes use your sandbox connections only; nothing reaches your live systems.{" "}
      <Link href="/settings/connections" className="font-medium underline underline-offset-4">
        Switch to Production
      </Link>
    </div>
  );
}

export async function EnvironmentBadge() {
  const m = await modeFor();
  if (!m) return null;
  const sandbox = m.mode === "sandbox";
  return (
    <Link
      href="/settings/connections"
      title={`This workspace is in ${ENV_LABEL[m.mode]} mode. Change it in Settings → Connections.`}
      className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium ${sandbox ? "border-warn/40 bg-warn-soft text-warn" : "border-success/30 bg-success-soft text-success"}`}
    >
      <span aria-hidden className={`size-1.5 rounded-full ${sandbox ? "bg-warn" : "bg-success"}`} />
      {ENV_LABEL[m.mode]}
    </Link>
  );
}
