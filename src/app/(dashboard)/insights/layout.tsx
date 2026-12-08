import { Suspense } from "react";
import { InsightsSectionNav } from "@/components/insights/section-nav";

/** Insights: product numbers from the backend's staff stats functions (staff and admin). */
export default function InsightsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-zinc-900">Insights</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Growth and activity of TwinFIT accounts, from aggregated backend stats.
        </p>
      </div>
      <Suspense fallback={null}>
        <InsightsSectionNav />
      </Suspense>
      {children}
    </div>
  );
}
