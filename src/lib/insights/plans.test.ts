import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bucketsOf, conversionPoints, humanize, overallConversion, totalOf } from "./plans.ts";
import type { StatsPlanRow } from "./types.ts";

const p = (dimension: string, key: string, users: number): StatsPlanRow => ({ dimension, key, users });

describe("bucketsOf", () => {
  it("keeps only its dimension, in the fixed order, with labels and shares", () => {
    const rows = [p("tier", "free", 90), p("tier", "premium", 10), p("play_state", "active", 4)];
    const buckets = bucketsOf(rows, "tier");
    assert.deepEqual(buckets.map((b) => [b.key, b.label, b.users, b.share]), [
      ["premium", "Premium", 10, 0.1],
      ["free", "Free", 90, 0.9],
    ]);
    assert.equal(totalOf(buckets), 100);
  });

  it("orders unknown keys by size and humanizes them", () => {
    const buckets = bucketsOf([p("entitlement_source", "gift_code", 2), p("entitlement_source", "google_play", 7)], "entitlement_source");
    assert.deepEqual(buckets.map((b) => b.label), ["Google Play", "Gift code"]);
  });

  it("folds the smallest buckets into Other past 8", () => {
    const rows = Array.from({ length: 10 }, (_, i) => p("play_state", `s${i}`, 100 - i));
    const buckets = bucketsOf(rows, "play_state");
    assert.equal(buckets.length, 8);
    assert.deepEqual(buckets[7], { key: "other", label: "Other", users: 93 + 92 + 91, share: buckets[7].share });
    assert.equal(totalOf(buckets), rows.reduce((n, r) => n + r.users, 0));
  });

  it("returns no share when empty", () => {
    assert.deepEqual(bucketsOf([], "tier"), []);
    assert.equal(bucketsOf([p("tier", "free", 0)], "tier")[0].share, null);
  });
});

describe("humanize", () => {
  it("turns keys into words", () => assert.equal(humanize("on_hold"), "On hold"));
});

describe("conversion", () => {
  const rows = [
    { cohort_month: "2026-11-01", signups: 20, premium_now: 2, ever_premium: 3 },
    { cohort_month: "2026-10-01", signups: 0, premium_now: 0, ever_premium: 0 },
  ];
  it("sorts months and computes rates (null without sign-ups)", () => {
    const points = conversionPoints(rows);
    assert.deepEqual(points.map((x) => [x.period_start, x.rate_now, x.rate_ever]), [
      ["2026-10-01", null, null],
      ["2026-11-01", 0.1, 0.15],
    ]);
  });
  it("sums the cohorts", () => {
    const all = overallConversion(conversionPoints(rows));
    assert.deepEqual(all, { signups: 20, premium_now: 2, ever_premium: 3, rate_now: 0.1, rate_ever: 0.15 });
  });
});

describe("backend keys", () => {
  it("labels and orders the entitlement sources", () => {
    const rows = [p("entitlement_source", "none", 300), p("entitlement_source", "manual", 4), p("entitlement_source", "google_play", 6)];
    assert.deepEqual(bucketsOf(rows, "entitlement_source").map((b) => b.label), ["Google Play", "Support grant", "No entitlement"]);
  });

  it("labels the raw Play states, premium states first", () => {
    const rows = [
      p("play_state", "SUBSCRIPTION_STATE_EXPIRED", 9),
      p("play_state", "SUBSCRIPTION_STATE_ACTIVE", 5),
      p("play_state", "SUBSCRIPTION_STATE_ON_HOLD", 2),
      p("play_state", "SUBSCRIPTION_STATE_CANCELED", 3),
      p("play_state", "SUBSCRIPTION_STATE_IN_GRACE_PERIOD", 1),
      p("play_state", "SUBSCRIPTION_STATE_SOMETHING_NEW", 1),
    ];
    assert.deepEqual(bucketsOf(rows, "play_state").map((b) => b.label), [
      "Active",
      "Grace period",
      "Canceled, not yet expired",
      "On hold",
      "Expired",
      "Something new",
    ]);
  });

  it("labels the base plans monthly, yearly, unknown", () => {
    const rows = [p("play_base_plan", "unknown", 1), p("play_base_plan", "yearly", 2), p("play_base_plan", "monthly", 3)];
    assert.deepEqual(bucketsOf(rows, "play_base_plan").map((b) => b.label), ["Monthly", "Yearly", "Unknown"]);
  });
});
