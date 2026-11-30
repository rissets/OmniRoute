"use client";

import { Suspense } from "react";
import { Card } from "@/shared/components";
import UsageAnalytics from "@/shared/components/UsageAnalytics";
import ComboHealthTab from "../analytics/ComboHealthTab";
import CostOverviewTab from "./CostOverviewTab";

/**
 * Costs overview = spend (CostOverviewTab) + usage analytics + combo health, so
 * the operator sees what was spent, what it bought, and how routing held up on
 * a single page.
 */
function CostsPageContent() {
  return (
    <div className="flex flex-col gap-8">
      <CostOverviewTab />
      <Suspense fallback={<Card className="h-64 animate-pulse" />}>
        <UsageAnalytics />
      </Suspense>
      <Suspense fallback={<Card className="h-64 animate-pulse" />}>
        <ComboHealthTab />
      </Suspense>
    </div>
  );
}

export default function CostsPage() {
  return (
    <Suspense fallback={<Card className="h-64 animate-pulse" />}>
      <CostsPageContent />
    </Suspense>
  );
}
