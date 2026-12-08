import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_TZ,
  controlsToSearch,
  kpisParamsSchema,
  monthAlignedRange,
  parseInsightsControls,
  parseQuery,
  parseRetentionControls,
  previousRange,
  retentionParamsSchema,
  resolveRange,
  seriesParamsSchema,
  type InsightsControls,
} from "./params.ts";

const TODAY = "2026-12-08"; // a Tuesday

const controls = (over: Partial<InsightsControls> = {}): InsightsControls => ({
  range: "30d",
  from: null,
  to: null,
  granularity: null,
  tz: DEFAULT_TZ,
  ...over,
});

describe("parseInsightsControls", () => {
  it("defaults to 30 days in Europe/Paris", () => {
    assert.deepEqual(parseInsightsControls(new URLSearchParams()), controls());
  });

  it("reads a custom range, a granularity and a zone", () => {
    const parsed = parseInsightsControls(
      new URLSearchParams("range=custom&from=2026-01-01&to=2026-03-31&g=week&tz=UTC"),
    );
    assert.deepEqual(parsed, controls({ range: "custom", from: "2026-01-01", to: "2026-03-31", granularity: "week", tz: "UTC" }));
  });

  it("falls back on invalid values", () => {
    const parsed = parseInsightsControls(new URLSearchParams("range=custom&from=2026-02-30&to=x&g=hour&tz=Nowhere/City"));
    assert.deepEqual(parsed, controls());
    assert.equal(parseInsightsControls(new URLSearchParams("range=5y")).range, "30d");
  });

  it("round-trips through the query string, defaults left out", () => {
    assert.equal(controlsToSearch(controls()), "");
    const custom = controls({ range: "custom", from: "2026-01-01", to: "2026-03-31", granularity: "month", tz: "UTC" });
    const search = controlsToSearch(custom);
    assert.equal(search, "?range=custom&from=2026-01-01&to=2026-03-31&g=month&tz=UTC");
    assert.deepEqual(parseInsightsControls(new URLSearchParams(search)), custom);
    assert.equal(controlsToSearch(controls({ range: "90d", from: "2026-01-01", to: "2026-02-01" })), "?range=90d");
  });
});

describe("resolveRange", () => {
  it("30 days by day, ending today", () => {
    assert.deepEqual(resolveRange(controls(), TODAY), {
      from: "2026-11-09", to: TODAY, granularity: "day", tz: DEFAULT_TZ, days: 30,
    });
  });

  it("90 days by week starts on a Monday", () => {
    const r = resolveRange(controls({ range: "90d" }), TODAY);
    assert.equal(r.granularity, "week");
    assert.equal(r.from, "2026-09-07"); // 90 days back is Thu 10 Sep → Monday 7 Sep
    assert.equal(r.to, TODAY); // the current week is cut at today
  });

  it("12 months by month starts on the 1st", () => {
    const r = resolveRange(controls({ range: "12m" }), TODAY);
    assert.deepEqual([r.from, r.to, r.granularity], ["2025-12-01", TODAY, "month"]);
  });

  it("a past custom range is widened to whole periods", () => {
    const r = resolveRange(controls({ range: "custom", from: "2026-03-10", to: "2026-05-20", granularity: "month" }), TODAY);
    assert.deepEqual([r.from, r.to], ["2026-03-01", "2026-05-31"]);
  });

  it("a custom range is ordered, never ends after today, and picks a granularity by length", () => {
    const r = resolveRange(controls({ range: "custom", from: "2027-01-10", to: "2026-11-20" }), TODAY);
    assert.deepEqual([r.from, r.to, r.granularity], ["2026-11-20", TODAY, "day"]);
    const long = resolveRange(controls({ range: "custom", from: "2025-01-01", to: "2026-06-30" }), TODAY);
    assert.equal(long.granularity, "month");
  });

  it("never exceeds 731 days", () => {
    const r = resolveRange(controls({ range: "custom", from: "2024-12-09", to: "2026-12-08", granularity: "month" }), TODAY);
    assert.ok(r.days <= 731, `${r.days} days`);
    assert.equal(r.from, "2025-01-01");
    const d = resolveRange(controls({ range: "custom", from: "2020-01-01", to: "2026-12-08", granularity: "day" }), TODAY);
    assert.equal(d.days, 731);
  });

  it("previous range has the same length and ends the day before", () => {
    assert.deepEqual(previousRange({ from: "2026-11-09", to: "2026-12-08" }), { from: "2026-10-10", to: "2026-11-08" });
  });

  it("month-aligned range for DAU/MAU", () => {
    assert.deepEqual(monthAlignedRange({ from: "2026-11-09", to: TODAY }), { from: "2026-11-01", to: TODAY });
  });
});

describe("API params", () => {
  it("series: valid params, tz defaulted", () => {
    const parsed = parseQuery(seriesParamsSchema, new URLSearchParams("from=2026-11-01&to=2026-12-08&granularity=week"));
    assert.deepEqual(parsed, { ok: true, value: { from: "2026-11-01", to: "2026-12-08", tz: DEFAULT_TZ, granularity: "week" } });
  });

  it("series: refuses bad dates, order, length, granularity and zone", () => {
    const bad = (query: string) => {
      const parsed = parseQuery(seriesParamsSchema, new URLSearchParams(query));
      assert.equal(parsed.ok, false, query);
      return parsed.ok ? "" : parsed.error;
    };
    assert.match(bad("from=2026-02-30&to=2026-03-01&granularity=day"), /^from: /);
    assert.match(bad("from=2026-03-02&to=2026-03-01&granularity=day"), /not be after/);
    assert.match(bad("from=2024-01-01&to=2026-01-01&granularity=month"), /731 days/);
    assert.match(bad("from=2026-01-01&to=2026-01-02&granularity=hour"), /^granularity: /);
    assert.match(bad("from=2026-01-01&to=2026-01-02&granularity=day&tz=Mars/Olympus"), /time zone/);
    assert.match(bad("to=2026-01-02&granularity=day"), /^from: /);
  });

  it("kpis: tz only, first value wins, unknown keys dropped", () => {
    assert.deepEqual(parseQuery(kpisParamsSchema, new URLSearchParams("tz=UTC&tz=Europe/Paris&x=1")), { ok: true, value: { tz: "UTC" } });
    assert.deepEqual(parseQuery(kpisParamsSchema, new URLSearchParams("tz=")), { ok: true, value: { tz: DEFAULT_TZ } });
  });
});

describe("retention parameters", () => {
  it("defaults and parses the URL controls", () => {
    assert.deepEqual(parseRetentionControls(new URLSearchParams("")), { weeks: 12, horizon: 8 });
    assert.deepEqual(parseRetentionControls(new URLSearchParams("weeks=52&horizon=26")), { weeks: 52, horizon: 26 });
    assert.deepEqual(parseRetentionControls(new URLSearchParams("weeks=53&horizon=x")), { weeks: 12, horizon: 8 });
  });
  it("validates the API query", () => {
    const ok = parseQuery(retentionParamsSchema, new URLSearchParams("weeks=20"));
    assert.deepEqual(ok, { ok: true, value: { weeks: 20, horizon: 8, tz: "Europe/Paris" } });
    assert.equal(parseQuery(retentionParamsSchema, new URLSearchParams("horizon=27")).ok, false);
    assert.equal(parseQuery(retentionParamsSchema, new URLSearchParams("weeks=0")).ok, false);
    assert.equal(parseQuery(retentionParamsSchema, new URLSearchParams("tz=Nope/Zone")).ok, false);
  });
});
