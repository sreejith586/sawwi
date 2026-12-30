import type { Metadata } from "next";
import Link from "next/link";
import { JsonLd } from "@/components/marketing/json-ld";
import { Breadcrumbs, ClosingCta, Ctas } from "@/components/marketing/page-bits";
import { AUTOMATIONS, AUTOMATIONS_BASE } from "@/lib/seo/automations";
import { breadcrumbs, softwareApplication } from "@/lib/seo/jsonld";
import { pageMetadata } from "@/lib/seo/metadata";

const DESCRIPTION = "Automate purchase invoices, three-way match, supplier ordering, marketplace settlements and COD remittances, with a person approving every entry.";

export const metadata: Metadata = pageMetadata({ title: "Finance automation for e-commerce", description: DESCRIPTION, path: AUTOMATIONS_BASE });

export default function AutomationHub() {
  const trail = [
    { name: "Home", path: "/" },
    { name: "Automation", path: AUTOMATIONS_BASE },
  ];
  return (
    <>
      <JsonLd data={breadcrumbs(trail)} />
      <JsonLd data={softwareApplication(DESCRIPTION)} />
      <section className="border-b border-border">
        <div className="mx-auto max-w-6xl px-4 pb-14 pt-10 sm:px-6">
          <Breadcrumbs items={trail} />
          <h1 className="mt-6 max-w-3xl text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl">Finance automation for e-commerce sellers</h1>
          <p className="mt-5 max-w-2xl text-lg text-muted">Sawwi turns the documents you receive every week into entries that are ready to approve. Nothing leaves Sawwi until a person says so, and nothing is posted in your ERP for you.</p>
          <Ctas />
        </div>
      </section>
      <section>
        <div className="mx-auto grid max-w-6xl gap-4 px-4 py-14 sm:px-6 md:grid-cols-2 lg:grid-cols-3">
          {AUTOMATIONS.map((a) => (
            <Link key={a.slug} href={`${AUTOMATIONS_BASE}/${a.slug}`} className="group rounded-2xl border border-border bg-surface p-6 transition-colors hover:border-foreground/30">
              <h2 className="font-semibold tracking-tight group-hover:underline">{a.h1}</h2>
              <p className="mt-2 text-sm text-muted">{a.description}</p>
            </Link>
          ))}
        </div>
      </section>
      <ClosingCta />
    </>
  );
}
