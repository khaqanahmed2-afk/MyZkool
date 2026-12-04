import React, { useState, useEffect, useCallback } from "react";
import { X, CreditCard, RefreshCw, AlertCircle, Calendar, Receipt, FileText } from "lucide-react";
import { useAuth } from "../../../../context/AuthContext";
import {
  getStudentLedgerDetails,
  getStudentAdditionalFinancialDetails,
  invalidateStudentFeeLedgerCache,
  generateStudentLedgerHTML,
} from "../../../../services/studentFeeLedgerService";
import { getFeeSettings } from "../../../../services/feeSetupService";
import { getReceiptById } from "../../../../services/collectionService";
import { generateInvoiceHTML } from "../../../../lib/invoiceTemplate";
import { generateReceiptHTML, isUUID } from "../../../../lib/receiptTemplate";
import { ReceiptDetailsModal } from "../ReceiptDetailsModal";
import { StudentFeeScheduleTab } from "./StudentFeeScheduleTab";
import { StudentPaymentsTab } from "./StudentPaymentsTab";
import { StudentInvoicesAndReceiptsTab } from "./StudentInvoicesAndReceiptsTab";
import { StudentAdditionalDetailsSection } from "./StudentAdditionalDetailsSection";
import { StudentLedgerDetailModal } from "./StudentLedgerDetailModal";
import { formatPaise, formatDateDisplay, getInitials } from "./ledgerFormatters";
import type { EnrichedTransaction } from "../../../../services/feeCollectionsQueryService";
import type {
  StudentLedgerDetails,
  StudentAdditionalFinancialDetails,
  FeeObligationBreakdownItem,
  LedgerTransactionItem,
} from "../../../../types/studentFeeLedger";
import type { StudentInvoice, FeeSettings } from "../../../../types/fees";

type PrimaryTab = "schedule" | "payments" | "documents";
type PaymentItem = StudentLedgerDetails["payments"][number];

export interface StudentFeeLedgerViewProps {
  studentId: string;
  schoolId: string;
  schoolName: string;
  academicYearId?: string;
  onCollectPayment: (studentId: string, academicYearId?: string) => void;
  onExportData?: () => void;
  mode?: "drawer" | "embedded" | "page";
  showHeader?: boolean;
  onClose?: () => void;
}

