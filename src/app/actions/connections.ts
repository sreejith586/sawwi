"use server";

import { refresh } from "next/cache";
import { connectorsEnabled } from "@/lib/connectors/crypto";
import { connectorById } from "@/lib/connectors/registry";
import { addConnection } from "@/lib/connectors/service";
import { isEnvironment } from "@/lib/connectors/environment";
import { deleteConnection, getConnection, setConnectionEnvironment, setWorkspaceMode } from "@/lib/connectors/store";
import { ConnectorError } from "@/lib/connectors/types";
import { isDemoOrg } from "@/lib/demo/demo";
import { blockFor } from "@/lib/saas/limits";
import { canManageTeam, getCurrentSession } from "@/lib/saas/session";

// Connections hold credentials to other systems, so only owners and admins add or
// remove them (D-28). The token is tested, encrypted and never sent back to the browser.

export type ConnectionActionState = { error?: string; added?: string };

export async function addConnectionAction(_prev: ConnectionActionState, form: FormData): Promise<ConnectionActionState> {
  const session = await getCurrentSession();
  if (!session || !canManageTeam(session.access)) return { error: "Only workspace owners and admins can add connections." };
  if (session.org.status === "suspended") return { error: "This workspace is suspended." };
  if (isDemoOrg(session.org.key)) return { error: "The live demo uses its built-in sources only." };
  if (!connectorsEnabled()) return { error: "Connections aren't switched on for this server yet (SAWWI_CONNECTOR_KEYS)." };
  const provider = String(form.get("provider") ?? "");
  const connector = connectorById(provider);
  if (!connector) return { error: "Pick a source." };
  const overPlan = await blockFor(session.org, "connector");
  if (overPlan) return { error: overPlan.message };
  const input = Object.fromEntries(connector.fields.map((f) => [f.key, String(form.get(f.key) ?? "")]));
  try {
    const c = await addConnection(session.org.key, provider, input, session.user.id);
    refresh();
    return { added: c.accountLabel };
  } catch (error) {
    if (error instanceof ConnectorError) return { error: error.message };
    return { error: `Couldn't reach ${connector.label}. Check the details and try again.` };
  }
}

export async function removeConnectionAction(id: string) {
  const session = await getCurrentSession();
  if (!session || isDemoOrg(session.org.key)) return;
  const c = await getConnection(session.org.key, id);
  if (!c) return;
  // A personal mailbox (D-115): its owner disconnects it; an owner or admin can too (someone leaving the team).
  if (!(canManageTeam(session.access) || (c.ownerUserId && c.ownerUserId === session.user.id))) return;
  await deleteConnection(session.org.key, id);
  refresh();
}

/** Switches the workspace between Sandbox and Production (D-104): which connections every import and push uses. */
export async function setWorkspaceModeAction(mode: string): Promise<{ error?: string }> {
  const session = await getCurrentSession();
  if (!session || !canManageTeam(session.access)) return { error: "Only workspace owners and admins can switch between Sandbox and Production." };
  if (isDemoOrg(session.org.key)) return { error: "The live demo always uses its sandbox sources." };
  if (!isEnvironment(mode)) return { error: "Pick Sandbox or Production." };
  await setWorkspaceMode(session.org.key, mode, session.user.id);
  refresh();
  return {};
}

/** Marks one connection as sandbox or production (D-104), when Sawwi guessed wrong. */
export async function setConnectionEnvironmentAction(id: string, environment: string): Promise<{ error?: string }> {
  const session = await getCurrentSession();
  if (!session || !canManageTeam(session.access) || isDemoOrg(session.org.key)) return { error: "Only workspace owners and admins can change this." };
  if (!isEnvironment(environment) || !(await getConnection(session.org.key, id))) return { error: "That connection no longer exists." };
  await setConnectionEnvironment(session.org.key, id, environment);
  refresh();
  return {};
}
