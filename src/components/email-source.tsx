import Link from "next/link";
import { LocalTime } from "@/components/local-time";
import { emailSourceOf } from "@/lib/inbox/inbox";

/**
 * "Came in by email" on a record made from an email in someone's Inbox (D-121): sender, subject and
 * date for everyone in the workspace, and "Open in your Inbox" for the mailbox's owner only.
 */
export async function EmailSource({ orgKey, userId, destination, recordId }: { orgKey: string; userId: string | null; destination: string; recordId: string }) {
  const src = await emailSourceOf(orgKey, userId, destination, recordId);
  if (!src) return null;
  return (
    <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-border bg-surface px-3 py-2 text-xs text-muted">
      <span aria-hidden>✉</span>
      <span>
        {src.linked ? "Discussed by email" : src.auto ? "Came in by email, sent here by Sawwi" : "Came in by email"}: <span className="text-foreground">{src.subject || "(no subject)"}</span> from {src.fromName ? `${src.fromName} <${src.from}>` : src.from}, <LocalTime iso={src.sentAt} />
      </span>
      {src.href && (
        <Link href={src.href} className="text-brand underline underline-offset-2">
          Open in your Inbox
        </Link>
      )}
    </p>
  );
}
