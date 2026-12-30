import Link from "next/link";
import type { ReactNode } from "react";
import { JsonLd } from "@/components/marketing/json-ld";
import { Breadcrumbs } from "@/components/marketing/page-bits";
import { breadcrumbs, techArticle } from "@/lib/seo/jsonld";
import { DEVELOPERS_UPDATED } from "@/lib/api/catalog";
import { CopyButton } from "./copy";

// Building blocks for the developer pages (D-131).

type DocLink = { href: string; label: string };
const PAGES: DocLink[] = [
  { href: "/developers", label: "Getting started" },
  { href: "/developers/reference", label: "Reference" },
];

export const docLink = "font-medium text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground";

const Contents = ({ links }: { links: DocLink[] }) => (
  <ul className="mt-2 space-y-1.5">
    {links.map((l) => (
      <li key={l.href}>
        <a href={l.href} className="text-muted hover:text-foreground">
          {l.label}
        </a>
      </li>
    ))}
  </ul>
);

/** Both pages: a menu beside the text on a wide screen, above it on a phone. */
export function DocsPage({ path, title, description, intro, contents, children }: { path: string; title: string; description: string; intro: string; contents: DocLink[]; children: ReactNode }) {
  const trail = [{ name: "Home", path: "/" }, { name: "Developers", path: "/developers" }, ...(path === "/developers" ? [] : [{ name: title, path }])];
  return (
    <div className="mx-auto max-w-6xl px-4 pb-20 pt-10 sm:px-6">
      <JsonLd data={breadcrumbs(trail)} />
      <JsonLd data={techArticle({ title, description, path, updated: DEVELOPERS_UPDATED })} />
      <Breadcrumbs items={trail} />
      <div className="mt-8 lg:grid lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-12">
        <nav aria-label="Documentation" className="mb-8 text-sm lg:sticky lg:top-24 lg:mb-0 lg:max-h-[calc(100dvh-7rem)] lg:self-start lg:overflow-y-auto">
          <ul className="flex gap-5 border-b border-border pb-3 lg:block lg:space-y-1.5 lg:border-0 lg:pb-0">
            {PAGES.map((p) => (
              <li key={p.href}>
                <Link href={p.href} aria-current={p.href === path ? "page" : undefined} className={p.href === path ? "font-semibold" : "text-muted hover:text-foreground"}>
                  {p.label}
                </Link>
              </li>
            ))}
          </ul>
          <details className="mt-3 lg:hidden">
            <summary className="cursor-pointer font-medium">On this page</summary>
            <Contents links={contents} />
          </details>
          <div className="mt-6 hidden lg:block">
            <p className="font-medium">On this page</p>
            <Contents links={contents} />
          </div>
        </nav>
        <div className="min-w-0">
          <h1 className="text-4xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-5 max-w-3xl text-lg text-pretty text-muted">{intro}</p>
          {children}
        </div>
      </div>
    </div>
  );
}

export function Part({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="mt-12 scroll-mt-20">
      <h2 className="text-2xl font-semibold tracking-tight">{title}</h2>
      <div className="mt-4 space-y-4 leading-relaxed text-muted">{children}</div>
    </section>
  );
}

export function Table({ label, head, rows }: { label: string; head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-surface" tabIndex={0} role="region" aria-label={label}>
      <table className="w-full min-w-[32rem] text-left text-sm">
        <thead className="bg-surface-muted text-foreground">
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className="px-4 py-2.5 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-border align-top">
              {r.map((c, j) => (
                <td key={j} className="px-4 py-2.5">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const C = ({ children }: { children: ReactNode }) => <code className="rounded bg-surface-muted px-1 py-0.5 font-mono text-[0.85em] break-words text-foreground">{children}</code>;

export function Code({ title, text }: { title: string; text: string }) {
  return (
    <figure className="overflow-hidden rounded-xl border border-border bg-surface-muted">
      <figcaption className="flex items-center justify-between gap-3 border-b border-border py-1.5 pl-4 pr-2 text-xs text-muted">
        <span className="min-w-0 break-all">{title}</span>
        <CopyButton text={text} />
      </figcaption>
      <pre tabIndex={0} aria-label={title} className="max-h-[32rem] overflow-auto p-4 font-mono text-[13px] leading-6 text-foreground">
        <code>{text}</code>
      </pre>
    </figure>
  );
}
