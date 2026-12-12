"use client";

import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { axisTicks } from "@/lib/insights/axis";
import { formatPeriodLabel, formatPeriodTick, type Granularity } from "@/lib/insights/dates";
import { formatCount, formatTick } from "@/lib/insights/format";
import { CHART_CHROME, CHART_HEIGHT } from "./chart-theme";

export type ChartSeries<T> = {
  /** Unique per chart (React key and recharts id). */
  id: string;
  label: string;
  kind: "bar" | "line" | "area";
  color: string;
  value: (row: T) => number | null;
  /** Bars with the same stack id are stacked, in series order (the last one gets the rounded end). */
  stackId?: string;
};

type PeriodRow = { period_start: string; partial?: boolean };

/**
 * A chart over periods with one y-axis: bars, lines and areas of the same unit (never two
 * scales). Hover shows one tooltip with every series at that period; a legend is shown from two
 * series on (a single series is named by the card's title).
 */
export function TimeSeriesChart<T extends PeriodRow>({
  rows,
  series,
  granularity,
  format = formatCount,
  tickFormat = formatTick,
  extraTooltip,
  allowDecimals = false,
}: {
  rows: readonly T[];
  series: readonly ChartSeries<T>[];
  granularity: Granularity;
  /** Values in the tooltip. */
  format?: (value: number | null) => string;
  /** Values on the y-axis. */
  tickFormat?: (value: number) => string;
  /** Extra tooltip lines under the series (e.g. a stack's total). */
  extraTooltip?: (row: T) => { label: string; value: string }[];
  allowDecimals?: boolean;
}) {
  const hasBars = series.some((s) => s.kind === "bar");
  const lastOfStack = new Map<string, string>();
  for (const s of series) if (s.kind === "bar" && s.stackId) lastOfStack.set(s.stackId, s.id);
  const fewPoints = rows.length <= 2;
  // The y-axis ends at the lowest round top above the tallest stack or point (0, 100 … 500 for 423).
  let peak = 0;
  for (const row of rows) {
    const stacks = new Map<string, number>();
    for (const s of series) {
      const v = s.value(row) ?? 0;
      const key = s.kind === "bar" && s.stackId ? s.stackId : s.id;
      stacks.set(key, (stacks.get(key) ?? 0) + v);
    }
    for (const v of stacks.values()) peak = Math.max(peak, v);
  }
  const yTicks = axisTicks(peak, { integers: !allowDecimals });
  const legendHeight = series.length > 1 ? 24 : 0;

  return (
    <div>
      {series.length > 1 && (
        <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-600" style={{ minHeight: legendHeight - 8 }}>
          {series.map((s) => (
            <li key={s.id} className="flex items-center gap-1.5">
              {s.kind === "bar" ? (
                <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
              ) : (
                <span className="inline-block h-0.5 w-3.5 rounded-full" style={{ background: s.color }} aria-hidden />
              )}
              {s.label}
            </li>
          ))}
        </ul>
      )}
      <ResponsiveContainer width="100%" height={CHART_HEIGHT - legendHeight}>
        <ComposedChart data={rows as T[]} margin={{ top: 8, right: 20, bottom: 0, left: 0 }} barCategoryGap="20%">
          <CartesianGrid vertical={false} stroke={CHART_CHROME.grid} />
          <XAxis
            dataKey="period_start"
            tickFormatter={(value: string) => formatPeriodTick(value, granularity)}
            tick={{ fill: CHART_CHROME.tick, fontSize: 11 }}
            tickLine={false}
            axisLine={{ stroke: CHART_CHROME.axis }}
            minTickGap={16}
          />
          <YAxis
            tickFormatter={tickFormat}
            tick={{ fill: CHART_CHROME.tick, fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            width={48}
            allowDecimals={allowDecimals}
            ticks={yTicks}
            domain={[0, yTicks[yTicks.length - 1]]}
            interval={0}
          />
          <Tooltip
            cursor={hasBars ? { fill: CHART_CHROME.cursor } : { stroke: CHART_CHROME.axis, strokeWidth: 1 }}
            isAnimationActive={false}
            content={({ active, payload }) => {
              const row = active ? (payload?.[0]?.payload as T | undefined) : undefined;
              if (!row) return null;
              return (
                <div className="min-w-[10rem] rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs shadow-md">
                  <p className="mb-1.5 text-zinc-500">
                    {formatPeriodLabel(row.period_start, granularity)}
                    {row.partial && <span className="ml-1 text-zinc-400">(so far)</span>}
                  </p>
                  <ul className="space-y-1">
                    {series.map((s) => (
                      <li key={s.id} className="flex items-center gap-2">
                        <span className="inline-block h-0.5 w-3 rounded-full" style={{ background: s.color }} aria-hidden />
                        <span className="font-semibold text-zinc-900 tabular-nums">{format(s.value(row))}</span>
                        <span className="text-zinc-500">{s.label}</span>
                      </li>
                    ))}
                    {extraTooltip?.(row).map((extra) => (
                      <li key={extra.label} className="flex items-center gap-2 border-t border-zinc-100 pt-1">
                        <span className="inline-block w-3" aria-hidden />
                        <span className="font-semibold text-zinc-900 tabular-nums">{extra.value}</span>
                        <span className="text-zinc-500">{extra.label}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            }}
          />
          {series.map((s) => {
            const dataKey = (row: T) => s.value(row);
            if (s.kind === "bar") {
              const rounded = !s.stackId || lastOfStack.get(s.stackId) === s.id;
              return (
                <Bar
                  key={s.id}
                  name={s.label}
                  dataKey={dataKey}
                  stackId={s.stackId}
                  fill={s.color}
                  maxBarSize={24}
                  radius={rounded ? [4, 4, 0, 0] : 0}
                  stroke={s.stackId ? CHART_CHROME.surface : undefined}
                  strokeWidth={s.stackId ? 1 : 0}
                  isAnimationActive={false}
                />
              );
            }
            if (s.kind === "area") {
              return (
                <Area
                  key={s.id}
                  name={s.label}
                  type="monotone"
                  dataKey={dataKey}
                  stroke={s.color}
                  strokeWidth={2}
                  fill={s.color}
                  fillOpacity={0.1}
                  dot={fewPoints ? { r: 4, fill: s.color, stroke: CHART_CHROME.surface, strokeWidth: 2 } : false}
                  activeDot={{ r: 4, fill: s.color, stroke: CHART_CHROME.surface, strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              );
            }
            return (
              <Line
                key={s.id}
                name={s.label}
                type="monotone"
                dataKey={dataKey}
                stroke={s.color}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                dot={fewPoints ? { r: 4, fill: s.color, stroke: CHART_CHROME.surface, strokeWidth: 2 } : false}
                activeDot={{ r: 4, fill: s.color, stroke: CHART_CHROME.surface, strokeWidth: 2 }}
                isAnimationActive={false}
              />
            );
          })}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
