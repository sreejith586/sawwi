import Link from "next/link";

/** Shows **bold** and [words](slug). In the one-page manual, links to articles jump further down the page. */
export function Rich({ text, manual }: { text: string; manual?: boolean }) {
  return text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/).map((t, i) => {
    if (t.startsWith("**"))
      return (
        <strong key={i} className="font-semibold text-foreground">
          {t.slice(2, -2)}
        </strong>
      );
    const link = t.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (!link) return t;
    const [, words, to] = link;
    const cls = "text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground";
    if (manual && !to.startsWith("/"))
      return (
        <a key={i} href={`#${to}`} className={cls}>
          {words}
        </a>
      );
    return (
      <Link key={i} href={to.startsWith("/") ? to : `/help/${to}`} className={cls}>
        {words}
      </Link>
    );
  });
}
