import { demoConnectionId } from "@/lib/connectors/mock";
import { DEMO_GMAIL_ADDRESS } from "@/lib/connectors/mock/gmail";
import { liveDeps, openConnection } from "@/lib/connectors/service";
import { personalConnection } from "@/lib/connectors/store";
import type { ConnectorDeps } from "@/lib/connectors/types";
import { isDemoOrg } from "@/lib/demo/demo";

// The signed-in user's own mailbox (D-115): the demo's mock for the demo's visitor, else the Gmail
// they connected themselves. Nobody else's mailbox is ever opened, admins included (D-121).

export class InboxError extends Error {}

export type MailSource = { connectionId: string; address: string; demo: boolean };

export async function mailSource(orgKey: string, userId: string | null): Promise<MailSource | null> {
  if (isDemoOrg(orgKey)) return { connectionId: demoConnectionId("gmail"), address: DEMO_GMAIL_ADDRESS, demo: true };
  const c = userId ? await personalConnection(orgKey, userId, "gmail") : undefined;
  return c ? { connectionId: c.id, address: c.accountLabel, demo: false } : null;
}

export const NO_INBOX = "You haven't connected your Gmail. Connect it in Settings → Connections.";

/** Opens this user's mailbox, or throws `fail(message)` (InboxError by default) when they haven't connected one. */
export async function openMailbox(orgKey: string, userId: string | null, deps?: ConnectorDeps, fail: (message: string) => Error = (m) => new InboxError(m), noMailbox = NO_INBOX) {
  const source = await mailSource(orgKey, userId);
  if (!source) throw fail(noMailbox);
  const c = await openConnection(orgKey, source.connectionId, deps ?? liveDeps, userId);
  if (!c.connector.mailbox) throw fail("That connection isn't a mailbox.");
  return { source, box: c.connector.mailbox, credentials: c.credentials as Record<string, string>, deps: c.deps };
}
