import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { averageDailyActive, fillSeries, ratio, relativeChange, stickinessByMonth } from "./series.ts";
import type { StatsSeriesRow } from "./types.ts";

const row = (period_start: string, over: Partial<StatsSeriesRow> = {}): StatsSeriesRow => ({
  period_start,
  signups: 0,
  signups_verified: 0,
  cumulative_users: 0,
  active_users: 0,
  sessions: 0,
  sets: 0,
  new_premium: 0,
  ...over,
});

describe("fillSeries", () => {
  it("fills missing periods with zeros and carries the cumulative total", () => {
    const filled = fillSeries(
      [row("2026-12-01", { signups: 2, cumulative_users: 10 }), row("2026-12-03", { signups: 1, cumulative_users: 11 })],
      "2026-12-01",
      "2026-12-04",
      "day",
    );
    assert.deepEqual(filled.map((r) => [r.period_start, r.signups, r.cumulative_users]), [
      ["2026-12-01", 2, 10],
      ["2026-12-02", 0, 10],
      ["2026-12-03", 1, 11],
      ["2026-12-04", 0, 11],
    ]);
  });

  it("marks the period the range cuts as partial and drops rows outside the range", () => {
    const filled = fillSeries(
      [row("2026-11-23"), row("2026-11-30", { sessions: 4 }), row("2026-12-07T00:00:00", { sessions: 1 })],
      "2026-11-30",
      "2026-12-08",
      "week",
    );
    assert.deepEqual(filled.map((r) => [r.period_start, r.period_end, r.partial, r.sessions]), [
      ["2026-11-30", "2026-12-06", false, 4],
      ["2026-12-07", "2026-12-13", true, 1],
    ]);
  });
});

describe("ratios", () => {
  it("returns null without a base", () => {
    assert.equal(ratio(3, 0), null);
    assert.equal(ratio(3, 4), 0.75);
    assert.equal(relativeChange(5, 0), null);
    assert.equal(relativeChange(15, 10), 0.5);
    assert.equal(relativeChange(5, 10), -0.5);
  });

  it("averages daily actives per period and computes DAU/MAU", () => {
    const days = fillSeries(
      [row("2026-11-29", { active_users: 4 }), row("2026-11-30", { active_users: 2 }), row("2026-12-01", { active_users: 3 })],
      "2026-11-29",
      "2026-12-02",
      "day",
    );
    const months = fillSeries(
      [row("2026-11-01", { active_users: 6 }), row("2026-12-01", { active_users: 0 })],
      "2026-11-29",
      "2026-12-02",
      "month",
    );
    assert.deepEqual(averageDailyActive(months, days), [3, 1.5]);
    const points = stickinessByMonth(months, days);
    assert.deepEqual(points.map((p) => [p.period_start, p.avg_dau, p.mau, p.stickiness]), [
      ["2026-11-01", 3, 6, 0.5],
      ["2026-12-01", 1.5, 0, null],
    ]);
    assert.deepEqual(averageDailyActive([{ period_start: "2026-10-01", period_end: "2026-10-31" }], days), [null]);
  });
});
