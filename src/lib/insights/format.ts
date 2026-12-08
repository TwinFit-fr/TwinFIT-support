/** Number formats shared by the Insights tiles, charts and tables (en-US, as the rest of Support). */

const count = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const decimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

/** `1,284` (`—` for null). */
export function formatCount(value: number | null | undefined): string {
  return value === null || value === undefined || !Number.isFinite(value) ? "—" : count.format(value);
}

/** Axis ticks: in full under 10,000, compact from there (`12.9K`). */
export function formatTick(value: number): string {
  return Math.abs(value) < 10_000 ? count.format(value) : compact.format(value);
}

/** `1.25` (`—` for null). */
export function formatDecimal(value: number | null | undefined): string {
  return value === null || value === undefined || !Number.isFinite(value) ? "—" : decimal.format(value);
}

/** 0.256 → `25.6%` (`—` for null). */
export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${(value * 100).toFixed(digits).replace(/\.0+$/, "")}%`;
}

/** Signed change: 0.25 → `+25%`, -0.1 → `−10%`, 0 → `0%`, null → `—`. */
export function formatChange(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const pct = Math.round(value * 100);
  if (pct === 0) return "0%";
  return pct > 0 ? `+${pct}%` : `−${Math.abs(pct)}%`;
}
