/**
 * FeeDashboard — /admin/fees
 *
 * Senior Full-Stack Engineered Fee Management Dashboard
 * Features:
 * - Direct integration with PostgreSQL RPCs & multi-tenant security
 * - Authoritative financial metrics: Total Collected, Outstanding Dues, Overdue (strictly a subset)
 * - Academic Year, Class, Date Range, and Status filtering
 * - Interactive Collection Trend chart with tooltips & Indian currency scales
 * - Mathematically verified Fee Status Donut Chart (mutually exclusive percentages summing to 100%)
 * - Paginated Recent Collections with live search, payment mode, and receipt detail slide-over
 * - Paginated Top Pending Dues with student search, class filter, and overdue age badges
 * - Quick Actions for Invoices, Payments, Fee Structures, and Reminders
 * - Skeleton loaders, accessible controls, and resilient offline/localStorage fallback
 */

import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useNavigate, Link } from "react-router-dom";
import {
  CreditCard,
  IndianRupee,
  Receipt,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ArrowRight,
  Grid3X3,
  X,
  ChevronRight,
  ChevronLeft,
  RefreshCw,
  Sparkles,
  Printer,
  ExternalLink,
  Users,
  Bell,
  FileText,
  MoreVertical,
  Plus,
  BarChart3,
  Search,
  Filter,
  Calendar,
  ChevronDown,
} from "lucide-react";
import { useAuth } from "../../../context/AuthContext";
import {
  getFeeDashboardMetrics,
  getDashboardRecentCollections,
  getDashboardTopPendingDues,
  formatIndianAxisRupees,
  computeNiceAxisScale,
  computeReconciledPercentages,
  type DashboardMetricsResult,
  type DashboardRecentTransaction,
  type DashboardTopPendingDue,
  type MonthlyTrendPoint,
} from "../../../services/feeDashboardService";
import { getReceiptById } from "../../../services/collectionService";
import { getFeeHeads, getFeeTerms, getFeeStructures, getFeeSettings } from "../../../services/feeSetupService";
import { getAcademicYearsForSchool } from "../../../services/academicService";
import { getClassesWithSections } from "../../../services/classSectionService";
import { getTodayIST } from "../../../services/feeCalculationService";
import { generateReceiptHTML } from "../../../lib/receiptTemplate";
import type { FeeReceipt, FeeReceiptItem, FeePayment } from "../../../types/collection";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmt(paise: number): string {
  const num = Number(paise);
  if (!Number.isFinite(num)) return "₹0";
  return "₹" + Math.round(num / 100).toLocaleString("en-IN");
}

function formatDateShort(dateStr: string): string {
  try {
    return new Date(dateStr).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
    });
  } catch {
    return dateStr;
  }
}

function formatDateFull(dateStr: string): string {
  try {
    return new Date(dateStr).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return dateStr;
  }
}

// ─── Grouped Bar Chart: Collection Overview ───────────────────────────────────