function openPrintHTML(html: string, fallbackFilename: string): void {
  const win = window.open("", "_blank", "width=920,height=780");
  if (win) {
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
    return;
  }
  const blob = new Blob([html], { type: "text/html" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fallbackFilename;
  a.click();
  URL.revokeObjectURL(url);
}

export const StudentFeeLedgerView: React.FC<StudentFeeLedgerViewProps> = ({
  studentId,
  schoolId,
  schoolName,
  academicYearId,
  onCollectPayment,
  mode = "drawer",
  showHeader = true,
  onClose,
}) => {
  const { school, role, profile } = useAuth();
  const [selectedAyId, setSelectedAyId] = useState<string | undefined>(academicYearId);
  const [ledgerDetails, setLedgerDetails] = useState<StudentLedgerDetails | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<PrimaryTab>("schedule");

  // Lazy-loaded Additional Financial Details state
  const [additionalOpen, setAdditionalOpen] = useState<boolean>(false);
  const [additionalLoading, setAdditionalLoading] = useState<boolean>(false);
  const [additionalError, setAdditionalError] = useState<string | null>(null);
  const [additionalData, setAdditionalData] = useState<StudentAdditionalFinancialDetails | null>(null);

  // Inspection & Receipt Modals
  const [selectedObligation, setSelectedObligation] = useState<FeeObligationBreakdownItem | null>(null);
  const [selectedTransaction, setSelectedTransaction] = useState<LedgerTransactionItem | null>(null);
  const [receiptModalState, setReceiptModalState] = useState<{
    tx: EnrichedTransaction;
    cancelMode: boolean;
  } | null>(null);

  const normalizedRole = String(role || profile?.role || "school_admin").toLowerCase().trim();
  const canViewLedgerAndCancel = ["school_admin", "super_admin", "owner", "admin", "accountant"].includes(
    normalizedRole
  );

  useEffect(() => {
    setSelectedAyId(academicYearId);
  }, [academicYearId, studentId]);

  const loadLedger = useCallback(
    async (forceRefresh = false) => {
      if (!schoolId || !studentId) return;
      setLoading(true);
      setError(null);
      try {
        const res = await getStudentLedgerDetails(schoolId, studentId, selectedAyId, {
          includeAdditionalDetails: false,
          forceRefresh,
        });
        setLedgerDetails(res);
        if (res && !selectedAyId && res.student.academic_year_id) {
          setSelectedAyId(res.student.academic_year_id);
        }
      } catch (err: any) {
        setError(err?.message || "Unable to load student fee details. Please try again.");
      } finally {
        setLoading(false);
      }
    },
    [schoolId, studentId, selectedAyId]
  );

  useEffect(() => {
    setAdditionalOpen(false);
    setAdditionalData(null);
    setAdditionalError(null);
    loadLedger(false);
  }, [loadLedger]);

  // Listen for collection/cancellation completion events from sibling views
  useEffect(() => {
    const handleFeeUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (!detail || !detail.studentId || detail.studentId === studentId) {
        invalidateStudentFeeLedgerCache(schoolId, studentId);
        setAdditionalData(null);
        loadLedger(true);
      }
    };
    window.addEventListener("myzkool:fee-updated", handleFeeUpdated);
    return () => window.removeEventListener("myzkool:fee-updated", handleFeeUpdated);
  }, [schoolId, studentId, loadLedger]);

  const fetchAdditionalDetails = useCallback(
    async (currentLedger: StudentLedgerDetails): Promise<StudentAdditionalFinancialDetails | null> => {
      setAdditionalLoading(true);
      setAdditionalError(null);
      try {
        const extra = await getStudentAdditionalFinancialDetails(
          schoolId,
          studentId,
          currentLedger,
          selectedAyId
        );
        setAdditionalData(extra);
        return extra;
      } catch (err: any) {
        setAdditionalError(err?.message || "Failed to load additional financial details.");
        return null;
      } finally {
        setAdditionalLoading(false);
      }
    },
    [schoolId, studentId, selectedAyId]
  );

  const handleToggleAdditional = () => {
    const nextOpen = !additionalOpen;
    setAdditionalOpen(nextOpen);
    if (nextOpen && !additionalData && !additionalLoading && ledgerDetails) {
      fetchAdditionalDetails(ledgerDetails);
    }
  };

  const handleAcademicYearChange = (newAyId: string) => {
    setSelectedAyId(newAyId);
    setAdditionalOpen(false);
    setAdditionalData(null);
  };

  const toEnrichedTransaction = (pmt: PaymentItem): EnrichedTransaction => {
    const student = ledgerDetails!.student;
    return {
      id: pmt.id,
      receipt_id: pmt.id,
      receipt_no: pmt.receipt_no,
      receipt_date: pmt.receipt_date,
      created_at: pmt.receipt_record?.created_at || pmt.receipt_date,
      formatted_date_time: formatDateDisplay(pmt.receipt_date),
      student_id: student.student_id,
      student_name: student.student_name,
      admission_no: student.admission_no,
      initials: getInitials(student.student_name),
      class_id: student.class_id,
      class_name: student.class_name,
      section_id: student.section_id,
      section_name: student.section_name,
      invoice_numbers: (pmt.allocations || []).map((a) => a.billing_period).filter(Boolean),
      amount_paise: pmt.total_paise,
      formatted_amount: formatPaise(pmt.total_paise),
      payment_method: pmt.payment_mode,
      status: pmt.status === "cancelled" ? "cancelled" : pmt.status === "bounced" ? "failed" : "successful",
      academic_year_id: student.academic_year_id,
      reference_no: pmt.reference_no,
      collected_by_name: !isUUID(pmt.collected_by_name) ? pmt.collected_by_name : "Accounts Office",
      remarks: pmt.remarks,
    };
  };

  const handlePrintOrDownloadInvoice = async (inv: StudentInvoice, downloadOnly = false) => {
    try {
      const { settings } = await getFeeSettings(schoolId).catch(() => ({ settings: null as FeeSettings | null }));
      const paper = settings?.receipt_paper || "a4";
      const html = generateInvoiceHTML(
        inv,
        {
          id: schoolId,
          name: school?.name || schoolName,
          address: school?.address || undefined,
          phone: school?.contact_phone || undefined,
          email: school?.official_email || undefined,
          logo_url: settings?.logo_url || school?.logo_url || undefined,
          signature_url: settings?.signature_url || undefined,
          signatory_name: settings?.signatory_name || undefined,
          signatory_designation: settings?.signatory_designation || undefined,
        },
        paper,
        settings
      );
      if (downloadOnly) {
        const blob = new Blob([html], { type: "text/html" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `Invoice-${inv.invoice_no}.html`;
        a.click();
        URL.revokeObjectURL(url);
      } else {
        openPrintHTML(html, `Invoice-${inv.invoice_no}.html`);
      }
    } catch {
      openPrintHTML(
        generateInvoiceHTML(inv, { name: schoolName }, "a4", null),
        `Invoice-${inv.invoice_no}.html`
      );
    }
  };

  const handlePrintOrDownloadReceipt = async (pmt: PaymentItem, downloadOnly = false) => {
    if (!ledgerDetails) return;
    const student = ledgerDetails.student;
    try {
      const [{ settings }, detailRes] = await Promise.all([
        getFeeSettings(schoolId).catch(() => ({ settings: null as FeeSettings | null })),
        getReceiptById(schoolId, pmt.id).catch(() => ({} as any)),
      ]);
      const receiptObj = detailRes?.receipt ||
        pmt.receipt_record || {
          id: pmt.id,
          school_id: schoolId,
          receipt_no: pmt.receipt_no,
          student_id: student.student_id,
          academic_year_id: student.academic_year_id,
          receipt_date: pmt.receipt_date,
          total_paise: pmt.total_paise,
          status: pmt.status,
          source: pmt.payment_mode === "online" ? "online" : "counter",
          payment_group_id: null,
          collected_by: pmt.collected_by_name || null,
          remarks: pmt.remarks || null,
          idempotency_key: null,
          print_count: 1,
          whatsapp_sent_at: null,
          cancelled_by: null,
          cancelled_at: pmt.cancelled_at || null,
          cancel_reason: pmt.cancel_reason || null,
          created_at: pmt.receipt_date,
          updated_at: pmt.receipt_date,
        };
      const items = detailRes?.items?.length
        ? detailRes.items
        : (pmt.allocations || []).map((al, i) => ({
            id: `item-${i}`,
            receipt_id: pmt.id,
            due_id: al.due_id,
            fee_head_id: al.due_description,
            amount_paise: al.amount_paise,
            concession_paise: 0,
          }));
      const payments = detailRes?.payments?.length
        ? detailRes.payments
        : [
            {
              id: `pay-${pmt.id}`,
              school_id: schoolId,
              receipt_id: pmt.id,
              mode: pmt.payment_mode,
              amount_paise: pmt.total_paise,
              reference_no: pmt.reference_no || null,
              bank_name: null,
              instrument_no: null,
              instrument_date: null,
              cheque_status: null,
              gateway_order_id: null,
              gateway_payment_id: null,
              created_at: pmt.receipt_date,
            },
          ];

      const html = generateReceiptHTML(
        receiptObj,
        items,
        payments,
        {
          student_name: student.student_name,
          admission_no: student.admission_no,
          class_name: student.class_name,
          section_name: student.section_name,
          parent_name: student.parent_name,
          academic_year_label: student.academic_year_name,
          balance_remaining_paise: ledgerDetails.metrics.closing_balance_paise,
        },
        {
          name: school?.name || schoolName,
          address: school?.address || undefined,
          phone: school?.contact_phone || undefined,
          email: school?.official_email || undefined,
          logo_url: settings?.logo_url || school?.logo_url || undefined,
          signature_url: settings?.signature_url || undefined,
          signatory_name: settings?.signatory_name || undefined,
          signatory_designation: settings?.signatory_designation || undefined,
          theme: settings?.receipt_theme,
        },
        settings?.receipt_paper || "a4",
        false,
        settings
      );

      if (downloadOnly) {
        const blob = new Blob([html], { type: "text/html" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `Receipt-${pmt.receipt_no.replace(/[/\\]/g, "-")}.html`;
        a.click();
        URL.revokeObjectURL(url);
      } else {
        openPrintHTML(html, `Receipt-${pmt.receipt_no.replace(/[/\\]/g, "-")}.html`);
      }
    } catch (e) {
      console.error("Failed to generate receipt document:", e);
    }
  };

  const handlePrintStatement = async () => {
    if (!ledgerDetails) return;
    const extra = additionalData || (await fetchAdditionalDetails(ledgerDetails));
    const enrichedLedger: StudentLedgerDetails = extra
      ? { ...ledgerDetails, transactions: extra.transactions }
      : ledgerDetails;
    const html = generateStudentLedgerHTML(enrichedLedger, school?.name || schoolName);
    openPrintHTML(html, `Fee-Statement-${ledgerDetails.student.admission_no}.html`);
  };

  // Loading Skeleton State
  if (loading) {
    return (
      <div className="p-6 space-y-5 bg-white">
        <div className="flex items-center justify-between">
          <div className="space-y-2">
            <div className="h-5 w-40 bg-slate-200 rounded animate-pulse" />
            <div className="h-3.5 w-56 bg-slate-100 rounded animate-pulse" />
          </div>
          <div className="h-9 w-36 bg-blue-100 rounded-xl animate-pulse" />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-slate-100/80 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="h-64 bg-slate-50 rounded-xl animate-pulse" />
      </div>
    );
  }

  // Error State with Explicit Retry
  if (error || !ledgerDetails) {
    return (
      <div className="p-10 text-center space-y-3 bg-white">
        <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
        <h3 className="text-sm font-semibold text-[#141A2E]">
          {error ? "Could not load fee records" : "Student fee profile unavailable"}
        </h3>
        <p className="text-xs text-[#5B6478] max-w-sm mx-auto">
          {error || "No active fee account was found for this student in this academic year."}
        </p>
        <div className="flex items-center justify-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => loadLedger(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-xl cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-slate-600 border border-[#E6EAF3] rounded-xl hover:bg-slate-50 cursor-pointer"
            >
              Close
            </button>
          )}
        </div>
      </div>
    );
  }

  const { student, metrics } = ledgerDetails;
  const academicYears = ledgerDetails.academic_years || [];
  const classLabel = student.section_name
    ? `${student.class_name} (${student.section_name})`
    : student.class_name;
  const yearLabel =
    academicYears.find((y) => y.id === selectedAyId)?.label || student.academic_year_name || "Academic Year";

  const netAssessed =
    metrics.net_assessed_paise ?? Math.max(0, metrics.total_charges_paise - metrics.total_concessions_paise);
  const advanceCreditsPaise = metrics.advance_credits_paise || 0;
  const receiptCount =
    metrics.receipt_count ?? ledgerDetails.payments.filter((p) => p.status === "active").length;

  // Card Subtitles following concise clarity guidelines
  const totalFeesSub =
    metrics.total_concessions_paise > 0
      ? `Gross ${formatPaise(metrics.total_charges_paise)} − ${formatPaise(metrics.total_concessions_paise)} concession`
      : metrics.opening_balance_paise > 0
      ? `Includes ${formatPaise(metrics.opening_balance_paise)} prev. balance`
      : `Net fees for ${yearLabel}`;

  const paidSub =
    receiptCount > 0
      ? `${receiptCount} official ${receiptCount === 1 ? "receipt" : "receipts"}${
          advanceCreditsPaise > 0 ? ` (+${formatPaise(advanceCreditsPaise)} credit)` : ""
        }`
      : advanceCreditsPaise > 0
      ? `${formatPaise(advanceCreditsPaise)} advance credit available`
      : metrics.total_payments_paise > 0
      ? "Recorded historical settlement"
      : "No payments recorded yet";

  const netPayableAfterCredits =
    metrics.net_payable_after_credits_paise ?? Math.max(0, metrics.closing_balance_paise - advanceCreditsPaise);

  const outstandingSub =
    netPayableAfterCredits === 0 && metrics.closing_balance_paise === 0
      ? "All dues settled"
      : advanceCreditsPaise > 0
      ? `Gross pending ${formatPaise(metrics.closing_balance_paise)} − ${formatPaise(advanceCreditsPaise)} credit`
      : metrics.overdue_balance_paise > 0 && metrics.next_upcoming_due_date
      ? `Next upcoming: ${formatDateDisplay(metrics.next_upcoming_due_date)}`
      : metrics.oldest_unpaid_due_date
      ? `Next due: ${formatDateDisplay(metrics.oldest_unpaid_due_date)}`
      : "Pending balance";

  const overdueSub =
    metrics.overdue_balance_paise > 0
      ? `Past due${metrics.overdue_days ? ` • ${metrics.overdue_days}d overdue` : ""}`
      : (metrics.due_today_balance_paise || 0) > 0
      ? `${formatPaise(metrics.due_today_balance_paise || 0)} due today`
      : "No overdue dues";

  const activeReceiptsCount = ledgerDetails.payments.filter((p) => p.status === "active").length;

  return (
    <div className="flex flex-col h-full bg-white text-[#141A2E]">
      {/* Minimal Single-Row Header */}
      {showHeader && (
        <div className="px-5 py-4 border-b border-[#E6EAF3] bg-[#F8FAFC]/70 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {(mode === "drawer" || mode === "page") && (
              <div className="w-10 h-10 rounded-full bg-[#EFF6FF] border border-blue-200/80 text-[#1D4ED8] font-bold text-sm flex items-center justify-center shrink-0 overflow-hidden">
                {student.avatar_url ? (
                  <img
                    src={student.avatar_url}
                    alt={student.student_name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  getInitials(student.student_name)
                )}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold text-[#141A2E]">Fee Management</h2>
                {(mode === "drawer" || mode === "page") && (
                  <span className="text-xs font-medium text-[#5B6478] truncate">
                    — {student.student_name} ({student.admission_no})
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 text-xs text-[#5B6478] mt-0.5 flex-wrap">
                <span>
                  {classLabel} &bull; {yearLabel}
                </span>
                {academicYears.length > 1 && (
                  <select
                    aria-label="Select Academic Year"
                    value={selectedAyId || ""}
                    onChange={(e) => handleAcademicYearChange(e.target.value)}
                    className="ml-1 px-2 py-0.5 text-[11px] font-medium bg-white border border-[#E6EAF3] rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer"
                  >
                    {academicYears.map((ay) => (
                      <option key={ay.id} value={ay.id}>
                        {ay.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onCollectPayment(student.student_id, selectedAyId)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-xl shadow-2xs transition-colors cursor-pointer"
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>Collect Payment</span>
            </button>

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Scrollable Workspace */}
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {/* 4 Authoritative Financial Summary Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-xl border border-[#E6EAF3] p-4 space-y-1">
            <div className="text-[11px] font-semibold text-[#5B6478]">Total Fees</div>
            <div className="text-lg font-bold text-[#141A2E] tabular-nums">{formatPaise(netAssessed)}</div>
            <div className="text-[11px] text-[#5B6478] truncate" title={totalFeesSub}>
              {totalFeesSub}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-[#E6EAF3] p-4 space-y-1">
            <div className="text-[11px] font-semibold text-[#5B6478]">Paid</div>
            <div
              className={`text-lg font-bold tabular-nums ${
                metrics.total_payments_paise > 0 ? "text-emerald-700" : "text-[#141A2E]"
              }`}
            >
              {formatPaise(metrics.total_payments_paise)}
            </div>
            <div className="text-[11px] text-[#5B6478] truncate">{paidSub}</div>
          </div>

          <div className="bg-white rounded-xl border border-[#E6EAF3] p-4 space-y-1">
            <div className="text-[11px] font-semibold text-[#5B6478]">Net Payable</div>
            <div className="text-lg font-bold text-[#141A2E] tabular-nums">
              {formatPaise(netPayableAfterCredits)}
            </div>
            <div className="text-[11px] text-[#5B6478] truncate" title={outstandingSub}>
              {outstandingSub}
            </div>
          </div>

          <div
            className={`bg-white rounded-xl border p-4 space-y-1 ${
              metrics.overdue_balance_paise > 0 ? "border-rose-200/80" : "border-[#E6EAF3]"
            }`}
          >
            <div className="text-[11px] font-semibold text-[#5B6478]">Overdue</div>
            <div
              className={`text-lg font-bold tabular-nums ${
                metrics.overdue_balance_paise > 0 ? "text-rose-700" : "text-[#141A2E]"
              }`}
            >
              {formatPaise(metrics.overdue_balance_paise)}
            </div>
            <div
              className={`text-[11px] truncate ${
                metrics.overdue_balance_paise > 0 ? "text-rose-600 font-medium" : "text-[#5B6478]"
              }`}
            >
              {overdueSub}
            </div>
          </div>
        </div>

        {/* Single Clean Segmented Tab Bar: Fee Schedule | Payments | Documents */}
        <div className="space-y-4">
          <div className="border-b border-[#E6EAF3] flex items-center gap-1 overflow-x-auto">
            {[
              {
                id: "schedule" as PrimaryTab,
                label: "Fee Schedule",
                icon: Calendar,
                count: ledgerDetails.fee_schedule?.length ?? 0,
              },
              {
                id: "payments" as PrimaryTab,
                label: "Payments",
                icon: Receipt,
                count: activeReceiptsCount,
              },
              {
                id: "documents" as PrimaryTab,
                label: "Documents",
                icon: FileText,
                count: ledgerDetails.invoices.length + ledgerDetails.payments.length,
              },
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? "border-[#2563EB] text-[#1D4ED8]"
                      : "border-transparent text-[#5B6478] hover:text-[#141A2E]"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                  {tab.count > 0 && (
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                        isActive ? "bg-[#EFF6FF] text-[#1D4ED8]" : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {activeTab === "schedule" && (
            <StudentFeeScheduleTab
              feeSchedule={ledgerDetails.fee_schedule || []}
              feeBreakdown={ledgerDetails.fee_breakdown || []}
              hasFeeStructure={student.has_fee_structure}
              hasTransport={student.has_transport}
              onInspectObligation={setSelectedObligation}
              onCollectPayment={() => onCollectPayment(student.student_id, selectedAyId)}
            />
          )}

          {activeTab === "payments" && (
            <StudentPaymentsTab
              ledger={ledgerDetails}
              canCancelReceipts={canViewLedgerAndCancel}
              onViewReceipt={(pmt) =>
                setReceiptModalState({ tx: toEnrichedTransaction(pmt), cancelMode: false })
              }
              onPrintReceipt={(pmt) => handlePrintOrDownloadReceipt(pmt, false)}
              onDownloadReceipt={(pmt) => handlePrintOrDownloadReceipt(pmt, true)}
              onCancelReceipt={(pmt) =>
                setReceiptModalState({ tx: toEnrichedTransaction(pmt), cancelMode: true })
              }
              onCollectPayment={() => onCollectPayment(student.student_id, selectedAyId)}
            />
          )}

          {activeTab === "documents" && (
            <StudentInvoicesAndReceiptsTab
              invoices={ledgerDetails.invoices}
              payments={ledgerDetails.payments}
              uninvoicedCount={(ledgerDetails.dues || []).filter((d) => d.status !== "cancelled" && !d.invoice_no).length}
              onPrintInvoice={(inv) => handlePrintOrDownloadInvoice(inv, false)}
              onDownloadInvoice={(inv) => handlePrintOrDownloadInvoice(inv, true)}
              onPrintReceipt={(pmt) => handlePrintOrDownloadReceipt(pmt, false)}
              onDownloadReceipt={(pmt) => handlePrintOrDownloadReceipt(pmt, true)}
              onCollectPayment={() => onCollectPayment(student.student_id, selectedAyId)}
            />
          )}
        </div>

        {/* Single Collapsed-by-Default Additional Financial Details */}
        <StudentAdditionalDetailsSection
          isOpen={additionalOpen}
          loading={additionalLoading}
          error={additionalError}
          ledger={ledgerDetails}
          additionalData={additionalData}
          canViewTransactionLedger={canViewLedgerAndCancel}
          onToggle={handleToggleAdditional}
          onRetryLoad={() => fetchAdditionalDetails(ledgerDetails)}
          onInspectTransaction={setSelectedTransaction}
          onPrintStatement={handlePrintStatement}
        />
      </div>

      {/* Inspection Modal for Fee Heads & Ledger Entries */}
      <StudentLedgerDetailModal
        obligation={selectedObligation}
        transaction={selectedTransaction}
        onClose={() => {
          setSelectedObligation(null);
          setSelectedTransaction(null);
        }}
      />

      {/* Official Receipt View / Print / Download / Cancel Modal */}
      <ReceiptDetailsModal
        transaction={receiptModalState?.tx || null}
        initialCancelOpen={receiptModalState?.cancelMode || false}
        onClose={() => setReceiptModalState(null)}
        onCancelled={() => {
          invalidateStudentFeeLedgerCache(schoolId, studentId);
          setAdditionalData(null);
          loadLedger(true);
          window.dispatchEvent(new CustomEvent("myzkool:fee-updated", { detail: { studentId } }));
        }}
      />
    </div>
  );
};
