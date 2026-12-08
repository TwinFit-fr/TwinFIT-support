/**
 * The Insights sections, in menu order. Add an entry when its page exists (no empty tabs):
 * Plans (/insights/plans), Audience (/insights/audience), Retention (/insights/retention).
 * The section tabs appear once there are two or more, and keep the shared controls (query string).
 */
export type InsightsSection = { href: string; label: string };

export const INSIGHTS_SECTIONS: readonly InsightsSection[] = [
  { href: "/insights", label: "Growth" },
  { href: "/insights/plans", label: "Plans" },
  { href: "/insights/audience", label: "Audience" },
  { href: "/insights/retention", label: "Retention" },
];
