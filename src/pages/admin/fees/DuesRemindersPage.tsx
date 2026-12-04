import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  IndianRupee,
  Clock,
  Users,
  Mail,
  Send,
  FileText,
  Download,
  MoreVertical,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  AlertCircle,
  Eye,
  MessageSquare,
  History,
  CreditCard,
  RefreshCw,
} from "lucide-react";
import { useAuth } from "../../../hooks/useAuth";
import {
  loadDuesAndRemindersData,
  getReminderTemplates,
} from "../../../services/duesRemindersService";
import { getTodayIST } from "../../../services/feeCalculationService";
import { exportToCSV } from "../../../services/feeReportsService";
import { formatPaiseCompact } from "../../../lib/amountInWords";
import {
  FeePageHeader,
  FeeSummaryCard,
  FeeFilterBar,
  FeeStatusBadge,
} from "../../../components/admin/fees/shared/FeeUI";
import { SendRemindersDrawer } from "../../../components/admin/fees/SendRemindersDrawer";
import { ReminderTemplatesModal } from "../../../components/admin/fees/ReminderTemplatesModal";
import { ReminderHistoryModal } from "../../../components/admin/fees/ReminderHistoryModal";
import { StudentFollowupModal } from "../../../components/admin/fees/StudentFollowupModal";
import { InvoiceDetailModal } from "../../../components/admin/fees/InvoiceDetailModal";
import type {
  DuesReminderRow,
  StudentGroupedDueRow,
  DuesSummaryMetrics,
  ReminderTemplate,
  QuickFilterType,
  SendRemindersResult,
} from "../../../types/duesReminders";
import type { StudentInvoice } from "../../../types/fees";

function toStatusBadge(status: StudentGroupedDueRow["status"] | DuesReminderRow["status"]) {
  switch (status) {
    case "overdue":
      return <FeeStatusBadge variant="overdue" label="Overdue" />;
    case "due_today":
      return <FeeStatusBadge variant="partial" label="Due Today" />;
    case "due_soon":
      return <FeeStatusBadge variant="partial" label="Due Soon" />;
    case "partial":
      return <FeeStatusBadge variant="partial" label="Partial" />;
    case "upcoming":
      return <FeeStatusBadge variant="upcoming" label="Upcoming" />;
    case "paid":
      return <FeeStatusBadge variant="paid" label="Paid" />;
    default:
      return <FeeStatusBadge variant="pending" label="Pending" />;
  }
}

function toReminderStatusLabel(status: StudentGroupedDueRow["reminderStatus"]) {
  switch (status) {
    case "delivered":
      return <FeeStatusBadge variant="paid" label="Sent" />;
    case "sent":
    case "queued":
      return <FeeStatusBadge variant="info" label="Queued" />;
    case "scheduled":
      return <FeeStatusBadge variant="upcoming" label="Scheduled" />;
    case "failed":
      return <FeeStatusBadge variant="overdue" label="Failed" />;
    case "pending":
      return <FeeStatusBadge variant="partial" label="Pending" />;
    default:
      return <span className="text-[11px] text-slate-400">Not sent</span>;
  }
}

