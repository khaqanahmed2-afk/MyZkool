import React, { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { Link } from "react-router-dom";
import { Sliders, Plus, CheckCircle, AlertCircle, RefreshCw, Download, ShieldCheck } from "lucide-react";
import { useAuth } from "../../../hooks/useAuth";
import type {
  StudentConcession,
  DirectFeeWaiverSummary,
  ConcessionSummaryMetrics,
  ConcessionFilters,
  ConcessionRule,
  FeeHead,
  StudentConcessionInput,
} from "../../../types/fees";
import {
  getConcessionsOverview,
  createStudentConcession,
  approveStudentConcession,
  rejectStudentConcession,
  revokeStudentConcession,
  deleteStudentConcession,
} from "../../../services/concessionService";
import { getConcessionRules, getFeeHeads } from "../../../services/feeSetupService";
import { getClassesWithSections } from "../../../services/classSectionService";
import { getTodayIST } from "../../../services/feeCalculationService";
import { formatPaiseCompact } from "../../../lib/amountInWords";
import { FeePageHeader, FeeStatusBadge } from "../../../components/admin/fees/shared/FeeUI";
import { ConcessionSummaryCards } from "../../../components/admin/fees/concessions/ConcessionSummaryCards";
import { ConcessionFilterPanel } from "../../../components/admin/fees/concessions/ConcessionFilterPanel";
import { ConcessionTable } from "../../../components/admin/fees/concessions/ConcessionTable";
import { AddConcessionDrawer } from "../../../components/admin/fees/concessions/AddConcessionDrawer";
import { ConcessionDetailDrawer } from "../../../components/admin/fees/concessions/ConcessionDetailDrawer";
import { ConcessionPoliciesDrawer } from "../../../components/admin/fees/concessions/ConcessionPoliciesDrawer";
import { supabase, isSupabaseConfigured } from "../../../lib/supabase";

type ConcessionTab = "concessions" | "waivers";

export default function ConcessionRulesPage() {
  const { school: authSchool, schoolId: authSchoolId, currentAcademicYear, user, role } = useAuth() as any;
  const activeSchoolId = authSchool?.id || authSchoolId || "";

  const [concessions, setConcessions] = useState<StudentConcession[]>([]);
  const [directWaivers, setDirectWaivers] = useState<DirectFeeWaiverSummary[]>([]);
  const [metrics, setMetrics] = useState<ConcessionSummaryMetrics>({
    activeCount: 0,
    discountThisMonthPaise: 0,
    pendingCount: 0,
    scheduledCount: 0,
    totalCount: 0,
    totalWaiversPaise: 0,
    waivedStudentsCount: 0,
    waivedDuesCount: 0,
  });
  const [loading, setLoading] = useState<boolean>(true);
  const refreshingRef = useRef<boolean>(false);
  const didAutoSelectTabRef = useRef<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ConcessionTab>("concessions");

  const [academicYears, setAcademicYears] = useState<{ id: string; label: string; is_current?: boolean }[]>([]);
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [feeHeads, setFeeHeads] = useState<FeeHead[]>([]);
  const [concessionRules, setConcessionRules] = useState<ConcessionRule[]>([]);

  const [filters, setFilters] = useState<ConcessionFilters>({
    search: "",
    academicYearId: currentAcademicYear?.id || "all",
    classId: "all",
    concessionType: "all",
    status: "all",
    chipFilter: "all",
  });
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);

  const [isAddDrawerOpen, setIsAddDrawerOpen] = useState(false);
  const [isPoliciesDrawerOpen, setIsPoliciesDrawerOpen] = useState(false);
  const [selectedConcessionForDetail, setSelectedConcessionForDetail] = useState<StudentConcession | null>(null);
  const [toastMessage, setToastMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (currentAcademicYear?.id && filters.academicYearId === "all") {
      setFilters((prev) => ({ ...prev, academicYearId: currentAcademicYear.id }));
    }
  }, [currentAcademicYear?.id]);

  const showToast = (type: "success" | "error", text: string) => {
    setToastMessage({ type, text });
    setTimeout(() => setToastMessage(null), 4000);
  };

  const loadMetadata = useCallback(async () => {
    if (!activeSchoolId) return;
    try {
      if (isSupabaseConfigured) {
        const { data: years } = await supabase
          .from("academic_years")
          .select("id, label, is_current, start_date")
          .eq("school_id", activeSchoolId)
          .order("start_date", { ascending: true });

        if (years && years.length > 0) {
          setAcademicYears(
            years.map((y: any) => ({
              id: y.id,
              label: y.label || "Academic Year",
              is_current: !!y.is_current,
            }))
          );
          const cur = years.find((y: any) => y.is_current) || years[0];
          if (cur?.id) {
            setFilters((prev) => (prev.academicYearId === "all" ? { ...prev, academicYearId: cur.id } : prev));
          }
        }

        const { classes: cls } = await getClassesWithSections(activeSchoolId);
        setClasses(cls || []);

        const { data: stds } = await supabase
          .from("students")
          .select("id, first_name, last_name, admission_no, admission_class_id, status")
          .eq("school_id", activeSchoolId)
          .is("deleted_at", null);
        setStudents(stds || []);
      } else {
        const { classes: cls } = await getClassesWithSections(activeSchoolId);
        setClasses(cls || []);
      }

      const [headsRes, rulesRes] = await Promise.all([
        getFeeHeads(activeSchoolId, false),
        getConcessionRules(activeSchoolId),
      ]);
      setFeeHeads(headsRes.heads || []);
      setConcessionRules(rulesRes.rules || []);
    } catch (err: any) {
      console.warn("Error loading metadata:", err?.message);
    }
  }, [activeSchoolId]);

  const loadConcessions = useCallback(
    async (isSilent = false) => {
      if (!activeSchoolId) return;
      if (!isSilent) setLoading(true);
      else refreshingRef.current = true;
      setError(null);

      try {
        const res = await getConcessionsOverview(activeSchoolId, filters);
        if (res.error) {
          setError(res.error);
        } else {
          setConcessions(res.concessions);
          setDirectWaivers(res.directWaivers || []);
          setMetrics(res.metrics);
          if (
            !didAutoSelectTabRef.current &&
            res.concessions.length === 0 &&
            (res.directWaivers || []).length > 0 &&
            (!filters.concessionType || filters.concessionType === "all")
          ) {
            setActiveTab("waivers");
          }
          didAutoSelectTabRef.current = true;
        }
      } catch (err: any) {
        setError(err?.message || "Failed to load concessions.");
      } finally {
        setLoading(false);
        refreshingRef.current = false;
      }
    },
    [activeSchoolId, filters]
  );

  useEffect(() => {
    loadMetadata();
  }, [loadMetadata]);

  useEffect(() => {
    loadConcessions();
  }, [loadConcessions]);

  const filteredWaivers = useMemo(() => {
    let rows = directWaivers;
    if (filters.classId && filters.classId !== "all") {
      const targetClass = classes.find((c) => c.id === filters.classId)?.name?.toLowerCase();
      if (targetClass) {
        rows = rows.filter((w) => w.class_name.toLowerCase() === targetClass);
      }
    }
    if (filters.search?.trim()) {
      const q = filters.search.trim().toLowerCase();
      rows = rows.filter(
        (w) =>
          w.student_name.toLowerCase().includes(q) ||
          w.admission_no.toLowerCase().includes(q) ||
          w.class_name.toLowerCase().includes(q) ||
          w.reason_summary.toLowerCase().includes(q)
      );
    }
    return rows;
  }, [directWaivers, filters.classId, filters.search, classes]);

  const handleFilterChange = (newFilters: ConcessionFilters) => {
    setFilters(newFilters);
    setPage(1);
  };

  const handleCreateConcession = async (input: StudentConcessionInput): Promise<boolean> => {
    const actorId = user?.id || null;
    const actorRole = role || "school_admin";
    const res = await createStudentConcession(activeSchoolId, input, actorId, actorRole);
    if (res.error) {
      showToast("error", res.error);
      return false;
    }
    showToast(
      "success",
      res.approvalRequired
        ? "Concession submitted for administrator approval."
        : "Concession created and applied successfully."
    );
    await loadConcessions(true);
    setActiveTab("concessions");
    return true;
  };

  const handleApprove = async (concessionId: string, note?: string) => {
    const actorId = user?.id || activeSchoolId;
    const res = await approveStudentConcession(activeSchoolId, concessionId, actorId, note);
    if (res.success) {
      showToast("success", "Concession approved and applied to student dues.");
      await loadConcessions(true);
    } else {
      showToast("error", res.error || "Failed to approve concession.");
    }
  };

  const handleReject = async (concessionId: string, reason: string) => {
    const actorId = user?.id || activeSchoolId;
    const res = await rejectStudentConcession(activeSchoolId, concessionId, actorId, reason);
    if (res.success) {
      showToast("success", "Concession request rejected.");
      await loadConcessions(true);
    } else {
      showToast("error", res.error || "Failed to reject concession.");
    }
  };

  const handleRevoke = async (concessionId: string, reason?: string) => {
    const actorId = user?.id || activeSchoolId;
    const res = await revokeStudentConcession(activeSchoolId, concessionId, actorId, reason);
    if (res.success) {
      showToast("success", "Concession revoked and unpaid dues restored.");
      await loadConcessions(true);
    } else {
      showToast("error", res.error || "Failed to revoke concession.");
    }
  };

  const handleDelete = async (concessionId: string) => {
    const res = await deleteStudentConcession(activeSchoolId, concessionId);
    if (res.success) {
      showToast("success", "Concession deleted.");
      await loadConcessions(true);
    } else {
      showToast("error", res.error || "Failed to delete concession.");
    }
  };

  const handleExportCSV = () => {
    if (activeTab === "waivers") {
      if (filteredWaivers.length === 0) {
        showToast("error", "No fee waiver records to export.");
        return;
      }
      const headers = ["Student Name", "Admission No", "Class", "Category", "Dues Count", "Gross Fees", "Waiver Amount", "Net Payable", "Reason"];
      const rows = filteredWaivers.map((w) => [
        `"${w.student_name}"`,
        `"${w.admission_no}"`,
        `"${w.class_name}${w.section_name ? ` - ${w.section_name}` : ""}"`,
        `"${w.is_rte ? "RTE Quota" : "Direct Waiver"}"`,
        `${w.waived_dues_count}`,
        `"${formatPaiseCompact(w.gross_paise)}"`,
        `"${formatPaiseCompact(w.concession_paise)}"`,
        `"${formatPaiseCompact(w.net_paise)}"`,
        `"${(w.reason_summary || "").replace(/"/g, '""')}"`,
      ]);
      const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `fee_waivers_${getTodayIST()}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      showToast("success", `Exported ${filteredWaivers.length} fee waiver records.`);
      return;
    }

    if (concessions.length === 0) {
      showToast("error", "No concession records to export.");
      return;
    }
    const headers = [
      "Student Name",
      "Admission No",
      "Class",
      "Concession Type",
      "Discount Type",
      "Discount Value",
      "Status",
      "Valid From",
      "Valid To",
      "Reason",
    ];
    const rows = concessions.map((c) => [
      `"${c.student_name || ""}"`,
      `"${c.admission_no || ""}"`,
      `"${c.class_name || ""} ${c.section_name || ""}"`,
      `"${c.concession_type || ""}"`,
      `"${c.type}"`,
      `"${c.value}"`,
      `"${c.status}"`,
      `"${c.valid_from || ""}"`,
      `"${c.valid_to || ""}"`,
      `"${(c.reason || "").replace(/"/g, '""')}"`,
    ]);
    const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `concessions_${getTodayIST()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    showToast("success", `Exported ${concessions.length} concession records.`);
  };

  if (!activeSchoolId) {
    return (
      <div className="min-h-[60vh] bg-slate-50 flex flex-col items-center justify-center p-6 text-center">
        <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mb-4">
          <AlertCircle className="w-6 h-6" />
        </div>
        <h2 className="text-xl font-bold text-[#141A2E] mb-1">School Context Required</h2>
        <p className="text-xs text-[#5B6478] max-w-md">
          Please log into a school context to manage fee concessions and waivers.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto pb-12">
      {toastMessage && (
        <div
          className={`fixed bottom-6 right-6 z-50 px-4 py-3 rounded-xl shadow-xl flex items-center gap-2 text-xs font-semibold ${
            toastMessage.type === "success" ? "bg-[#141A2E] text-white" : "bg-rose-600 text-white"
          }`}
        >
          {toastMessage.type === "success" ? (
            <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{toastMessage.text}</span>
        </div>
      )}

      <FeePageHeader
        title="Discounts & Concessions"
        subtitle="Manage student concession grants, RTE exemptions, direct waivers, and policy rules."
        actions={
          <>
            <button
              type="button"
              onClick={() => setIsPoliciesDrawerOpen(true)}
              className="flex items-center gap-2 px-3.5 py-2 bg-white hover:bg-slate-50 border border-[#E6EAF3] text-[#141A2E] rounded-xl text-xs font-semibold transition-colors cursor-pointer shadow-2xs"
            >
              <Sliders className="w-3.5 h-3.5 text-slate-500" />
              <span>Policies ({concessionRules.filter((r) => r.is_active).length})</span>
            </button>

            <button
              type="button"
              onClick={() => setIsAddDrawerOpen(true)}
              className="flex items-center gap-1.5 px-4 py-2 bg-[#2158E0] hover:bg-[#1946B8] text-white rounded-xl text-xs font-semibold transition-colors cursor-pointer shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>Add Concession</span>
            </button>
          </>
        }
      />

      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-rose-700 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => loadConcessions()}
            className="flex items-center gap-1 font-bold underline hover:no-underline cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      )}

      <ConcessionSummaryCards metrics={metrics} loading={loading} />

      <ConcessionFilterPanel
        filters={filters}
        onChange={handleFilterChange}
        academicYears={academicYears}
        classes={classes}
        defaultAcademicYearId={currentAcademicYear?.id}
      />

      {/* Tabs between Student Concessions & Direct/RTE Waivers */}
      <div className="flex items-center justify-between border-b border-[#E6EAF3]">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setActiveTab("waivers")}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-2 ${
              activeTab === "waivers"
                ? "border-[#2158E0] text-[#2158E0]"
                : "border-transparent text-[#5B6478] hover:text-[#141A2E]"
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>RTE & Direct Waivers ({filteredWaivers.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("concessions")}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
              activeTab === "concessions"
                ? "border-[#2158E0] text-[#2158E0]"
                : "border-transparent text-[#5B6478] hover:text-[#141A2E]"
            }`}
          >
            Student Concessions ({concessions.length})
          </button>
        </div>
        {activeTab === "waivers" && (
          <button
            type="button"
            onClick={handleExportCSV}
            className="flex items-center gap-1.5 px-3 py-1.5 mb-1 rounded-xl border border-[#E6EAF3] bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        )}
      </div>

      {activeTab === "concessions" ? (
        <ConcessionTable
          concessions={concessions}
          loading={loading}
          onViewDetails={(c) => setSelectedConcessionForDetail(c)}
          onEdit={() => setIsAddDrawerOpen(true)}
          onApprove={(c) => handleApprove(c.id)}
          onReject={(c) => handleReject(c.id, "Rejected by administrator")}
          onRevoke={(c) => handleRevoke(c.id, "Revoked by administrator")}
          onDelete={(c) => handleDelete(c.id)}
          onExport={handleExportCSV}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(newSize) => {
            setPageSize(newSize);
            setPage(1);
          }}
        />
      ) : (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50/80 border-b border-[#E6EAF3] text-slate-500 font-semibold text-left">
                  <th className="py-3 px-4">Student</th>
                  <th className="py-3 px-3">Class</th>
                  <th className="py-3 px-3">Category</th>
                  <th className="py-3 px-3 text-right">Dues Waived</th>
                  <th className="py-3 px-3 text-right">Gross Fees</th>
                  <th className="py-3 px-3 text-right">Waiver Amount</th>
                  <th className="py-3 px-3 text-right">Net Fee Payable</th>
                  <th className="py-3 px-4 text-right">Ledger</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-400">
                      Loading fee waivers...
                    </td>
                  </tr>
                ) : filteredWaivers.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-400">
                      No RTE or direct fee waivers found for the selected session/filters.
                    </td>
                  </tr>
                ) : (
                  filteredWaivers.map((w) => (
                    <tr key={w.student_id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-[#141A2E]">{w.student_name}</p>
                        <p className="text-[11px] text-slate-400 font-mono">{w.admission_no}</p>
                      </td>
                      <td className="py-3 px-3 text-slate-700 font-medium">
                        {w.class_name}
                        {w.section_name ? ` · ${w.section_name}` : ""}
                      </td>
                      <td className="py-3 px-3">
                        <FeeStatusBadge
                          variant={w.is_rte ? "info" : "pending"}
                          label={w.is_rte ? "RTE Fee Waiver" : "Direct Waiver"}
                        />
                        {w.reason_summary && (
                          <p className="text-[10px] text-slate-400 mt-0.5 truncate max-w-[200px]">
                            {w.reason_summary}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-slate-600">{w.waived_dues_count}</td>
                      <td className="py-3 px-3 text-right tabular-nums">{formatPaiseCompact(w.gross_paise)}</td>
                      <td className="py-3 px-3 text-right tabular-nums font-bold text-emerald-700">
                        {formatPaiseCompact(w.concession_paise)}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-semibold text-[#141A2E]">
                        {formatPaiseCompact(w.net_paise)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <Link
                          to={`/admin/fees/students/${w.student_id}`}
                          className="text-xs font-semibold text-[#2158E0] hover:underline"
                        >
                          View Ledger
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <AddConcessionDrawer
        isOpen={isAddDrawerOpen}
        onClose={() => setIsAddDrawerOpen(false)}
        onSubmit={handleCreateConcession}
        schoolId={activeSchoolId}
        students={students}
        academicYears={academicYears}
        classes={classes}
        feeHeads={feeHeads}
        concessionRules={concessionRules}
      />

      <ConcessionDetailDrawer
        concession={selectedConcessionForDetail}
        isOpen={!!selectedConcessionForDetail}
        onClose={() => setSelectedConcessionForDetail(null)}
        onApprove={handleApprove}
        onReject={handleReject}
        onRevoke={handleRevoke}
        onDelete={handleDelete}
      />

      <ConcessionPoliciesDrawer
        isOpen={isPoliciesDrawerOpen}
        onClose={() => setIsPoliciesDrawerOpen(false)}
        rules={concessionRules}
        feeHeads={feeHeads}
        schoolId={activeSchoolId}
        onRefresh={async () => {
          const { rules: r } = await getConcessionRules(activeSchoolId);
          setConcessionRules(r || []);
        }}
      />
    </div>
  );
}
