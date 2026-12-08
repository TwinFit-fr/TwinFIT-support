import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildRetentionGrid,
  heatScaleMax,
  heatStep,
  meanRetention,
  pooledRetention,
  retentionLine,
  retentionPercent,
} from "./retention.ts";
import type { StatsRetentionRow } from "./types.ts";

const r = (cohort_week: string, cohort_size: number, week_offset: number, active_users: number): StatsRetentionRow => ({
  cohort_week,
  cohort_size,
  week_offset,
  active_users,
});

// Cohort A (10 users) reached offsets 0..4, cohort B (20) offsets 0..1, cohort C (0 users) offset 0.
const rows = [
  r("2026-11-30", 20, 1, 5),
  r("2026-11-30", 20, 0, 16),
  r("2026-11-16", 10, 0, 8),
  r("2026-11-16", 10, 1, 4),
  r("2026-11-16", 10, 2, 3),
  r("2026-11-16", 10, 3, 2),
  r("2026-11-16", 10, 4, 1),
  r("2026-12-07", 0, 0, 0),
];

describe("retentionPercent", () => {
  it("divides and gives null for an empty cohort", () => {
    assert.equal(retentionPercent(5, 20), 0.25);
    assert.equal(retentionPercent(0, 0), null);
  });
});

describe("buildRetentionGrid", () => {
  const grid = buildRetentionGrid(rows, 8);
  it("pivots into one row per cohort, oldest first", () => {
    assert.deepEqual(grid.cohorts.map((c) => [c.cohort_week, c.size]), [
      ["2026-11-16", 10],
      ["2026-11-30", 20],
      ["2026-12-07", 0],
    ]);
  });
  it("leaves unreached offsets null and keeps the horizon width", () => {
    const a = grid.cohorts[0];
    assert.equal(a.cells.length, 9);
    assert.deepEqual(a.cells[4], { active: 1, size: 10, pct: 0.1 });
    assert.equal(a.cells[5], null);
    assert.equal(grid.cohorts[1].cells[2], null);
  });
  it("gives a null percentage for an empty cohort", () => {
    assert.deepEqual(grid.cohorts[2].cells[0], { active: 0, size: 0, pct: null });
  });
  it("ignores offsets beyond the horizon", () => {
    const g = buildRetentionGrid(rows, 2);
    assert.equal(g.cohorts[0].cells.length, 3);
  });
});

describe("averages", () => {
  const grid = buildRetentionGrid(rows, 8);
  it("pools active over size among cohorts that reached the offset", () => {
    assert.equal(pooledRetention(grid, 1), 9 / 30);
    assert.equal(pooledRetention(grid, 4), 0.1);
    assert.equal(pooledRetention(grid, 6), null);
  });
  it("means the per-cohort percentages", () => {
    assert.equal(meanRetention(grid, 1), (0.4 + 0.25) / 2);
    assert.equal(meanRetention(grid, 0), (0.8 + 0.8) / 2);
  });
  it("builds the week-1 and week-4 line", () => {
    assert.deepEqual(retentionLine(grid), [
      { period_start: "2026-11-16", size: 10, week1: 0.4, week4: 0.1 },
      { period_start: "2026-11-30", size: 20, week1: 0.25, week4: null },
      { period_start: "2026-12-07", size: 0, week1: null, week4: null },
    ]);
  });
});

describe("heat scale", () => {
  it("tops at the best retention after week 0, rounded up to 5%", () => {
    assert.equal(heatScaleMax(buildRetentionGrid(rows, 8)), 0.4);
    assert.equal(heatScaleMax(buildRetentionGrid([], 8)), 0.05);
    assert.equal(heatScaleMax(buildRetentionGrid([r("2026-12-07", 10, 0, 10)], 8)), 0.05);
  });
  it("maps shares onto the ramp and clamps", () => {
    assert.equal(heatStep(null, 0.4), null);
    assert.equal(heatStep(0, 0.4), 0);
    assert.equal(heatStep(0.4, 0.4), 6);
    assert.equal(heatStep(0.8, 0.4), 6);
    assert.equal(heatStep(0.2, 0.4), 3);
  });
});
