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
      router.replace(`${pathname}${controlsToSearch(merged)}`, { scroll: false });
    },
    [controls, pathname, router],
  );

  return { controls, range, today, setControls };
}
