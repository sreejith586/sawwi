"use client";

import { useActionState, useRef } from "react";
import { sendContact } from "@/app/actions/contact";
import { buttonClass } from "@/components/ui";
import type { ContactState } from "@/lib/contact";

const input = "mt-1.5 w-full rounded-lg border border-border bg-surface px-3 text-sm outline-none transition-colors focus:border-foreground/40";

export function ContactForm({ max }: { max: { name: number; email: number; company: number; message: number } }) {
  const opened = useRef(0);
  const [state, action, pending] = useActionState<ContactState, FormData>(sendContact, {});
  const v = state.fields;
  if (state.ok)
    return (
      <p role="status" className="rounded-xl bg-success-soft px-4 py-3 text-success">
        Thank you. Your message is on its way, and we&apos;ll reply by email.
      </p>
    );
  return (
    <form
      // How long the form was open, for the spam filter: measured here, sent with the form.
      ref={(el) => {
        if (el && !opened.current) opened.current = performance.now();
      }}
      action={(form) => {
        form.set("seconds", ((performance.now() - opened.current) / 1000).toFixed(1));
        action(form);
      }}
      data-clarity-mask="True"
      className="space-y-4"
    >
      {state.error && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      )}
      <label className="block text-sm font-medium">
        Your name
        <input name="name" autoComplete="name" required maxLength={max.name} defaultValue={v?.name} className={`${input} h-10`} />
      </label>
      <label className="block text-sm font-medium">
        Work email
        <input name="email" type="email" autoComplete="email" required maxLength={max.email} defaultValue={v?.email} className={`${input} h-10`} />
      </label>
      <label className="block text-sm font-medium">
        Company (optional)
        <input name="company" autoComplete="organization" maxLength={max.company} defaultValue={v?.company} className={`${input} h-10`} />
      </label>
      <label className="block text-sm font-medium">
        Message
        <textarea name="message" required rows={6} maxLength={max.message} defaultValue={v?.message} className={`${input} py-2`} />
      </label>
      <button type="submit" disabled={pending} className={`${buttonClass("primary")} h-10 px-5`}>
        {pending ? "Sending…" : "Send message"}
      </button>
    </form>
  );
}
