import Image from "next/image";
import { headingId } from "@/lib/help";
import type { HelpArticle, HelpSection } from "@/lib/help/types";
import { Rich } from "./rich";

/** Who and where, then the picture, sections and questions. Used by the article pages and the one-page manual. */
export function ArticleBody({ article: a, manual }: { article: HelpArticle; manual?: boolean }) {
  const H = manual ? "h4" : "h2";
  const h = manual ? "break-after-avoid text-base font-semibold" : "text-xl font-semibold tracking-tight";
  const id = (s: string) => (manual ? `${a.slug}-${headingId(s)}` : headingId(s));
  return (
    <>
      <p className={manual ? "mt-2 text-muted" : "mt-4 text-lg text-muted"}>
        <Rich text={a.intro} manual={manual} />
      </p>
      <dl className="mt-5 grid break-inside-avoid gap-x-4 gap-y-1.5 rounded-xl border border-border bg-surface px-4 py-3 text-sm sm:grid-cols-[8rem_1fr]">
        <dt className="text-muted">Who can use it</dt>
        <dd>{a.who}</dd>
        {a.where && (
          <>
            <dt className="text-muted">Where it is</dt>
            <dd>
              {a.where.path && !manual ? (
                // nofollow: most of these screens are behind sign-in.
                <a href={a.where.path} rel="nofollow" className="underline decoration-border underline-offset-4 hover:decoration-foreground">
                  {a.where.label}
                </a>
              ) : (
                a.where.label
              )}
            </dd>
          </>
        )}
      </dl>
      {a.image && (
        <figure className="mt-6 break-inside-avoid">
          <Image src={a.image.src} alt={a.image.alt} width={2560} height={1600} sizes="(min-width: 1024px) 720px, 100vw" className="h-auto w-full rounded-xl border border-border" />
          <figcaption className="mt-2 text-xs text-muted">{a.image.alt}. Demo data.</figcaption>
        </figure>
      )}
      {a.sections.map((s) => (
        <section key={s.h2} id={id(s.h2)} className={manual ? "mt-6" : "mt-10 scroll-mt-20"}>
          <H className={h}>{s.h2}</H>
          <SectionBody s={s} manual={manual} />
        </section>
      ))}
      {a.faqs && (
        <section id={manual ? undefined : "questions"} className={manual ? "mt-6" : "mt-10 scroll-mt-20"}>
          <H className={h}>Common questions</H>
          <dl className="mt-3 divide-y divide-border border-y border-border">
            {a.faqs.map((f) => (
              <div key={f.q} className="break-inside-avoid py-4">
                <dt className="font-medium">{f.q}</dt>
                <dd className="mt-1 leading-relaxed text-muted">
                  <Rich text={f.a} manual={manual} />
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </>
  );
}

function SectionBody({ s, manual }: { s: HelpSection; manual?: boolean }) {
  return (
    <div className="leading-relaxed text-muted">
      {s.steps && (
        <ol className="mt-3 list-decimal space-y-2 pl-5 marker:font-medium marker:text-foreground">
          {s.steps.map((x) => (
            <li key={x} className="pl-1.5">
              <Rich text={x} manual={manual} />
            </li>
          ))}
        </ol>
      )}
      {s.paras?.map((p) => (
        <p key={p} className="mt-3">
          <Rich text={p} manual={manual} />
        </p>
      ))}
      {s.bullets && (
        <ul className="mt-3 list-disc space-y-2 pl-5">
          {s.bullets.map((x) => (
            <li key={x} className="pl-1.5">
              <Rich text={x} manual={manual} />
            </li>
          ))}
        </ul>
      )}
      {s.table && (
        <div className="mt-4 overflow-x-auto rounded-xl border border-border bg-surface" tabIndex={0} role="region" aria-label={s.h2}>
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-muted text-foreground">
              <tr>
                {s.table.head.map((x) => (
                  <th key={x} scope="col" className="px-4 py-2.5 font-medium">
                    {x}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.table.rows.map((r) => (
                <tr key={r[0]} className="break-inside-avoid border-t border-border align-top">
                  {r.map((c, i) => (
                    <td key={i} className={`px-4 py-2.5 ${i === 0 ? "font-medium text-foreground" : ""}`}>
                      <Rich text={c} manual={manual} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {s.note && (
        <p className="mt-4 break-inside-avoid rounded-xl bg-info-soft px-4 py-3 text-foreground">
          <Rich text={s.note} manual={manual} />
        </p>
      )}
    </div>
  );
}
