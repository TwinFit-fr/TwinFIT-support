/**
 * Chart colors and chrome for Insights (light only, like the rest of Support). Categorical slots
 * are taken in this order and never cycled: a chart with more series folds the rest into
 * "Other". Slot 2 is under 3:1 on white, so every chart card also has a table view.
 */
export const SERIES_COLORS = [
  "#257de0", // 1 blue
  "#f47230", // 2 orange
  "#00b894", // 3 aqua
  "#f2a600", // 4 yellow
  "#ee7fac", // 5 magenta
  "#008a17", // 6 green
  "#6a4ce2", // 7 violet
  "#ec4647", // 8 red
] as const;

export const CHART_CHROME = {
  surface: "#ffffff",
  grid: "#e7e7e7",
  axis: "#c2c2c2",
  tick: "#666666",
  cursor: "rgba(24, 24, 27, 0.05)",
} as const;

export const CHART_HEIGHT = 220;
