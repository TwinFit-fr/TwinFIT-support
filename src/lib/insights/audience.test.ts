import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { audienceBuckets, bucketLabel, totalUsers } from "./audience.ts";
import { parseAudiencePlan } from "./params.ts";

const r = (dimension: string, key: string, users: number) => ({ dimension, key, users });

describe("audienceBuckets", () => {
  it("orders age bands naturally with unknown last, and ignores other dimensions", () => {
    const rows = [r("age_band", "unknown", 9), r("age_band", "35_44", 20), r("age_band", "18_24", 30), r("age_band", "55_plus", 5), r("gender", "male", 99)];
    const b = audienceBuckets(rows, "age_band");
    assert.deepEqual(b.map((x) => x.label), ["18–24", "35–44", "55+", "Unknown"]);
    assert.equal(totalUsers(b), 64);
    assert.equal(b[0].share, 30 / 64);
  });

  it("puts male and female first, other genders by size, then other and unknown", () => {
    const rows = [r("gender", "unknown", 6), r("gender", "female", 10), r("gender", "other", 5), r("gender", "nonbinary", 8), r("gender", "male", 12)];
    assert.deepEqual(audienceBuckets(rows, "gender").map((x) => x.label), ["Male", "Female", "Nonbinary", "Other (fewer than 5 users each)", "Unknown"]);
  });

  it("sorts sessions per week numerically and time zones by size with other last", () => {
    const s = audienceBuckets([r("sessions_per_week", "10", 1), r("sessions_per_week", "3", 7), r("sessions_per_week", "unknown", 5), r("sessions_per_week", "1", 6)], "sessions_per_week");
    assert.deepEqual(s.map((x) => x.key), ["1", "3", "10", "unknown"]);
    const t = audienceBuckets([r("timezone", "other", 5), r("timezone", "UTC", 6), r("timezone", "Europe/Paris", 40)], "timezone");
    assert.deepEqual(t.map((x) => x.key), ["Europe/Paris", "UTC", "other"]);
  });

  it("returns nothing, with no division by zero, for an empty dimension", () => {
    assert.deepEqual(audienceBuckets([], "gender"), []);
  });

  it("labels keys", () => {
    assert.equal(bucketLabel("sessions_per_week", "1"), "1 session");
    assert.equal(bucketLabel("sessions_per_week", "4"), "4 sessions");
    assert.equal(bucketLabel("timezone", "other"), "Other time zones");
  });
});

describe("parseAudiencePlan", () => {
  it("accepts all, free, premium and falls back to all", () => {
    assert.equal(parseAudiencePlan(new URLSearchParams("plan=premium")), "premium");
    assert.equal(parseAudiencePlan(new URLSearchParams("plan=gold")), "all");
    assert.equal(parseAudiencePlan(new URLSearchParams("")), "all");
  });
});
