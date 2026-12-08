/** Steps of a value axis at each power of ten: 1, 2, 2.5, 5 (then 10, 20, 25, 50…). */
const STEPS = [1, 2, 2.5, 5];

/**
 * Ticks of a value axis that starts at 0 and ends at the lowest round top above `peak`: the step
 * is 1, 2, 2.5 or 5 × 10ⁿ, with at most `maxIntervals` intervals (so at most 6 ticks). Recharts'
 * own nice ticks keep a fixed tick count and can end at twice the peak (423 → 800); this ends at
 * 500. `integers` keeps the step whole (counts); without it, steps go below 1 (shares).
 */
export function axisTicks(peak: number, { integers = true, maxIntervals = 5 } = {}): number[] {
  const top = Number.isFinite(peak) && peak > 0 ? peak : 0;
  if (top === 0) return [0, 1];
  const exponent = Math.floor(Math.log10(top / maxIntervals));
  let best: { step: number; intervals: number } | null = null;
  for (let e = exponent - 1; e <= exponent + 1; e++) {
    for (const s of STEPS) {
      const step = Number((s * 10 ** e).toPrecision(12));
      if (integers && (step < 1 || !Number.isInteger(step))) continue;
      const intervals = Math.max(1, Math.ceil(top / step - 1e-9));
      if (intervals > maxIntervals) continue;
      const end = intervals * step;
      // Lowest top; on a tie, more intervals (more grid lines).
      if (!best || end < best.step * best.intervals - 1e-9 || (Math.abs(end - best.step * best.intervals) < 1e-9 && intervals > best.intervals)) {
        best = { step, intervals };
      }
    }
  }
  if (!best) return [0, top];
  return Array.from({ length: best.intervals + 1 }, (_, i) => Number((i * best.step).toPrecision(12)));
}
