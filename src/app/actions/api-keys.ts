"use server";

import { revalidatePath } from "next/cache";
import { apiBlock } from "@/lib/api/access";
import { createKey, deleteKey, MAX_KEYS, readKeyForm } from "@/lib/api/keys";
import { isDemoOrg } from "@/lib/demo/demo";
import { canManageTeam, getCurrentSession } from "@/lib/saas/session";

// Making and deleting API keys (D-131): owners and admins only, and never in the shared demo store.

export type KeyState = { error?: string; key?: string; name?: string };

async function manager(): Promise<{ orgKey: string; email: string; block: Awaited<ReturnType<typeof apiBlock>> } | { error: string }> {
  const session = await getCurrentSession();
  if (!session) return { error: "Your session has ended. Log in again." };
  if (isDemoOrg(session.org.key)) return { error: "The demo store is shared, so it has no API keys." };
  if (!canManageTeam(session.access)) return { error: "Only owners and admins can manage API keys." };
  return { orgKey: session.org.key, email: session.user.email, block: await apiBlock(session.org) };
}

export async function makeApiKey(_: KeyState, form: FormData): Promise<KeyState> {
  const m = await manager();
  if ("error" in m) return m;
  if (m.block === "suspended") return { error: "This workspace is suspended. Contact support to restore access." };
  if (m.block) return { error: "The API is part of the Growth and Enterprise plans." };
  const x = readKeyForm(form);
  if ("error" in x) return x;
  const key = await createKey(m.orgKey, { ...x, createdBy: m.email });
  if (!key) return { error: `A workspace can have ${MAX_KEYS} keys. Delete one you don't use.` };
  revalidatePath("/settings/developers");
  return { key, name: x.name };
}

/** Works on every plan, so a key can always be stopped. */
export async function removeApiKey(_: KeyState, form: FormData): Promise<KeyState> {
  const m = await manager();
  if ("error" in m) return m;
  await deleteKey(m.orgKey, String(form.get("id") ?? ""));
  revalidatePath("/settings/developers");
  return {};
}
