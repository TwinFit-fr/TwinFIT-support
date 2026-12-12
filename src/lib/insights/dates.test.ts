import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addMonths,
  enumeratePeriods,
  formatPeriodLabel,
  formatPeriodTick,
  isIsoDate,
  isValidTimeZone,
  periodEnd,
  periodStart,
  todayIn,
} from "./dates.ts";

describe("dates", () => {
  it("validates calendar dates", () => {
    assert.equal(isIsoDate("2026-12-08"), true);
    assert.equal(isIsoDate("2024-02-29"), true);
    assert.equal(isIsoDate("2026-02-29"), false);
    assert.equal(isIsoDate("2026-13-01"), false);
    assert.equal(isIsoDate("2026-1-01"), false);
    assert.equal(isIsoDate("2026-12-08T00:00"), false);
  });

  it("starts weeks on Monday and months on the 1st", () => {
    assert.equal(periodStart("2026-12-08", "week"), "2026-12-07"); // Tuesday
    assert.equal(periodStart("2026-12-13", "week"), "2026-12-07"); // Sunday
    assert.equal(periodStart("2026-12-07", "week"), "2026-12-07"); // Monday
    assert.equal(periodStart("2026-12-08", "month"), "2026-12-01");
    assert.equal(periodEnd("2026-12-08", "week"), "2026-12-13");
    assert.equal(periodEnd("2024-02-10", "month"), "2024-02-29");
    assert.equal(periodEnd("2026-12-31", "day"), "2026-12-31");
  });

  it("clamps month arithmetic to the month's length", () => {
    assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
    assert.equal(addMonths("2026-12-08", -12), "2025-12-08");
  });

  it("lists every period overlapping a range", () => {
    assert.deepEqual(enumeratePeriods("2026-12-01", "2026-12-03", "day"), ["2026-12-01", "2026-12-02", "2026-12-03"]);
    assert.deepEqual(enumeratePeriods("2026-11-25", "2026-12-08", "week"), ["2026-11-23", "2026-11-30", "2026-12-07"]);
    assert.deepEqual(enumeratePeriods("2025-12-15", "2026-02-01", "month"), ["2025-12-01", "2026-01-01", "2026-02-01"]);
  });

  it("knows today's date in a zone", () => {
    const lateUtc = new Date("2026-12-08T23:30:00Z");
    assert.equal(todayIn("UTC", lateUtc), "2026-12-08");
    assert.equal(todayIn("Europe/Paris", lateUtc), "2026-12-09");
    assert.equal(todayIn("America/New_York", lateUtc), "2026-12-08");
    assert.equal(isValidTimeZone("Europe/Paris"), true);
    assert.equal(isValidTimeZone("Mars/Olympus"), false);
    assert.equal(isValidTimeZone(""), false);
  });

  it("formats periods", () => {
    assert.equal(formatPeriodLabel("2026-12-08", "day"), "Tue 8 Dec 2026");
    assert.equal(formatPeriodLabel("2026-12-07", "week"), "Week of 7 Dec 2026");
    assert.equal(formatPeriodLabel("2026-12-01", "month"), "December 2026");
    assert.equal(formatPeriodTick("2026-12-07", "week"), "7 Dec");
    assert.equal(formatPeriodTick("2026-12-01", "month"), "Dec 26");
  });
});
