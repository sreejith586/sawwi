"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRightIcon } from "@/components/icons";
import { breadcrumbs } from "./nav";

// Where you are, in the top bar (D-122): Automation › Purchase invoices › Invoice. On phones only
// the current page shows, next to the logo. usePathname() is request data, so the top bar wraps
// this in <Suspense>.
export function Breadcrumbs() {
  const crumbs = breadcrumbs(usePathname());
  if (crumbs.length === 0) return null;
  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1 text-sm">
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <li key={c.href} className={`flex min-w-0 items-center gap-1 ${last ? "" : "hidden md:flex"}`}>
              {last ? (
                <span aria-current="page" className="truncate font-medium text-foreground">
                  {c.label}
                </span>
              ) : (
                <>
                  <Link href={c.href} className="truncate rounded px-1 text-muted transition-colors hover:text-foreground">
                    {c.label}
                  </Link>
                  <ChevronRightIcon className="size-3.5 text-muted/60" />
                </>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
