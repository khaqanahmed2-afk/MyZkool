/**
 * FeeReportsPage — /admin/fees/reports
 * Production-ready Financial Dashboard & Collection Analytics.
 *
 * Uses dynamic school data (academic years, classes, sections, fee heads)
 * and authoritative reconciliation metrics:
 * - Gross Fees - Concessions/Waivers = Net Billed Demand
 * - Paid Against Fees + Available Advance Credit = Actual Collections (Active Receipts)
 * - Gross Outstanding - Eligible Advance Credit = Net Payable Outstanding
 */

import React, { useState, useEffect, useMemo, useCallback } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import {
  FileText,
  FileSpreadsheet,
  Printer,
  Calendar,
  SlidersHorizontal,
  ChevronDown,
  Download,
  MoreHorizontal,
  IndianRupee,
  Briefcase,
  AlertCircle,
  Percent,
  RotateCcw,
  CheckCircle2,
  ExternalLink,
  CreditCard,
  User,
  X,
  ArrowRight,
  RefreshCw,
} from "lucide-react";
import { useAuth } from "../../../context/AuthContext";
import {
  getFeeReportsDashboardData,
  exportFeeReportsExcel,
  exportClassWiseCSV,
  exportAgingCSV,
  generateFeeReportPrintHTML,
  FeeReportsDashboardData,
  FeeReportFilters,
  RecentTransactionRow,
} from "../../../services/feeReportsService";
import { getTodayIST } from "../../../services/feeCalculationService";
import {
  getPreviousYearBalancesDashboard,
  exportPreviousYearBalanceReportExcel,
  generatePreviousYearReportPrintHTML,
  type PreviousBalanceDashboardData,
} from "../../../services/previousFeeBalanceService";
import { formatPaiseCompact, formatPaise } from "../../../lib/amountInWords";
import { ReceiptDetailsModal } from "../../../components/admin/fees/ReceiptDetailsModal";
import { FeePageHeader, FeeSummaryCard, FeeStatusBadge } from "../../../components/admin/fees/shared/FeeUI";
import type { EnrichedTransaction } from "../../../services/feeCollectionsQueryService";

type ReportTab = "overview" | "classes" | "outstanding" | "transactions" | "previous_year";

function fmtRupees(paise: number): string {
  return formatPaiseCompact(paise);
}

function fmtLakhs(amount: number): string {
  if (amount === 0) return "₹0";
  const lakhs = amount / 100000;
  if (lakhs >= 1) {
    return Number.isInteger(lakhs) ? `₹${lakhs}L` : `₹${lakhs.toFixed(1)}L`;
  }
  return `₹${Math.round(amount / 1000)}K`;
}

