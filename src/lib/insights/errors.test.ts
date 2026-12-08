import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { statsFailure } from "./errors.ts";

describe("statsFailure", () => {
  it("turns a stats function refusal into a 400 with its reason", () => {
    assert.deepEqual(statsFailure('support_stats: invalid time zone "Mars/Base" (IANA name expected, e.g. Europe/Paris)'), {
      status: 400,
      error: 'invalid time zone "Mars/Base" (IANA name expected, e.g. Europe/Paris)',
    });
  });
  it("keeps other failures as 500", () => {
    assert.deepEqual(statsFailure("field 'support_stats_kpis' not found in type: 'query_root'"), {
      status: 500,
      error: "field 'support_stats_kpis' not found in type: 'query_root'",
    });
  });
});
