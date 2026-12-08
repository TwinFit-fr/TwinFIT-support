"use client";

import { Suspense } from "react";
import { AudienceSection } from "@/components/insights/audience-section";

export default function InsightsAudiencePage() {
  return (
    <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
      <AudienceSection />
    </Suspense>
  );
}