export default function FeeReportsPage() {
  const { schoolId, school, currentAcademicYear } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<FeeReportsDashboardData | null>(null);
  const [prevYearReport, setPrevYearReport] = useState<PreviousBalanceDashboardData | null>(null);
  const [activeTab, setActiveTab] = useState<ReportTab>(() =>
    location.pathname.includes("previous-year-balance") ? "previous_year" : "overview"
  );

  // Filters State (sync immediately to currentAcademicYear)
  const [academicYearId, setAcademicYearId] = useState<string>(currentAcademicYear?.id || "");
  const [dateRangePreset, setDateRangePreset] = useState<string>("apr_mar");
  const [selectedClassId, setSelectedClassId] = useState<string>("all");
  const [selectedSectionId, setSelectedSectionId] = useState<string>("all");
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>("all");

  // Advanced Filters Modal
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [paymentMethodFilter, setPaymentMethodFilter] = useState<string>("all");
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState<string>("all");
  const [concessionTypeFilter, setConcessionTypeFilter] = useState<string>("all");
  const [agingFilter, setAgingFilter] = useState<string>("all");
  const [customStartDate, setCustomStartDate] = useState<string>("");
  const [customEndDate, setCustomEndDate] = useState<string>("");

  // Chart & UI state
  const [trendGranularity, setTrendGranularity] = useState<"daily" | "weekly" | "monthly">("monthly");
  const [hoveredTrendIdx, setHoveredTrendIdx] = useState<number | null>(null);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [selectedTransactionForModal, setSelectedTransactionForModal] = useState<EnrichedTransaction | null>(null);
  const [openStudentMenuId, setOpenStudentMenuId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    if (currentAcademicYear?.id && !academicYearId) {
      setAcademicYearId(currentAcademicYear.id);
    }
  }, [currentAcademicYear?.id, academicYearId]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  useEffect(() => {
    const handleDocClick = () => {
      setOpenStudentMenuId(null);
      setShowExportMenu(false);
    };
    document.addEventListener("click", handleDocClick);
    return () => document.removeEventListener("click", handleDocClick);
  }, []);

  const filteredSections = useMemo(() => {
    if (!data?.availableSections) return [];
    if (selectedClassId === "all") return data.availableSections;
    return data.availableSections.filter((s) => s.class_id === selectedClassId);
  }, [data?.availableSections, selectedClassId]);

  const activeAdvancedFilterCount = useMemo(() => {
    let count = 0;
    if (paymentMethodFilter !== "all") count++;
    if (invoiceStatusFilter !== "all") count++;
    if (concessionTypeFilter !== "all") count++;
    if (agingFilter !== "all") count++;
    if (customStartDate || customEndDate) count++;
    return count;
  }, [paymentMethodFilter, invoiceStatusFilter, concessionTypeFilter, agingFilter, customStartDate, customEndDate]);

  const hasAnyFilter =
    selectedClassId !== "all" ||
    selectedSectionId !== "all" ||
    selectedCategoryId !== "all" ||
    dateRangePreset !== "apr_mar" ||
    activeAdvancedFilterCount > 0;

  const loadReports = useCallback(
    async (isRefresh = false) => {
      if (!schoolId) return;
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        const filters: FeeReportFilters = {
          academic_year_id: academicYearId && academicYearId !== "all" ? academicYearId : undefined,
          class_id: selectedClassId !== "all" ? selectedClassId : undefined,
          section_id: selectedSectionId !== "all" ? selectedSectionId : undefined,
          fee_category_id: selectedCategoryId !== "all" ? selectedCategoryId : undefined,
          payment_method: paymentMethodFilter !== "all" ? paymentMethodFilter : undefined,
          invoice_status: invoiceStatusFilter !== "all" ? invoiceStatusFilter : undefined,
          concession_type: concessionTypeFilter !== "all" ? concessionTypeFilter : undefined,
          aging_bucket: agingFilter !== "all" ? agingFilter : undefined,
          date_range: dateRangePreset as any,
          start_date: customStartDate || undefined,
          end_date: customEndDate || undefined,
        };

        const result = await getFeeReportsDashboardData(schoolId, filters, trendGranularity);
        setData(result);
        if (!academicYearId && result.availableAcademicYears.length > 0) {
          const cur = result.availableAcademicYears.find((y) => y.is_current) || result.availableAcademicYears[0];
          if (cur?.id) setAcademicYearId(cur.id);
        }
        if (isRefresh) {
          showToast("Report data refreshed.");
        }
      } catch (err: any) {
        console.error("Error loading fee reports:", err);
        setError(err?.message || "Failed to load fee reports from database.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [
      schoolId,
      academicYearId,
      selectedClassId,
      selectedSectionId,
      selectedCategoryId,
      paymentMethodFilter,
      invoiceStatusFilter,
      concessionTypeFilter,
      agingFilter,
      dateRangePreset,
      customStartDate,
      customEndDate,
      trendGranularity,
    ]
  );

  useEffect(() => {
    loadReports(false);
  }, [loadReports]);

  useEffect(() => {
    if (!schoolId) return;
    getPreviousYearBalancesDashboard(schoolId, {
      currentAcademicYearId: academicYearId || "all",
      classId: selectedClassId,
      sectionId: selectedSectionId,
    })
      .then((res) => setPrevYearReport(res))
      .catch(() => {});
  }, [schoolId, academicYearId, selectedClassId, selectedSectionId]);

  const currentYearLabel = useMemo(() => {
    const match = data?.availableAcademicYears.find((y) => y.id === academicYearId);
    return match?.name || currentAcademicYear?.label || "Current Session";
  }, [data?.availableAcademicYears, academicYearId, currentAcademicYear]);

  const selectedClassName = useMemo(() => {
    if (selectedClassId === "all") return "All Classes";
    return data?.availableClasses.find((c) => c.id === selectedClassId)?.name || "Selected Class";
  }, [data?.availableClasses, selectedClassId]);

  const filterSummaryText = `${currentYearLabel} · ${dateRangePreset === "apr_mar" ? "Full Academic Session" : dateRangePreset} · ${selectedClassName}`;

  const downloadCSV = (csvContent: string, filename: string, toastText: string) => {
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    showToast(toastText);
  };

  const handleExportPDF = () => {
    if (!data) return;
    const schoolName = school?.name || "School Fee Report";
    const html = generateFeeReportPrintHTML(data, schoolName, filterSummaryText);
    const win = window.open("", "_blank");
    if (win) {
      win.document.write(html);
      win.document.close();
      win.focus();
      setTimeout(() => win.print(), 300);
    }
  };

  const handleExportExcel = () => {
    if (!data) return;
    const schoolName = school?.name || "School Fee Report";
    const csv = exportFeeReportsExcel(data, schoolName, filterSummaryText);
    downloadCSV(csv, `Fee_Report_${getTodayIST()}.csv`, "Full financial report exported to CSV.");
  };

  const handleExportClassWise = () => {
    if (!data) return;
    downloadCSV(
      exportClassWiseCSV(data.classSummaries),
      `Class_Wise_Collections_${getTodayIST()}.csv`,
      "Class-wise summary exported to CSV."
    );
  };

  const handleExportAging = () => {
    if (!data) return;
    downloadCSV(
      exportAgingCSV(data.agingAnalysis),
      `Overdue_Aging_${getTodayIST()}.csv`,
      "Aging analysis exported to CSV."
    );
  };

  const handleOpenReceiptModal = (row: RecentTransactionRow) => {
    const invs =
      row.invoice_ref && row.invoice_ref !== "Advance Deposit"
        ? row.invoice_ref.split(",").map((s) => s.trim()).filter(Boolean)
        : [];
    const enriched: EnrichedTransaction = {
      id: row.receipt_id,
      receipt_id: row.receipt_id,
      receipt_no: row.receipt_no,
      receipt_date: row.iso_date.split("T")[0],
      created_at: row.iso_date,
      formatted_date_time: row.date_time,
      student_id: row.student_id,
      student_name: row.student_name,
      admission_no: row.admission_no,
      initials: row.student_name.slice(0, 2).toUpperCase(),
      class_name: "",
      section_name: "",
      invoice_numbers: invs,
      amount_paise: row.amount_paise,
      formatted_amount: fmtRupees(row.amount_paise),
      payment_method: row.payment_method.toLowerCase() as any,
      status: row.status,
    };
    setSelectedTransactionForModal(enriched);
  };

  const handleResetFilters = () => {
    setSelectedClassId("all");
    setSelectedSectionId("all");
    setSelectedCategoryId("all");
    setPaymentMethodFilter("all");
    setInvoiceStatusFilter("all");
    setConcessionTypeFilter("all");
    setAgingFilter("all");
    setCustomStartDate("");
    setCustomEndDate("");
    setDateRangePreset("apr_mar");
    setShowMoreFilters(false);
    showToast("Filters reset.");
  };

  const classTotals = useMemo(() => {
    const rows = data?.classSummaries || [];
    return rows.reduce(
      (acc, c) => ({
        billed: acc.billed + c.total_billed_paise,
        collected: acc.collected + c.collected_paise,
        outstanding: acc.outstanding + c.outstanding_paise,
        withDues: acc.withDues + c.students_with_dues_count,
        students: acc.students + c.total_students_count,
      }),
      { billed: 0, collected: 0, outstanding: 0, withDues: 0, students: 0 }
    );
  }, [data?.classSummaries]);

  const maxAgingPaise = useMemo(
    () => Math.max(...(data?.agingAnalysis.map((a) => a.amount_paise) || [0]), 10000),
    [data?.agingAnalysis]
  );

  const summary = data?.summary;
  const allocatedPaidPaise = summary?.total_allocated_paid_paise ?? summary?.total_collected_paise ?? 0;
  const advCreditPaise = summary?.available_advance_credit_paise ?? 0;
  const settlementPct = summary?.fee_settlement_rate_pct ?? summary?.collection_rate_pct ?? 0;

  return (
    <div className="space-y-5 pb-12 text-[#141A2E] font-sans">
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 bg-[#141A2E] text-white text-xs font-semibold px-4 py-3 rounded-xl shadow-lg border border-slate-700 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Header */}
      <FeePageHeader
        title="Fee Reports & Analytics"
        subtitle="Authoritative collection totals, class recovery, overdue aging, and audit statements."
        actions={
          <div className="flex items-center gap-2">
            <div className="relative" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => setShowExportMenu((v) => !v)}
                disabled={!data}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E6EAF3] bg-white text-xs font-semibold text-[#141A2E] hover:bg-slate-50 transition-colors shadow-2xs cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5 text-[#2158E0]" />
                <span>Export</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>

              {showExportMenu && (
                <div className="absolute right-0 top-full mt-1.5 w-52 bg-white border border-[#E6EAF3] rounded-xl shadow-lg z-30 p-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setShowExportMenu(false);
                      handleExportExcel();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-slate-700 hover:bg-slate-50 font-medium cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Full Statement (CSV)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExportMenu(false);
                      handleExportClassWise();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-slate-700 hover:bg-slate-50 font-medium cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-blue-600" />
                    <span>Class-Wise Summary (CSV)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExportMenu(false);
                      handleExportAging();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-slate-700 hover:bg-slate-50 font-medium cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-amber-600" />
                    <span>Overdue Aging (CSV)</span>
                  </button>
                  <div className="my-1 border-t border-slate-100" />
                  <button
                    type="button"
                    onClick={() => {
                      setShowExportMenu(false);
                      handleExportPDF();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-slate-700 hover:bg-slate-50 font-medium cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5 text-rose-600" />
                    <span>Save PDF Statement</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExportMenu(false);
                      window.print();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-slate-700 hover:bg-slate-50 font-medium cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5 text-slate-500" />
                    <span>Print Current View</span>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => loadReports(true)}
              disabled={refreshing || loading}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2158E0] hover:bg-[#1946B8] text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
              <span>{refreshing ? "Refreshing..." : "Refresh"}</span>
            </button>
          </div>
        }
      />

      {/* Error State Banner */}
      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-rose-800 font-medium">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => loadReports(false)}
            className="px-3 py-1.5 rounded-xl bg-white border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Global Filters */}
      <div className="bg-white border border-[#E6EAF3] rounded-2xl p-3.5 sm:p-4 shadow-2xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 items-end">
          <div>
            <label htmlFor="feereportspage-academic-year" className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
              Academic Year
            </label>
            <select
              id="feereportspage-academic-year"
              aria-label="Academic Year"
              value={academicYearId}
              onChange={(e) => setAcademicYearId(e.target.value)}
              className="w-full text-xs font-medium text-[#141A2E] bg-white border border-[#E6EAF3] rounded-xl px-3 py-2 focus:outline-none focus:border-[#2158E0]"
            >
              {(data?.availableAcademicYears || []).length === 0 ? (
                <option value={academicYearId || ""}>{currentAcademicYear?.label || "Loading..."}</option>
              ) : (
                data!.availableAcademicYears.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.name} {y.is_current ? "(Active)" : ""}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label htmlFor="feereportspage-date-range" className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
              Date Range
            </label>
            <div className="relative">
              <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                id="feereportspage-date-range"
                aria-label="Date Range"
                value={dateRangePreset}
                onChange={(e) => setDateRangePreset(e.target.value)}
                className="w-full text-xs font-medium text-[#141A2E] bg-white border border-[#E6EAF3] rounded-xl pl-8 pr-3 py-2 focus:outline-none focus:border-[#2158E0]"
              >
                <option value="apr_mar">Full Academic Session</option>
                <option value="this_month">This Month</option>
                <option value="this_quarter">This Quarter</option>
                <option value="this_week">This Week</option>
                <option value="today">Today</option>
                <option value="all">All Dates</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="feereportspage-class" className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
              Class
            </label>
            <select
              id="feereportspage-class"
              aria-label="Class"
              value={selectedClassId}
              onChange={(e) => {
                setSelectedClassId(e.target.value);
                setSelectedSectionId("all");
              }}
              className="w-full text-xs font-medium text-[#141A2E] bg-white border border-[#E6EAF3] rounded-xl px-3 py-2 focus:outline-none focus:border-[#2158E0]"
            >
              <option value="all">All Classes</option>
              {(data?.availableClasses || []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="feereportspage-section" className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
              Section
            </label>
            <select
              id="feereportspage-section"
              aria-label="Section"
              value={selectedSectionId}
              onChange={(e) => setSelectedSectionId(e.target.value)}
              className="w-full text-xs font-medium text-[#141A2E] bg-white border border-[#E6EAF3] rounded-xl px-3 py-2 focus:outline-none focus:border-[#2158E0]"
            >
              <option value="all">All Sections</option>
              {filteredSections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="feereportspage-fee-category" className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
              Fee Head
            </label>
            <select
              id="feereportspage-fee-category"
              aria-label="Fee Category"
              value={selectedCategoryId}
              onChange={(e) => setSelectedCategoryId(e.target.value)}
              className="w-full text-xs font-medium text-[#141A2E] bg-white border border-[#E6EAF3] rounded-xl px-3 py-2 focus:outline-none focus:border-[#2158E0]"
            >
              <option value="all">All Fee Heads</option>
              {(data?.availableFeeCategories || []).map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowMoreFilters(true)}
              className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                activeAdvancedFilterCount > 0
                  ? "border-[#2158E0] bg-blue-50 text-[#2158E0]"
                  : "border-[#E6EAF3] bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>More Filters</span>
              {activeAdvancedFilterCount > 0 && (
                <span className="w-4 h-4 rounded-full bg-[#2158E0] text-white text-[10px] flex items-center justify-center font-bold">
                  {activeAdvancedFilterCount}
                </span>
              )}
            </button>
            {hasAnyFilter && (
              <button
                type="button"
                onClick={handleResetFilters}
                title="Reset all filters"
                className="p-2 rounded-xl border border-[#E6EAF3] text-slate-500 hover:text-[#141A2E] hover:bg-slate-50 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 4 Authoritative Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <FeeSummaryCard
          label="Net Billed Demand"
          value={summary ? fmtRupees(summary.total_net_billed_paise) : "₹0"}
          subtitle={
            summary
              ? `Gross ${fmtRupees(summary.total_billed_paise)} less ${fmtRupees(summary.total_discounts_paise)} waivers`
              : "Loading session demand..."
          }
          badge={summary ? `${summary.concessions_applied_count} waivers` : undefined}
          icon={<Briefcase className="w-4 h-4" />}
          tone="blue"
          loading={loading}
        />

        <FeeSummaryCard
          label="Actual Collections"
          value={summary ? fmtRupees(summary.total_collected_paise) : "₹0"}
          subtitle={
            summary
              ? `Applied ${fmtRupees(allocatedPaidPaise)}${advCreditPaise > 0 ? ` + ${fmtRupees(advCreditPaise)} credit` : ""}`
              : "Loading collections..."
          }
          badge={summary ? `${summary.payments_received_count} receipts` : undefined}
          icon={<IndianRupee className="w-4 h-4" />}
          tone="emerald"
          loading={loading}
        />

        <FeeSummaryCard
          label="Net Payable Outstanding"
          value={summary ? fmtRupees(summary.outstanding_dues_paise) : "₹0"}
          subtitle={
            summary
              ? `Gross pending ${fmtRupees(summary.gross_outstanding_paise ?? summary.outstanding_dues_paise)} · ${summary.pending_students_count ?? 0} students`
              : "Loading outstanding..."
          }
          badge={summary && (summary.overdue_paise ?? 0) > 0 ? `${fmtRupees(summary.overdue_paise!)} overdue` : undefined}
          icon={<AlertCircle className="w-4 h-4" />}
          tone="rose"
          loading={loading}
        />

        <FeeSummaryCard
          label="Fee Settlement Rate"
          value={summary ? `${settlementPct}%` : "0.0%"}
          subtitle={
            summary
              ? `${fmtRupees(allocatedPaidPaise)} applied against ${fmtRupees(summary.total_net_billed_paise)}`
              : "Calculating recovery rate..."
          }
          badge={summary ? `${summary.invoices_pending_count} pending dues` : undefined}
          icon={<Percent className="w-4 h-4" />}
          tone="amber"
          loading={loading}
        />
      </div>

      {/* Report Section Tabs */}
      <div className="flex items-center gap-1.5 border-b border-[#E6EAF3] overflow-x-auto">
        {(
          [
            { id: "overview", label: "Overview & Trends" },
            { id: "classes", label: `Class-Wise (${data?.classSummaries.length ?? 0})` },
            { id: "outstanding", label: `Outstanding & Aging (${data?.allOutstandingStudents?.length ?? data?.topOutstandingStudents.length ?? 0})` },
            { id: "transactions", label: `Transactions (${data?.allFilteredTransactions?.length ?? data?.recentTransactions.length ?? 0})` },
            { id: "previous_year", label: `Previous Year Balance (${prevYearReport?.items.length ?? 0})` },
          ] as Array<{ id: ReportTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === tab.id
                ? "border-[#2158E0] text-[#2158E0]"
                : "border-transparent text-[#5B6478] hover:text-[#141A2E]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Overview & Trends */}
      {activeTab === "overview" && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Collection Trend Chart (2 cols) */}
            <div className="lg:col-span-2 bg-white border border-[#E6EAF3] rounded-2xl p-5 shadow-2xs flex flex-col justify-between">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-sm font-bold text-[#141A2E]">Collection Trend</h2>
                  <p className="text-[11px] text-[#5B6478]">Billed vs collected vs remaining demand</p>
                </div>

                <div className="flex items-center gap-3 flex-wrap">
                  <div className="flex items-center gap-3 text-[11px] text-slate-600 font-medium">
                    <span className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#93C5FD]" /> Billed
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#16A34A]" /> Collected
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#FCA5A5]" /> Pending
                    </span>
                  </div>

                  <select
                    aria-label="View toggle"
                    value={trendGranularity}
                    onChange={(e) => setTrendGranularity(e.target.value as any)}
                    className="text-xs font-semibold border border-[#E6EAF3] rounded-xl px-2.5 py-1 text-slate-700 bg-white focus:outline-none cursor-pointer"
                  >
                    <option value="monthly">Monthly</option>
                    <option value="weekly">Weekly</option>
                    <option value="daily">Daily</option>
                  </select>
                </div>
              </div>

              <div className="w-full relative">
                {loading ? (
                  <div className="h-52 flex items-center justify-center text-xs text-slate-400">
                    Loading collection trends...
                  </div>
                ) : data && data.trends.length > 0 ? (
                  <div className="relative overflow-x-auto">
                    <svg
                      viewBox="0 0 680 230"
                      className="w-full h-auto overflow-visible select-none min-w-[460px]"
                      style={{ maxHeight: "230px" }}
                    >
                      {(() => {
                        const rawMax = Math.max(
                          ...data.trends.map((t) => Math.max(t.billed_paise, t.collected_paise, t.outstanding_paise)),
                          100000
                        );
                        const magnitude = Math.pow(10, Math.floor(Math.log10(rawMax / 100))) || 1000;
                        const yMax = Math.max(1000, Math.ceil(rawMax / 100 / magnitude) * magnitude);
                        const ticks = [
                          { val: fmtLakhs(yMax), pct: "100%", y: 20 },
                          { val: fmtLakhs(yMax * 0.75), pct: "75%", y: 65 },
                          { val: fmtLakhs(yMax * 0.5), pct: "50%", y: 110 },
                          { val: fmtLakhs(yMax * 0.25), pct: "25%", y: 155 },
                          { val: "₹0", pct: "0%", y: 200 },
                        ];
                        return ticks.map((tick, i) => (
                          <g key={i}>
                            <text x="36" y={tick.y + 4} textAnchor="end" fontSize="9" fill="#94A3B8" fontWeight="500">
                              {tick.val}
                            </text>
                            <line x1="42" y1={tick.y} x2="640" y2={tick.y} stroke="#F1F5F9" strokeWidth="1" />
                            <text x="646" y={tick.y + 4} textAnchor="start" fontSize="9" fill="#94A3B8" fontWeight="500">
                              {tick.pct}
                            </text>
                          </g>
                        ));
                      })()}

                      {(() => {
                        const chartBaseY = 200;
                        const rawMax = Math.max(
                          ...data.trends.map((t) => Math.max(t.billed_paise, t.collected_paise, t.outstanding_paise)),
                          100000
                        );
                        const magnitude = Math.pow(10, Math.floor(Math.log10(rawMax / 100))) || 1000;
                        const yMax = Math.max(1000, Math.ceil(rawMax / 100 / magnitude) * magnitude);
                        const maxAmount = yMax * 100;
                        const usableHeight = 180;
                        const startX = 52;
                        const groupWidth = Math.min(48, Math.max(36, Math.floor(580 / Math.max(1, data.trends.length))));
                        const barW = 8;
                        const space = 2;

                        const points: Array<{ x: number; y: number }> = [];

                        const barElements = data.trends.map((item, idx) => {
                          const groupX = startX + idx * groupWidth;
                          const billedH = Math.min(usableHeight, (item.billed_paise / maxAmount) * usableHeight);
                          const collectedH = Math.min(usableHeight, (item.collected_paise / maxAmount) * usableHeight);
                          const outstandingH = Math.min(usableHeight, (item.outstanding_paise / maxAmount) * usableHeight);
                          const rateY = chartBaseY - (Math.min(100, item.collection_rate_pct) / 100) * usableHeight;
                          const centerX = groupX + barW * 1.5 + space;
                          points.push({ x: centerX, y: rateY });
                          const isHovered = hoveredTrendIdx === idx;

                          return (
                            <g
                              key={item.key}
                              className="cursor-pointer"
                              onMouseEnter={() => setHoveredTrendIdx(idx)}
                              onMouseLeave={() => setHoveredTrendIdx(null)}
                            >
                              {isHovered && (
                                <rect x={groupX - 4} y={15} width={groupWidth - 4} height={190} fill="#F8FAFC" rx="6" />
                              )}
                              <rect x={groupX} y={chartBaseY - billedH} width={barW} height={billedH} fill="#93C5FD" rx="2" />
                              <rect x={groupX + barW + space} y={chartBaseY - collectedH} width={barW} height={collectedH} fill="#16A34A" rx="2" />
                              <rect x={groupX + (barW + space) * 2} y={chartBaseY - outstandingH} width={barW} height={outstandingH} fill="#FCA5A5" rx="2" />
                              <text
                                x={centerX}
                                y={chartBaseY + 16}
                                textAnchor="middle"
                                fontSize="9"
                                fill={isHovered ? "#2158E0" : "#64748B"}
                                fontWeight={isHovered ? "700" : "500"}
                              >
                                {item.label}
                              </text>
                            </g>
                          );
                        });

                        const pathD = points.reduce((acc, p, i) => (i === 0 ? `M ${p.x} ${p.y}` : `${acc} L ${p.x} ${p.y}`), "");

                        return (
                          <>
                            {barElements}
                            <path d={pathD} fill="none" stroke="#2158E0" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                            {points.map((p, i) => (
                              <circle
                                key={i}
                                cx={p.x}
                                cy={p.y}
                                r={hoveredTrendIdx === i ? "4" : "2.5"}
                                fill="#2158E0"
                                stroke="#FFFFFF"
                                strokeWidth="1.5"
                              />
                            ))}
                          </>
                        );
                      })()}
                    </svg>

                    {hoveredTrendIdx !== null && data.trends[hoveredTrendIdx] && (
                      <div className="absolute top-2 left-1/2 -translate-x-1/2 bg-[#141A2E] text-white text-[11px] p-2.5 rounded-xl shadow-lg border border-slate-700 pointer-events-none z-20 space-y-1 min-w-[160px]">
                        <div className="font-bold border-b border-slate-700 pb-1 text-slate-200">
                          {data.trends[hoveredTrendIdx].label}
                        </div>
                        <div className="flex justify-between gap-4">
                          <span className="text-blue-300">Billed:</span>
                          <span className="font-bold">{fmtRupees(data.trends[hoveredTrendIdx].billed_paise)}</span>
                        </div>
                        <div className="flex justify-between gap-4">
                          <span className="text-emerald-300">Collected:</span>
                          <span className="font-bold">{fmtRupees(data.trends[hoveredTrendIdx].collected_paise)}</span>
                        </div>
                        <div className="flex justify-between gap-4">
                          <span className="text-rose-300">Pending:</span>
                          <span className="font-bold">{fmtRupees(data.trends[hoveredTrendIdx].outstanding_paise)}</span>
                        </div>
                        <div className="flex justify-between gap-4 pt-1 border-t border-slate-800 text-blue-300">
                          <span>Rate:</span>
                          <span className="font-bold">{data.trends[hoveredTrendIdx].collection_rate_pct}%</span>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="h-52 flex items-center justify-center text-xs text-slate-400">
                    No trend data available for selected filters.
                  </div>
                )}
              </div>
            </div>

            {/* Payment Method Breakdown Donut */}
            <div className="bg-white border border-[#E6EAF3] rounded-2xl p-5 shadow-2xs flex flex-col justify-between">
              <div>
                <h2 className="text-sm font-bold text-[#141A2E]">Payment Methods</h2>
                <p className="text-[11px] text-[#5B6478] mb-4">Confirmed active receipts breakdown</p>
              </div>

              <div className="flex flex-col items-center justify-center my-auto">
                <div className="relative shrink-0 mb-4">
                  <svg viewBox="0 0 160 160" className="w-36 h-36">
                    <circle cx="80" cy="80" r="60" fill="none" stroke="#F1F5F9" strokeWidth="18" />
                    {(() => {
                      const r = 60;
                      const C = 2 * Math.PI * r;
                      let currentOffset = C * 0.25;
                      return data?.paymentMethods.map((pm) => {
                        if (pm.percentage <= 0) return null;
                        const strokeLen = (pm.percentage / 100) * C;
                        const offset = currentOffset;
                        currentOffset -= strokeLen;
                        return (
                          <circle
                            key={pm.method}
                            cx="80"
                            cy="80"
                            r={r}
                            fill="none"
                            stroke={pm.color}
                            strokeWidth="18"
                            strokeDasharray={`${strokeLen} ${C}`}
                            strokeDashoffset={offset}
                          />
                        );
                      });
                    })()}
                    <text x="80" y="75" textAnchor="middle" fontSize="15" fontWeight="bold" fill="#141A2E" className="font-display tabular-nums">
                      {data ? fmtRupees(data.totalCollectedForMethodsPaise) : "₹0"}
                    </text>
                    <text x="80" y="92" textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#5B6478">
                      Collected
                    </text>
                  </svg>
                </div>

                <div className="w-full space-y-2 text-xs">
                  {data?.paymentMethods.map((pm) => (
                    <div key={pm.method} className="flex items-center justify-between text-slate-700">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: pm.color }} />
                        <span className="font-medium text-slate-700">{pm.label}</span>
                      </div>
                      <div className="flex items-center gap-3 tabular-nums font-semibold">
                        <span>{fmtRupees(pm.amount_paise)}</span>
                        <span className="text-slate-400 font-normal w-8 text-right">{pm.percentage}%</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Snapshot: Aging Preview + Top Classes */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white border border-[#E6EAF3] rounded-2xl p-5 shadow-2xs">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h2 className="text-sm font-bold text-[#141A2E]">Class-Wise Recovery Snapshot</h2>
                  <p className="text-[11px] text-[#5B6478]">Net demand vs paid against fees by class</p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab("classes")}
                  className="text-xs font-semibold text-[#2158E0] hover:underline cursor-pointer flex items-center gap-1"
                >
                  <span>Full Table</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 text-slate-500 font-semibold text-left">
                      <th className="py-2 px-2">Class</th>
                      <th className="py-2 px-2">Net Billed</th>
                      <th className="py-2 px-2">Paid</th>
                      <th className="py-2 px-2">Outstanding</th>
                      <th className="py-2 px-2 text-right">Settled %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(data?.classSummaries || []).slice(0, 6).map((c) => (
                      <tr key={c.class_id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-2 font-semibold text-slate-800">{c.class_name}</td>
                        <td className="py-2.5 px-2 tabular-nums">{fmtRupees(c.total_billed_paise)}</td>
                        <td className="py-2.5 px-2 tabular-nums text-emerald-700 font-medium">{fmtRupees(c.collected_paise)}</td>
                        <td className="py-2.5 px-2 tabular-nums font-semibold text-slate-800">{fmtRupees(c.outstanding_paise)}</td>
                        <td className="py-2.5 px-2 text-right tabular-nums">{c.collection_pct.toFixed(1)}%</td>
                      </tr>
                    ))}
                    {(data?.classSummaries || []).length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-slate-400">
                          No class billing records match current filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Aging Histogram */}
            <div className="bg-white border border-[#E6EAF3] rounded-2xl p-5 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h2 className="text-sm font-bold text-[#141A2E]">Outstanding Dues by Aging</h2>
                  <p className="text-[11px] text-[#5B6478]">Gross pending dues as of {getTodayIST()}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab("outstanding")}
                  className="text-xs font-semibold text-[#2158E0] hover:underline cursor-pointer flex items-center gap-1"
                >
                  <span>View Students</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="pt-4 pb-2">
                <div className="grid grid-cols-5 gap-3 items-end h-40 border-b border-slate-100 pb-2">
                  {data?.agingAnalysis.map((a) => {
                    const heightPct = a.amount_paise === 0 ? 6 : Math.max(14, Math.min(100, (a.amount_paise / maxAgingPaise) * 100));
                    return (
                      <div key={a.bucket} className="flex flex-col items-center h-full justify-end">
                        <span className="text-[11px] font-bold text-slate-800 mb-1 tabular-nums text-center">
                          {fmtRupees(a.amount_paise)}
                        </span>
                        <div
                          className="w-full rounded-t-lg shadow-2xs"
                          style={{ height: `${heightPct}%`, backgroundColor: a.color }}
                        />
                      </div>
                    );
                  })}
                </div>
                <div className="grid grid-cols-5 gap-3 pt-2 text-center">
                  {data?.agingAnalysis.map((a) => (
                    <div key={a.bucket}>
                      <p className="text-[11px] font-semibold text-slate-700 truncate">{a.label}</p>
                      <p className="text-[10px] text-slate-400 mt-0.5">{a.invoice_count} dues</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Class-Wise Analysis */}
      {activeTab === "classes" && (
        <div className="bg-white border border-[#E6EAF3] rounded-2xl p-5 shadow-2xs">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-sm font-bold text-[#141A2E]">Class-Wise Collection Summary</h2>
              <p className="text-[11px] text-[#5B6478]">Net demand after waivers, fees paid, and gross outstanding per class</p>
            </div>
            <button
              type="button"
              onClick={handleExportClassWise}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E6EAF3] bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-slate-500 font-semibold text-left">
                  <th className="py-2.5 px-2">Class</th>
                  <th className="py-2.5 px-2">Net Billed</th>
                  <th className="py-2.5 px-2">Paid Against Fees</th>
                  <th className="py-2.5 px-2">Gross Outstanding</th>
                  <th className="py-2.5 px-2 text-right">Settlement %</th>
                  <th className="py-2.5 px-2 text-right">Students with Dues</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[#141A2E]">
                {(data?.classSummaries || []).map((c) => (
                  <tr key={c.class_id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-2 font-semibold text-slate-800">{c.class_name}</td>
                    <td className="py-3 px-2 tabular-nums">{fmtRupees(c.total_billed_paise)}</td>
                    <td className="py-3 px-2 tabular-nums font-medium text-emerald-700">{fmtRupees(c.collected_paise)}</td>
                    <td className="py-3 px-2 tabular-nums font-semibold text-slate-800">{fmtRupees(c.outstanding_paise)}</td>
                    <td className="py-3 px-2 text-right tabular-nums font-medium">{c.collection_pct.toFixed(1)}%</td>
                    <td className="py-3 px-2 text-right tabular-nums text-slate-500">
                      {c.students_with_dues_count} / {c.total_students_count}
                    </td>
                  </tr>
                ))}
                {(data?.classSummaries || []).length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      No class collection data found for the selected filters.
                    </td>
                  </tr>
                )}
              </tbody>
              {(data?.classSummaries || []).length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold text-[#141A2E]">
                    <td className="py-3 px-2">Total</td>
                    <td className="py-3 px-2 tabular-nums">{fmtRupees(classTotals.billed)}</td>
                    <td className="py-3 px-2 tabular-nums text-emerald-700">{fmtRupees(classTotals.collected)}</td>
                    <td className="py-3 px-2 tabular-nums">{fmtRupees(classTotals.outstanding)}</td>
                    <td className="py-3 px-2 text-right tabular-nums">
                      {classTotals.billed > 0 ? ((classTotals.collected / classTotals.billed) * 100).toFixed(1) : "0.0"}%
                    </td>
                    <td className="py-3 px-2 text-right tabular-nums text-slate-600">
                      {classTotals.withDues} / {classTotals.students}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Outstanding & Aging */}
      {activeTab === "outstanding" && (
        <div className="space-y-5">
          <div className="bg-white border border-[#E6EAF3] rounded-2xl p-5 shadow-2xs">
            <div className="flex items-center justify-between gap-3 mb-3">
              <div>
                <h2 className="text-sm font-bold text-[#141A2E]">Students with Outstanding Balances</h2>
                <p className="text-[11px] text-[#5B6478]">Net payable balances after subtracting eligible advance credits</p>
              </div>
              <Link to="/admin/fees/defaulters" className="text-xs font-semibold text-[#2158E0] hover:underline flex items-center gap-1">
                <span>Dues & Reminders</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-100 text-slate-500 font-semibold text-left">
                    <th className="py-2.5 px-2">Student</th>
                    <th className="py-2.5 px-2">Class</th>
                    <th className="py-2.5 px-2">Net Billed</th>
                    <th className="py-2.5 px-2">Paid</th>
                    <th className="py-2.5 px-2">Net Payable</th>
                    <th className="py-2.5 px-2">Due Date</th>
                    <th className="py-2.5 px-2">Status</th>
                    <th className="py-2.5 px-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[#141A2E]">
                  {(data?.allOutstandingStudents || data?.topOutstandingStudents || []).map((s) => (
                    <tr key={s.student_id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-2">
                        <div className="flex items-center gap-2.5">
                          <div className="w-7 h-7 rounded-full bg-blue-100 text-[#2158E0] font-bold text-[10px] flex items-center justify-center shrink-0">
                            {s.initials}
                          </div>
                          <div className="min-w-0">
                            <Link to={`/admin/fees/students/${s.student_id}`} className="font-semibold text-slate-800 hover:text-[#2158E0] truncate block">
                              {s.student_name}
                            </Link>
                            <p className="text-[10px] text-slate-400 font-mono truncate">{s.admission_no}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-2 text-slate-700 font-medium">{s.class_name}</td>
                      <td className="py-3 px-2 tabular-nums">{fmtRupees(s.total_billed_paise)}</td>
                      <td className="py-3 px-2 tabular-nums text-slate-500">{fmtRupees(s.paid_amount_paise)}</td>
                      <td className="py-3 px-2 tabular-nums font-bold text-slate-900">{fmtRupees(s.balance_due_paise)}</td>
                      <td className="py-3 px-2 text-slate-600 whitespace-nowrap">{s.due_date}</td>
                      <td className="py-3 px-2 whitespace-nowrap">
                        <FeeStatusBadge variant={s.status === "Overdue" ? "overdue" : "partial"} label={s.status} />
                      </td>
                      <td className="py-3 px-2 text-right relative">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenStudentMenuId(openStudentMenuId === s.student_id ? null : s.student_id);
                          }}
                          className="p-1 hover:bg-slate-100 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
                          title="Student Actions"
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>
                        {openStudentMenuId === s.student_id && (
                          <div
                            className="absolute right-0 top-full mt-1 w-44 bg-white border border-[#E6EAF3] rounded-xl shadow-lg z-30 p-1.5 text-left text-xs"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setOpenStudentMenuId(null);
                                navigate(`/admin/fees/collect?student=${encodeURIComponent(s.student_id)}`);
                              }}
                              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-slate-700 hover:bg-slate-50 font-medium cursor-pointer"
                            >
                              <CreditCard className="w-3.5 h-3.5 text-[#2158E0]" />
                              <span>Collect Fee</span>
                            </button>
                            <Link
                              to={`/admin/fees/students/${s.student_id}`}
                              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-slate-700 hover:bg-slate-50 font-medium"
                            >
                              <User className="w-3.5 h-3.5 text-blue-500" />
                              <span>Student Ledger</span>
                            </Link>
                            <Link
                              to={`/admin/fees/defaulters?search=${encodeURIComponent(s.student_name)}`}
                              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-slate-700 hover:bg-slate-50 font-medium"
                            >
                              <ExternalLink className="w-3.5 h-3.5 text-amber-500" />
                              <span>Follow Up</span>
                            </Link>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                  {(data?.allOutstandingStudents || data?.topOutstandingStudents || []).length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-400">
                        No students with outstanding balances match the selected filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: Transactions */}
      {activeTab === "transactions" && (
        <div className="bg-white border border-[#E6EAF3] rounded-2xl p-5 shadow-2xs">
          <div className="flex items-center justify-between gap-3 mb-3">
            <div>
              <h2 className="text-sm font-bold text-[#141A2E]">Fee Receipts Ledger</h2>
              <p className="text-[11px] text-[#5B6478]">Active receipts matching filters (click receipt number to view or print)</p>
            </div>
            <Link to="/admin/fees/collections" className="text-xs font-semibold text-[#2158E0] hover:underline">
              Open Collections Register
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-slate-500 font-semibold text-left">
                  <th className="py-2.5 px-2">Date</th>
                  <th className="py-2.5 px-2">Receipt No.</th>
                  <th className="py-2.5 px-2">Student</th>
                  <th className="py-2.5 px-2">Applied To</th>
                  <th className="py-2.5 px-2">Amount</th>
                  <th className="py-2.5 px-2">Method</th>
                  <th className="py-2.5 px-2 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[#141A2E]">
                {(data?.allFilteredTransactions || data?.recentTransactions || []).map((t) => (
                  <tr key={t.receipt_id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-2 text-slate-600 whitespace-nowrap">{t.date_time}</td>
                    <td className="py-3 px-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleOpenReceiptModal(t)}
                        className="font-semibold text-[#2158E0] hover:underline cursor-pointer"
                      >
                        {t.receipt_no}
                      </button>
                    </td>
                    <td className="py-3 px-2 font-medium text-slate-800">{t.student_name}</td>
                    <td className="py-3 px-2 text-slate-500">
                      {t.invoice_ref === "Advance Deposit" ? (
                        <FeeStatusBadge variant="info" label="Advance Deposit" />
                      ) : (
                        t.invoice_ref
                      )}
                    </td>
                    <td className="py-3 px-2 tabular-nums font-semibold text-slate-900">{fmtRupees(t.amount_paise)}</td>
                    <td className="py-3 px-2 text-slate-700">{t.payment_method}</td>
                    <td className="py-3 px-2 text-right">
                      <FeeStatusBadge variant="paid" label="Received" />
                    </td>
                  </tr>
                ))}
                {(data?.allFilteredTransactions || data?.recentTransactions || []).length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400">
                      No transactions recorded for the selected filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 5: Previous Year Balance Report */}
      {activeTab === "previous_year" && (
        <div className="space-y-4">
          <div className="bg-white border border-[#E6EAF3] rounded-2xl p-5 shadow-2xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-[#141A2E]">
                  Previous Year Balance Report
                </h2>
                <p className="text-[11px] text-[#5B6478]">
                  Separated historical arrears, authorized adjustments, recoveries, and remaining balances (does not inflate current year fee structure demand).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    if (!prevYearReport) return;
                    const buf = await exportPreviousYearBalanceReportExcel(
                      prevYearReport,
                      school?.name || "School Report"
                    );
                    const blob = new Blob([buf], {
                      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `Previous_Year_Balance_Report_${getTodayIST()}.xlsx`;
                    a.click();
                    URL.revokeObjectURL(url);
                    showToast("Previous Year Balance Report exported to Excel.");
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E6EAF3] bg-white hover:bg-slate-50 text-xs font-semibold text-[#141A2E] cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-[#1FAE7A]" />
                  <span>Export Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!prevYearReport) return;
                    const html = generatePreviousYearReportPrintHTML(
                      prevYearReport,
                      school?.name || "School Fee Report",
                      currentYearLabel
                    );
                    const win = window.open("", "_blank");
                    if (win) {
                      win.document.write(html);
                      win.document.close();
                      win.focus();
                      setTimeout(() => win.print(), 250);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E6EAF3] bg-white hover:bg-slate-50 text-xs font-semibold text-[#141A2E] cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-[#2158E0]" />
                  <span>Print A4</span>
                </button>
                <Link
                  to="/admin/fees/setup/previous-balance"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#2158E0] text-white text-xs font-semibold"
                >
                  <span>Manage</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>

            {prevYearReport && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 border border-[#E6EAF3]">
                  <p className="text-[11px] text-[#5B6478]">Original Arrears</p>
                  <p className="text-lg font-bold text-[#141A2E]">
                    {formatPaise(prevYearReport.summary.total_original_paise)}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-[#E6EAF3]">
                  <p className="text-[11px] text-[#5B6478]">Adjustments</p>
                  <p className="text-lg font-bold text-[#141A2E]">
                    {formatPaise(prevYearReport.summary.total_adjustments_paise)}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                  <p className="text-[11px] text-emerald-800">Amount Recovered</p>
                  <p className="text-lg font-bold text-[#1FAE7A]">
                    {formatPaise(prevYearReport.summary.total_recovered_paise)}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                  <p className="text-[11px] text-amber-800">Outstanding Balance</p>
                  <p className="text-lg font-bold text-amber-900">
                    {formatPaise(prevYearReport.summary.total_outstanding_paise)}
                  </p>
                </div>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-[#E6EAF3] text-[#5B6478] font-semibold">
                    <th className="py-2.5 px-2">Adm No</th>
                    <th className="py-2.5 px-2">Student Name</th>
                    <th className="py-2.5 px-2">Class & Section</th>
                    <th className="py-2.5 px-2">Previous Year</th>
                    <th className="py-2.5 px-2 text-right">Original</th>
                    <th className="py-2.5 px-2 text-right">Adjustments</th>
                    <th className="py-2.5 px-2 text-right">Paid</th>
                    <th className="py-2.5 px-2 text-right">Outstanding</th>
                    <th className="py-2.5 px-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[#141A2E]">
                  {!prevYearReport || prevYearReport.items.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-400">
                        No previous year balance records found for selected session/filters.
                      </td>
                    </tr>
                  ) : (
                    prevYearReport.items.map((it) => (
                      <tr key={it.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-2 font-mono font-semibold">{it.admission_no}</td>
                        <td className="py-2.5 px-2 font-medium">{it.student_name}</td>
                        <td className="py-2.5 px-2 text-slate-600">
                          {it.section_name ? `${it.class_name} - ${it.section_name}` : it.class_name}
                        </td>
                        <td className="py-2.5 px-2">{it.source_academic_year_label}</td>
                        <td className="py-2.5 px-2 text-right font-mono">
                          {formatPaise(it.original_amount_paise)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono">
                          {formatPaise(it.adjustments_paise)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-[#1FAE7A]">
                          {formatPaise(it.paid_paise)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono font-bold">
                          {formatPaise(it.outstanding_paise)}
                        </td>
                        <td className="py-2.5 px-2 uppercase font-semibold text-[10px]">
                          {it.status.replace(/_/g, " ")}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* More Filters Modal */}
      {showMoreFilters && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
          <div className="bg-white border border-[#E6EAF3] rounded-2xl w-full max-w-lg shadow-xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-[#2158E0]" />
                <h3 className="font-bold text-sm text-[#141A2E]">Advanced Report Filters</h3>
              </div>
              <button
                aria-label="Close"
                type="button"
                onClick={() => setShowMoreFilters(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label htmlFor="feereportspage-payment-method" className="block font-semibold text-slate-600 mb-1">
                  Payment Method
                </label>
                <select
                  id="feereportspage-payment-method"
                  aria-label="Payment Method"
                  value={paymentMethodFilter}
                  onChange={(e) => setPaymentMethodFilter(e.target.value)}
                  className="w-full border border-slate-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:border-[#2158E0]"
                >
                  <option value="all">All Payment Methods</option>
                  <option value="upi">UPI</option>
                  <option value="cash">Cash</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="online">Online Gateway</option>
                  <option value="cheque">Cheque</option>
                </select>
              </div>

              <div>
                <label htmlFor="feereportspage-invoice-status" className="block font-semibold text-slate-600 mb-1">
                  Due Status
                </label>
                <select
                  id="feereportspage-invoice-status"
                  aria-label="Invoice Status"
                  value={invoiceStatusFilter}
                  onChange={(e) => setInvoiceStatusFilter(e.target.value)}
                  className="w-full border border-slate-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:border-[#2158E0]"
                >
                  <option value="all">All Statuses</option>
                  <option value="paid">Paid</option>
                  <option value="partial">Partial</option>
                  <option value="pending">Pending</option>
                  <option value="overdue">Overdue</option>
                </select>
              </div>

              <div>
                <label htmlFor="feereportspage-concession-type" className="block font-semibold text-slate-600 mb-1">
                  Concession Type
                </label>
                <select
                  id="feereportspage-concession-type"
                  aria-label="Concession Type"
                  value={concessionTypeFilter}
                  onChange={(e) => setConcessionTypeFilter(e.target.value)}
                  className="w-full border border-slate-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:border-[#2158E0]"
                >
                  <option value="all">All Concession Types</option>
                  <option value="sibling">Sibling Discount</option>
                  <option value="rte">RTE 25% Exemption</option>
                  <option value="merit">Merit Scholarship</option>
                  <option value="staff_ward">Staff Ward</option>
                </select>
              </div>

              <div>
                <label htmlFor="feereportspage-overdue-aging" className="block font-semibold text-slate-600 mb-1">
                  Overdue Aging
                </label>
                <select
                  id="feereportspage-overdue-aging"
                  aria-label="Overdue Aging"
                  value={agingFilter}
                  onChange={(e) => setAgingFilter(e.target.value)}
                  className="w-full border border-slate-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:border-[#2158E0]"
                >
                  <option value="all">All Aging Buckets</option>
                  <option value="not_due">Not Yet Due</option>
                  <option value="1_30">1–30 Days Overdue</option>
                  <option value="31_60">31–60 Days Overdue</option>
                  <option value="61_90">61–90 Days Overdue</option>
                  <option value="90_plus">More than 90 Days</option>
                </select>
              </div>

              <div>
                <label htmlFor="feereportspage-start-date" className="block font-semibold text-slate-600 mb-1">
                  Start Date
                </label>
                <input
                  id="feereportspage-start-date"
                  aria-label="Start Date"
                  type="date"
                  value={customStartDate}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  className="w-full border border-slate-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:border-[#2158E0]"
                />
              </div>

              <div>
                <label htmlFor="feereportspage-end-date" className="block font-semibold text-slate-600 mb-1">
                  End Date
                </label>
                <input
                  id="feereportspage-end-date"
                  aria-label="End Date"
                  type="date"
                  value={customEndDate}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  className="w-full border border-slate-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:border-[#2158E0]"
                />
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={handleResetFilters}
                className="text-xs font-semibold text-slate-500 hover:text-slate-700 cursor-pointer"
              >
                Reset Filters
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowMoreFilters(false)}
                  className="px-3.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => setShowMoreFilters(false)}
                  className="px-4 py-1.5 rounded-xl bg-[#2158E0] text-white text-xs font-semibold hover:bg-[#1946B8] shadow-xs cursor-pointer"
                >
                  Apply Filters
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ReceiptDetailsModal
        transaction={selectedTransactionForModal}
        onClose={() => setSelectedTransactionForModal(null)}
        onCancelled={() => {
          setSelectedTransactionForModal(null);
          loadReports(true);
        }}
      />
    </div>
  );
}
