import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { InboxIcon } from "@/components/icons";
import { inboxView, openThread, type InboxFilter } from "@/lib/inbox/inbox";
import { isDemoOrg } from "@/lib/demo/demo";
import { canRun, getCurrentSession } from "@/lib/saas/session";
import { InboxWorkspace } from "./inbox";
import { LoadingState, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Inbox" };
export const maxDuration = 60;

// The Inbox (D-121): the signed-in user's own mailbox (D-115), only the email about the workspace's
// work. Threads, where each email and file goes, replies and Approve and send; what didn't come in;
// Find an email; the pull log; rules.

type Params = Promise<{ thread?: string; filter?: string; tab?: string }>;

async function Inbox({ searchParams }: { searchParams: Params }) {
  await connection();
  const session = await getCurrentSession();
  if (!session) return null;
  const { thread, filter, tab } = await searchParams;
  const orgKey = session.org.key;
  if (thread) await openThread(orgKey, session.user.id, thread);
  const f: InboxFilter = filter === "unread" || filter === "to_send" || filter === "possible" ? filter : "all";
  const view = await inboxView(orgKey, session.user.id, { threadId: thread, filter: f });
  const aiDrafts = isDemoOrg(orgKey) ? "demo" : process.env.ANTHROPIC_API_KEY ? "on" : "off";
  return <InboxWorkspace view={view} filter={f} tab={tab === "missed" || tab === "find" || tab === "log" || tab === "rules" ? tab : "threads"} aiDrafts={aiDrafts} canEdit={canRun(session.access)} />;
}

export default function InboxPage({ searchParams }: { searchParams: Params }) {
  return (
    <div>
      <PageHeader
        icon={<InboxIcon className="size-5" />}
        title="Inbox"
        description={
          <>
            Your own mailbox&apos;s work email, in one place: suppliers&apos; invoices, quotes and replies, couriers&apos; remittances, marketplaces&apos; settlements, and drafts waiting for you to approve and send. Each file can go straight to its automation. Only email from known senders, in threads Sawwi sent, naming its refs, or matching your rules is fetched; nothing else in your mailbox is read.
          </>
        }
      />
      <Suspense fallback={<LoadingState label="Loading your Inbox…" />}>
        <Inbox searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
