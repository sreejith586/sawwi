import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArticleBody } from "@/components/help/article";
import { HelpMenu } from "@/components/help/menu";
import { JsonLd } from "@/components/marketing/json-ld";
import { Breadcrumbs } from "@/components/marketing/page-bits";
import { HELP_ARTICLES, helpArticle, plain } from "@/lib/help";
import { breadcrumbs, faqPage, techArticle } from "@/lib/seo/jsonld";
import { pageMetadata } from "@/lib/seo/metadata";

export const generateStaticParams = () => HELP_ARTICLES.map((a) => ({ slug: a.slug }));

export async function generateMetadata({ params }: PageProps<"/help/[slug]">): Promise<Metadata> {
  const a = helpArticle((await params).slug);
  return a ? pageMetadata({ title: a.title, description: a.description, path: `/help/${a.slug}` }) : {};
}

export default async function HelpArticlePage({ params }: PageProps<"/help/[slug]">) {
  const a = helpArticle((await params).slug);
  if (!a) notFound();
  const path = `/help/${a.slug}`;
  const trail = [
    { name: "Home", path: "/" },
    { name: "Help", path: "/help" },
    { name: a.nav, path },
  ];
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 pb-20 pt-10 sm:px-6 lg:flex-row lg:gap-12">
      <JsonLd data={breadcrumbs(trail)} />
      <JsonLd data={techArticle({ title: a.title, description: a.description, path, updated: a.updated })} />
      {a.faqs && <JsonLd data={faqPage(a.faqs.map((f) => ({ q: f.q, a: plain(f.a) })))} />}
      <HelpMenu slug={a.slug} />
      <article className="min-w-0 max-w-3xl flex-1">
        <Breadcrumbs items={trail} />
        <h1 className="mt-6 text-3xl font-semibold tracking-tight sm:text-4xl">{a.title}</h1>
        <ArticleBody article={a} />
        <section className="mt-12">
          <h2 className="text-lg font-semibold tracking-tight">Related</h2>
          <ul className="mt-3 space-y-3">
            {a.related.map((r) => {
              const x = helpArticle(r)!;
              return (
                <li key={r}>
                  <Link href={`/help/${r}`} className="font-medium underline decoration-border underline-offset-4 hover:decoration-foreground">
                    {x.title}
                  </Link>
                  <p className="mt-0.5 text-sm text-muted">{x.description}</p>
                </li>
              );
            })}
          </ul>
        </section>
        <p className="mt-10 border-t border-border pt-6 text-sm text-muted">
          Didn&apos;t find what you need?{" "}
          <Link href="/contact" className="text-foreground underline underline-offset-4">
            Ask us
          </Link>
        </p>
      </article>
    </div>
  );
}
