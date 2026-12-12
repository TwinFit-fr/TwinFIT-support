"use client";

import { Suspense } from "react";
import { RetentionSection } from "@/components/insights/retention-section";

export default function InsightsRetentionPage() {
  return (
    <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
      <RetentionSection />
    </Suspense>
  );
}
