import { createHash } from "node:crypto";
import { COMPANY } from "@/lib/company";
import type { OutgoingEmail } from "@/lib/email/send";
import { countResetRequests, recordResetRequest } from "@/lib/saas/reset-store";

// The public contact form (D-129): what is accepted, the spam filter, how often, and the email it becomes.
// Nothing is stored except hashed counters for the limits.

export type ContactFields = { name: string; email: string; company: string; message: string };
export type ContactState = { ok?: boolean; error?: string; fields?: ContactFields };

export const CONTACT_MAX: Record<keyof ContactFields, number> = { name: 100, email: 200, company: 120, message: 3000 };

const line = (v: unknown) => (typeof v === "string" ? v : "").replace(/\s+/g, " ").trim();

export function readContact(form: FormData): { fields: ContactFields; error?: string } {
  const message = form.get("message");
  const fields: ContactFields = {
    name: line(form.get("name")),
    email: line(form.get("email")),
    company: line(form.get("company")),
    message: (typeof message === "string" ? message : "").replace(/\r\n?/g, "\n").trim(),
  };
  const error = !fields.name
    ? "Enter your name."
    : !/^[^\s@<>|,;"]+@[^\s@<>|,;"]+\.[^\s@<>|,;"]{2,}$/.test(fields.email)
      ? "Enter a valid email address, so we can reply."
      : !fields.message
        ? "Write a short message."
        : (Object.keys(CONTACT_MAX) as (keyof ContactFields)[]).some((k) => fields[k].length > CONTACT_MAX[k])
          ? "That's too long. Please shorten it."
          : undefined;
  return { fields, error };
}

// A web address with http or www, or a plain one with a page after it. "Booking.com" alone is a company name.
const LINK = /https?:\/\/|\bwww\.|\b[a-z0-9-]+\.[a-z]{2,}\/\S/i;
const MAX_LINKS = 2;
const MIN_SECONDS = 3;

/** Refuses messages that look automatic, always telling the sender what to change. `reason` is for the server log. */
export function spamCheck(f: ContactFields, seconds: unknown): { reason: string; error: string } | null {
  if (LINK.test(f.name)) return { reason: "link in name", error: "Please enter only your name, without a web address." };
  if (LINK.test(f.company)) return { reason: "link in company", error: "Please enter only your company's name, without a web address." };
  if (/<a\s[^>]*href|\[url\b/i.test(f.message)) return { reason: "link code", error: "Please write your message as plain text, without link code." };
  if ((f.message.match(/https?:\/\/|(?<!\/)\bwww\./gi) ?? []).length > MAX_LINKS) return { reason: "many links", error: `Please keep your message to ${MAX_LINKS} web links at most.` };
  // Programs that post without opening the page don't run its script, so they send no time.
  const open = typeof seconds === "string" && seconds.trim() ? Number(seconds) : NaN;
  if (!Number.isFinite(open)) return { reason: "no time", error: `We couldn't send this from your browser. Please write to ${COMPANY.email} instead.` };
  if (open < MIN_SECONDS) return { reason: "too fast", error: "That was very quick. Please check your message, then send it again." };
  return null;
}

export const CONTACT_LIMITS = { perVisitor: 5, all: 60, windowMs: 60 * 60_000 };
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/**
 * Counts one message and says whether it may go. The counters share password reset's table (D-46), which is
 * pruned daily; the prefixes keep the two apart.
 */
export async function allowContact(ip: string, now = new Date()): Promise<boolean> {
  const visitor = sha256(`contact-ip:${ip || "unknown"}`);
  const everyone = sha256("contact:all");
  const since = new Date(now.getTime() - CONTACT_LIMITS.windowMs);
  if ((await countResetRequests("ip", visitor, since)) >= CONTACT_LIMITS.perVisitor) return false;
  if ((await countResetRequests("email", everyone, since)) >= CONTACT_LIMITS.all) return false;
  await recordResetRequest(everyone, visitor, now);
  return true;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function contactEmail(f: ContactFields, id: string): OutgoingEmail {
  const facts = [`Name: ${f.name}`, `Email: ${f.email}`, `Company: ${f.company || "not given"}`];
  return {
    to: COMPANY.email,
    replyTo: f.email,
    subject: `Sawwi contact form: ${f.name}`,
    text: [...facts, "", f.message].join("\n"),
    html: `<p>${facts.map(esc).join("<br>")}</p><p style="white-space:pre-wrap">${esc(f.message)}</p>`,
    idempotencyKey: `contact:${id}`,
  };
}
