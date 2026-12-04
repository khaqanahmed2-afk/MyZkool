/**
 * PreviousYearBalancePage — /admin/fees/setup/previous-balance
 *
 * Production-ready management console for Previous Academic Year Fee Balances:
 * - Summary Cards (Original, Recovered, Outstanding, Students with Arrears)
 * - Filters (Current AY, Previous AY, Class, Section, Status, Search)
 * - Individual Add Balance Modal (clearable decimal input, historical year support)
 * - Bulk Class-Section Entry Modal (editable grid, checkboxes, preview, confirm)
 * - Excel / CSV Import Modal (with downloadable .xlsx template, zero silent overwrites)
 * - Carry Forward Wizard Integration
 * - Authorized Adjustment Workflow (increase, decrease, waiver, write_off, correction + reason)
 * - Complete Details Drawer (Payment History, Adjustment History, Audit Trail)
 */

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  Plus,
  Upload,
  Users,
  RefreshCw,
  Search,
  Eye,
  SlidersHorizontal,
  IndianRupee,
  AlertCircle,
  CheckCircle2,
  X,
  ArrowRight,
  History,
  FileSpreadsheet,
  Loader2,
} from "lucide-react";
import { useAuth } from "../../../context/AuthContext";
import { FeeNavHeader } from "../../../components/admin/fees/FeeNavHeader";
import { ImportPreviousBalancesModal } from "../students/wizard/ImportPreviousBalancesModal";
import { CarryForwardModal } from "../../../components/admin/fees/CarryForwardModal";
import {
  getPreviousYearBalancesDashboard,
  recordPreviousYearBalance,
  bulkRecordPreviousYearBalances,
  adjustPreviousYearBalance,
  getPreviousYearBalanceDetails,
  buildHistoricalYearOptions,
  sanitizeDecimalRupeesInput,
  exportPreviousYearBalanceReportExcel,
  type PreviousBalanceDashboardData,
  type PreviousBalanceRecordItem,
  type PreviousBalanceDetailsData,
} from "../../../services/previousFeeBalanceService";
import { getAcademicYearsForSchool } from "../../../services/academicService";
import { getClassesWithSections } from "../../../services/classSectionService";
import { searchStudentsForCounter } from "../../../services/collectionService";
import { supabase, isSupabaseConfigured } from "../../../lib/supabase";
import { formatPaise } from "../../../lib/amountInWords";

const STATUS_STYLE: Record<string, string> = {
  pending: "bg-amber-50 text-amber-800 border-amber-200",
  partial: "bg-blue-50 text-[#2158E0] border-blue-200",
  paid: "bg-emerald-50 text-[#1FAE7A] border-emerald-200",
  waived: "bg-purple-50 text-purple-700 border-purple-200",
  carried_forward: "bg-slate-100 text-slate-600 border-slate-200",
};