function CollectionBarChart({
  data,
  loading,
  error,
  onRetry,
  dateRangeFilter,
}: {
  data: MonthlyTrendPoint[];
  loading: boolean;
  error?: string | null;
  onRetry?: () => void;
  dateRangeFilter?: "all" | "this_month" | "last_30_days";
}) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  if (loading) {
    return (
      <div className="flex flex-col justify-between h-[260px] pt-4" aria-busy="true" aria-label="Loading collection chart">
        <div className="flex items-end gap-2.5 h-[205px] pl-12 pr-2">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="flex-1 flex items-end justify-center gap-1 h-full">
              <div
                className="flex-1 max-w-[14px] bg-blue-100/80 animate-pulse rounded-t"
                style={{ height: `${30 + ((i * 19) % 60)}%` }}
              />
              <div
                className="flex-1 max-w-[14px] bg-emerald-100/80 animate-pulse rounded-t"
                style={{ height: `${18 + ((i * 13) % 45)}%` }}
              />
            </div>
          ))}
        </div>
        <div className="flex gap-2 pl-12 pr-2">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="flex-1 h-3 bg-slate-100 animate-pulse rounded" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="h-[260px] flex flex-col items-center justify-center text-center px-4 bg-red-50/40 rounded-xl border border-red-100">
        <AlertTriangle className="w-6 h-6 text-red-500 mb-2" />
        <p className="text-xs font-semibold text-red-800">Unable to load collection trend</p>
        <p className="text-[11px] text-red-600 mt-0.5 max-w-xs">{error}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-red-200 rounded-lg text-xs font-semibold text-red-700 hover:bg-red-50 transition cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" /> Retry
          </button>
        )}
      </div>
    );
  }

  const hasAnyValues = data.some((d) => d.billedPaise > 0 || d.collectedPaise > 0);
  if (data.length === 0 || !hasAnyValues) {
    return (
      <div className="h-[260px] flex flex-col items-center justify-center text-center px-4 bg-slate-50/60 rounded-xl border border-dashed border-slate-200">
        <BarChart3 className="w-7 h-7 text-slate-300 mb-2" />
        <p className="text-xs font-semibold text-slate-700">No billing or collection activity</p>
        <p className="text-[11px] text-slate-500 mt-0.5">
          {dateRangeFilter && dateRangeFilter !== "all"
            ? "No dues or receipts fall within the selected date range."
            : "Monthly billed fees and collected receipts will appear here once recorded."}
        </p>
      </div>
    );
  }

  const todayIST = getTodayIST();
  const curMonthKey = todayIST.slice(0, 7);
  const maxPaise = Math.max(...data.map((d) => Math.max(d.billedPaise, d.collectedPaise)), 0);
  const { yMaxRupees, ticks } = computeNiceAxisScale(maxPaise);
  const yTicksDesc = [...ticks].reverse();
  const hasFutureMonths = data.some((d) => d.isFuture ?? d.month > curMonthKey);

  return (
    <div className="w-full flex flex-col justify-between" onMouseLeave={() => setActiveIdx(null)}>
      <div className="relative w-full overflow-x-auto pb-1">
        <div className="min-w-[460px] w-full flex gap-2 pt-3">
          {/* Y-Axis Labels Column */}
          <div className="relative w-12 sm:w-14 shrink-0 h-[212px] select-none" aria-hidden="true">
            {yTicksDesc.map((tickRupees, idx) => (
              <span
                key={tickRupees}
                style={{ top: `${(idx / 4) * 100}%` }}
                className="absolute right-1 -translate-y-1/2 text-[10px] font-medium text-slate-400 leading-none tabular-nums"
              >
                {formatIndianAxisRupees(tickRupees)}
              </span>
            ))}
          </div>

          {/* Plot Canvas + X-Axis Labels */}
          <div className="flex-1 min-w-0">
            <div className="relative h-[212px] border-b border-slate-200">
              {/* Horizontal Gridlines (strictly aligned with Y-axis tick centers) */}
              <div className="absolute inset-0 pointer-events-none" aria-hidden="true">
                {yTicksDesc.map((tickRupees, idx) => (
                  <div
                    key={tickRupees}
                    style={{ top: `${(idx / 4) * 100}%` }}
                    className={`absolute left-0 right-0 ${
                      idx === yTicksDesc.length - 1
                        ? "border-t border-transparent"
                        : "border-t border-dashed border-slate-100"
                    }`}
                  />
                ))}
              </div>

              {/* Grouped Month Columns */}
              <div
                className="relative z-10 grid h-full gap-1 sm:gap-1.5"
                style={{ gridTemplateColumns: `repeat(${data.length}, minmax(0, 1fr))` }}
                role="list"
                aria-label="Monthly billed fees and actual collections"
              >
                {data.map((d, i) => {
                  const isFuture = d.isFuture ?? d.month > curMonthKey;
                  const isCurrent = d.isCurrent ?? d.month === curMonthKey;
                  const inRange = d.inDateRange !== false;
                  const billedPctH = yMaxRupees > 0 ? Math.min(100, (d.billedPaise / 100 / yMaxRupees) * 100) : 0;
                  const collPctH = yMaxRupees > 0 ? Math.min(100, (d.collectedPaise / 100 / yMaxRupees) * 100) : 0;
                  const collRatioPct =
                    d.billedPaise > 0
                      ? Math.round((d.collectedPaise / d.billedPaise) * 1000) / 10
                      : d.collectedPaise > 0
                      ? 100
                      : 0;
                  const displayFullLabel = d.fullLabel || d.label;
                  const isHovered = activeIdx === i;

                  const tooltipAlignClass =
                    i <= 1
                      ? "left-0 translate-x-0"
                      : i >= data.length - 2
                      ? "right-0 translate-x-0"
                      : "left-1/2 -translate-x-1/2";

                  return (
                    <div
                      key={d.month}
                      role="listitem"
                      tabIndex={0}
                      aria-label={`${displayFullLabel}${isFuture ? " (Upcoming)" : isCurrent ? " (Current)" : ""}: Billed ${fmt(d.billedPaise)}, Collected ${fmt(d.collectedPaise)}, Collection rate ${d.billedPaise > 0 ? `${collRatioPct}%` : "N/A"}`}
                      onMouseEnter={() => setActiveIdx(i)}
                      onFocus={() => setActiveIdx(i)}
                      onBlur={() => setActiveIdx((prev) => (prev === i ? null : prev))}
                      className={`relative h-full flex items-end justify-center px-0.5 rounded-t-lg outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]/40 cursor-pointer transition-colors ${
                        isHovered
                          ? "bg-slate-100/80"
                          : isCurrent
                          ? "bg-blue-50/40"
                          : isFuture
                          ? "bg-slate-50/60"
                          : ""
                      } ${!inRange && dateRangeFilter && dateRangeFilter !== "all" ? "opacity-35" : ""}`}
                    >
                      {/* Side-by-side Grouped Bars: Billed (Left) & Collected (Right) */}
                      <div className="w-full h-full flex items-end justify-center gap-[2px] sm:gap-[3px]">
                        {/* Bar 1: Billed Fees */}
                        <div className="flex-1 max-w-[14px] h-full flex items-end">
                          {d.billedPaise > 0 ? (
                            <div
                              className={`w-full rounded-t-sm transition-colors ${
                                isFuture
                                  ? "bg-[#DBEAFE] border border-dashed border-[#60A5FA]/80"
                                  : isHovered
                                  ? "bg-[#60A5FA]"
                                  : "bg-[#93C5FD]"
                              }`}
                              style={{ height: `${Math.max(2, billedPctH)}%` }}
                            />
                          ) : (
                            <div className="w-full h-[2px] rounded-full bg-slate-200/70" />
                          )}
                        </div>

                        {/* Bar 2: Actual Collections */}
                        <div className="flex-1 max-w-[14px] h-full flex items-end">
                          {d.collectedPaise > 0 ? (
                            <div
                              className={`w-full rounded-t-sm transition-colors ${
                                isHovered ? "bg-[#059669]" : "bg-[#10B981]"
                              }`}
                              style={{ height: `${Math.max(2, collPctH)}%` }}
                            />
                          ) : (
                            <div className="w-full h-[2px] rounded-full bg-slate-200/70" />
                          )}
                        </div>
                      </div>

                      {/* Accessible Floating Tooltip */}
                      {isHovered && (
                        <div
                          role="tooltip"
                          className={`absolute top-1 z-30 pointer-events-none w-48 bg-slate-900/95 text-white px-3 py-2.5 rounded-xl shadow-xl text-xs border border-slate-700/80 ${tooltipAlignClass}`}
                        >
                          <div className="flex items-center justify-between gap-2 border-b border-slate-700/80 pb-1.5 mb-1.5">
                            <span className="font-semibold text-slate-100 text-[11px]">{displayFullLabel}</span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wide ${
                                isFuture
                                  ? "bg-slate-700 text-slate-300"
                                  : isCurrent
                                  ? "bg-blue-500/25 text-blue-300"
                                  : "bg-emerald-500/20 text-emerald-300"
                              }`}
                            >
                              {isFuture ? "Upcoming" : isCurrent ? "Current" : "Completed"}
                            </span>
                          </div>
                          <div className="space-y-1 text-[11px]">
                            <div className="flex items-center justify-between gap-3">
                              <span className="flex items-center gap-1.5 text-blue-300">
                                <span className="w-2 h-2 rounded-xs bg-[#93C5FD]" /> Billed
                              </span>
                              <span className="font-semibold tabular-nums text-white">{fmt(d.billedPaise)}</span>
                            </div>
                            <div className="flex items-center justify-between gap-3">
                              <span className="flex items-center gap-1.5 text-emerald-300">
                                <span className="w-2 h-2 rounded-xs bg-[#10B981]" /> Collected
                              </span>
                              <span className="font-semibold tabular-nums text-white">{fmt(d.collectedPaise)}</span>
                            </div>
                            <div className="flex items-center justify-between gap-3 pt-1 border-t border-slate-800">
                              <span className="text-slate-400">Collection Rate</span>
                              <span className="font-bold tabular-nums text-slate-100">
                                {d.billedPaise > 0
                                  ? `${collRatioPct}%`
                                  : d.collectedPaise > 0
                                  ? "Advance"
                                  : "—"}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* X-Axis Month Labels */}
            <div
              className="grid gap-1 sm:gap-1.5 pt-2"
              style={{ gridTemplateColumns: `repeat(${data.length}, minmax(0, 1fr))` }}
            >
              {data.map((d, i) => {
                const isFuture = d.isFuture ?? d.month > curMonthKey;
                const isCurrent = d.isCurrent ?? d.month === curMonthKey;
                const inRange = d.inDateRange !== false;
                const yearNum = d.month?.slice(2, 4);
                const prevYearNum = i > 0 ? data[i - 1].month?.slice(2, 4) : yearNum;
                const showYearTag = i === 0 || yearNum !== prevYearNum;

                return (
                  <div
                    key={d.month}
                    className={`text-center leading-tight select-none ${
                      !inRange && dateRangeFilter && dateRangeFilter !== "all" ? "opacity-35" : ""
                    }`}
                  >
                    <span
                      className={`block text-[10.5px] ${
                        isCurrent
                          ? "font-bold text-[#2563EB]"
                          : isFuture
                          ? "font-medium text-slate-400"
                          : "font-medium text-slate-600"
                      }`}
                    >
                      {d.label}
                    </span>
                    {showYearTag && yearNum ? (
                      <span className="block text-[9px] text-slate-400 font-medium">'{yearNum}</span>
                    ) : isCurrent ? (
                      <span className="block text-[9px] text-[#2563EB] font-semibold">Now</span>
                    ) : isFuture ? (
                      <span className="block text-[9px] text-slate-400/80">Plan</span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Concise Status Footer */}
      {(hasFutureMonths || (dateRangeFilter && dateRangeFilter !== "all")) && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 mt-1 border-t border-slate-100 text-[11px] text-slate-500">
          {hasFutureMonths ? (
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-2.5 rounded-xs bg-[#DBEAFE] border border-dashed border-[#60A5FA] inline-block" />
              Upcoming scheduled months shown with dashed bars
            </span>
          ) : (
            <span />
          )}
          {dateRangeFilter && dateRangeFilter !== "all" && (
            <span className="text-[#2563EB] font-semibold">
              Filtered: {dateRangeFilter === "this_month" ? "This Month" : "Last 30 Days"}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Mathematically Reconciled Donut Chart ────────────────────────────────────

function DonutChart({
  collected,
  pendingCurrent,
  overdue,
  netBilled,
  settlementRatePct,
  loading,
  error,
  onRetry,
}: {
  collected: number;
  pendingCurrent: number;
  overdue: number;
  netBilled: number;
  settlementRatePct: number;
  loading: boolean;
  error?: string | null;
  onRetry?: () => void;
}) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const total = collected + pendingCurrent + overdue;

  if (loading) {
    return (
      <div className="flex flex-col sm:flex-row items-center justify-center gap-6 py-4 my-auto" aria-busy="true" aria-label="Loading fee breakdown">
        <div className="w-36 h-36 rounded-full border-[14px] border-slate-100 border-t-blue-500 animate-spin shrink-0" />
        <div className="space-y-3 w-full max-w-[200px]">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-9 bg-slate-100 rounded-lg animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="py-8 flex flex-col items-center justify-center text-center px-4 bg-red-50/40 rounded-xl border border-red-100 my-auto">
        <AlertTriangle className="w-6 h-6 text-red-500 mb-2" />
        <p className="text-xs font-semibold text-red-800">Unable to load fee breakdown</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-red-200 rounded-lg text-xs font-semibold text-red-700 hover:bg-red-50 transition cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" /> Retry
          </button>
        )}
      </div>
    );
  }

  if (total <= 0) {
    return (
      <div className="flex flex-col items-center justify-center py-8 gap-2 my-auto bg-slate-50/60 rounded-xl border border-dashed border-slate-200">
        <div className="w-28 h-28 rounded-full border-[12px] border-slate-100 flex items-center justify-center">
          <span className="text-xs text-slate-400 font-semibold">0%</span>
        </div>
        <p className="text-xs font-medium text-slate-500">No net billed demand for selected filters</p>
      </div>
    );
  }

  const pcts = computeReconciledPercentages([collected, pendingCurrent, overdue]);
  const segments = [
    { key: "paid", color: "#10B981", label: "Paid Against Fees", shortLabel: "Settled", amount: collected, pct: pcts[0] },
    { key: "current", color: "#3B82F6", label: "Not Yet Overdue", shortLabel: "Current", amount: pendingCurrent, pct: pcts[1] },
    { key: "overdue", color: "#EF4444", label: "Overdue Dues", shortLabel: "Overdue", amount: overdue, pct: pcts[2] },
  ];

  // Crisp non-overlapping geometry with clean white gaps
  const r = 54;
  const cx = 76;
  const cy = 76;
  const sw = 18;
  const C = 2 * Math.PI * r;
  const activeCount = segments.filter((s) => s.amount > 0).length;
  const gapLen = activeCount > 1 ? 3 : 0;
  const usableC = C - activeCount * gapLen;

  let cumulativeOffset = C * 0.25; // start cleanly at 12 o'clock
  const arcs = segments.map((s) => {
    if (s.amount <= 0) {
      return { ...s, len: 0, dashOffset: cumulativeOffset };
    }
    const rawLen = (s.amount / total) * usableC;
    const len = Math.max(2, rawLen);
    const dashOffset = cumulativeOffset;
    cumulativeOffset -= len + gapLen;
    return { ...s, len, dashOffset };
  });

  const activeSeg = segments.find((s) => s.key === hoveredKey) || null;
  const centerPct =
    activeSeg !== null
      ? `${activeSeg.pct}%`
      : `${netBilled > 0 ? Math.min(100, Math.round((collected / netBilled) * 1000) / 10) : settlementRatePct}%`;
  const centerLabel = activeSeg !== null ? activeSeg.shortLabel : "Settled";

  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-5 py-2 my-auto">
      <div className="relative shrink-0">
        <svg
          viewBox="0 0 152 152"
          className="w-36 h-36 sm:w-40 sm:h-40"
          role="img"
          aria-label={`Fee demand breakdown: ${pcts[0]}% Paid Against Fees, ${pcts[1]}% Not Yet Overdue, ${pcts[2]}% Overdue Dues`}
        >
          <circle cx={cx} cy={cy} r={r} fill="none" stroke="#F1F5F9" strokeWidth={sw} />
          {arcs.map(
            (arc) =>
              arc.len > 0 && (
                <circle
                  key={arc.key}
                  cx={cx}
                  cy={cy}
                  r={r}
                  fill="none"
                  stroke={arc.color}
                  strokeWidth={hoveredKey === arc.key ? sw + 3 : sw}
                  strokeDasharray={`${arc.len} ${C}`}
                  strokeDashoffset={arc.dashOffset}
                  strokeLinecap="butt"
                  opacity={hoveredKey && hoveredKey !== arc.key ? 0.45 : 1}
                  className="cursor-pointer transition-all duration-150"
                  onMouseEnter={() => setHoveredKey(arc.key)}
                  onMouseLeave={() => setHoveredKey(null)}
                />
              )
          )}
          <text
            x={cx}
            y={cy - 3}
            textAnchor="middle"
            fontSize={activeSeg ? 18 : 20}
            fontWeight="bold"
            fill="#0F172A"
            fontFamily="system-ui, sans-serif"
          >
            {centerPct}
          </text>
          <text
            x={cx}
            y={cy + 14}
            textAnchor="middle"
            fontSize={10}
            fontWeight="600"
            fill="#64748B"
            fontFamily="system-ui, sans-serif"
          >
            {centerLabel}
          </text>
        </svg>
      </div>

      <div className="space-y-2 text-xs flex-1 w-full min-w-0">
        {segments.map((s) => {
          const isActive = hoveredKey === s.key;
          return (
            <button
              key={s.key}
              type="button"
              onMouseEnter={() => setHoveredKey(s.key)}
              onMouseLeave={() => setHoveredKey(null)}
              onFocus={() => setHoveredKey(s.key)}
              onBlur={() => setHoveredKey(null)}
              className={`w-full text-left flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl border transition cursor-pointer ${
                isActive
                  ? "bg-slate-50 border-slate-200 shadow-2xs"
                  : "border-transparent hover:bg-slate-50/70"
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-3 h-3 rounded-full shrink-0" style={{ background: s.color }} />
                <div className="min-w-0">
                  <div className="font-semibold text-slate-800 truncate">{s.label}</div>
                  <div className="text-[11px] font-medium text-slate-500 tabular-nums">{fmt(s.amount)}</div>
                </div>
              </div>
              <span className="font-bold text-slate-800 tabular-nums shrink-0">{s.pct}%</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ─── Main Fee Dashboard Component ─────────────────────────────────────────────

export default function FeeDashboard() {
  const { schoolId } = useAuth();
  const navigate = useNavigate();

  // Filter States
  const [academicYears, setAcademicYears] = useState<Array<{ id: string; label: string; is_current: boolean }>>([]);
  const [selectedYearId, setSelectedYearId] = useState<string>("");
  const [selectedYearLabel, setSelectedYearLabel] = useState<string>("Current Year");
  const [classesList, setClassesList] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedClassId, setSelectedClassId] = useState<string>("");
  const [dateRangeFilter, setDateRangeFilter] = useState<"all" | "this_month" | "last_30_days">("all");

  // Dashboard Data State
  const [metricsLoading, setMetricsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<DashboardMetricsResult>({
    totalCollectedPaise: 0,
    totalAllocatedPaidPaise: 0,
    availableAdvanceCreditPaise: 0,
    eligibleAdvanceCreditPaise: 0,
    thisMonthCollectedPaise: 0,
    lastMonthCollectedPaise: 0,
    todayCollectedPaise: 0,
    grossOutstandingPaise: 0,
    totalOutstandingPaise: 0,
    grossOverduePaise: 0,
    totalOverduePaise: 0,
    pendingCurrentPaise: 0,
    totalGrossBilledPaise: 0,
    totalConcessionsPaise: 0,
    totalNetBilledPaise: 0,
    totalStudentsCount: 0,
    studentsWithDuesCount: 0,
    overdueStudentsCount: 0,
    collectionRatePct: 0,
    feeSettlementRatePct: 0,
    monthChangePct: null,
    monthlyTrend: [],
  });

  // Setup Checklist State
  const [setupSteps, setSetupSteps] = useState([
    { id: "heads", stepNumber: 1, title: "Fee Categories", description: "Define heads", href: "/admin/fees/setup/heads", isComplete: false },
    { id: "terms", stepNumber: 2, title: "Billing Cycles", description: "Configure cycles", href: "/admin/fees/setup/terms", isComplete: false },
    { id: "structures", stepNumber: 3, title: "Fee Structures", description: "Class amounts", href: "/admin/fees/setup/structures", isComplete: false },
    { id: "dues", stepNumber: 4, title: "Assign Dues", description: "Issue dues", href: "/admin/fees/dues", isComplete: false },
    { id: "collect", stepNumber: 5, title: "Collections", description: "Receive fees", href: "/admin/fees/collect", isComplete: false },
  ]);
  const [setupDismissed, setSetupDismissed] = useState(() => {
    try {
      return sessionStorage.getItem("myzkool_fee_setup_dismissed") === "true";
    } catch {
      return false;
    }
  });

  // Recent Collections Table State
  const [recentSearch, setRecentSearch] = useState("");
  const [recentStatus, setRecentStatus] = useState("all");
  const [recentMode, setRecentMode] = useState("all");
  const [recentPage, setRecentPage] = useState(1);
  const [recentLoading, setRecentLoading] = useState(false);
  const [recentData, setRecentData] = useState<{
    items: DashboardRecentTransaction[];
    total: number;
    totalPages: number;
  }>({ items: [], total: 0, totalPages: 1 });

  // Top Pending Dues Table State
  const [topSearch, setTopSearch] = useState("");
  const [topPage, setTopPage] = useState(1);
  const [topLoading, setTopLoading] = useState(false);
  const [topDuesData, setTopDuesData] = useState<{
    items: DashboardTopPendingDue[];
    total: number;
    totalPages: number;
  }>({ items: [], total: 0, totalPages: 1 });

  // UI Drawer State
  const [selectedTx, setSelectedTx] = useState<DashboardRecentTransaction | null>(null);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const drawerReceiptRef = useRef<FeeReceipt | null>(null);
  const [drawerItems, setDrawerItems] = useState<FeeReceiptItem[]>([]);
  const drawerPaymentsRef = useRef<FeePayment[]>([]);
  const drawerCollectorNameRef = useRef<string>("Authorized Staff");
  const drawerBalanceRef = useRef<number | undefined>(undefined);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  // 1. Initial Load of Academic Years & Classes
  useEffect(() => {
    if (!schoolId) return;
    let isMounted = true;

    (async () => {
      try {
        const { academicYears: ays } = await getAcademicYearsForSchool(schoolId);
        if (!isMounted) return;

        if (ays && ays.length > 0) {
          setAcademicYears(ays);
          const current = ays.find((y) => y.is_current) || ays[0];
          setSelectedYearId(current.id);
          setSelectedYearLabel(current.label);

          // Fetch classes for selected year
          const { classes } = await getClassesWithSections(schoolId, current.id);
          if (isMounted && classes) {
            setClassesList(classes);
          }
        }
      } catch (err) {
        console.warn("Failed to load school academic years/classes:", err);
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [schoolId]);

  // Handle Academic Year Change
  const handleYearChange = (yearId: string) => {
    setSelectedYearId(yearId);
    const selected = academicYears.find((y) => y.id === yearId);
    if (selected) setSelectedYearLabel(selected.label);
    setRecentPage(1);
    setTopPage(1);

    // Refresh classes for this academic year
    if (schoolId) {
      getClassesWithSections(schoolId, yearId).then(({ classes }) => {
        if (classes) setClassesList(classes);
      });
    }
  };

  // Derive start & end dates from dateRangeFilter
  const { startDate, endDate } = useMemo(() => {
    const today = getTodayIST();
    if (dateRangeFilter === "this_month") {
      const start = today.slice(0, 7) + "-01";
      return { startDate: start, endDate: today };
    }
    if (dateRangeFilter === "last_30_days") {
      const [y, m, day] = today.split("-").map(Number);
      const d = new Date(Date.UTC(y, m - 1, day - 30));
      return { startDate: d.toISOString().slice(0, 10), endDate: today };
    }
    return { startDate: undefined, endDate: undefined };
  }, [dateRangeFilter]);

  // 2. Fetch High-Level Dashboard Financial KPIs
  const loadDashboardKPIs = useCallback(async () => {
    if (!schoolId) return;
    setMetricsLoading(true);
    setError(null);

    try {
      const res = await getFeeDashboardMetrics({
        schoolId,
        academicYearId: selectedYearId || undefined,
        classId: selectedClassId || undefined,
        startDate,
        endDate,
      });
      setMetrics(res);

      // Check setup checklist completion
      const [headsRes, termsRes, structsRes] = await Promise.all([
        getFeeHeads(schoolId, true).catch(() => ({ heads: [] })),
        getFeeTerms(schoolId, selectedYearId || undefined).catch(() => ({ terms: [] })),
        getFeeStructures(schoolId, selectedYearId || undefined).catch(() => ({ structures: [] })),
      ]);

      setSetupSteps((prev) => [
        { ...prev[0], isComplete: (headsRes.heads || []).length > 0 },
        { ...prev[1], isComplete: (termsRes.terms || []).length > 0 },
        { ...prev[2], isComplete: (structsRes.structures || []).length > 0 },
        { ...prev[3], isComplete: res.totalGrossBilledPaise > 0 },
        { ...prev[4], isComplete: res.totalCollectedPaise > 0 },
      ]);
    } catch (err: any) {
      console.error("Dashboard KPI fetch failed:", err);
      setError(err?.message || "Failed to load financial metrics.");
    } finally {
      setMetricsLoading(false);
    }
  }, [schoolId, selectedYearId, selectedClassId, startDate, endDate]);

  useEffect(() => {
    loadDashboardKPIs();
  }, [loadDashboardKPIs]);

  // 3. Fetch Recent Collections Table
  const loadRecentCollections = useCallback(async () => {
    if (!schoolId) return;
    setRecentLoading(true);
    try {
      const res = await getDashboardRecentCollections({
        schoolId,
        academicYearId: selectedYearId || undefined,
        classId: selectedClassId || undefined,
        status: recentStatus,
        paymentMode: recentMode,
        search: recentSearch,
        page: recentPage,
        pageSize: 5,
      });
      setRecentData({
        items: res.items,
        total: res.total,
        totalPages: res.totalPages,
      });
    } catch (err) {
      console.warn("Recent collections load error:", err);
    } finally {
      setRecentLoading(false);
    }
  }, [schoolId, selectedYearId, selectedClassId, recentStatus, recentMode, recentSearch, recentPage]);

  useEffect(() => {
    loadRecentCollections();
  }, [loadRecentCollections]);

  // 4. Fetch Top Pending Dues Table
  const loadTopPendingDues = useCallback(async () => {
    if (!schoolId) return;
    setTopLoading(true);
    try {
      const res = await getDashboardTopPendingDues({
        schoolId,
        academicYearId: selectedYearId || undefined,
        classId: selectedClassId || undefined,
        search: topSearch,
        page: topPage,
        pageSize: 5,
      });
      setTopDuesData({
        items: res.items,
        total: res.total,
        totalPages: res.totalPages,
      });
    } catch (err) {
      console.warn("Top pending dues load error:", err);
    } finally {
      setTopLoading(false);
    }
  }, [schoolId, selectedYearId, selectedClassId, topSearch, topPage]);

  useEffect(() => {
    loadTopPendingDues();
  }, [loadTopPendingDues]);

  // Setup completion calculations
  const completedSetupCount = setupSteps.filter((s) => s.isComplete).length;
  const isSetupComplete = completedSetupCount === setupSteps.length;
  const currentStep = setupSteps.find((s) => !s.isComplete) || setupSteps[0];
  const handleDismissSetup = () => {
    setSetupDismissed(true);
    try {
      sessionStorage.setItem("myzkool_fee_setup_dismissed", "true");
    } catch {
      /* ignore */
    }
  };

  // Receipt Drawer Actions
  const handleOpenTransaction = async (tx: DashboardRecentTransaction) => {
    setSelectedTx(tx);
    if (!schoolId) return;
    setDrawerLoading(true);
    try {
      const res = await getReceiptById(schoolId, tx.id);
      if (res.receipt) drawerReceiptRef.current = res.receipt;
      if (res.items) setDrawerItems(res.items);
      if (res.payments) drawerPaymentsRef.current = res.payments;
      if (res.collectorName) drawerCollectorNameRef.current = res.collectorName;
      if (typeof res.remainingBalancePaise === "number") drawerBalanceRef.current = res.remainingBalancePaise;
    } catch (e) {
      console.warn("Receipt drawer load failed:", e);
    } finally {
      setDrawerLoading(false);
    }
  };

  const handleCloseDrawer = () => {
    setSelectedTx(null);
    drawerReceiptRef.current = null;
    setDrawerItems([]);
    drawerPaymentsRef.current = [];
    drawerCollectorNameRef.current = "Authorized Staff";
    drawerBalanceRef.current = undefined;
  };

  const handlePrintReceipt = async (paper: "a4" | "a5" | "thermal80" = "a5") => {
    if (!drawerReceiptRef.current || !selectedTx) return;
    try {
      let feeSettings = null;
      if (schoolId) {
        const sRes = await getFeeSettings(schoolId).catch(() => ({ settings: null }));
        feeSettings = sRes.settings;
      }
      const html = generateReceiptHTML(
        drawerReceiptRef.current,
        drawerItems,
        drawerPaymentsRef.current,
        {
          student_name: selectedTx.student_name,
          admission_no: selectedTx.admission_no,
          balance_remaining_paise: drawerBalanceRef.current,
        },
        {
          name: feeSettings?.receipt_header_title || "MyZkool School",
          logo_url: feeSettings?.logo_url,
          signature_url: feeSettings?.signature_url,
          signatory_name: feeSettings?.signatory_name,
          signatory_designation: feeSettings?.signatory_designation,
          terms: feeSettings?.receipt_terms,
          footer: feeSettings?.receipt_footer,
          theme: feeSettings?.receipt_theme,
        },
        paper,
        (drawerReceiptRef.current.print_count ?? 0) > 0,
        feeSettings,
        {
          collectedByName: drawerCollectorNameRef.current,
          balanceUnverified: drawerBalanceRef.current === undefined,
        }
      );
      const w = window.open("", "_blank");
      if (!w) return;
      w.document.write(html);
      w.document.close();
      w.focus();
      w.print();
    } catch (e) {
      console.error("Print receipt failed:", e);
    }
  };

  // Overdue Badge Styles
  const getOverdueBadge = (days: number) => {
    if (days >= 45) return "bg-red-50 text-red-700 border-red-200";
    if (days >= 30) return "bg-orange-50 text-orange-700 border-orange-200";
    if (days >= 15) return "bg-amber-50 text-amber-700 border-amber-200";
    if (days > 0) return "bg-yellow-50 text-yellow-700 border-yellow-200";
    return "bg-slate-50 text-slate-500 border-slate-200";
  };

  return (
    <div className="space-y-5 pb-10">
      {/* ─── Page Header with Filter Bar ───────────────────────────────────── */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold text-[#141A2E] tracking-tight">Fee Management</h1>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-[#2563EB] border border-blue-100">
              {selectedYearLabel}
            </span>
          </div>
          <p className="text-sm text-[#5B6478] mt-1">
            Track collections, manage dues, and monitor school-wide financial health in real time.
          </p>
        </div>

        {/* Global Filter Bar */}
        <div className="flex items-center gap-2.5 flex-wrap">
          {/* Academic Year Selector */}
          <div className="relative">
            <select
              aria-label="Select Academic Year"
              value={selectedYearId}
              onChange={(e) => handleYearChange(e.target.value)}
              className="appearance-none bg-white border border-[#E6EAF3] rounded-xl pl-3.5 pr-8 py-2 text-xs font-semibold text-slate-700 hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 transition shadow-xs cursor-pointer"
            >
              {academicYears.map((ay) => (
                <option key={ay.id} value={ay.id}>
                  {ay.label} {ay.is_current ? "(Current)" : ""}
                </option>
              ))}
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          {/* Class Filter */}
          <div className="relative">
            <select
              aria-label="Filter by Class"
              value={selectedClassId}
              onChange={(e) => {
                setSelectedClassId(e.target.value);
                setRecentPage(1);
                setTopPage(1);
              }}
              className="appearance-none bg-white border border-[#E6EAF3] rounded-xl pl-3.5 pr-8 py-2 text-xs font-semibold text-slate-700 hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 transition shadow-xs cursor-pointer"
            >
              <option value="">All Classes</option>
              {classesList.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          {/* Date Range Filter */}
          <div className="relative">
            <select
              aria-label="Filter by Date Range"
              value={dateRangeFilter}
              onChange={(e) => setDateRangeFilter(e.target.value as any)}
              className="appearance-none bg-white border border-[#E6EAF3] rounded-xl pl-3.5 pr-8 py-2 text-xs font-semibold text-slate-700 hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 transition shadow-xs cursor-pointer"
            >
              <option value="all">Full Academic Year</option>
              <option value="this_month">This Month</option>
              <option value="last_30_days">Last 30 Days</option>
            </select>
            <Calendar className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          {/* Refresh Action */}
          <button
            type="button"
            onClick={() => {
              loadDashboardKPIs();
              loadRecentCollections();
              loadTopPendingDues();
            }}
            disabled={metricsLoading}
            className="p-2 bg-white border border-[#E6EAF3] rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-50 transition shadow-xs cursor-pointer"
            title="Refresh Dashboard"
          >
            <RefreshCw className={`w-4 h-4 ${metricsLoading ? "animate-spin text-[#2563EB]" : ""}`} />
          </button>

          {/* Primary Action Buttons */}
          <Link
            to="/admin/fees/invoices"
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#2563EB] bg-[#EFF6FF] hover:bg-blue-100 border border-blue-200/70 rounded-xl transition shadow-2xs"
          >
            <Users className="w-3.5 h-3.5" /> Student Fees
          </Link>

          <Link
            to="/admin/fees/collect"
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-xl shadow-xs transition"
          >
            <CreditCard className="w-3.5 h-3.5" /> Collect Fee
          </Link>

          {/* More Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setMoreMenuOpen(!moreMenuOpen)}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-600 border border-[#E6EAF3] rounded-xl bg-white hover:bg-slate-50 transition shadow-2xs"
            >
              <MoreVertical className="w-3.5 h-3.5" />
              <span>Tools</span>
            </button>
            {moreMenuOpen && (
              <>
                <div aria-hidden="true" className="fixed inset-0 z-20" onClick={() => setMoreMenuOpen(false)} />
                <div className="absolute right-0 top-full mt-1.5 w-56 bg-white border border-[#E6EAF3] rounded-xl shadow-xl z-30 p-1.5 animate-in fade-in duration-100">
                  {[
                    { label: "Collections Register", href: "/admin/fees/collections", icon: Receipt },
                    { label: "Previous Year Balance", href: "/admin/fees/setup/previous-balance", icon: FileText },
                    { label: "Concessions & Waivers", href: "/admin/fees/setup/concessions", icon: Sparkles },
                    { label: "Dues & Reminders", href: "/admin/fees/reminders", icon: Bell },
                    { label: "Cheque Register", href: "/admin/fees/cheques", icon: CreditCard },
                    { label: "Refunds Register", href: "/admin/fees/refunds", icon: FileText },
                    { label: "Day Close", href: "/admin/fees/day-close", icon: Clock },
                    { label: "Fee Reports", href: "/admin/fees/reports", icon: BarChart3 },
                    { label: "Fee & Receipt Settings", href: "/admin/fees/setup/settings", icon: Grid3X3 },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.href}
                        to={item.href}
                        onClick={() => setMoreMenuOpen(false)}
                        className="flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-blue-50 hover:text-[#2563EB] rounded-lg transition-colors"
                      >
                        <Icon className="w-4 h-4 text-slate-400 shrink-0" /> {item.label}
                      </Link>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* ─── Error Notification ────────────────────────────────────────────── */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-center justify-between gap-3 text-red-800 text-sm">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            onClick={() => loadDashboardKPIs()}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-red-300 rounded-lg text-xs font-semibold hover:bg-red-50 transition shadow-xs"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Retry
          </button>
        </div>
      )}

      {/* ─── Compact Setup Reminder ────────────────────────────────────────── */}
      {!metricsLoading && !isSetupComplete && !setupDismissed && (
        <div className="bg-gradient-to-r from-blue-50/90 to-indigo-50/80 border border-blue-200/80 rounded-2xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-blue-100 text-[#2563EB] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-bold text-slate-900">Complete fee setup to streamline collections.</p>
              <p className="text-[11px] text-slate-600 mt-0.5">
                Step {currentStep.stepNumber} of 5:{" "}
                <span className="font-semibold text-[#2563EB]">{currentStep.title}</span> — {currentStep.description}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
            <button
              type="button"
              onClick={() => navigate(currentStep.href)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold rounded-xl shadow-xs transition"
            >
              Continue Setup <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleDismissSetup}
              className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg transition"
              title="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ─── 4 Summary Financial KPI Cards ─────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* 1. Total Fees (Net Assessed) */}
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-2xs hover:shadow-xs transition">
          <div className="flex items-center justify-between mb-3">
            <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
              <FileText className="w-5 h-5" />
            </div>
            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600">
              {metrics.totalStudentsCount.toLocaleString("en-IN")} students
            </span>
          </div>
          {metricsLoading ? (
            <div className="h-8 w-32 bg-slate-100 rounded-lg animate-pulse mb-1" />
          ) : (
            <div className="text-2xl font-bold text-[#141A2E] tabular-nums tracking-tight">
              {fmt(metrics.totalNetBilledPaise)}
            </div>
          )}
          <p className="text-xs text-slate-500 font-medium mt-1">Total Fees (Net Billed)</p>
          {!metricsLoading && (
            <p className="text-[11px] text-slate-400 mt-2 truncate">
              {metrics.totalConcessionsPaise > 0
                ? `Gross ${fmt(metrics.totalGrossBilledPaise)} − ${fmt(metrics.totalConcessionsPaise)} waivers`
                : `${metrics.feeSettlementRatePct}% settled against demand`}
            </p>
          )}
        </div>

        {/* 2. Actual Collections */}
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-2xs hover:shadow-xs transition">
          <div className="flex items-center justify-between mb-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <IndianRupee className="w-5 h-5" />
            </div>
            {!metricsLoading && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700">
                {metrics.feeSettlementRatePct}% settled
              </span>
            )}
          </div>
          {metricsLoading ? (
            <div className="h-8 w-32 bg-slate-100 rounded-lg animate-pulse mb-1" />
          ) : (
            <div className="text-2xl font-bold text-[#141A2E] tabular-nums tracking-tight">
              {fmt(metrics.totalCollectedPaise)}
            </div>
          )}
          <p className="text-xs text-slate-500 font-medium mt-1">Actual Collections</p>
          {!metricsLoading && (
            <p className="text-[11px] text-slate-500 mt-2 truncate">
              {metrics.availableAdvanceCreditPaise > 0
                ? `Applied: ${fmt(metrics.totalAllocatedPaidPaise)} • Credit: ${fmt(metrics.availableAdvanceCreditPaise)}`
                : `${fmt(metrics.todayCollectedPaise)} today • ${fmt(metrics.thisMonthCollectedPaise)} this month`}
            </p>
          )}
        </div>

        {/* 3. Net Payable / Outstanding */}
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-2xs hover:shadow-xs transition">
          <div className="flex items-center justify-between mb-3">
            <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
              <Clock className="w-5 h-5" />
            </div>
            <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-2.5 py-0.5 rounded-full">
              {metrics.studentsWithDuesCount} with dues
            </span>
          </div>
          {metricsLoading ? (
            <div className="h-8 w-32 bg-slate-100 rounded-lg animate-pulse mb-1" />
          ) : (
            <div className="text-2xl font-bold text-[#141A2E] tabular-nums tracking-tight">
              {fmt(metrics.totalOutstandingPaise)}
            </div>
          )}
          <p className="text-xs text-slate-500 font-medium mt-1">Net Payable Outstanding</p>
          {!metricsLoading && (
            <p className="text-[11px] text-slate-500 mt-2 truncate">
              {metrics.eligibleAdvanceCreditPaise > 0
                ? `Gross ${fmt(metrics.grossOutstandingPaise)} − ${fmt(metrics.eligibleAdvanceCreditPaise)} credit offset`
                : `${fmt(metrics.pendingCurrentPaise)} current • ${fmt(metrics.totalOverduePaise)} overdue`}
            </p>
          )}
        </div>

        {/* 4. Overdue Dues */}
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-2xs hover:shadow-xs transition">
          <div className="flex items-center justify-between mb-3">
            <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <span className="text-[11px] font-semibold text-rose-700 bg-rose-50 px-2.5 py-0.5 rounded-full">
              {metrics.overdueStudentsCount} overdue
            </span>
          </div>
          {metricsLoading ? (
            <div className="h-8 w-28 bg-slate-100 rounded-lg animate-pulse mb-1" />
          ) : (
            <div className="text-2xl font-bold text-rose-600 tabular-nums tracking-tight">
              {fmt(metrics.totalOverduePaise)}
            </div>
          )}
          <p className="text-xs text-slate-500 font-medium mt-1">Overdue Balance</p>
          {!metricsLoading && (
            <p className="text-[11px] text-slate-400 mt-2 truncate">
              Subset of Net Payable past due date
            </p>
          )}
        </div>
      </div>

      {/* ─── Separated Current Session vs Previous Year Balance Breakdown ───── */}
      {!metricsLoading &&
        ((metrics.previousYearOriginalPaise || 0) > 0 ||
          (metrics.previousYearOutstandingPaise || 0) > 0) && (
          <div className="bg-white border border-[#E6EAF3] rounded-2xl p-4 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-6">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#2563EB]">
                  Current Academic Year Fees
                </p>
                <div className="flex items-center gap-4 mt-1 text-xs">
                  <span>
                    Net Billed:{" "}
                    <strong className="text-[#141A2E]">
                      {fmt(metrics.currentYearNetBilledPaise ?? metrics.totalNetBilledPaise)}
                    </strong>
                  </span>
                  <span>
                    Paid:{" "}
                    <strong className="text-[#1FAE7A]">
                      {fmt(metrics.currentYearPaidPaise ?? metrics.totalAllocatedPaidPaise)}
                    </strong>
                  </span>
                  <span>
                    Outstanding:{" "}
                    <strong className="text-slate-800">
                      {fmt(metrics.currentYearOutstandingPaise ?? 0)}
                    </strong>
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-blue-50 text-[#2563EB] font-semibold">
                    {metrics.currentYearCollectionRatePct ?? metrics.feeSettlementRatePct}% realized
                  </span>
                </div>
              </div>

              <div className="hidden lg:block h-8 w-px bg-[#E6EAF3]" />

              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700">
                  Previous Year Balances ({metrics.previousYearStudentsCount || 0} students)
                </p>
                <div className="flex items-center gap-4 mt-1 text-xs">
                  <span>
                    Original:{" "}
                    <strong className="text-[#141A2E]">
                      {fmt(metrics.previousYearOriginalPaise || 0)}
                    </strong>
                  </span>
                  <span>
                    Recovered:{" "}
                    <strong className="text-[#1FAE7A]">
                      {fmt(metrics.previousYearRecoveredPaise || 0)}
                    </strong>
                  </span>
                  <span>
                    Outstanding:{" "}
                    <strong className="text-amber-700">
                      {fmt(metrics.previousYearOutstandingPaise || 0)}
                    </strong>
                  </span>
                </div>
              </div>
            </div>

            <Link
              to="/admin/fees/setup/previous-balance"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-xs font-semibold shrink-0 self-start lg:self-center"
            >
              Manage Previous Balances <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        )}

      {/* ─── Analytics Row (Collection Trend Bar + Fee Status Donut) ───────── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Academic Year Grouped Bar Chart */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-2xs flex flex-col justify-between h-full">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm font-bold text-[#141A2E]">Collection Overview</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Billed fees vs actual collections ({selectedYearLabel})
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs font-medium text-slate-600 shrink-0">
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-2.5 rounded-xs bg-[#93C5FD] inline-block" /> Billed Fees
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-2.5 rounded-xs bg-[#10B981] inline-block" /> Actual Collections
              </span>
            </div>
          </div>

          <CollectionBarChart
            data={metrics.monthlyTrend}
            loading={metricsLoading}
            error={error}
            onRetry={loadDashboardKPIs}
            dateRangeFilter={dateRangeFilter}
          />
        </div>

        {/* Donut Chart: Fee Demand Breakdown */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-2xs flex flex-col justify-between h-full">
          <div className="flex items-center justify-between mb-2">
            <div>
              <h2 className="text-sm font-bold text-[#141A2E]">Fee Demand Breakdown</h2>
              <p className="text-xs text-slate-400 mt-0.5">Settled vs unpaid fee demand</p>
            </div>
            <span className="text-xs font-semibold px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 shrink-0">
              {selectedYearLabel}
            </span>
          </div>

          <DonutChart
            collected={metrics.totalAllocatedPaidPaise}
            pendingCurrent={Math.max(0, metrics.grossOutstandingPaise - metrics.grossOverduePaise)}
            overdue={metrics.grossOverduePaise}
            netBilled={metrics.totalNetBilledPaise}
            settlementRatePct={metrics.feeSettlementRatePct}
            loading={metricsLoading}
            error={error}
            onRetry={loadDashboardKPIs}
          />

          <div className="border-t border-slate-100 pt-3 mt-2 space-y-1.5 text-[11px] text-slate-600">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Total Net Billed Reconciled:</span>
              <span className="font-semibold text-slate-800 tabular-nums">
                {fmt(metrics.totalNetBilledPaise)} ({metrics.feeSettlementRatePct}% settled)
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-slate-500">
              <span>
                Gross Outstanding: <strong className="text-slate-700 tabular-nums">{fmt(metrics.grossOutstandingPaise)}</strong>
              </span>
              <span>
                Net Payable{metrics.eligibleAdvanceCreditPaise > 0 ? " (after credit)" : ""}:{" "}
                <strong className="text-[#141A2E] tabular-nums">{fmt(metrics.totalOutstandingPaise)}</strong>
              </span>
            </div>
            {(metrics.availableAdvanceCreditPaise > 0 || (metrics.totalRefundedPaise ?? 0) > 0) && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100/80 text-[10.5px]">
                {metrics.availableAdvanceCreditPaise > 0 && (
                  <span className="text-[#2563EB] font-medium">
                    Unallocated Credits (separate from settled):{" "}
                    <strong className="tabular-nums">{fmt(metrics.availableAdvanceCreditPaise)}</strong>
                    {metrics.eligibleAdvanceCreditPaise > 0
                      ? ` (${fmt(metrics.eligibleAdvanceCreditPaise)} offsets dues)`
                      : ""}
                  </span>
                )}
                {(metrics.totalRefundedPaise ?? 0) > 0 && (
                  <span className="text-slate-500">
                    Refunds Paid: <strong className="text-slate-700 tabular-nums">{fmt(metrics.totalRefundedPaise!)}</strong>
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ─── Two-Column Tables (Recent Collections & Top Pending Dues) ─────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Left Column: Recent Fee Collections */}
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-sm font-bold text-[#141A2E]">Recent Fee Collections</h2>
                <p className="text-xs text-slate-400 mt-0.5">Searchable transaction records</p>
              </div>
              <Link
                to="/admin/fees/collections"
                className="text-xs font-semibold text-[#2563EB] hover:underline flex items-center gap-1"
              >
                View Register <ArrowRight className="w-3 h-3" />
              </Link>
            </div>

            {/* Filter & Search Bar */}
            <div className="flex items-center gap-2 mb-3">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search receipt, student, adm..."
                  value={recentSearch}
                  onChange={(e) => {
                    setRecentSearch(e.target.value);
                    setRecentPage(1);
                  }}
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 transition"
                />
              </div>

              <select
                aria-label="Filter receipts by status"
                value={recentStatus}
                onChange={(e) => {
                  setRecentStatus(e.target.value);
                  setRecentPage(1);
                }}
                className="bg-slate-50 border border-slate-200 rounded-xl px-2 py-1.5 text-xs text-slate-600 focus:bg-white focus:outline-none cursor-pointer"
              >
                <option value="all">All Status</option>
                <option value="active">Paid</option>
                <option value="cancelled">Cancelled</option>
                <option value="bounced">Bounced</option>
              </select>

              <select
                aria-label="Filter receipts by payment mode"
                value={recentMode}
                onChange={(e) => {
                  setRecentMode(e.target.value);
                  setRecentPage(1);
                }}
                className="bg-slate-50 border border-slate-200 rounded-xl px-2 py-1.5 text-xs text-slate-600 focus:bg-white focus:outline-none cursor-pointer"
              >
                <option value="all">All Modes</option>
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="cheque">Cheque</option>
                <option value="online">Online</option>
              </select>
            </div>

            {/* Table */}
            {recentLoading ? (
              <div className="space-y-2 py-2">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="h-10 bg-slate-50 rounded-xl animate-pulse" />
                ))}
              </div>
            ) : recentData.items.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <Receipt className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-xs text-slate-500">No matching collections found.</p>
                <Link
                  to="/admin/fees/collect"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#2563EB] text-white text-xs font-semibold rounded-xl hover:bg-[#1D4ED8] transition shadow-xs"
                >
                  <CreditCard className="w-3.5 h-3.5" /> Collect First Fee
                </Link>
              </div>
            ) : (
              <div className="overflow-x-auto -mx-1">
                <table className="w-full text-xs min-w-[420px]">
                  <thead>
                    <tr className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider border-b border-slate-100">
                      <th className="py-2 px-2 text-left">Date</th>
                      <th className="py-2 px-2 text-left">Receipt & Student</th>
                      <th className="py-2 px-2 text-left">Class</th>
                      <th className="py-2 px-2 text-right">Amount</th>
                      <th className="py-2 px-2 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {recentData.items.map((tx) => (
                      <tr
                        key={tx.id}
                        onClick={() => handleOpenTransaction(tx)}
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            handleOpenTransaction(tx);
                          }
                        }}
                        className="hover:bg-slate-50/80 cursor-pointer transition-colors group"
                      >
                        <td className="py-2.5 px-2 text-slate-500 whitespace-nowrap">
                          {formatDateShort(tx.receipt_date)}
                        </td>
                        <td className="py-2.5 px-2">
                          <div className="font-semibold text-slate-800 group-hover:text-[#2563EB] transition-colors truncate max-w-[130px]">
                            {tx.student_name}
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono">
                            {tx.receipt_no}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-slate-500 whitespace-nowrap">{tx.class_name}</td>
                        <td className="py-2.5 px-2 font-bold text-slate-900 tabular-nums text-right whitespace-nowrap">
                          {fmt(tx.total_paise)}
                          <span className="block text-[10px] text-slate-400 font-normal uppercase">{tx.payment_mode}</span>
                        </td>
                        <td className="py-2.5 px-2 text-center">
                          {tx.status === "active" ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> Paid
                            </span>
                          ) : tx.status === "cancelled" ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-red-50 text-red-700">
                              <span className="w-1.5 h-1.5 rounded-full bg-red-500" /> Cancelled
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" /> {tx.status}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Pagination Controls */}
          {recentData.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-slate-100 pt-3 mt-3 text-xs text-slate-500">
              <span>
                Showing page <strong className="text-slate-800">{recentPage}</strong> of {recentData.totalPages}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setRecentPage((p) => Math.max(1, p - 1))}
                  disabled={recentPage <= 1}
                  className="p-1.5 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  title="Previous Page"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setRecentPage((p) => Math.min(recentData.totalPages, p + 1))}
                  disabled={recentPage >= recentData.totalPages}
                  className="p-1.5 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  title="Next Page"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Top Pending Dues */}
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-sm font-bold text-[#141A2E]">Top Pending Dues</h2>
                <p className="text-xs text-slate-400 mt-0.5">Highest outstanding balances</p>
              </div>
              <Link
                to="/admin/fees/reminders"
                className="text-xs font-semibold text-[#2563EB] hover:underline flex items-center gap-1"
              >
                Send Reminders <ArrowRight className="w-3 h-3" />
              </Link>
            </div>

            {/* Search Input */}
            <div className="relative mb-3">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search students with pending dues..."
                value={topSearch}
                onChange={(e) => {
                  setTopSearch(e.target.value);
                  setTopPage(1);
                }}
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 transition"
              />
            </div>

            {/* Table */}
            {topLoading ? (
              <div className="space-y-2 py-2">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="h-10 bg-slate-50 rounded-xl animate-pulse" />
                ))}
              </div>
            ) : topDuesData.items.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
                <p className="text-xs text-slate-500">All student accounts are up to date!</p>
              </div>
            ) : (
              <div className="overflow-x-auto -mx-1">
                <table className="w-full text-xs min-w-[380px]">
                  <thead>
                    <tr className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider border-b border-slate-100">
                      <th className="py-2 px-2 text-left">Student</th>
                      <th className="py-2 px-2 text-left">Class</th>
                      <th className="py-2 px-2 text-right">Pending Balance</th>
                      <th className="py-2 px-2 text-center">Overdue Aging</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {topDuesData.items.map((due) => (
                      <tr
                        key={due.studentId}
                        onClick={() => navigate(`/admin/fees/collect?student=${due.studentId}`)}
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            navigate(`/admin/fees/collect?student=${due.studentId}`);
                          }
                        }}
                        className="hover:bg-slate-50/80 cursor-pointer transition-colors group"
                      >
                        <td className="py-2.5 px-2">
                          <div className="flex items-center gap-2.5">
                            <div className="w-7 h-7 rounded-full bg-blue-50 text-blue-700 flex items-center justify-center text-[10px] font-bold shrink-0 border border-blue-100">
                              {due.studentName.charAt(0) || "S"}
                            </div>
                            <div className="min-w-0">
                              <span
                                className="font-semibold text-slate-800 group-hover:text-[#2563EB] truncate max-w-[140px] block transition-colors"
                                title={due.studentName}
                              >
                                {due.studentName}
                              </span>
                              <span className="text-[10px] text-slate-400 font-mono block">
                                {due.admissionNo}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-slate-600 font-medium whitespace-nowrap">{due.className}</td>
                        <td className="py-2.5 px-2 font-bold text-slate-900 tabular-nums text-right whitespace-nowrap">
                          {fmt(due.balancePaise)}
                        </td>
                        <td className="py-2.5 px-2 text-center whitespace-nowrap">
                          {due.daysPastDue > 0 ? (
                            <span
                              className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${getOverdueBadge(
                                due.daysPastDue
                              )}`}
                            >
                              {due.daysPastDue} days
                            </span>
                          ) : (
                            <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 text-slate-500">
                              Not due
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Pagination Controls */}
          {topDuesData.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-slate-100 pt-3 mt-3 text-xs text-slate-500">
              <span>
                Showing page <strong className="text-slate-800">{topPage}</strong> of {topDuesData.totalPages}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setTopPage((p) => Math.max(1, p - 1))}
                  disabled={topPage <= 1}
                  className="p-1.5 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  title="Previous Page"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setTopPage((p) => Math.min(topDuesData.totalPages, p + 1))}
                  disabled={topPage >= topDuesData.totalPages}
                  className="p-1.5 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  title="Next Page"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ─── Receipt Detail Slide-over Drawer ──────────────────────────────── */}
      {selectedTx && (
        <div className="fixed inset-0 z-50 overflow-hidden flex justify-end">
          <div aria-hidden="true" className="fixed inset-0 bg-black/40 backdrop-blur-2xs" onClick={handleCloseDrawer} />
          <div className="relative w-full max-w-md bg-white h-full shadow-2xl flex flex-col z-10 border-l border-slate-200 animate-in slide-in-from-right duration-250">
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div>
                <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                  Transaction Details
                </span>
                <h3 className="text-base font-bold text-slate-900 font-mono">{selectedTx.receipt_no}</h3>
              </div>
              <button
                aria-label="Close Drawer"
                type="button"
                onClick={handleCloseDrawer}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {drawerLoading ? (
                <div className="space-y-4 py-8">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="h-12 bg-slate-100 rounded-xl animate-pulse" />
                  ))}
                </div>
              ) : (
                <>
                  {/* Status Banner */}
                  <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-xs text-slate-600 font-medium">Receipt Status</span>
                    {selectedTx.status === "active" ? (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> Active / Paid
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-red-50 text-red-700 border border-red-200">
                        <span className="w-1.5 h-1.5 rounded-full bg-red-500" /> {selectedTx.status}
                      </span>
                    )}
                  </div>

                  {/* Student Details */}
                  <div className="space-y-2.5 border-b border-slate-100 pb-4">
                    <h4 className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                      Student Information
                    </h4>
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <span className="text-slate-400 block text-[11px]">Student Name</span>
                        <span className="font-semibold text-slate-900">{selectedTx.student_name}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[11px]">Admission No</span>
                        <span className="font-semibold text-slate-900 font-mono">{selectedTx.admission_no}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[11px]">Class</span>
                        <span className="font-semibold text-slate-900">{selectedTx.class_name}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[11px]">Payment Date</span>
                        <span className="font-semibold text-slate-900">{formatDateFull(selectedTx.receipt_date)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Payment Summary */}
                  <div className="space-y-2 border-b border-slate-100 pb-4">
                    <h4 className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                      Payment Summary
                    </h4>
                    <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2 text-xs">
                      <div className="flex justify-between items-center">
                        <span className="text-slate-500">Payment Mode</span>
                        <span className="uppercase font-bold text-slate-800 bg-white px-2 py-0.5 rounded border border-slate-200">
                          {selectedTx.payment_mode}
                        </span>
                      </div>
                      <div className="flex justify-between text-sm font-bold border-t border-slate-200 pt-2.5">
                        <span className="text-slate-900">Total Collected</span>
                        <span className="text-[#2563EB] tabular-nums font-mono text-base">{fmt(selectedTx.total_paise)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Itemized Fee Breakdown */}
                  {drawerItems.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                        Allocated Fee Breakdown
                      </h4>
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden text-xs">
                        {drawerItems.map((item, idx) => (
                          <div key={item.id || idx} className="p-3 flex justify-between items-center bg-white hover:bg-slate-50">
                            <div>
                              <span className="font-semibold text-slate-800 block">
                                {item.fee_head_name || (item as any).fee_head_id || "Tuition Fee"}
                              </span>
                              {item.concession_paise > 0 && (
                                <span className="text-[10px] text-emerald-600">
                                  Concession: -{fmt(item.concession_paise)}
                                </span>
                              )}
                            </div>
                            <span className="font-bold text-slate-900 tabular-nums">{fmt(item.amount_paise)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Footer Buttons */}
            <div className="p-4 border-t border-slate-100 bg-slate-50 flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => handlePrintReceipt("a5")}
                className="flex-1 flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 text-xs font-semibold transition cursor-pointer shadow-xs"
              >
                <Printer className="w-3.5 h-3.5" /> Print Receipt
              </button>
              <Link
                to="/admin/fees/collections"
                className="flex-1 flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition shadow-xs"
              >
                Register <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
