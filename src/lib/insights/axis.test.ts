import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { axisTicks } from "./axis.ts";

describe("axisTicks", () => {
  it("ends at the lowest round top above the peak", () => {
    assert.deepEqual(axisTicks(423), [0, 100, 200, 300, 400, 500]);
    assert.deepEqual(axisTicks(401), [0, 100, 200, 300, 400, 500]);
    assert.deepEqual(axisTicks(1300), [0, 500, 1000, 1500]);
    assert.deepEqual(axisTicks(53), [0, 20, 40, 60]);
    assert.deepEqual(axisTicks(22), [0, 5, 10, 15, 20, 25]);
    assert.deepEqual(axisTicks(6000), [0, 2000, 4000, 6000]);
    assert.deepEqual(axisTicks(100), [0, 20, 40, 60, 80, 100]);
  });

  it("keeps whole steps for counts", () => {
    assert.deepEqual(axisTicks(3), [0, 1, 2, 3]);
    assert.deepEqual(axisTicks(1), [0, 1]);
    assert.deepEqual(axisTicks(7), [0, 2, 4, 6, 8]);
  });

  it("goes below 1 for shares", () => {
    assert.deepEqual(axisTicks(0.33, { integers: false }), [0, 0.1, 0.2, 0.3, 0.4]);
    assert.deepEqual(axisTicks(0.95, { integers: false }), [0, 0.2, 0.4, 0.6, 0.8, 1]);
    assert.deepEqual(axisTicks(4.66, { integers: false }), [0, 1, 2, 3, 4, 5]);
  });

  it("has a 0-1 axis for no data", () => {
    assert.deepEqual(axisTicks(0), [0, 1]);
    assert.deepEqual(axisTicks(Number.NaN), [0, 1]);
  });
});
