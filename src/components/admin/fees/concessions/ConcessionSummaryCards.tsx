import React from "react";
import { Users, Tag, Clock, ShieldCheck } from "lucide-react";
import type { ConcessionSummaryMetrics } from "../../../../types/fees";
import { formatPaiseCompact } from "../../../../lib/amountInWords";
import { FeeSummaryCard } from "../shared/FeeUI";

interface ConcessionSummaryCardsProps {
  metrics: ConcessionSummaryMetrics;
  loading?: boolean;
}

export function ConcessionSummaryCards({ metrics, loading = false }: ConcessionSummaryCardsProps) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      <FeeSummaryCard
        label="RTE & Direct Fee Waivers"
        value={formatPaiseCompact(metrics.totalWaiversPaise ?? 0)}
        subtitle={`${metrics.waivedStudentsCount ?? 0} students · ${metrics.waivedDuesCount ?? 0} fee dues`}
        icon={<ShieldCheck className="w-4 h-4" />}
        tone="blue"
        loading={loading}
      />

      <FeeSummaryCard
        label="Active Concessions"
        value={metrics.activeCount.toLocaleString()}
        subtitle={metrics.scheduledCount > 0 ? `${metrics.scheduledCount} scheduled` : "Rule & student discounts"}
        icon={<Users className="w-4 h-4" />}
        tone="emerald"
        loading={loading}
      />

      <FeeSummaryCard
        label="Monthly Concession Value"
        value={formatPaiseCompact(metrics.discountThisMonthPaise)}
        subtitle="Active student grants"
        icon={<Tag className="w-4 h-4" />}
        tone="amber"
        loading={loading}
      />

      <FeeSummaryCard
        label="Pending Approval"
        value={metrics.pendingCount.toLocaleString()}
        subtitle="Awaiting administrator review"
        icon={<Clock className="w-4 h-4" />}
        tone="slate"
        loading={loading}
      />
    </div>
  );
}
