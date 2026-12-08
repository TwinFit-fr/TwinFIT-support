"use client";

import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { Card, Skeleton } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { formatChange } from "@/lib/insights/format";

/**
 * A KPI tile: label, value, an optional signed change against a named period (arrow + text, the
 * color only repeats the direction), and a one-line hint.
 */
export function StatTile({
  label,
  value,
  change,
  changeLabel,
  hint,
  loading,
  error,
}: {
  label: string;
  value: string;
  /** Relative change (0.25 = +25 %); null = no base to compare with. */
  change?: number | null;
  /** What the change compares with, e.g. "vs previous 30 days". */
  changeLabel?: string;
  hint?: string;
  loading?: boolean;
  error?: boolean;
}) {
  const up = change !== null && change !== undefined && change > 0.005;
  const down = change !== null && change !== undefined && change < -0.005;
  return (
    <Card className="flex flex-col gap-1 p-4">
      <p className="text-xs font-medium text-zinc-500">{label}</p>
      {loading ? (
        <Skeleton className="mt-1 h-8 w-20" />
      ) : error ? (
        <p className="mt-1 text-sm text-zinc-500">Not available</p>
      ) : (
        <p className="text-2xl font-semibold text-zinc-900">{value}</p>
      )}
      {!loading && !error && changeLabel && change !== undefined && (
        <p className="flex items-center gap-1 text-xs">
          <span
            className={cn(
              "inline-flex items-center gap-0.5 font-medium",
              up ? "text-[#006c10]" : down ? "text-rose-700" : "text-zinc-600",
            )}
          >
            {up && <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />}
            {down && <ArrowDownRight className="h-3.5 w-3.5" aria-hidden />}
            {formatChange(change)}
          </span>
          <span className="text-zinc-500">{changeLabel}</span>
        </p>
      )}
      {!loading && !error && hint && <p className="text-xs text-zinc-500">{hint}</p>}
    </Card>
  );
}
