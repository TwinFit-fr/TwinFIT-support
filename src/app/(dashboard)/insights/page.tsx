"use client";

import { Suspense } from "react";
import { GrowthSection } from "@/components/insights/growth-section";

export default function InsightsGrowthPage() {
  return (
    <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
      <GrowthSection />
    </Suspense>
  );
}
