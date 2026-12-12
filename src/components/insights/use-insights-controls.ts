"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";
import { todayIn } from "@/lib/insights/dates";
import {
  controlsToSearch,
  parseInsightsControls,
  resolveRange,
  type InsightsControls,
  type ResolvedRange,
} from "@/lib/insights/params";

/** Query parameters owned by one section, kept when the shared controls change. */
const SECTION_PARAMS = ["weeks", "horizon"] as const;

/**
 * The shared Insights controls, read from and written to the URL (so a view can be shared and
 * survives a reload), with the resolved range every section queries.
 */
export function useInsightsControls(): {
  controls: InsightsControls;
  range: ResolvedRange;
  today: string;
  setControls: (next: Partial<InsightsControls>) => void;
} {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const search = searchParams.toString();
  const controls = useMemo(() => parseInsightsControls(new URLSearchParams(search)), [search]);
  const today = todayIn(controls.tz);
  const range = useMemo(() => resolveRange(controls, today), [controls, today]);

  const setControls = useCallback(
    (next: Partial<InsightsControls>) => {
      const merged = { ...controls, ...next };
      // Section-specific parameters (retention's weeks and horizon) survive a change of the shared controls.
      const next_ = new URLSearchParams(controlsToSearch(merged).replace(/^\?/, ""));
      const current = new URLSearchParams(search);
      for (const key of SECTION_PARAMS) {
        const value = current.get(key);
        if (value !== null) next_.set(key, value);
      }
      const query = next_.toString();
      router.replace(`${pathname}${query ? `?${query}` : ""}`, { scroll: false });
    },
    [controls, pathname, router, search],
  );

  return { controls, range, today, setControls };
}