export default function DuesRemindersPage() {
  const { schoolId, school, currentAcademicYear } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const schoolName = school?.name || "School";

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<DuesReminderRow[]>([]);
  const [studentRows, setStudentRows] = useState<StudentGroupedDueRow[]>([]);
  const [metrics, setMetrics] = useState<DuesSummaryMetrics>({
    totalOutstandingPaise: 0,
    grossOutstandingPaise: 0,
    availableCreditOffsetPaise: 0,
    pendingInvoicesCount: 0,
    overduePaise: 0,
    overdueInvoicesCount: 0,
    overdueStudentsCount: 0,
    studentsWithDuesCount: 0,
    totalStudentsCount: 0,
    remindersPendingCount: 0,
  });
  const [classesList, setClassesList] = useState<{ id: string; name: string }[]>([]);
  const [sectionsList, setSectionsList] = useState<{ id: string; name: string; class_id: string }[]>([]);
  const [academicYears, setAcademicYears] = useState<{ id: string; name: string; is_current?: boolean }[]>([]);
  const [termsList, setTermsList] = useState<{ id: string; name: string }[]>([]);
  const [templates, setTemplates] = useState<ReminderTemplate[]>([]);

  // Filters
  const [selectedYearId, setSelectedYearId] = useState<string>(currentAcademicYear?.id || "all");
  const [searchQuery, setSearchQuery] = useState<string>(searchParams.get("search") || "");
  const [selectedClass, setSelectedClass] = useState<string>("all");
  const [selectedSection, setSelectedSection] = useState<string>("all");
  const [selectedDueStatus, setSelectedDueStatus] = useState<string>("all");
  const [selectedPeriod, setSelectedPeriod] = useState<string>("all");
  const [activeChip, setActiveChip] = useState<QuickFilterType>("all");

  // Table & Expandable State
  const [expandedStudentIds, setExpandedStudentIds] = useState<Set<string>>(new Set());
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(new Set());
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [openActionMenuId, setOpenActionMenuId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  // Modals / Drawers
  const [isSendDrawerOpen, setIsSendDrawerOpen] = useState(false);
  const [drawerPreSelectedIds, setDrawerPreSelectedIds] = useState<string[]>([]);
  const [isTemplatesModalOpen, setIsTemplatesModalOpen] = useState(false);
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [historyTargetStudentId, setHistoryTargetStudentId] = useState<string | undefined>(undefined);
  const [historyTargetInvoiceNo, setHistoryTargetInvoiceNo] = useState<string | undefined>(undefined);
  const [selectedFollowupRow, setSelectedFollowupRow] = useState<DuesReminderRow | null>(null);
  const [selectedInvoiceDetail, setSelectedInvoiceDetail] = useState<StudentInvoice | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    if (currentAcademicYear?.id && selectedYearId === "all") {
      setSelectedYearId(currentAcademicYear.id);
    }
  }, [currentAcademicYear?.id]);

  const loadData = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    setError(null);
    try {
      const targetAy = selectedYearId && selectedYearId !== "all" ? selectedYearId : undefined;
      const [data, tpls] = await Promise.all([
        loadDuesAndRemindersData(schoolId, { academicYearId: targetAy }),
        getReminderTemplates(schoolId),
      ]);
      setRows(data.rows);
      setStudentRows(data.studentRows);
      setMetrics(data.metrics);
      setClassesList(data.classes);
      setSectionsList(data.sections);
      setAcademicYears(data.academicYears);
      setTermsList(data.terms);
      setTemplates(tpls);

      if (selectedYearId === "all" && data.academicYears.length > 0) {
        const cur = data.academicYears.find((y) => y.is_current) || data.academicYears[0];
        if (cur?.id) setSelectedYearId(cur.id);
      }
    } catch (err: any) {
      console.error("Error loading dues & reminders:", err);
      setError(err?.message || "Failed to load dues and reminders.");
    } finally {
      setLoading(false);
    }
  }, [schoolId, schoolName, selectedYearId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenActionMenuId(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const filteredSections = useMemo(() => {
    if (selectedClass === "all") return sectionsList;
    const cls = classesList.find((c) => c.name === selectedClass);
    if (!cls) return sectionsList;
    return sectionsList.filter((s) => s.class_id === cls.id);
  }, [sectionsList, classesList, selectedClass]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return studentRows.filter((stu) => {
      if (stu.netPayablePaise <= 0 && stu.grossPendingPaise <= 0) return false;
      if (q) {
        const hit =
          stu.studentName.toLowerCase().includes(q) ||
          stu.admissionNo.toLowerCase().includes(q) ||
          stu.parentName.toLowerCase().includes(q) ||
          stu.parentPhone.toLowerCase().includes(q) ||
          stu.invoices.some((i) => i.invoiceNo.toLowerCase().includes(q));
        if (!hit) return false;
      }
      if (selectedClass !== "all" && stu.className !== selectedClass) return false;
      if (selectedSection !== "all" && stu.sectionName !== selectedSection) return false;
      if (selectedPeriod !== "all" && !stu.invoices.some((i) => i.billingPeriod === selectedPeriod)) {
        return false;
      }
      if (selectedDueStatus !== "all") {
        if (selectedDueStatus === "partial") {
          if (!stu.invoices.some((i) => i.paidPaise > 0 && i.balancePaise > 0)) return false;
        } else if (stu.status !== selectedDueStatus) {
          return false;
        }
      }
      if (activeChip === "overdue" && stu.overduePaise <= 0) return false;
      if (activeChip === "due_today" && stu.status !== "due_today") return false;
      if (activeChip === "upcoming" && stu.status !== "upcoming") return false;
      if (activeChip === "partial" && !stu.invoices.some((i) => i.paidPaise > 0 && i.balancePaise > 0)) {
        return false;
      }
      if (activeChip === "unpaid" && stu.invoices.some((i) => i.paidPaise > 0)) return false;
      if (
        activeChip === "reminder_sent" &&
        stu.reminderStatus !== "sent" &&
        stu.reminderStatus !== "delivered" &&
        stu.reminderStatus !== "queued"
      ) {
        return false;
      }
      if (
        activeChip === "reminder_pending" &&
        stu.reminderStatus !== "pending" &&
        stu.reminderStatus !== "scheduled" &&
        stu.reminderStatus !== "not_sent"
      ) {
        return false;
      }
      return true;
    });
  }, [
    studentRows,
    searchQuery,
    selectedClass,
    selectedSection,
    selectedPeriod,
    selectedDueStatus,
    activeChip,
  ]);

  // Student-consolidated rows for SendRemindersDrawer so each selected student gets 1 parent notification
  const consolidatedDrawerRows: DuesReminderRow[] = useMemo(
    () =>
      studentRows
        .filter((s) => s.netPayablePaise > 0)
        .map((s) => ({
          id: s.id,
          studentId: s.studentId,
          studentName: s.studentName,
          admissionNo: s.admissionNo,
          className: s.className,
          sectionName: s.sectionName,
          classSection: s.classSection,
          invoiceId: s.invoices[0]?.invoiceId || s.id,
          invoiceNo:
            s.invoices.filter((i) => i.balancePaise > 0).map((i) => i.invoiceNo).slice(0, 3).join(", ") ||
            `${s.pendingInvoicesCount} Pending Dues`,
          billingPeriod:
            s.invoices.filter((i) => i.balancePaise > 0).map((i) => i.billingPeriod).slice(0, 2).join(", ") ||
            "Session Dues",
          academicYearId: s.academicYearId,
          academicYearName: s.academicYearName,
          grossPaise: s.grossPendingPaise,
          concessionPaise: 0,
          netPaise: s.grossPendingPaise,
          paidPaise: s.advanceCreditPaise,
          balancePaise: s.netPayablePaise,
          dueDate: s.earliestDueDate,
          dueDateIso: s.earliestDueDateIso,
          daysOverdue: s.daysOverdue,
          status: s.status,
          parentName: s.parentName,
          parentPhone: s.parentPhone,
          hasValidPhone: s.hasValidPhone,
          reminderStatus: (s.reminderStatus === "queued" ? "sent" : s.reminderStatus) as DuesReminderRow["reminderStatus"],
          reminderCount: s.reminderCount,
          lastReminderAt: s.lastReminderAt,
          followupNote: s.followupNote,
          promiseDate: s.promiseDate,
          avatarBg: s.avatarBg,
          avatarInitials: s.avatarInitials,
          rawInvoice: s.invoices[0]?.rawInvoice,
        })),
    [studentRows]
  );

  const totalItems = filteredStudents.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const paginatedStudents = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredStudents.slice(start, start + pageSize);
  }, [filteredStudents, currentPage, pageSize]);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    selectedClass !== "all" ||
    selectedSection !== "all" ||
    selectedDueStatus !== "all" ||
    selectedPeriod !== "all" ||
    activeChip !== "all";

  const handleClearFilters = () => {
    setSearchQuery("");
    setSelectedClass("all");
    setSelectedSection("all");
    setSelectedDueStatus("all");
    setSelectedPeriod("all");
    setActiveChip("all");
    setCurrentPage(1);
  };

  const handleToggleExpand = (studentRowId: string) => {
    const next = new Set(expandedStudentIds);
    if (next.has(studentRowId)) next.delete(studentRowId);
    else next.add(studentRowId);
    setExpandedStudentIds(next);
  };

  const handleToggleSelectAll = () => {
    if (selectedRowIds.size === paginatedStudents.length) {
      setSelectedRowIds(new Set());
    } else {
      setSelectedRowIds(new Set(paginatedStudents.map((r) => r.id)));
    }
  };

  const handleToggleSelectRow = (id: string) => {
    const next = new Set(selectedRowIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedRowIds(next);
  };

  const handleOpenSendDrawer = (ids?: string[]) => {
    if (ids && ids.length > 0) {
      setDrawerPreSelectedIds(ids);
    } else if (selectedRowIds.size > 0) {
      setDrawerPreSelectedIds(Array.from(selectedRowIds));
    } else {
      setDrawerPreSelectedIds([]);
    }
    setIsSendDrawerOpen(true);
  };

  const handleExportCSV = () => {
    const headers = [
      "Student Name",
      "Admission No",
      "Class",
      "Pending Invoices",
      "Gross Pending (INR)",
      "Advance Credit Offset (INR)",
      "Net Payable (INR)",
      "Overdue (INR)",
      "Earliest Due Date",
      "Status",
      "Parent Name",
      "Parent Phone",
      "Reminder Status",
    ];
    const csvRows = filteredStudents.map((s) => [
      s.studentName,
      s.admissionNo,
      s.classSection,
      s.pendingInvoicesCount,
      (s.grossPendingPaise / 100).toFixed(2),
      (s.advanceCreditPaise / 100).toFixed(2),
      (s.netPayablePaise / 100).toFixed(2),
      (s.overduePaise / 100).toFixed(2),
      s.earliestDueDate,
      s.status,
      s.parentName,
      s.parentPhone,
      s.reminderStatus,
    ]);
    const csvContent = exportToCSV(headers, csvRows);
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `student_dues_${getTodayIST()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleReminderSuccess = (result: SendRemindersResult) => {
    loadData();
    const count = result.queuedCount + result.scheduledCount;
    setToastMessage(`Queued ${count} parent reminder${count === 1 ? "" : "s"} in the notification outbox.`);
    setTimeout(() => setToastMessage(null), 5000);
  };

  if (!schoolId) {
    return (
      <div className="min-h-[60vh] bg-slate-50 flex flex-col items-center justify-center p-6 text-center">
        <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mb-4">
          <AlertCircle className="w-6 h-6" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 mb-1">School Context Required</h2>
        <p className="text-sm text-slate-500 max-w-md">
          Please log into an authenticated school session to manage student dues and fee reminders.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-10">
      {toastMessage && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2.5 bg-[#141A2E] text-white px-4 py-3 rounded-2xl shadow-lg text-xs font-semibold border border-slate-700">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      <FeePageHeader
        title="Dues & Reminders"
        subtitle="Track student-wise pending dues, net balances after credits, and parent notification follow-ups."
        actions={
          <>
            <button
              type="button"
              onClick={() => setIsTemplatesModalOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#E6EAF3] rounded-xl text-xs font-semibold text-[#141A2E] hover:bg-slate-50 transition-colors shadow-2xs cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-slate-500" />
              <span>Templates</span>
            </button>
            <button
              type="button"
              onClick={() => setIsHistoryModalOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#E6EAF3] rounded-xl text-xs font-semibold text-[#141A2E] hover:bg-slate-50 transition-colors shadow-2xs cursor-pointer"
            >
              <History className="w-3.5 h-3.5 text-slate-500" />
              <span>History</span>
            </button>
            <button
              type="button"
              onClick={() => handleOpenSendDrawer()}
              className="flex items-center gap-1.5 px-4 py-2 bg-[#2158E0] hover:bg-[#1946B8] text-white rounded-xl text-xs font-semibold transition-colors shadow-xs cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                Send Reminders {selectedRowIds.size > 0 ? `(${selectedRowIds.size})` : ""}
              </span>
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
            onClick={() => loadData()}
            className="flex items-center gap-1 font-semibold underline hover:no-underline cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* 4 Authoritative Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <FeeSummaryCard
          label="Net Payable Outstanding"
          value={formatPaiseCompact(metrics.totalOutstandingPaise)}
          subtitle={
            (metrics.availableCreditOffsetPaise ?? 0) > 0
              ? `Gross ${formatPaiseCompact(metrics.grossOutstandingPaise ?? metrics.totalOutstandingPaise)} less ${formatPaiseCompact(metrics.availableCreditOffsetPaise!)} credit`
              : `${metrics.pendingInvoicesCount} pending invoices`
          }
          icon={<IndianRupee className="w-4 h-4" />}
          tone="blue"
          loading={loading}
        />

        <FeeSummaryCard
          label="Overdue Balance"
          value={formatPaiseCompact(metrics.overduePaise)}
          subtitle={`${metrics.overdueStudentsCount ?? 0} students · ${metrics.overdueInvoicesCount} overdue dues`}
          icon={<Clock className="w-4 h-4" />}
          tone="rose"
          loading={loading}
        />

        <FeeSummaryCard
          label="Students with Dues"
          value={`${metrics.studentsWithDuesCount}`}
          subtitle={`Out of ${metrics.totalStudentsCount} active students`}
          icon={<Users className="w-4 h-4" />}
          tone="amber"
          loading={loading}
        />

        <FeeSummaryCard
          label="Reminders Pending"
          value={`${metrics.remindersPendingCount}`}
          subtitle="Dues awaiting parent notification"
          icon={<Mail className="w-4 h-4" />}
          tone="slate"
          loading={loading}
        />
      </div>

      {/* Filters Toolbar */}
      <div className="space-y-3">
        <FeeFilterBar
          searchValue={searchQuery}
          onSearchChange={(val) => {
            setSearchQuery(val);
            setCurrentPage(1);
          }}
          searchPlaceholder="Search student name, admission no., parent or phone..."
          searchAriaLabel="Search students with dues"
          hasActiveFilters={hasActiveFilters}
          onReset={handleClearFilters}
        >
          <select
            id="duesreminderspage-academic-year"
            aria-label="Academic Year"
            value={selectedYearId}
            onChange={(e) => {
              setSelectedYearId(e.target.value);
              setCurrentPage(1);
            }}
            className="px-3 py-1.5 bg-white border border-[#E6EAF3] rounded-xl text-xs font-medium text-[#141A2E] focus:outline-none focus:border-[#2158E0]"
          >
            <option value="all">All Academic Years</option>
            {academicYears.map((y) => (
              <option key={y.id} value={y.id}>
                {y.name} {y.is_current ? "(Active)" : ""}
              </option>
            ))}
          </select>

          <select
            id="duesreminderspage-class"
            aria-label="Class"
            value={selectedClass}
            onChange={(e) => {
              setSelectedClass(e.target.value);
              setSelectedSection("all");
              setCurrentPage(1);
            }}
            className="px-3 py-1.5 bg-white border border-[#E6EAF3] rounded-xl text-xs font-medium text-[#141A2E] focus:outline-none focus:border-[#2158E0]"
          >
            <option value="all">All Classes</option>
            {classesList.map((c) => (
              <option key={c.id} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>

          {filteredSections.length > 0 && (
            <select
              id="duesreminderspage-section"
              aria-label="Section"
              value={selectedSection}
              onChange={(e) => {
                setSelectedSection(e.target.value);
                setCurrentPage(1);
              }}
              className="px-3 py-1.5 bg-white border border-[#E6EAF3] rounded-xl text-xs font-medium text-[#141A2E] focus:outline-none focus:border-[#2158E0]"
            >
              <option value="all">All Sections</option>
              {filteredSections.map((s) => (
                <option key={s.id} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>
          )}

          {termsList.length > 0 && (
            <select
              id="duesreminderspage-fee-period"
              aria-label="Fee Period"
              value={selectedPeriod}
              onChange={(e) => {
                setSelectedPeriod(e.target.value);
                setCurrentPage(1);
              }}
              className="px-3 py-1.5 bg-white border border-[#E6EAF3] rounded-xl text-xs font-medium text-[#141A2E] focus:outline-none focus:border-[#2158E0]"
            >
              <option value="all">All Periods</option>
              {termsList.map((t) => (
                <option key={t.id} value={t.name}>
                  {t.name}
                </option>
              ))}
            </select>
          )}

          <select
            id="duesreminderspage-due-status"
            aria-label="Due Status"
            value={selectedDueStatus}
            onChange={(e) => {
              setSelectedDueStatus(e.target.value);
              setCurrentPage(1);
            }}
            className="px-3 py-1.5 bg-white border border-[#E6EAF3] rounded-xl text-xs font-medium text-[#141A2E] focus:outline-none focus:border-[#2158E0]"
          >
            <option value="all">All Statuses</option>
            <option value="overdue">Overdue</option>
            <option value="due_today">Due Today</option>
            <option value="due_soon">Due Soon</option>
            <option value="upcoming">Upcoming</option>
            <option value="partial">Partial</option>
          </select>
        </FeeFilterBar>

        {/* Focused Segmented Filter Strip */}
        <div className="flex items-center gap-2 flex-wrap">
          {[
            { key: "all", label: "All Students" },
            { key: "overdue", label: "Overdue" },
            { key: "due_soon", label: "Due Soon" },
            { key: "upcoming", label: "Upcoming" },
            { key: "partial", label: "Partially Paid" },
            { key: "reminder_pending", label: "Not Yet Reminded" },
          ].map((chip) => {
            const isActive = activeChip === chip.key;
            return (
              <button
                key={chip.key}
                type="button"
                onClick={() => {
                  setActiveChip(chip.key as QuickFilterType);
                  setCurrentPage(1);
                }}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                  isActive
                    ? "bg-[#2158E0] text-white font-semibold"
                    : "bg-white border border-[#E6EAF3] text-[#5B6478] hover:bg-slate-50"
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Student-Grouped Outstanding Dues Table */}
      <div className="bg-white border border-[#E6EAF3] rounded-2xl shadow-2xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E6EAF3] flex items-center justify-between flex-wrap gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#141A2E]">
              Students with Outstanding Dues ({totalItems})
            </h2>
            <p className="text-[11px] text-[#5B6478]">
              Expand any student row to view individual pending term invoices
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportCSV}
            className="flex items-center gap-1.5 px-3 py-1.5 border border-[#E6EAF3] rounded-xl text-xs font-semibold text-[#5B6478] hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-gray-500" />
            <span>Export CSV</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/70 border-b border-[#E6EAF3] text-[11px] font-semibold text-[#5B6478] uppercase tracking-wider">
                <th className="py-3 px-4 w-10 text-center">
                  <input
                    aria-label="Select all students"
                    type="checkbox"
                    checked={paginatedStudents.length > 0 && selectedRowIds.size === paginatedStudents.length}
                    onChange={handleToggleSelectAll}
                    className="rounded border-gray-300 text-[#2158E0] focus:ring-[#2158E0] cursor-pointer"
                  />
                </th>
                <th className="py-3 px-2 w-8" />
                <th className="py-3 px-3">Student</th>
                <th className="py-3 px-3">Class</th>
                <th className="py-3 px-3">Pending Dues</th>
                <th className="py-3 px-3 text-right">Gross Pending</th>
                <th className="py-3 px-3 text-right">Advance Credit</th>
                <th className="py-3 px-3 text-right">Net Payable</th>
                <th className="py-3 px-3">Earliest Due</th>
                <th className="py-3 px-3 text-center">Status</th>
                <th className="py-3 px-3 text-center">Reminder</th>
                <th className="py-3 px-4 text-center">Actions</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-[#E6EAF3]">
              {loading ? (
                <tr>
                  <td colSpan={12} className="py-14 text-center text-xs text-gray-400">
                    Loading student dues...
                  </td>
                </tr>
              ) : paginatedStudents.length === 0 ? (
                <tr>
                  <td colSpan={12} className="py-14 text-center text-xs text-gray-500 space-y-2">
                    <AlertCircle className="w-7 h-7 text-gray-300 mx-auto" />
                    <p className="font-semibold text-gray-700">No students with pending dues match these filters.</p>
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={handleClearFilters}
                        className="text-[#2158E0] font-semibold hover:underline cursor-pointer"
                      >
                        Reset filters
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                paginatedStudents.map((stu) => {
                  const isSelected = selectedRowIds.has(stu.id);
                  const isExpanded = expandedStudentIds.has(stu.id);
                  const primaryInv = stu.invoices[0];

                  return (
                    <React.Fragment key={stu.id}>
                      <tr className={`hover:bg-slate-50/80 transition-colors ${isSelected ? "bg-blue-50/30" : ""}`}>
                        <td className="py-3 px-4 text-center">
                          <input
                            aria-label={`Select ${stu.studentName}`}
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleSelectRow(stu.id)}
                            className="rounded border-gray-300 text-[#2158E0] focus:ring-[#2158E0] cursor-pointer"
                          />
                        </td>

                        <td className="py-3 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => handleToggleExpand(stu.id)}
                            aria-label={isExpanded ? "Collapse term invoices" : "Expand term invoices"}
                            className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-[#141A2E] cursor-pointer"
                          >
                            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                          </button>
                        </td>

                        <td className="py-3 px-3">
                          <div className="flex items-center gap-2.5">
                            <div
                              className="w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs shrink-0"
                              style={{ backgroundColor: stu.avatarBg, color: "#141A2E" }}
                            >
                              {stu.avatarInitials}
                            </div>
                            <div className="min-w-0">
                              <Link
                                to={`/admin/fees/students/${stu.studentId}`}
                                className="font-semibold text-xs text-[#141A2E] hover:text-[#2158E0] truncate block"
                              >
                                {stu.studentName}
                              </Link>
                              <p className="text-[11px] text-[#5B6478] truncate">
                                {stu.admissionNo} {stu.hasValidPhone ? `· ${stu.parentPhone}` : ""}
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-3 whitespace-nowrap text-xs text-[#141A2E] font-medium">
                          {stu.classSection}
                        </td>

                        <td className="py-3 px-3">
                          <p className="font-medium text-[#141A2E]">
                            {stu.pendingInvoicesCount} pending {stu.pendingInvoicesCount === 1 ? "due" : "dues"}
                          </p>
                          {stu.overdueInvoicesCount > 0 && (
                            <p className="text-[10px] text-rose-600 font-semibold">
                              {stu.overdueInvoicesCount} overdue ({formatPaiseCompact(stu.overduePaise)})
                            </p>
                          )}
                        </td>

                        <td className="py-3 px-3 text-right tabular-nums text-slate-600 whitespace-nowrap">
                          {formatPaiseCompact(stu.grossPendingPaise)}
                        </td>

                        <td className="py-3 px-3 text-right tabular-nums text-emerald-700 whitespace-nowrap">
                          {stu.advanceCreditPaise > 0 ? `-${formatPaiseCompact(stu.advanceCreditPaise)}` : "—"}
                        </td>

                        <td className="py-3 px-3 text-right font-bold text-[#141A2E] tabular-nums whitespace-nowrap">
                          {formatPaiseCompact(stu.netPayablePaise)}
                        </td>

                        <td className="py-3 px-3 whitespace-nowrap text-xs text-[#141A2E]">
                          <span>{stu.earliestDueDate}</span>
                          {stu.daysOverdue > 0 && (
                            <span className="block text-[10px] text-rose-600 font-semibold">
                              {stu.daysOverdue}d overdue
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-3 text-center whitespace-nowrap">{toStatusBadge(stu.status)}</td>

                        <td className="py-3 px-3 text-center whitespace-nowrap">
                          {toReminderStatusLabel(stu.reminderStatus)}
                        </td>

                        <td className="py-3 px-4 text-center relative">
                          <button
                            aria-label="Actions Menu"
                            type="button"
                            onClick={() => setOpenActionMenuId(openActionMenuId === stu.id ? null : stu.id)}
                            className="p-1 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-slate-100 cursor-pointer"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>

                          {openActionMenuId === stu.id && (
                            <div
                              ref={menuRef}
                              className="absolute right-4 top-10 w-48 bg-white border border-slate-200 rounded-xl shadow-lg z-30 py-1 text-left text-xs"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenActionMenuId(null);
                                  handleOpenSendDrawer([stu.id]);
                                }}
                                className="w-full flex items-center gap-2 px-3 py-2 text-[#2158E0] hover:bg-blue-50 font-medium cursor-pointer"
                              >
                                <Send className="w-3.5 h-3.5" />
                                <span>Send Reminder</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setOpenActionMenuId(null);
                                  navigate(`/admin/fees/collect?student=${encodeURIComponent(stu.studentId)}`);
                                }}
                                className="w-full flex items-center gap-2 px-3 py-2 text-[#141A2E] hover:bg-slate-50 font-medium cursor-pointer"
                              >
                                <CreditCard className="w-3.5 h-3.5 text-emerald-600" />
                                <span>Collect Fee</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setOpenActionMenuId(null);
                                  navigate(`/admin/fees/students/${stu.studentId}`);
                                }}
                                className="w-full flex items-center gap-2 px-3 py-2 text-[#141A2E] hover:bg-slate-50 font-medium cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5 text-blue-500" />
                                <span>Student Ledger</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setOpenActionMenuId(null);
                                  setHistoryTargetStudentId(stu.studentId);
                                  setHistoryTargetInvoiceNo(primaryInv?.invoiceNo);
                                  setIsHistoryModalOpen(true);
                                }}
                                className="w-full flex items-center gap-2 px-3 py-2 text-[#141A2E] hover:bg-slate-50 font-medium cursor-pointer"
                              >
                                <History className="w-3.5 h-3.5 text-amber-500" />
                                <span>Reminder History</span>
                              </button>

                              {primaryInv && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenActionMenuId(null);
                                    setSelectedFollowupRow(primaryInv);
                                  }}
                                  className="w-full flex items-center gap-2 px-3 py-2 text-[#141A2E] hover:bg-slate-50 font-medium border-t border-slate-100 cursor-pointer"
                                >
                                  <MessageSquare className="w-3.5 h-3.5 text-teal-600" />
                                  <span>Add Follow-up Note</span>
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>

                      {/* Expanded Per-Invoice Breakdown */}
                      {isExpanded && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={12} className="px-10 py-3">
                            <div className="bg-white border border-[#E6EAF3] rounded-xl overflow-hidden">
                              <table className="w-full text-[11px]">
                                <thead>
                                  <tr className="bg-slate-50 border-b border-slate-100 text-slate-500 font-semibold text-left">
                                    <th className="py-2 px-3">Term / Billing Period</th>
                                    <th className="py-2 px-3">Invoice Ref</th>
                                    <th className="py-2 px-3 text-right">Net Fee</th>
                                    <th className="py-2 px-3 text-right">Paid</th>
                                    <th className="py-2 px-3 text-right">Balance</th>
                                    <th className="py-2 px-3">Due Date</th>
                                    <th className="py-2 px-3 text-center">Status</th>
                                    <th className="py-2 px-3 text-right">Action</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {stu.invoices.map((inv) => (
                                    <tr key={inv.id} className="hover:bg-slate-50/50">
                                      <td className="py-2 px-3 font-semibold text-[#141A2E]">{inv.billingPeriod}</td>
                                      <td className="py-2 px-3 font-mono text-slate-600">{inv.invoiceNo}</td>
                                      <td className="py-2 px-3 text-right tabular-nums">{formatPaiseCompact(inv.netPaise)}</td>
                                      <td className="py-2 px-3 text-right tabular-nums text-emerald-700">{formatPaiseCompact(inv.paidPaise)}</td>
                                      <td className="py-2 px-3 text-right tabular-nums font-bold text-[#141A2E]">
                                        {formatPaiseCompact(inv.balancePaise)}
                                      </td>
                                      <td className="py-2 px-3 text-slate-600">{inv.dueDate}</td>
                                      <td className="py-2 px-3 text-center">{toStatusBadge(inv.status)}</td>
                                      <td className="py-2 px-3 text-right">
                                        {inv.rawInvoice && (
                                          <button
                                            type="button"
                                            onClick={() => setSelectedInvoiceDetail(inv.rawInvoice!)}
                                            className="text-[#2158E0] font-semibold hover:underline cursor-pointer"
                                          >
                                            View Invoice
                                          </button>
                                        )}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-5 py-3.5 border-t border-[#E6EAF3] flex items-center justify-between flex-wrap gap-3 text-xs text-[#5B6478]">
          <div>
            Showing{" "}
            <span className="font-bold text-[#141A2E]">
              {totalItems === 0 ? 0 : (currentPage - 1) * pageSize + 1}
            </span>{" "}
            to{" "}
            <span className="font-bold text-[#141A2E]">{Math.min(currentPage * pageSize, totalItems)}</span> of{" "}
            <span className="font-bold text-[#141A2E]">{totalItems}</span> students
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1">
              <button
                aria-label="Prev"
                type="button"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="w-7 h-7 flex items-center justify-center rounded-lg border border-[#E6EAF3] hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>

              {Array.from({ length: Math.min(5, totalPages) }, (_, i) => i + 1).map((pg) => (
                <button
                  key={pg}
                  type="button"
                  onClick={() => setCurrentPage(pg)}
                  className={`w-7 h-7 flex items-center justify-center rounded-lg text-xs font-semibold cursor-pointer ${
                    currentPage === pg
                      ? "border border-[#2158E0] text-[#2158E0] bg-blue-50/50"
                      : "border border-[#E6EAF3] text-[#5B6478] hover:bg-slate-50"
                  }`}
                >
                  {pg}
                </button>
              ))}

              <button
                aria-label="Next"
                type="button"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="w-7 h-7 flex items-center justify-center rounded-lg border border-[#E6EAF3] hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <select
              aria-label="Page size select"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setCurrentPage(1);
              }}
              className="px-2 py-1 bg-white border border-[#E6EAF3] rounded-lg text-xs text-[#141A2E] focus:outline-none cursor-pointer"
            >
              <option value={15}>15 per page</option>
              <option value={25}>25 per page</option>
              <option value={50}>50 per page</option>
            </select>
          </div>
        </div>
      </div>

      <SendRemindersDrawer
        isOpen={isSendDrawerOpen}
        onClose={() => setIsSendDrawerOpen(false)}
        rows={consolidatedDrawerRows}
        templates={templates}
        schoolId={schoolId}
        schoolName={schoolName}
        preSelectedRowIds={drawerPreSelectedIds}
        onSuccess={handleReminderSuccess}
        onOpenTemplates={() => {
          setIsSendDrawerOpen(false);
          setIsTemplatesModalOpen(true);
        }}
      />

      <ReminderTemplatesModal
        isOpen={isTemplatesModalOpen}
        onClose={() => setIsTemplatesModalOpen(false)}
        templates={templates}
        schoolId={schoolId}
        schoolName={schoolName}
        onTemplatesUpdated={loadData}
      />

      <ReminderHistoryModal
        isOpen={isHistoryModalOpen}
        onClose={() => {
          setIsHistoryModalOpen(false);
          setHistoryTargetStudentId(undefined);
          setHistoryTargetInvoiceNo(undefined);
        }}
        schoolId={schoolId}
        initialStudentId={historyTargetStudentId}
        initialInvoiceNo={historyTargetInvoiceNo}
      />

      <StudentFollowupModal
        isOpen={!!selectedFollowupRow}
        onClose={() => setSelectedFollowupRow(null)}
        row={selectedFollowupRow}
        schoolId={schoolId}
        onSaved={loadData}
      />

      <InvoiceDetailModal
        isOpen={!!selectedInvoiceDetail}
        onClose={() => setSelectedInvoiceDetail(null)}
        invoice={selectedInvoiceDetail}
        schoolName={schoolName}
      />
    </div>
  );
}
