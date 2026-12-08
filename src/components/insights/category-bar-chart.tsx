"use client";

import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { axisTicks } from "@/lib/insights/axis";
import { formatCount, formatPercent, formatTick } from "@/lib/insights/format";
import { CHART_CHROME, CHART_HEIGHT, SERIES_COLORS } from "./chart-theme";

/** Height of one bar's row: two lines of an 11 px label fit, so many bars never squeeze. */
const ROW_HEIGHT = 30;
/** Top margin and x-axis under the bars. */
const AXIS_SPACE = 40;

export type CategoryItem = {
  key: string;
  label: string;
  value: number;
  /** Share of the total, 0..1 (shown in the tooltip and beside the bar); null = not shown. */
  share?: number | null;
};

/**
 * Horizontal bars, one per category of a single measure (one color: the bars differ by position
 * and label, not by hue). Categories are drawn in the order given; fold the tail into "Other"
 * before (at most 8, 11 for time zones). The chart grows with the number of bars. Hover shows the count and share; the value is also written at the bar's end.
 */
export function CategoryBarChart({
  items,
  color = SERIES_COLORS[0],
  unit = "users",
  format = formatCount,
}: {
  items: readonly CategoryItem[];
  color?: string;
  /** Noun in the tooltip (`users`, `sessions`…). */
  unit?: string;
  format?: (value: number) => string;
}) {
  const data = items.map((i) => ({ ...i, text: i.share == null ? format(i.value) : `${format(i.value)} · ${formatPercent(i.share, 0)}` }));
  const xTicks = axisTicks(Math.max(0, ...items.map((i) => i.value)));
  // The usual chart height, taller when the bars need it (11 time zone buckets, 8+ Play states).
  const height = Math.max(CHART_HEIGHT, items.length * ROW_HEIGHT + AXIS_SPACE);
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 88, bottom: 0, left: 0 }} barCategoryGap="20%">
        <CartesianGrid horizontal={false} stroke={CHART_CHROME.grid} />
        <XAxis
          type="number"
          allowDecimals={false}
          tickFormatter={formatTick}
          tick={{ fill: CHART_CHROME.tick, fontSize: 11 }}
          tickLine={false}
          axisLine={{ stroke: CHART_CHROME.axis }}
          ticks={xTicks}
          domain={[0, xTicks[xTicks.length - 1]]}
          interval={0}
        />
        <YAxis
          type="category"
          dataKey="label"
          width={150}
          tick={{ fill: CHART_CHROME.tick, fontSize: 11 }}
          tickLine={false}
          axisLine={{ stroke: CHART_CHROME.axis }}
          interval={0}
        />
        <Tooltip
          cursor={{ fill: CHART_CHROME.cursor }}
          isAnimationActive={false}
          content={({ active, payload }) => {
            const row = active ? (payload?.[0]?.payload as (typeof data)[number] | undefined) : undefined;
            if (!row) return null;
            return (
              <div className="min-w-[10rem] rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs shadow-md">
                <p className="mb-1.5 text-zinc-500">{row.label}</p>
                <p className="flex items-center gap-2">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: color }} aria-hidden />
                  <span className="font-semibold text-zinc-900 tabular-nums">{format(row.value)}</span>
                  <span className="text-zinc-500">{unit}</span>
                  {row.share != null && <span className="text-zinc-500">· {formatPercent(row.share)}</span>}
                </p>
              </div>
            );
          }}
        />
        <Bar dataKey="value" fill={color} maxBarSize={20} radius={[0, 4, 4, 0]} isAnimationActive={false}>
          <LabelList dataKey="text" position="right" fill={CHART_CHROME.tick} fontSize={11} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
