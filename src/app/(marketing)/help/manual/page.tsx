import { ArticleBody } from "@/components/help/article";
import { PrintButton } from "@/components/help/print-button";
import { JsonLd } from "@/components/marketing/json-ld";
import { Breadcrumbs } from "@/components/marketing/page-bits";
import { HELP_GROUPS, HELP_UPDATED } from "@/lib/help";
import { breadcrumbs } from "@/lib/seo/jsonld";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata = pageMetadata({ title: "User manual", description: "The whole Sawwi help centre on one page, to read, search or print, or to save as a PDF for your team.", path: "/help/manual" });

export default function ManualPage() {
  const trail = [
    { name: "Home", path: "/" },
    { name: "Help", path: "/help" },
    { name: "User manual", path: "/help/manual" },
  ];
  return (
    <div className="mx-auto max-w-3xl px-4 pb-20 pt-10 sm:px-6 print:max-w-none print:p-0">
      <JsonLd data={breadcrumbs(trail)} />
      <div className="print:hidden">
        <Breadcrumbs items={trail} />
      </div>
      <h1 className="mt-6 text-4xl font-semibold tracking-tight">Sawwi user manual</h1>
      <p className="mt-3 text-sm text-muted">
        Last changed on <time dateTime={HELP_UPDATED}>{new Date(`${HELP_UPDATED}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</time>
      </p>
      <div className="mt-6 print:hidden">
        <PrintButton />
      </div>
      <nav aria-label="Contents" className="mt-10">
        <h2 className="text-xl font-semibold tracking-tight">Contents</h2>
        <div className="mt-4 grid gap-6 sm:grid-cols-2">
          {HELP_GROUPS.map((g) => (
            <div key={g.title} className="break-inside-avoid">
              <p className="font-medium">{g.title}</p>
              <ul className="mt-1.5 space-y-1 text-muted">
                {g.articles.map((a) => (
                  <li key={a.slug}>
                    <a href={`#${a.slug}`} className="hover:text-foreground">
                      {a.title}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </nav>
      {HELP_GROUPS.map((g) => (
        <section key={g.title} className="mt-16 print:break-before-page">
          <h2 className="border-b border-border pb-3 text-2xl font-semibold tracking-tight">{g.title}</h2>
          {g.articles.map((a) => (
            <article key={a.slug} id={a.slug} className="mt-10 scroll-mt-20">
              <h3 className="break-after-avoid text-xl font-semibold tracking-tight">{a.title}</h3>
              <ArticleBody article={a} manual />
            </article>
          ))}
        </section>
      ))}
    </div>
  );
}
