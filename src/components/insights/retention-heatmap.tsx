"use client";

import { useRef, useState } from "react";
import { formatPeriodLabel, formatPeriodTick } from "@/lib/insights/dates";
import { formatCount, formatPercent } from "@/lib/insights/format";
import {
  HEAT_RAMP,
  heatScaleMax,
  heatStep,
  heatTextDark,
  type RetentionCell,
  type RetentionGrid,
} from "@/lib/insights/retention";
import { CHART_CHROME, CHART_HEIGHT } from "./chart-theme";

type Hover = { cohort: string; offset: number; cell: RetentionCell; left: number; top: number };

function cellText(cell: RetentionCell): string {
  return cell.pct === null ? "no accounts" : `${formatPercent(cell.pct)} (${formatCount(cell.active)} of ${formatCount(cell.size)})`;
}

/**
 * Cohort retention as a table: one row per sign-up week, one column per week after sign-up. A
 * cell is the share of the cohort with at least one workout that week, on a one-hue blue scale
 * (light = low) topped at the best share after week 0; offsets not reached yet stay blank. Each
 * cell is focusable and shows its share and count on hover or focus; the text is in the cell, so
 * colour is never the only carrier.
 */
export function RetentionHeatmap({ grid }: { grid: RetentionGrid }) {
  const [hover, setHover] = useState<Hover | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const max = heatScaleMax(grid);
  const offsets = Array.from({ length: grid.horizon + 1 }, (_, i) => i);

  function show(event: React.SyntheticEvent<HTMLElement>, cohort: string, offset: number, cell: RetentionCell) {
    const el = event.currentTarget.getBoundingClientRect();
    const container = box.current;
    if (!container) return;
    const c = container.getBoundingClientRect();
    setHover({
      cohort,
      offset,
      cell,
      left: el.left - c.left + container.scrollLeft + el.width / 2,
      top: el.top - c.top + container.scrollTop,
    });
  }

  return (
    <div className="space-y-3">
      <div ref={box} className="relative overflow-auto" style={{ maxHeight: CHART_HEIGHT * 2 }}>
        <table className="border-separate border-spacing-0.5 text-xs">
          <caption className="sr-only">
            Retention by sign-up week: share of each cohort with a workout in each week after sign-up
          </caption>
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 top-0 z-20 bg-white px-2 py-1 text-left font-medium text-zinc-500">
                Sign-up week
              </th>
              <th scope="col" className="sticky top-0 z-10 bg-white px-2 py-1 text-right font-medium text-zinc-500">
                Users
              </th>
              {offsets.map((o) => (
                <th key={o} scope="col" className="sticky top-0 z-10 bg-white px-1 py-1 text-center font-medium text-zinc-500">
                  Week {o}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.cohorts.map((cohort) => (
              <tr key={cohort.cohort_week}>
                <th
                  scope="row"
                  className="sticky left-0 z-10 whitespace-nowrap bg-white px-2 py-1 text-left font-medium text-zinc-700"
                  title={formatPeriodLabel(cohort.cohort_week, "week")}
                >
                  {formatPeriodTick(cohort.cohort_week, "week")}
                </th>
                <td className="px-2 py-1 text-right tabular-nums text-zinc-600">{formatCount(cohort.size)}</td>
                {offsets.map((o) => {
                  const cell = cohort.cells[o];
                  if (!cell) return <td key={o} className="h-7 min-w-11" aria-label="not reached yet" />;
                  const step = heatStep(cell.pct, max);
                  const dark = step !== null && heatTextDark(step);
                  return (
                    <td
                      key={o}
                      tabIndex={0}
                      onMouseEnter={(e) => show(e, cohort.cohort_week, o, cell)}
                      onMouseLeave={() => setHover(null)}
                      onFocus={(e) => show(e, cohort.cohort_week, o, cell)}
                      onBlur={() => setHover(null)}
                      className="h-7 min-w-11 rounded-sm px-1 text-center tabular-nums outline-offset-1 focus-visible:outline-2 focus-visible:outline-zinc-900"
                      style={{
                        backgroundColor: step === null ? "#f4f4f5" : HEAT_RAMP[step],
                        color: step === null || dark ? "#18181b" : "#ffffff",
                      }}
                    >
                      {cell.pct === null ? "–" : formatPercent(cell.pct, 0)}
                      <span className="sr-only"> {cellText(cell)}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {hover && (
          <div
            role="tooltip"
            className="pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs shadow-md"
            style={{ left: hover.left, top: hover.top - 4 }}
          >
            <div className="font-medium text-zinc-900">{formatPeriodLabel(hover.cohort, "week")}</div>
            <div className="text-zinc-600">
              Week {hover.offset}: <span className="font-medium text-zinc-900">{cellText(hover.cell)}</span>
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-600">
        <div className="flex items-center gap-2" role="img" aria-label={`Colour scale from 0% to ${formatPercent(max, 0)} or more`}>
          <span>0%</span>
          <span
            className="h-3 w-40 rounded-sm"
            style={{
              background: `linear-gradient(to right, ${HEAT_RAMP.join(", ")})`,
              outline: `1px solid ${CHART_CHROME.grid}`,
            }}
          />
          <span>{formatPercent(max, 0)}+</span>
        </div>
        <span>Scale tops at the best share after week 0. Blank cells: week not reached yet.</span>
      </div>
    </div>
  );
}
