"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { INSIGHTS_SECTIONS } from "./sections";

/** Tabs between Insights sections; links carry the query string so range and zone persist. */
export function InsightsSectionNav() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  if (INSIGHTS_SECTIONS.length < 2) return null;
  return (
    <nav aria-label="Insights sections" className="flex gap-1 border-b border-zinc-200">
      {INSIGHTS_SECTIONS.map((section) => {
        const active = pathname === section.href;
        return (
          <Link
            key={section.href}
            href={search ? `${section.href}?${search}` : section.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors",
              active
                ? "border-zinc-900 text-zinc-900"
                : "border-transparent text-zinc-500 hover:text-zinc-800",
            )}
          >
            {section.label}
          </Link>
        );
      })}
    </nav>
  );
}
