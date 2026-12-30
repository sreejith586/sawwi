"use server";

import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { COMPANY } from "@/lib/company";
import { allowContact, contactEmail, readContact, spamCheck, type ContactState } from "@/lib/contact";
import { sendEmail } from "@/lib/email/send";

/** Emails the contact form's message to the owner (D-129). If it can't go, the visitor is told and keeps their text. */
export async function sendContact(_: ContactState, form: FormData): Promise<ContactState> {
  const { fields, error } = readContact(form);
  if (error) return { error, fields };
  const spam = spamCheck(fields, form.get("seconds"));
  if (spam) {
    console.log(`Contact form refused: ${spam.reason}`);
    return { error: spam.error, fields };
  }
  const failed = `We couldn't send your message. Please try again, or write to ${COMPANY.email}.`;
  try {
    const ip = ((await headers()).get("x-forwarded-for") ?? "").split(",")[0].trim();
    if (!(await allowContact(ip))) return { error: `Too many messages for now. Please try again in an hour, or write to ${COMPANY.email}.`, fields };
    const sent = await sendEmail(contactEmail(fields, randomUUID()));
    // Without an email key a deployment only logs the envelope: that isn't sent.
    if (sent.via === "log" && process.env.VERCEL) return { error: failed, fields };
    return { ok: true };
  } catch (e) {
    console.error("Contact form failed:", e instanceof Error ? e.message : e);
    return { error: failed, fields };
  }
}