export default function PreviousYearBalancePage() {
  const { schoolId, school, user, profile, currentAcademicYear } = useAuth();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<PreviousBalanceDashboardData | null>(null);
  const [academicYears, setAcademicYears] = useState<any[]>([]);
  const [classes, setClasses] = useState<any[]>([]);

  // Filters
  const [currentAyId, setCurrentAyId] = useState<string>(currentAcademicYear?.id || "all");
  const [prevYearFilter, setPrevYearFilter] = useState<string>("all");
  const [classFilter, setClassFilter] = useState<string>("all");
  const [sectionFilter, setSectionFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Modals & Drawers
  const [showAddModal, setShowAddModal] = useState(false);
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showCarryForwardModal, setShowCarryForwardModal] = useState(false);
  const [adjustTarget, setAdjustTarget] = useState<PreviousBalanceRecordItem | null>(null);
  const [detailsData, setDetailsData] = useState<PreviousBalanceDetailsData | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const actorId = user?.id || profile?.id;
  const notify = (type: "success" | "error", text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4500);
  };

  useEffect(() => {
    if (currentAcademicYear?.id && currentAyId === "all") {
      setCurrentAyId(currentAcademicYear.id);
    }
  }, [currentAcademicYear?.id]);

  const loadMetadata = useCallback(async () => {
    if (!schoolId) return;
    const [ayRes, clsRes] = await Promise.all([
      getAcademicYearsForSchool(schoolId).catch(() => ({ academicYears: [] })),
      getClassesWithSections(schoolId).catch(() => ({ classes: [] })),
    ]);
    const ayList = Array.isArray(ayRes) ? ayRes : (ayRes as any)?.academicYears || [];
    const clsList = Array.isArray(clsRes) ? clsRes : (clsRes as any)?.classes || [];
    setAcademicYears(ayList);
    setClasses(clsList);
  }, [schoolId]);

  const loadDashboard = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    try {
      const res = await getPreviousYearBalancesDashboard(schoolId, {
        currentAcademicYearId: currentAyId,
        sourceAcademicYearLabel: prevYearFilter,
        classId: classFilter,
        sectionId: sectionFilter,
        status: statusFilter,
        search: searchQuery,
      });
      setData(res);
    } catch (err: any) {
      notify("error", err?.message || "Failed to load previous year balances.");
    } finally {
      setLoading(false);
    }
  }, [schoolId, currentAyId, prevYearFilter, classFilter, sectionFilter, statusFilter, searchQuery]);

  useEffect(() => {
    loadMetadata();
  }, [loadMetadata]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const availableSections = useMemo(() => {
    if (classFilter === "all") return [];
    const cls = classes.find((c) => c.id === classFilter);
    return cls?.sections || [];
  }, [classes, classFilter]);

  const effectiveTargetAyId =
    currentAyId !== "all"
      ? currentAyId
      : academicYears.find((y) => y.is_current)?.id || academicYears[0]?.id || "";

  const historicalYearOptions = useMemo(
    () => buildHistoricalYearOptions(academicYears, effectiveTargetAyId),
    [academicYears, effectiveTargetAyId]
  );

  const handleOpenDetails = async (dueId: string) => {
    if (!schoolId) return;
    setDetailsLoading(true);
    try {
      const d = await getPreviousYearBalanceDetails(schoolId, dueId);
      setDetailsData(d);
    } catch (err: any) {
      notify("error", err?.message || "Failed to load balance details.");
    } finally {
      setDetailsLoading(false);
    }
  };

  const handleExportExcel = async () => {
    if (!data) return;
    const buf = await exportPreviousYearBalanceReportExcel(
      data,
      school?.name || "MyZkool School"
    );
    const blob = new Blob([buf], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `previous_year_balances_${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const summary = data?.summary;

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-6">
      <FeeNavHeader
        title="Previous Year Balance Management"
        subtitle="Record, recover, adjust, audit, and carry forward historical fee arrears separately from current session structures."
        backHref="/admin/fees/setup"
        backLabel="Fee Setup"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E6EAF3] bg-white hover:bg-slate-50 text-xs font-semibold text-[#141A2E] cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#1FAE7A]" />
              <span>Export Excel</span>
            </button>
            <button
              type="button"
              onClick={() => setShowCarryForwardModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-800 cursor-pointer"
            >
              <History className="w-3.5 h-3.5" />
              <span>Carry Forward</span>
            </button>
            <button
              type="button"
              onClick={() => setShowImportModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E6EAF3] bg-white hover:bg-slate-50 text-xs font-semibold text-[#141A2E] cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-[#2158E0]" />
              <span>Excel Import</span>
            </button>
            <button
              type="button"
              onClick={() => setShowBulkModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-semibold text-[#2158E0] cursor-pointer"
            >
              <Users className="w-3.5 h-3.5" />
              <span>Bulk Entry</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2158E0] hover:bg-[#1a4ec4] text-white text-xs font-semibold cursor-pointer shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Balance</span>
            </button>
          </div>
        }
      />

      {toast && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center gap-2 ${
            toast.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : "bg-rose-50 border-rose-200 text-rose-900"
          }`}
        >
          {toast.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 text-[#1FAE7A]" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600" />
          )}
          <span className="font-medium">{toast.text}</span>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E6EAF3] rounded-2xl p-4 shadow-2xs">
          <p className="text-xs font-medium text-[#5B6478]">Total Previous Year Balance</p>
          <p className="text-2xl font-bold text-[#141A2E] mt-1">
            {formatPaise(summary?.total_original_paise || 0)}
          </p>
          <p className="text-[11px] text-[#5B6478] mt-1">
            Net after adjustments: {formatPaise(summary?.total_net_paise || 0)}
          </p>
        </div>

        <div className="bg-white border border-[#E6EAF3] rounded-2xl p-4 shadow-2xs">
          <p className="text-xs font-medium text-[#5B6478]">Total Amount Recovered</p>
          <p className="text-2xl font-bold text-[#1FAE7A] mt-1">
            {formatPaise(summary?.total_recovered_paise || 0)}
          </p>
          <p className="text-[11px] text-[#5B6478] mt-1">
            Recovery rate: {summary?.recovery_rate_pct ?? 0}%
          </p>
        </div>

        <div className="bg-white border border-[#E6EAF3] rounded-2xl p-4 shadow-2xs">
          <p className="text-xs font-medium text-[#5B6478]">Total Outstanding Balance</p>
          <p className="text-2xl font-bold text-amber-700 mt-1">
            {formatPaise(summary?.total_outstanding_paise || 0)}
          </p>
          <p className="text-[11px] text-[#5B6478] mt-1">
            Pending recovery across {summary?.total_records_count || 0} record(s)
          </p>
        </div>

        <div className="bg-white border border-[#E6EAF3] rounded-2xl p-4 shadow-2xs">
          <p className="text-xs font-medium text-[#5B6478]">Students with Outstanding</p>
          <p className="text-2xl font-bold text-[#2158E0] mt-1">
            {summary?.students_with_outstanding_count || 0}
          </p>
          <p className="text-[11px] text-[#5B6478] mt-1">
            Active arrears excluding settled & waived
          </p>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="bg-white border border-[#E6EAF3] rounded-2xl p-4 shadow-2xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <div>
          <label className="block text-[11px] font-semibold text-[#5B6478] mb-1">
            Current Academic Year
          </label>
          <select
            value={currentAyId}
            onChange={(e) => setCurrentAyId(e.target.value)}
            className="w-full px-2.5 py-2 text-xs rounded-xl border border-slate-200 bg-white"
          >
            <option value="all">All Sessions</option>
            {academicYears.map((y) => (
              <option key={y.id} value={y.id}>
                {y.label} {y.is_current ? "(Active)" : ""}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-[#5B6478] mb-1">
            Previous Academic Year
          </label>
          <select
            value={prevYearFilter}
            onChange={(e) => setPrevYearFilter(e.target.value)}
            className="w-full px-2.5 py-2 text-xs rounded-xl border border-slate-200 bg-white"
          >
            <option value="all">All Source Years</option>
            {(data?.sourceYears || []).map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-[#5B6478] mb-1">Class</label>
          <select
            value={classFilter}
            onChange={(e) => {
              setClassFilter(e.target.value);
              setSectionFilter("all");
            }}
            className="w-full px-2.5 py-2 text-xs rounded-xl border border-slate-200 bg-white"
          >
            <option value="all">All Classes</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-[#5B6478] mb-1">Section</label>
          <select
            value={sectionFilter}
            onChange={(e) => setSectionFilter(e.target.value)}
            disabled={classFilter === "all"}
            className="w-full px-2.5 py-2 text-xs rounded-xl border border-slate-200 bg-white disabled:opacity-50"
          >
            <option value="all">All Sections</option>
            {availableSections.map((s: any) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-[#5B6478] mb-1">
            Payment Status
          </label>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full px-2.5 py-2 text-xs rounded-xl border border-slate-200 bg-white"
          >
            <option value="all">All Statuses</option>
            <option value="pending">Pending</option>
            <option value="partial">Partial</option>
            <option value="paid">Paid</option>
            <option value="waived">Waived</option>
            <option value="carried_forward">Carried Forward</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-[#5B6478] mb-1">
            Student Search
          </label>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Name or Adm No..."
              className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-slate-200 bg-white"
            />
          </div>
        </div>
      </div>

      {/* Student Balance Table */}
      <div className="bg-white border border-[#E6EAF3] rounded-2xl shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-[#F8FAFC] text-[#5B6478] font-bold border-b border-[#E6EAF3]">
              <tr>
                <th className="py-3 px-4">Admission No</th>
                <th className="py-3 px-4">Student Name</th>
                <th className="py-3 px-4">Class & Section</th>
                <th className="py-3 px-4">Previous Academic Year</th>
                <th className="py-3 px-4 text-right">Original Balance</th>
                <th className="py-3 px-4 text-right">Adjustments</th>
                <th className="py-3 px-4 text-right">Amount Paid</th>
                <th className="py-3 px-4 text-right">Outstanding Balance</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6EAF3]">
              {loading ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-[#5B6478]">
                    <div className="inline-flex items-center gap-2">
                      <RefreshCw className="w-4 h-4 animate-spin text-[#2158E0]" />
                      <span>Loading previous year balance records...</span>
                    </div>
                  </td>
                </tr>
              ) : !data || data.items.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-14 text-center text-slate-500">
                    <p className="text-sm font-bold text-[#141A2E]">No Previous Year Balance Records</p>
                    <p className="text-xs mt-1">
                      Use <strong>Add Balance</strong>, <strong>Bulk Entry</strong>, <strong>Excel Import</strong>, or{" "}
                      <strong>Carry Forward</strong> to record opening arrears.
                    </p>
                  </td>
                </tr>
              ) : (
                data.items.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 font-mono font-semibold text-[#141A2E]">
                      {item.admission_no}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#141A2E]">{item.student_name}</div>
                      <div className="text-[10px] text-[#5B6478]">
                        Source: {item.entry_source.replace(/_/g, " ")}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-700">
                      {item.section_name ? `${item.class_name} - ${item.section_name}` : item.class_name}
                    </td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 font-semibold">
                        {item.source_academic_year_label}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono">
                      {formatPaise(item.original_amount_paise)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono">
                      <span
                        className={
                          item.adjustments_paise > 0
                            ? "text-rose-700"
                            : item.adjustments_paise < 0
                            ? "text-[#1FAE7A]"
                            : "text-slate-400"
                        }
                      >
                        {item.adjustments_paise > 0
                          ? `+${formatPaise(item.adjustments_paise)}`
                          : item.adjustments_paise < 0
                          ? `-${formatPaise(Math.abs(item.adjustments_paise))}`
                          : "₹0"}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-[#1FAE7A] font-semibold">
                      {formatPaise(item.paid_paise)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-[#141A2E]">
                      {formatPaise(item.outstanding_paise)}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${
                          STATUS_STYLE[item.status] || STATUS_STYLE.pending
                        }`}
                      >
                        {item.status.replace(/_/g, " ")}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenDetails(item.id)}
                          className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                          title="View Details, Payments & Audit Trail"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        {item.status !== "carried_forward" && item.status !== "cancelled" && (
                          <button
                            type="button"
                            onClick={() => setAdjustTarget(item)}
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-blue-50 text-[#2158E0] cursor-pointer"
                            title="Adjust Balance (Authorized)"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {item.outstanding_paise > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              navigate(
                                `/admin/fees/collect?student=${encodeURIComponent(
                                  item.student_id
                                )}&academicYearId=${encodeURIComponent(
                                  item.current_academic_year_id
                                )}`
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#2158E0] hover:bg-[#1a4ec4] text-white text-[11px] font-semibold cursor-pointer"
                          >
                            <IndianRupee className="w-3 h-3" />
                            <span>Collect</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Individual Add Modal */}
      {showAddModal && schoolId && (
        <IndividualAddBalanceModal
          schoolId={schoolId}
          currentAcademicYearId={effectiveTargetAyId}
          historicalYearOptions={historicalYearOptions}
          actorId={actorId}
          onClose={() => setShowAddModal(false)}
          onSaved={() => {
            setShowAddModal(false);
            notify("success", "Previous year balance recorded and added to student ledger.");
            loadDashboard();
          }}
        />
      )}

      {/* Bulk Class-Section Entry Modal */}
      {showBulkModal && schoolId && (
        <BulkClassBalanceModal
          schoolId={schoolId}
          classes={classes}
          currentAcademicYearId={effectiveTargetAyId}
          historicalYearOptions={historicalYearOptions}
          actorId={actorId}
          onClose={() => setShowBulkModal(false)}
          onSaved={(msg) => {
            setShowBulkModal(false);
            notify("success", msg);
            loadDashboard();
          }}
        />
      )}

      {/* Excel / CSV Import Modal */}
      {showImportModal && schoolId && (
        <ImportPreviousBalancesModal
          isOpen={showImportModal}
          onClose={() => {
            setShowImportModal(false);
            loadDashboard();
          }}
          schoolId={schoolId}
          currentAcademicYearId={effectiveTargetAyId}
          onApplyForCurrentStudent={() => {}}
          actorId={actorId}
        />
      )}

      {/* Carry Forward Modal */}
      {schoolId && (
        <CarryForwardModal
          isOpen={showCarryForwardModal}
          onClose={() => setShowCarryForwardModal(false)}
          schoolId={schoolId}
          academicYears={academicYears}
          actorId={actorId}
          onSuccess={() => loadDashboard()}
        />
      )}

      {/* Adjust Balance Modal */}
      {adjustTarget && schoolId && (
        <AdjustBalanceModal
          schoolId={schoolId}
          record={adjustTarget}
          actorId={actorId}
          onClose={() => setAdjustTarget(null)}
          onAdjusted={() => {
            setAdjustTarget(null);
            notify("success", "Authorized balance adjustment recorded in ledger and audit log.");
            loadDashboard();
          }}
        />
      )}

      {/* View Balance / Payment / Audit Details Modal */}
      {(detailsData || detailsLoading) && (
        <BalanceDetailsModal
          details={detailsData}
          loading={detailsLoading}
          onClose={() => setDetailsData(null)}
        />
      )}
    </div>
  );
}

// ─── Sub-Modal 1: Individual Add Balance ─────────────────────────────────────

function IndividualAddBalanceModal({
  schoolId,
  currentAcademicYearId,
  historicalYearOptions,
  actorId,
  onClose,
  onSaved,
}: {
  schoolId: string;
  currentAcademicYearId: string;
  historicalYearOptions: Array<{ id: string | null; label: string; isConfigured: boolean }>;
  actorId?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<any[]>([]);
  const [selectedStudent, setSelectedStudent] = useState<any | null>(null);
  const [amountDisplay, setAmountDisplay] = useState("0");
  const [amountRupees, setAmountRupees] = useState(0);
  const [yearLabel, setYearLabel] = useState(historicalYearOptions[0]?.label || "");
  const [customYear, setCustomYear] = useState(false);
  const [remarks, setRemarks] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!search.trim() || selectedStudent) {
      setResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      const list = await searchStudentsForCounter(schoolId, search.trim(), { limit: 15 });
      setResults(list || []);
    }, 200);
    return () => clearTimeout(timer);
  }, [search, schoolId, selectedStudent]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent) return setError("Please select a student.");
    if (amountRupees <= 0) return setError("Previous year balance must be greater than ₹0.");
    if (!yearLabel.trim()) return setError("Previous academic year is required.");

    setSaving(true);
    setError(null);
    const matchedOpt = historicalYearOptions.find((o) => o.label === yearLabel.trim());
    const res = await recordPreviousYearBalance({
      schoolId,
      studentId: selectedStudent.id,
      currentAcademicYearId,
      sourceAcademicYearId: matchedOpt?.id ?? null,
      sourceAcademicYearLabel: yearLabel.trim(),
      amountPaise: Math.round(amountRupees * 100),
      entrySource: "MANUAL_ENTRY",
      remarks: remarks.trim() || null,
      actorId,
    });
    setSaving(false);

    if (!res.success) {
      setError(res.error || "Failed to save previous year balance.");
      return;
    }
    onSaved();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-[#E6EAF3] shadow-xl max-w-lg w-full overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E6EAF3] flex items-center justify-between bg-[#F8FAFC]">
          <h3 className="text-sm font-bold text-[#141A2E]">Add Previous Year Balance</h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#141A2E] mb-1">Student</label>
            {selectedStudent ? (
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-blue-50 border border-blue-200 text-xs">
                <div>
                  <span className="font-bold text-[#141A2E]">{selectedStudent.name}</span>
                  <span className="ml-2 text-slate-600 font-mono">({selectedStudent.admission_no})</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedStudent(null);
                    setSearch("");
                  }}
                  className="text-[#2158E0] font-semibold underline cursor-pointer"
                >
                  Change
                </button>
              </div>
            ) : (
              <div className="relative">
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search student by name or admission number..."
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
                />
                {results.length > 0 && (
                  <div className="absolute z-20 left-0 right-0 mt-1 max-h-48 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-lg divide-y divide-slate-100">
                    {results.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setSelectedStudent(st)}
                        className="w-full px-3 py-2 text-left text-xs hover:bg-blue-50 flex items-center justify-between cursor-pointer"
                      >
                        <span className="font-semibold text-[#141A2E]">{st.name}</span>
                        <span className="font-mono text-slate-500">{st.admission_no}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#141A2E] mb-1">
                Balance Amount (₹)
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={amountDisplay}
                onChange={(e) => {
                  const res = sanitizeDecimalRupeesInput(e.target.value);
                  if (res.display === "") {
                    setAmountDisplay("");
                    setAmountRupees(0);
                    return;
                  }
                  if (!res.valid) return;
                  setAmountDisplay(res.display);
                  setAmountRupees(res.rupees);
                }}
                onBlur={() => {
                  if (amountDisplay === "" || amountDisplay === ".") {
                    setAmountDisplay("0");
                    setAmountRupees(0);
                  }
                }}
                className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-300"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#141A2E] mb-1">
                Previous Academic Year
              </label>
              {!customYear ? (
                <select
                  value={yearLabel}
                  onChange={(e) => {
                    if (e.target.value === "__custom__") {
                      setCustomYear(true);
                      setYearLabel("");
                    } else {
                      setYearLabel(e.target.value);
                    }
                  }}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
                >
                  {historicalYearOptions.map((o) => (
                    <option key={o.label} value={o.label}>
                      {o.label}
                    </option>
                  ))}
                  <option value="__custom__">+ Custom historical year</option>
                </select>
              ) : (
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={yearLabel}
                    onChange={(e) => setYearLabel(e.target.value)}
                    placeholder="2020-2021"
                    className="flex-1 px-2.5 py-2 text-xs rounded-xl border border-slate-300"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setCustomYear(false);
                      setYearLabel(historicalYearOptions[0]?.label || "");
                    }}
                    className="px-2 py-1 text-[11px] bg-slate-100 rounded-lg cursor-pointer"
                  >
                    List
                  </button>
                </div>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#141A2E] mb-1">
              Remarks (Optional)
            </label>
            <input
              type="text"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="e.g. Manual arrear entry from old ledger register"
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
            />
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-[#2158E0] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {saving ? "Saving..." : "Record Balance"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ─── Sub-Modal 2: Bulk Class-Section Entry Grid ──────────────────────────────

function BulkClassBalanceModal({
  schoolId,
  classes,
  currentAcademicYearId,
  historicalYearOptions,
  actorId,
  onClose,
  onSaved,
}: {
  schoolId: string;
  classes: any[];
  currentAcademicYearId: string;
  historicalYearOptions: Array<{ id: string | null; label: string; isConfigured: boolean }>;
  actorId?: string;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [selectedClassId, setSelectedClassId] = useState(classes[0]?.id || "");
  const [selectedSectionId, setSelectedSectionId] = useState("all");
  const [sourceYearLabel, setSourceYearLabel] = useState(historicalYearOptions[0]?.label || "");
  const [defaultRemarks, setDefaultRemarks] = useState("");
  const [students, setStudents] = useState<Array<{ id: string; admission_no: string; name: string }>>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [remarksMap, setRemarksMap] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [summaryResult, setSummaryResult] = useState<{
    succeeded: number;
    failed: number;
    errors: Array<{ studentId: string; studentName?: string; message: string }>;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const sections = useMemo(() => {
    const cls = classes.find((c) => c.id === selectedClassId);
    return cls?.sections || [];
  }, [classes, selectedClassId]);

  useEffect(() => {
    if (!selectedClassId || !schoolId) return;
    setLoading(true);
    searchStudentsForCounter(schoolId, "", {
      classId: selectedClassId,
      sectionId: selectedSectionId,
      academicYearId: currentAcademicYearId,
      limit: 120,
    })
      .then((list) => {
        setStudents(
          (list || []).map((s) => ({ id: s.id, admission_no: s.admission_no, name: s.name }))
        );
      })
      .finally(() => setLoading(false));
  }, [schoolId, selectedClassId, selectedSectionId, currentAcademicYearId]);

  const selectedEntries = useMemo(() => {
    return students
      .filter((s) => selectedIds.has(s.id))
      .map((s) => {
        const rupees = Number(amounts[s.id] || 0);
        return {
          studentId: s.id,
          studentName: s.name,
          amountPaise: Number.isFinite(rupees) && rupees > 0 ? Math.round(rupees * 100) : 0,
          remarks: remarksMap[s.id] || defaultRemarks || null,
        };
      });
  }, [students, selectedIds, amounts, remarksMap, defaultRemarks]);

  const totalPreviewPaise = selectedEntries.reduce((s, e) => s + e.amountPaise, 0);
  const invalidSelected = selectedEntries.filter((e) => e.amountPaise <= 0);

  const handleBulkSubmit = async () => {
    if (!sourceYearLabel.trim()) {
      setError("Please select the source Previous Academic Year.");
      return;
    }
    if (selectedEntries.length === 0) {
      setError("Select at least one student.");
      return;
    }
    if (invalidSelected.length > 0) {
      setError("All checked students must have an amount greater than ₹0.");
      return;
    }

    setSubmitting(true);
    setError(null);
    const matched = historicalYearOptions.find((o) => o.label === sourceYearLabel.trim());
    const res = await bulkRecordPreviousYearBalances({
      schoolId,
      currentAcademicYearId,
      sourceAcademicYearId: matched?.id ?? null,
      sourceAcademicYearLabel: sourceYearLabel.trim(),
      defaultRemarks: defaultRemarks.trim() || null,
      entries: selectedEntries,
      actorId,
    });
    setSubmitting(false);
    setConfirming(false);

    if (res.failed === 0) {
      onSaved(`Recorded ${res.succeeded} previous year balance(s) successfully.`);
    } else {
      setSummaryResult(res);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-[#E6EAF3] shadow-xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E6EAF3] flex items-center justify-between bg-[#F8FAFC]">
          <div>
            <h3 className="text-base font-bold text-[#141A2E]">
              Bulk Previous Year Balance Entry
            </h3>
            <p className="text-xs text-[#5B6478]">
              Select class & section and enter previous year balances across multiple students in one batch.
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto flex-1">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 bg-slate-50 p-4 rounded-xl border border-[#E6EAF3]">
            <div>
              <label className="block text-[11px] font-semibold text-[#5B6478] mb-1">Class</label>
              <select
                value={selectedClassId}
                onChange={(e) => {
                  setSelectedClassId(e.target.value);
                  setSelectedSectionId("all");
                }}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 bg-white"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#5B6478] mb-1">Section</label>
              <select
                value={selectedSectionId}
                onChange={(e) => setSelectedSectionId(e.target.value)}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 bg-white"
              >
                <option value="all">All Sections</option>
                {sections.map((s: any) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#5B6478] mb-1">
                Previous Academic Year *
              </label>
              <select
                value={sourceYearLabel}
                onChange={(e) => setSourceYearLabel(e.target.value)}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 bg-white"
              >
                {historicalYearOptions.map((o) => (
                  <option key={o.label} value={o.label}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#5B6478] mb-1">
                Default Remarks (Optional)
              </label>
              <input
                type="text"
                value={defaultRemarks}
                onChange={(e) => setDefaultRemarks(e.target.value)}
                placeholder="Shared batch note..."
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 bg-white"
              />
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {error}
            </div>
          )}

          {summaryResult && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs space-y-1">
              <p className="font-bold text-amber-950">
                Batch Summary: {summaryResult.succeeded} succeeded, {summaryResult.failed} skipped/failed
              </p>
              {summaryResult.errors.map((er, i) => (
                <p key={i} className="text-rose-700">
                  • {er.studentName || er.studentId}: {er.message}
                </p>
              ))}
            </div>
          )}

          <div className="border border-[#E6EAF3] rounded-xl overflow-hidden">
            <div className="max-h-72 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFC] text-[#5B6478] font-bold border-b border-[#E6EAF3] sticky top-0">
                  <tr>
                    <th className="py-2.5 px-3 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={students.length > 0 && selectedIds.size === students.length}
                        onChange={(e) => {
                          if (e.target.checked) setSelectedIds(new Set(students.map((s) => s.id)));
                          else setSelectedIds(new Set());
                        }}
                        className="w-4 h-4 accent-[#2158E0]"
                      />
                    </th>
                    <th className="py-2.5 px-3">Adm No</th>
                    <th className="py-2.5 px-3">Student Name</th>
                    <th className="py-2.5 px-3 w-40">Previous Balance (₹)</th>
                    <th className="py-2.5 px-3">Remarks (Optional)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        Loading class roster...
                      </td>
                    </tr>
                  ) : students.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        No students found in selected class/section.
                      </td>
                    </tr>
                  ) : (
                    students.map((st) => {
                      const checked = selectedIds.has(st.id);
                      return (
                        <tr key={st.id} className={checked ? "bg-blue-50/40" : ""}>
                          <td className="py-2 px-3 text-center">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                const next = new Set(selectedIds);
                                if (next.has(st.id)) next.delete(st.id);
                                else next.add(st.id);
                                setSelectedIds(next);
                              }}
                              className="w-4 h-4 accent-[#2158E0]"
                            />
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-600">{st.admission_no}</td>
                          <td className="py-2 px-3 font-semibold text-[#141A2E]">{st.name}</td>
                          <td className="py-2 px-3">
                            <input
                              type="text"
                              inputMode="decimal"
                              placeholder="0.00"
                              value={amounts[st.id] ?? ""}
                              onChange={(e) => {
                                const parsed = sanitizeDecimalRupeesInput(e.target.value);
                                if (parsed.display === "") {
                                  setAmounts((prev) => ({ ...prev, [st.id]: "" }));
                                  return;
                                }
                                if (!parsed.valid) return;
                                setAmounts((prev) => ({ ...prev, [st.id]: parsed.display }));
                                if (parsed.rupees > 0 && !selectedIds.has(st.id)) {
                                  setSelectedIds((prev) => new Set(prev).add(st.id));
                                }
                              }}
                              className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 bg-white"
                            />
                          </td>
                          <td className="py-2 px-3">
                            <input
                              type="text"
                              placeholder="Optional note..."
                              value={remarksMap[st.id] ?? ""}
                              onChange={(e) =>
                                setRemarksMap((prev) => ({ ...prev, [st.id]: e.target.value }))
                              }
                              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                            />
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {confirming && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950">
              Confirm adding <strong>{selectedEntries.length}</strong> balance entries totaling{" "}
              <strong>{formatPaise(totalPreviewPaise)}</strong> for source year{" "}
              <strong>{sourceYearLabel}</strong>? Existing records will never be overwritten.
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-[#E6EAF3] bg-[#F8FAFC] flex items-center justify-between">
          <div className="text-xs text-[#5B6478]">
            Selected: <strong className="text-[#141A2E]">{selectedEntries.length}</strong> students ·
            Total Preview:{" "}
            <strong className="text-[#2158E0]">{formatPaise(totalPreviewPaise)}</strong>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Close
            </button>
            {!confirming ? (
              <button
                type="button"
                disabled={selectedEntries.length === 0 || invalidSelected.length > 0}
                onClick={() => setConfirming(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2158E0] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <span>Review & Submit</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={handleBulkSubmit}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#1FAE7A] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {submitting ? "Submitting..." : "Confirm & Save All"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Sub-Modal 3: Authorized Adjustment ──────────────────────────────────────

function AdjustBalanceModal({
  schoolId,
  record,
  actorId,
  onClose,
  onAdjusted,
}: {
  schoolId: string;
  record: PreviousBalanceRecordItem;
  actorId?: string;
  onClose: () => void;
  onAdjusted: () => void;
}) {
  const [adjustmentType, setAdjustmentType] = useState<
    "increase" | "decrease" | "waiver" | "write_off" | "correction"
  >("decrease");
  const [direction, setDirection] = useState<"add" | "deduct">("deduct");
  const [amountDisplay, setAmountDisplay] = useState("0");
  const [amountRupees, setAmountRupees] = useState(0);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isAdd =
    adjustmentType === "increase" || (adjustmentType === "correction" && direction === "add");
  const deltaPaise = Math.round(amountRupees * 100) * (isAdd ? 1 : -1);
  const projectedNetPaise = record.net_amount_paise + deltaPaise;
  const projectedBalancePaise = projectedNetPaise - record.paid_paise;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (amountRupees <= 0) return setError("Adjustment amount must be greater than ₹0.");
    if (reason.trim().length < 3) return setError("Reason is required (min 3 characters).");
    if (projectedBalancePaise < 0) {
      return setError(
        `Adjustment cannot reduce net receivable below already paid amount (${formatPaise(
          record.paid_paise
        )}).`
      );
    }

    setSaving(true);
    setError(null);
    const res = await adjustPreviousYearBalance({
      schoolId,
      dueId: record.id,
      adjustmentType,
      signedAmountPaise: deltaPaise,
      reason: reason.trim(),
      actorId,
    });
    setSaving(false);

    if (!res.success) {
      setError(res.error || "Failed to apply adjustment.");
      return;
    }
    onAdjusted();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-[#E6EAF3] shadow-xl max-w-lg w-full overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E6EAF3] flex items-center justify-between bg-[#F8FAFC]">
          <div>
            <h3 className="text-sm font-bold text-[#141A2E]">Authorized Balance Adjustment</h3>
            <p className="text-[11px] text-[#5B6478]">
              {record.student_name} ({record.admission_no}) · {record.source_academic_year_label}
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-3 gap-2.5 text-xs bg-slate-50 p-3 rounded-xl border border-[#E6EAF3]">
            <div>
              <span className="text-[10px] text-[#5B6478]">Current Net</span>
              <p className="font-bold text-[#141A2E]">{formatPaise(record.net_amount_paise)}</p>
            </div>
            <div>
              <span className="text-[10px] text-[#5B6478]">Paid</span>
              <p className="font-bold text-[#1FAE7A]">{formatPaise(record.paid_paise)}</p>
            </div>
            <div>
              <span className="text-[10px] text-[#5B6478]">Projected Outstanding</span>
              <p
                className={`font-bold ${
                  projectedBalancePaise < 0 ? "text-rose-600" : "text-[#2158E0]"
                }`}
              >
                {formatPaise(projectedBalancePaise)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#141A2E] mb-1">
                Adjustment Type
              </label>
              <select
                value={adjustmentType}
                onChange={(e) => setAdjustmentType(e.target.value as any)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
              >
                <option value="decrease">Decrease (- Correction)</option>
                <option value="increase">Increase (+ Arrear Added)</option>
                <option value="waiver">Fee Waiver (- Concession)</option>
                <option value="write_off">Bad Debt Write-Off (-)</option>
                <option value="correction">Audit Correction (+/-)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#141A2E] mb-1">
                Amount (₹)
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={amountDisplay}
                onChange={(e) => {
                  const res = sanitizeDecimalRupeesInput(e.target.value);
                  if (res.display === "") {
                    setAmountDisplay("");
                    setAmountRupees(0);
                    return;
                  }
                  if (!res.valid) return;
                  setAmountDisplay(res.display);
                  setAmountRupees(res.rupees);
                }}
                className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-300"
              />
            </div>
          </div>

          {adjustmentType === "correction" && (
            <div className="flex items-center gap-4 text-xs">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  checked={direction === "deduct"}
                  onChange={() => setDirection("deduct")}
                />
                <span>Deduct from Balance (-)</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  checked={direction === "add"}
                  onChange={() => setDirection("add")}
                />
                <span>Add to Balance (+)</span>
              </label>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#141A2E] mb-1">
              Authorized Reason *
            </label>
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Document approval reference or audit reason for this adjustment..."
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || projectedBalancePaise < 0}
              className="px-4 py-2 rounded-xl bg-[#2158E0] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {saving ? "Applying..." : "Apply Adjustment"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ─── Sub-Modal 4: Balance, Payment & Audit Details ───────────────────────────

function BalanceDetailsModal({
  details,
  loading,
  onClose,
}: {
  details: PreviousBalanceDetailsData | null;
  loading: boolean;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-[#E6EAF3] shadow-xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E6EAF3] flex items-center justify-between bg-[#F8FAFC]">
          <div>
            <h3 className="text-base font-bold text-[#141A2E]">
              Previous Year Balance Details & Audit Trail
            </h3>
            {details && (
              <p className="text-xs text-[#5B6478]">
                {details.record.student_name} ({details.record.admission_no}) · Origin:{" "}
                {details.record.source_academic_year_label}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto flex-1">
          {loading || !details ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#5B6478]">
              <Loader2 className="w-4 h-4 animate-spin text-[#2158E0]" />
              <span>Loading financial audit history...</span>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 border border-[#E6EAF3]">
                  <p className="text-[11px] text-[#5B6478]">Original Balance</p>
                  <p className="text-base font-bold text-[#141A2E]">
                    {formatPaise(details.record.original_amount_paise)}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-[#E6EAF3]">
                  <p className="text-[11px] text-[#5B6478]">Net Adjustments</p>
                  <p className="text-base font-bold text-[#141A2E]">
                    {formatPaise(details.record.adjustments_paise)}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                  <p className="text-[11px] text-emerald-800">Amount Paid</p>
                  <p className="text-base font-bold text-[#1FAE7A]">
                    {formatPaise(details.record.paid_paise)}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                  <p className="text-[11px] text-amber-800">Outstanding</p>
                  <p className="text-base font-bold text-amber-900">
                    {formatPaise(details.record.outstanding_paise)}
                  </p>
                </div>
              </div>

              {/* Payment History */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#5B6478]">
                  Payment History ({details.payments.length})
                </h4>
                {details.payments.length === 0 ? (
                  <p className="text-xs text-slate-400 italic">No payments recorded yet.</p>
                ) : (
                  <div className="border border-[#E6EAF3] rounded-xl overflow-hidden">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 font-semibold text-slate-600 border-b border-[#E6EAF3]">
                        <tr>
                          <th className="py-2 px-3">Receipt No</th>
                          <th className="py-2 px-3">Date</th>
                          <th className="py-2 px-3">Mode</th>
                          <th className="py-2 px-3">Status</th>
                          <th className="py-2 px-3 text-right">Allocated</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {details.payments.map((p, idx) => (
                          <tr key={idx}>
                            <td className="py-2 px-3 font-mono font-semibold">{p.receipt_no}</td>
                            <td className="py-2 px-3">{p.receipt_date}</td>
                            <td className="py-2 px-3 uppercase">{p.payment_mode}</td>
                            <td className="py-2 px-3 uppercase">{p.receipt_status}</td>
                            <td className="py-2 px-3 text-right font-semibold text-[#1FAE7A]">
                              {formatPaise(p.allocated_paise)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Adjustment History */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#5B6478]">
                  Authorized Adjustments ({details.adjustments.length})
                </h4>
                {details.adjustments.length === 0 ? (
                  <p className="text-xs text-slate-400 italic">No authorized adjustments recorded.</p>
                ) : (
                  <div className="space-y-2">
                    {details.adjustments.map((adj) => (
                      <div
                        key={adj.id}
                        className="p-3 rounded-xl border border-[#E6EAF3] bg-slate-50 text-xs flex items-start justify-between gap-3"
                      >
                        <div>
                          <span className="font-bold uppercase text-[#141A2E]">
                            {adj.adjustment_type.replace(/_/g, " ")}
                          </span>
                          <span className="ml-2 text-slate-500">
                            {new Date(adj.created_at).toLocaleString("en-IN")}
                          </span>
                          <p className="text-slate-700 mt-0.5">{adj.reason}</p>
                        </div>
                        <div className="text-right font-mono shrink-0">
                          <div className="font-bold text-[#2158E0]">
                            {adj.amount_paise > 0
                              ? `+${formatPaise(adj.amount_paise)}`
                              : `-${formatPaise(Math.abs(adj.amount_paise))}`}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {formatPaise(adj.before_net_paise)} → {formatPaise(adj.after_net_paise)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Audit Trail */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#5B6478]">
                  Immutable Audit History ({details.auditLogs.length})
                </h4>
                {details.auditLogs.length === 0 ? (
                  <p className="text-xs text-slate-400 italic">No extra audit log entries.</p>
                ) : (
                  <div className="space-y-1.5">
                    {details.auditLogs.map((log) => (
                      <div
                        key={log.id}
                        className="p-2.5 rounded-lg border border-slate-200 text-[11px] flex items-center justify-between"
                      >
                        <span className="font-semibold text-[#141A2E]">{log.event_type}</span>
                        <span className="text-slate-500">
                          {new Date(log.created_at).toLocaleString("en-IN")}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
