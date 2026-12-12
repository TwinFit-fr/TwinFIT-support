"use client";

import { useState } from "react";
import { CalendarRange } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/primitives";
import { GRANULARITIES, formatDate, type Granularity } from "@/lib/insights/dates";
import { DEFAULT_TZ, MAX_RANGE_DAYS, RANGE_PRESETS, type RangePreset } from "@/lib/insights/params";
import { useInsightsControls } from "./use-insights-controls";

const TIME_ZONES = [
  DEFAULT_TZ,
  "UTC",
  "Europe/London",
  "America/New_York",
  "America/Los_Angeles",
  "Asia/Tokyo",
  "Australia/Sydney",
];

const GRANULARITY_LABELS: Record<Granularity, string> = { day: "Day", week: "Week", month: "Month" };

export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border border-zinc-200 bg-white p-0.5 shadow-2xs">
      {options.map((option) => {
        const selected = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.id)}
            className={cn(
              "rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
              selected ? "bg-zinc-900 text-white" : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * The one row of shared controls above an Insights section: range (presets, then custom),
 * granularity, time zone. Everything lives in the URL; every chart below reads the same range.
 */
export function InsightsControls({
  showGranularity = true,
  showRange = true,
}: {
  showGranularity?: boolean;
  /** Hide the date range for sections that do not read it (retention uses cohort weeks). */
  showRange?: boolean;
}) {
  const { controls, range, today, setControls } = useInsightsControls();
  const [customOpen, setCustomOpen] = useState(false);
  const [draftFrom, setDraftFrom] = useState(range.from);
  const [draftTo, setDraftTo] = useState(range.to);

  const editing = customOpen || controls.range === "custom";
  const tzOptions = TIME_ZONES.includes(controls.tz) ? TIME_ZONES : [controls.tz, ...TIME_ZONES];

  function pickRange(next: RangePreset) {
    if (next === "custom") {
      setDraftFrom(range.from);
      setDraftTo(range.to);
      setCustomOpen(true);
      return;
    }
    setCustomOpen(false);
    setControls({ range: next, from: null, to: null, granularity: null });
  }

  function applyCustom() {
    if (!draftFrom || !draftTo) return;
    setControls({ range: "custom", from: draftFrom, to: draftTo, granularity: null });
    setCustomOpen(false);
  }

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {showRange && (
        <Segmented
          label="Date range"
          options={RANGE_PRESETS}
          value={editing ? "custom" : controls.range}
          onChange={pickRange}
        />
      )}

      {showRange && customOpen && (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            applyCustom();
          }}
        >
          <label className="flex items-center gap-1.5 text-xs text-zinc-600">
            From
            <input
              type="date"
              value={draftFrom}
              max={draftTo || today}
              onChange={(e) => setDraftFrom(e.target.value)}
              className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs"
              required
            />
          </label>
          <label className="flex items-center gap-1.5 text-xs text-zinc-600">
            To
            <input
              type="date"
              value={draftTo}
              min={draftFrom}
              max={today}
              onChange={(e) => setDraftTo(e.target.value)}
              className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs"
              required
            />
          </label>
          <Button type="submit" className="px-2.5 py-1 text-xs">
            Apply
          </Button>
          <Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={() => setCustomOpen(false)}>
            Cancel
          </Button>
        </form>
      )}

      {showGranularity && (
        <Segmented
          label="Granularity"
          options={GRANULARITIES.map((g) => ({ id: g, label: GRANULARITY_LABELS[g] }))}
          value={range.granularity}
          onChange={(granularity) => setControls({ granularity })}
        />
      )}

      <label className="flex items-center gap-1.5 text-xs text-zinc-600">
        Time zone
        <select
          value={controls.tz}
          onChange={(e) => setControls({ tz: e.target.value })}
          className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs text-zinc-800"
        >
          {tzOptions.map((tz) => (
            <option key={tz} value={tz}>
              {tz}
            </option>
          ))}
        </select>
      </label>

      {showRange && (
      <p className="flex items-center gap-1.5 text-xs text-zinc-500" title={`Ranges are limited to ${MAX_RANGE_DAYS} days and widened to whole periods.`}>
        <CalendarRange className="h-3.5 w-3.5" aria-hidden />
        {formatDate(range.from)} – {formatDate(range.to)}
      </p>
      )}
    </div>
  );
}
