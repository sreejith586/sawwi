import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/marketing/json-ld";
import { Breadcrumbs, ClosingCta, Ctas } from "@/components/marketing/page-bits";
import { AUTOMATIONS, AUTOMATIONS_BASE, automationBySlug } from "@/lib/seo/automations";
import { breadcrumbs, faqPage, softwareApplication } from "@/lib/seo/jsonld";
import { pageMetadata } from "@/lib/seo/metadata";

// One public page per live automation (D-128). Static, like the reconciliation pages.
export const generateStaticParams = () => AUTOMATIONS.map((a) => ({ slug: a.slug }));
// Same reason as reconciliation/[slug]: an unknown slug must be a real 404.
export const instant = false;

export async function generateMetadata({ params }: PageProps<"/finance-automation/[slug]">): Promise<Metadata> {
  const a = automationBySlug((await params).slug);
  if (!a) return {};
  return pageMetadata({ title: a.title, description: a.description, path: `${AUTOMATIONS_BASE}/${a.slug}` });
}

export default async function AutomationPage({ params }: PageProps<"/finance-automation/[slug]">) {
  const a = automationBySlug((await params).slug);
  if (!a) notFound();
  const trail = [
    { name: "Home", path: "/" },
    { name: "Automation", path: AUTOMATIONS_BASE },
    { name: a.name, path: `${AUTOMATIONS_BASE}/${a.slug}` },
  ];
  const related = a.related.map(automationBySlug).filter((r) => r !== undefined);
  return (
    <>
      <JsonLd data={breadcrumbs(trail)} />
      <JsonLd data={faqPage(a.faqs)} />
      <JsonLd data={softwareApplication(a.description)} />

      <section className="border-b border-border">
        <div className="mx-auto max-w-4xl px-4 pb-14 pt-10 sm:px-6">
          <Breadcrumbs items={trail} />
          <h1 className="mt-6 text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl">{a.h1}</h1>
          <p className="mt-5 max-w-2xl text-lg text-muted">{a.lede}</p>
          <Ctas />
        </div>
      </section>

      <section className="border-b border-border bg-surface">
        <figure className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
          <Image src={a.image.src} alt={a.image.alt} width={1280} height={800} sizes="(min-width: 1024px) 976px, 100vw" className="w-full rounded-xl border border-border" />
          <figcaption className="mt-3 text-center text-xs text-muted">The demo store, with invented data</figcaption>
        </figure>
      </section>

      <section>
        <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6">
          <h2 className="text-2xl font-semibold tracking-tight">How it works</h2>
          <ol className="mt-8 grid gap-4 md:grid-cols-3">
            {a.steps.map((s, i) => (
              <li key={s.title} className="rounded-2xl border border-border bg-surface p-5">
                <span className="tabular grid size-7 place-items-center rounded-full bg-accent text-sm font-semibold text-accent-foreground">{i + 1}</span>
                <h3 className="mt-3 font-semibold tracking-tight">{s.title}</h3>
                <p className="mt-1.5 text-sm text-muted">{s.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="border-y border-border bg-surface">
        <div className="mx-auto grid max-w-4xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-2">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">{a.checks.heading}</h2>
            <ul className="mt-4 list-disc space-y-2 pl-5 text-muted">
              {a.checks.items.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
          <div>
            <h2 className="text-xl font-semibold tracking-tight">{a.output.heading}</h2>
            <div className="mt-4 space-y-3 text-muted">
              {a.output.paragraphs.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section>
        <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6">
          <h2 className="text-2xl font-semibold tracking-tight">Questions</h2>
          <dl className="mt-6 divide-y divide-border rounded-2xl border border-border bg-surface">
            {a.faqs.map((f) => (
              <div key={f.q} className="p-5">
                <dt className="font-medium">{f.q}</dt>
                <dd className="mt-1.5 text-sm text-muted">{f.a}</dd>
              </div>
            ))}
          </dl>
          <h2 className="mt-14 text-lg font-semibold tracking-tight">Related</h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {related.map((r) => (
              <li key={r.slug}>
                <Link href={`${AUTOMATIONS_BASE}/${r.slug}`} className="inline-flex rounded-full border border-border px-3 py-1 text-sm text-muted hover:text-foreground">
                  {r.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <ClosingCta />
    </>
  );
}
