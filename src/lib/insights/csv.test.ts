import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { csvCell, csvFilename, toCsv } from "./csv.ts";
import { formatChange, formatCount, formatPercent, formatTick } from "./format.ts";

describe("csv", () => {
  it("quotes cells that need it and neutralizes formulas", () => {
    assert.equal(csvCell("plain"), "plain");
    assert.equal(csvCell('say "hi", now'), '"say ""hi"", now"');
    assert.equal(csvCell("line\nbreak"), '"line\nbreak"');
    assert.equal(csvCell("=SUM(A1)"), "'=SUM(A1)");
    assert.equal(csvCell("@cmd"), "'@cmd");
    assert.equal(csvCell(-3), "-3");
    assert.equal(csvCell(0.5), "0.5");
    assert.equal(csvCell(Number.NaN), "");
    assert.equal(csvCell(null), "");
    assert.equal(csvCell(undefined), "");
  });

  it("writes a header and one CRLF line per row", () => {
    const csv = toCsv(
      [
        { header: "period_start", value: (r: { p: string; n: number | null }) => r.p },
        { header: "signups", value: (r) => r.n },
      ],
      [{ p: "2026-12-01", n: 3 }, { p: "2026-12-02", n: null }],
    );
    assert.equal(csv, "period_start,signups\r\n2026-12-01,3\r\n2026-12-02,\r\n");
  });

  it("builds a safe file name", () => {
    assert.equal(
      csvFilename("New users / period", { from: "2026-11-01", to: "2026-12-08", granularity: "week" }),
      "twinfit-new-users-period-2026-11-01_2026-12-08-week.csv",
    );
    assert.equal(csvFilename("KPIs", { from: "a", to: "b" }), "twinfit-kpis-a_b.csv");
  });
});

describe("format", () => {
  it("formats counts, ticks, percents and changes", () => {
    assert.equal(formatCount(12840), "12,840");
    assert.equal(formatCount(null), "—");
    assert.equal(formatTick(9999), "9,999");
    assert.equal(formatTick(12900), "12.9K");
    assert.equal(formatPercent(0.256), "25.6%");
    assert.equal(formatPercent(0.25), "25%");
    assert.equal(formatChange(0.25), "+25%");
    assert.equal(formatChange(-0.1), "−10%");
    assert.equal(formatChange(0.001), "0%");
    assert.equal(formatChange(null), "—");
  });
});
