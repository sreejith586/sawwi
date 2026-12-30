import { JsonLd } from "@/components/marketing/json-ld";
import { Breadcrumbs } from "@/components/marketing/page-bits";
import { breadcrumbs } from "@/lib/seo/jsonld";
import { LEGAL_UPDATED, type LegalDoc } from "@/lib/seo/legal";

export function LegalPage({ doc }: { doc: LegalDoc }) {
  const trail = [
    { name: "Home", path: "/" },
    { name: doc.title, path: doc.path },
  ];
  return (
    <article className="mx-auto max-w-3xl px-4 pb-20 pt-10 sm:px-6">
      <JsonLd data={breadcrumbs(trail)} />
      <Breadcrumbs items={trail} />
      <h1 className="mt-6 text-4xl font-semibold tracking-tight">{doc.title}</h1>
      <p className="mt-3 text-sm text-muted">
        Last changed on <time dateTime={LEGAL_UPDATED}>{new Date(`${LEGAL_UPDATED}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</time>
      </p>
      <p className="mt-6 text-lg text-muted">{doc.intro}</p>
      {doc.sections.map((s) => (
        <section key={s.id} id={s.id} className="mt-10 scroll-mt-20">
          <h2 className="text-xl font-semibold tracking-tight">{s.h2}</h2>
          {s.paras?.map((p) => (
            <p key={p} className="mt-3 leading-relaxed text-muted">
              {p}
            </p>
          ))}
          {s.bullets && (
            <ul className="mt-3 list-disc space-y-2 pl-5 leading-relaxed text-muted">
              {s.bullets.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          )}
          {s.table && (
            <div className="mt-4 overflow-x-auto rounded-xl border border-border bg-surface">
              <table className="w-full min-w-[32rem] text-left text-sm">
                <thead className="bg-surface-muted">
                  <tr>
                    {s.table.head.map((h) => (
                      <th key={h} scope="col" className="px-4 py-2.5 font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {s.table.rows.map((r) => (
                    <tr key={r[0]} className="border-t border-border align-top">
                      {r.map((c, i) => (
                        <td key={i} className={`px-4 py-3 ${i === 0 ? "font-medium" : "text-muted"}`}>
                          {c}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}
    </article>
  );
}
