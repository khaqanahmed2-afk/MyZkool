import React, { useState, useMemo } from "react";
import { ChevronDown, ChevronRight, Calendar, CheckCircle2, Info } from "lucide-react";
import { formatPaise, formatDateDisplay, getStatusBadgeConfig } from "./ledgerFormatters";
import type {
  FeeBillingPeriodGroup,
  FeeObligationBreakdownItem,
} from "../../../../types/studentFeeLedger";

type ScheduleFilter = "all" | "outstanding" | "paid" | "overdue" | "upcoming";

interface Props {
  feeSchedule: FeeBillingPeriodGroup[];
  feeBreakdown: FeeObligationBreakdownItem[];
  hasFeeStructure?: boolean;
  hasTransport?: boolean;
  onInspectObligation: (item: FeeObligationBreakdownItem) => void;
  onCollectPayment?: () => void;
}

export const StudentFeeScheduleTab: React.FC<Props> = ({
  feeSchedule,
  feeBreakdown,
  hasFeeStructure = false,
  hasTransport = false,
  onInspectObligation,
  onCollectPayment,
}) => {
  const [statusFilter, setStatusFilter] = useState<ScheduleFilter>("all");
  const [expandedPeriods, setExpandedPeriods] = useState<Record<string, boolean>>({});

  // Fallback grouping if caller constructed StudentLedgerDetails without precomputed fee_schedule
  const resolvedGroups = useMemo<FeeBillingPeriodGroup[]>(() => {
    if (feeSchedule && feeSchedule.length > 0) return feeSchedule;
    if (!feeBreakdown || feeBreakdown.length === 0) return [];

    const byPeriod = new Map<string, FeeBillingPeriodGroup>();
    for (const item of feeBreakdown) {
      if (item.status === "Cancelled") continue;
      const key = item.term_id || item.billing_period || "session";
      if (!byPeriod.has(key)) {
        byPeriod.set(key, {
          period_key: key,
          period_label: item.billing_period || item.academic_year || "Fee Schedule",
          due_date: item.due_date || null,
          gross_paise: 0,
          concession_paise: 0,
          net_paise: 0,
          paid_paise: 0,
          balance_paise: 0,
          overdue_paise: 0,
          due_today_paise: 0,
          upcoming_paise: 0,
          status: "Upcoming",
          items: [],
        });
      }
      const grp = byPeriod.get(key)!;
      const net = Math.max(0, item.original_amount_paise - item.waived_paise);
      grp.items.push(item);
      grp.gross_paise += item.original_amount_paise;
      grp.concession_paise += item.waived_paise;
      grp.net_paise += net;
      grp.paid_paise += item.paid_paise;
      grp.balance_paise += item.pending_paise;
      if (item.status === "Overdue") grp.overdue_paise += item.pending_paise;
      else if (item.status === "Due Today") grp.due_today_paise += item.pending_paise;
      else if (item.pending_paise > 0) grp.upcoming_paise += item.pending_paise;
    }

    return Array.from(byPeriod.values()).map((g) => {
      let status: FeeBillingPeriodGroup["status"] = "Upcoming";
      if (g.balance_paise === 0) {
        status = g.items.every((i) => i.status === "Waived") ? "Waived" : "Paid";
      } else if (g.overdue_paise > 0) status = "Overdue";
      else if (g.due_today_paise > 0) status = "Due Today";
      else if (g.paid_paise > 0) status = "Partial";
      return { ...g, status };
    });
  }, [feeSchedule, feeBreakdown]);

  const filteredGroups = useMemo(() => {
    return resolvedGroups.filter((grp) => {
      if (statusFilter === "all") return true;
      if (statusFilter === "outstanding") return grp.balance_paise > 0;
      if (statusFilter === "paid") return grp.balance_paise === 0;
      if (statusFilter === "overdue") return grp.overdue_paise > 0;
      if (statusFilter === "upcoming") return grp.balance_paise > 0 && grp.overdue_paise === 0;
      return true;
    });
  }, [resolvedGroups, statusFilter]);

  const togglePeriod = (key: string) => {
    setExpandedPeriods((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  if (resolvedGroups.length === 0) {
    return (
      <div className="p-8 text-center bg-slate-50/70 rounded-xl border border-dashed border-slate-200 space-y-2">
        <Calendar className="w-7 h-7 mx-auto text-slate-300" />
        <p className="text-sm font-semibold text-slate-800">
          {!hasFeeStructure && !hasTransport
            ? "No fee schedule generated yet"
            : "No fee dues recorded for this academic year"}
        </p>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          {!hasFeeStructure && !hasTransport
            ? "Assign a fee structure or transport route to generate billing periods for this student."
            : "Charges will appear here once monthly, term, or transport dues are generated."}
        </p>
      </div>
    );
  }

  const filterTabs: Array<{ id: ScheduleFilter; label: string }> = [
    { id: "all", label: "All" },
    { id: "outstanding", label: "Outstanding" },
    { id: "paid", label: "Paid" },
    { id: "overdue", label: "Overdue" },
    { id: "upcoming", label: "Upcoming" },
  ];

  return (
    <div className="space-y-3">
      {/* Compact Filter Pills */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {filterTabs.map((f) => {
            const active = statusFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? "bg-[#EFF6FF] text-[#1D4ED8] border border-blue-200 font-semibold"
                    : "bg-white text-slate-600 border border-[#E6EAF3] hover:bg-slate-50"
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        <span className="text-[11px] text-slate-400">
          Showing {filteredGroups.length} of {resolvedGroups.length} billing period{resolvedGroups.length === 1 ? "" : "s"}
        </span>
      </div>

      {filteredGroups.length === 0 ? (
        <div className="p-8 text-center bg-slate-50/70 rounded-xl border border-dashed border-slate-200 space-y-1.5">
          <CheckCircle2 className="w-6 h-6 mx-auto text-emerald-500" />
          <p className="text-xs font-semibold text-slate-700">No billing periods match this filter.</p>
          <button
            type="button"
            onClick={() => setStatusFilter("all")}
            className="text-xs text-[#2563EB] hover:underline font-medium cursor-pointer"
          >
            Show all billing periods
          </button>
        </div>
      ) : (
        <div className="border border-[#E6EAF3] rounded-xl overflow-hidden bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E6EAF3] text-[11px] font-semibold text-[#5B6478]">
                  <th className="py-2.5 px-3.5">Billing Period</th>
                  <th className="py-2.5 px-3 text-right">Total Fee</th>
                  <th className="py-2.5 px-3 text-right">Paid</th>
                  <th className="py-2.5 px-3 text-right">Balance</th>
                  <th className="py-2.5 px-3 hidden sm:table-cell">Due Date</th>
                  <th className="py-2.5 px-3.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredGroups.map((grp) => {
                  const isExpanded = Boolean(expandedPeriods[grp.period_key]);
                  const badge = getStatusBadgeConfig(grp.status);
                  const headCount = grp.items.length;

                  return (
                    <React.Fragment key={grp.period_key}>
                      <tr
                        onClick={() => togglePeriod(grp.period_key)}
                        className="hover:bg-blue-50/30 cursor-pointer transition-colors"
                      >
                        <td className="py-3 px-3.5">
                          <div className="flex items-center gap-2">
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                            ) : (
                              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                            )}
                            <div>
                              <div className="font-semibold text-[#141A2E]">{grp.period_label}</div>
                              <div className="text-[11px] text-[#5B6478]">
                                {headCount} fee {headCount === 1 ? "item" : "items"}
                                {grp.concession_paise > 0 && ` • Concession ${formatPaise(grp.concession_paise)}`}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums font-medium text-[#141A2E]">
                          {formatPaise(grp.net_paise)}
                          {grp.concession_paise > 0 && grp.gross_paise > grp.net_paise && (
                            <div className="text-[10px] text-slate-400 line-through">
                              {formatPaise(grp.gross_paise)}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums font-semibold text-emerald-700">
                          {grp.paid_paise > 0 ? formatPaise(grp.paid_paise) : "—"}
                        </td>
                        <td
                          className={`py-3 px-3 text-right tabular-nums font-bold ${
                            grp.overdue_paise > 0
                              ? "text-rose-700"
                              : grp.balance_paise > 0
                              ? "text-[#141A2E]"
                              : "text-emerald-700"
                          }`}
                        >
                          {formatPaise(grp.balance_paise)}
                        </td>
                        <td className="py-3 px-3 text-[#5B6478] whitespace-nowrap hidden sm:table-cell">
                          {grp.due_date ? formatDateDisplay(grp.due_date) : "—"}
                        </td>
                        <td className="py-3 px-3.5 text-right whitespace-nowrap">
                          <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold ${badge.className}`}>
                            {badge.label}
                          </span>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr>
                          <td colSpan={6} className="bg-[#F8FAFC] px-4 py-3 border-t border-b border-[#E6EAF3]">
                            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                              <table className="w-full text-left text-[11px]">
                                <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-100">
                                  <tr>
                                    <th className="py-2 px-3">Fee Head</th>
                                    <th className="py-2 px-3 text-right">Amount</th>
                                    <th className="py-2 px-3 text-right hidden sm:table-cell">Concession</th>
                                    <th className="py-2 px-3 text-right">Paid</th>
                                    <th className="py-2 px-3 text-right">Balance</th>
                                    <th className="py-2 px-3 text-right">Status</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {grp.items.map((item) => {
                                    const itemBadge = getStatusBadgeConfig(item.status);
                                    return (
                                      <tr
                                        key={item.id}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onInspectObligation(item);
                                        }}
                                        className="hover:bg-blue-50/40 cursor-pointer transition-colors"
                                        title="Click to inspect breakdown & receipts"
                                      >
                                        <td className="py-2 px-3">
                                          <div className="flex items-center gap-1.5 font-medium text-slate-800">
                                            <span>{item.description}</span>
                                            <Info className="w-3 h-3 text-slate-300" />
                                          </div>
                                        </td>
                                        <td className="py-2 px-3 text-right tabular-nums text-slate-700">
                                          {formatPaise(item.original_amount_paise)}
                                        </td>
                                        <td className="py-2 px-3 text-right tabular-nums text-teal-700 hidden sm:table-cell">
                                          {item.waived_paise > 0 ? `-${formatPaise(item.waived_paise)}` : "—"}
                                        </td>
                                        <td className="py-2 px-3 text-right tabular-nums font-medium text-emerald-700">
                                          {item.paid_paise > 0 ? formatPaise(item.paid_paise) : "—"}
                                        </td>
                                        <td
                                          className={`py-2 px-3 text-right tabular-nums font-semibold ${
                                            item.status === "Overdue"
                                              ? "text-rose-700"
                                              : item.pending_paise > 0
                                              ? "text-slate-900"
                                              : "text-slate-400"
                                          }`}
                                        >
                                          {formatPaise(item.pending_paise)}
                                        </td>
                                        <td className="py-2 px-3 text-right whitespace-nowrap">
                                          <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] ${itemBadge.className}`}>
                                            {itemBadge.label}
                                          </span>
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
