import Link from "next/link";
import { JsonLd } from "@/components/marketing/json-ld";
import { Breadcrumbs } from "@/components/marketing/page-bits";
import { COMPANY } from "@/lib/company";
import { CONTACT_MAX } from "@/lib/contact";
import { breadcrumbs } from "@/lib/seo/jsonld";
import { pageMetadata } from "@/lib/seo/metadata";
import { ContactForm } from "./form";

export const metadata = pageMetadata({
  title: "Contact us",
  description: "Ask a question about Sawwi, get help with a reconciliation or an automation, or talk to us about the Enterprise plan. We reply by email.",
  path: "/contact",
});

export default function ContactPage() {
  const trail = [
    { name: "Home", path: "/" },
    { name: "Contact", path: "/contact" },
  ];
  return (
    <div className="mx-auto max-w-xl px-4 pb-20 pt-10 sm:px-6">
      <JsonLd data={breadcrumbs(trail)} />
      <Breadcrumbs items={trail} />
      <h1 className="mt-6 text-4xl font-semibold tracking-tight">Contact us</h1>
      <p className="mb-8 mt-4 text-lg text-muted">Ask us anything about Sawwi. If it&apos;s about a file or a report, say which marketplace, store or system it comes from.</p>
      <ContactForm max={CONTACT_MAX} />
      <p className="mt-8 text-sm text-muted">
        Sawwi is a product of {COMPANY.legalName}. You can also write to{" "}
        <a href={`mailto:${COMPANY.email}`} className="text-foreground underline underline-offset-4">
          {COMPANY.email}
        </a>
        . Our{" "}
        <Link href="/privacy" className="text-foreground underline underline-offset-4">
          privacy policy
        </Link>{" "}
        says how we handle your message.
      </p>
    </div>
  );
}
