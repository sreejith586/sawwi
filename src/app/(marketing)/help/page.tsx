import Link from "next/link";
import { HelpSearch } from "@/components/help/search";
import { JsonLd } from "@/components/marketing/json-ld";
import { Breadcrumbs } from "@/components/marketing/page-bits";
import { HELP_GROUPS } from "@/lib/help";
import { breadcrumbs } from "@/lib/seo/jsonld";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata = pageMetadata({
  title: "Help centre",
  description: "Guides for every part of Sawwi: reconciliations, purchase invoices, settlements, COD remittances, supplier ordering, connections, team and billing.",
  path: "/help",
});

export default function HelpPage() {
  const trail = [
    { name: "Home", path: "/" },
    { name: "Help", path: "/help" },
  ];
  return (
    <div className="mx-auto max-w-6xl px-4 pb-20 pt-10 sm:px-6">
      <JsonLd data={breadcrumbs(trail)} />
      <Breadcrumbs items={trail} />
      <h1 className="mt-6 text-4xl font-semibold tracking-tight">Help centre</h1>
      <div className="mt-6 max-w-2xl">
        <HelpSearch large />
      </div>
      <div className="mt-12 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
        {HELP_GROUPS.map((g) => (
          <section key={g.title}>
            <h2 className="text-lg font-semibold tracking-tight">{g.title}</h2>
            <p className="mt-1 text-sm text-muted">{g.description}</p>
            <ul className="mt-3 space-y-2">
              {g.articles.map((a) => (
                <li key={a.slug}>
                  <Link href={`/help/${a.slug}`} className="underline decoration-border underline-offset-4 hover:decoration-foreground">
                    {a.title}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <p className="mt-14 text-muted">
        You can also{" "}
        <Link href="/help/manual" className="text-foreground underline underline-offset-4">
          read or print everything on one page
        </Link>
        , or{" "}
        <Link href="/contact" className="text-foreground underline underline-offset-4">
          ask us
        </Link>
        .
      </p>
    </div>
  );
}
