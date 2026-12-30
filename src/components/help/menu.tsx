import Link from "next/link";
import { HELP_GROUPS } from "@/lib/help";
import { HelpSearch } from "./search";

/** Search and topics beside each article. On a phone the topics are folded. */
export function HelpMenu({ slug }: { slug: string }) {
  const topics = (
    <nav aria-label="Help topics" className="space-y-5 text-sm">
      {HELP_GROUPS.map((g) => (
        <div key={g.title}>
          <p className="font-medium">{g.title}</p>
          <ul className="mt-1.5 space-y-0.5">
            {g.articles.map((a) => (
              <li key={a.slug}>
                <Link
                  href={`/help/${a.slug}`}
                  aria-current={a.slug === slug ? "page" : undefined}
                  className={`block rounded-md px-2 py-1 ${a.slug === slug ? "bg-surface-muted font-medium text-foreground" : "text-muted hover:text-foreground"}`}
                >
                  {a.nav}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
  return (
    <aside className="space-y-4 lg:w-60 lg:shrink-0">
      <HelpSearch />
      <details className="rounded-xl border border-border px-3 py-2.5 lg:hidden">
        <summary className="cursor-pointer text-sm font-medium">All topics</summary>
        <div className="pt-4">{topics}</div>
      </details>
      <div className="hidden lg:block">{topics}</div>
    </aside>
  );
}
