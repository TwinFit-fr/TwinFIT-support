"use client";

import { Suspense } from "react";
import { PlansSection } from "@/components/insights/plans-section";

export default function InsightsPlansPage() {
  return (
    <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
      <PlansSection />
    </Suspense>
  );
}
