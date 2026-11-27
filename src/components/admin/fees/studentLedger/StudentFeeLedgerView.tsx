import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  X,
  Phone,
  MessageSquare,
  Printer,
  Download,
  CreditCard,
  RefreshCw,
  AlertCircle,
  Receipt,
  FileText,
  Bus,
  Wallet,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Edit2,
  FileDown,
  CheckCircle2,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import {
  getStudentLedgerDetails,
  generateStudentLedgerHTML,
  getWhatsAppFeeMessage,
} from "../../../../services/studentFeeLedgerService";
import { generateInvoiceHTML } from "../../../../lib/invoiceTemplate";
import {
  formatPaise,
  formatDateDisplay,
  getInitials,
  getStatusBadgeConfig,
} from "./ledgerFormatters";
import { StudentLedgerJournalTab } from "./StudentLedgerJournalTab";
import { StudentInvoicesAndReceiptsTab } from "./StudentInvoicesAndReceiptsTab";
import { StudentCreditsAndConcessionsTab } from "./StudentCreditsAndConcessionsTab";
import { StudentTransportTab } from "./StudentTransportTab";
import { StudentLedgerDetailModal } from "./StudentLedgerDetailModal";
import type {
  StudentLedgerDetails,
  FeeObligationBreakdownItem,
  LedgerTransactionItem,
} from "../../../../types/studentFeeLedger";
import type { StudentInvoice } from "../../../../types/fees";

type BreakdownFilter = "all" | "outstanding" | "paid" | "overdue";

export interface StudentFeeLedgerViewProps {
  studentId: string;
  schoolId: string;
  schoolName: string;
  academicYearId?: string;
  onCollectPayment: (studentId: string) => void;
  onExportData?: () => void;
  mode?: "drawer" | "embedded" | "page";
  showHeader?: boolean;
  onClose?: () => void;
}

export const StudentFeeLedgerView: React.FC<StudentFeeLedgerViewProps> = ({
  studentId,
  schoolId,
  schoolName,
  academicYearId,
  onCollectPayment,
  onExportData,
  mode = "drawer",
  showHeader = true,
  onClose,
}) => {
  const navigate = useNavigate();
  const [ledgerDetails, setLedgerDetails] = useState<StudentLedgerDetails | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [isMoreActionsOpen, setIsMoreActionsOpen] = useState(false);
  const moreActionsRef = useRef<HTMLDivElement>(null);

  // Fee Breakdown filter
  const [breakdownFilter, setBreakdownFilter] = useState<BreakdownFilter>("all");

  // Expandable Additional Sections
  const [expandedSections, setExpandedSections] = useState<{
    ledger: boolean;
    concessions: boolean;
    transport: boolean;
  }>({
    ledger: false,
    concessions: false,
    transport: false,
  });

  // Modals for deep inspection
  const [selectedObligation, setSelectedObligation] =
    useState<FeeObligationBreakdownItem | null>(null);
  const [selectedTransaction, setSelectedTransaction] =
    useState<LedgerTransactionItem | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (moreActionsRef.current && !moreActionsRef.current.contains(e.target as Node)) {
        setIsMoreActionsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsMoreActionsOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const loadLedger = () => {
    if (!studentId || !schoolId) return;
    setLoading(true);
    setError(null);
    getStudentLedgerDetails(schoolId, studentId, academicYearId)
      .then((data) => {
        if (!data) {
          setError("No fee records found for this student.");
        } else {
          setLedgerDetails(data);
        }
      })
      .catch((err) => {
        console.error("Failed to load student ledger:", err);
        setError("Unable to load fee ledger details.");
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    loadLedger();
  }, [studentId, schoolId, academicYearId]);

  const student = ledgerDetails?.student;
  const feeBreakdown = ledgerDetails?.fee_breakdown || [];
  const payments = ledgerDetails?.payments || [];

  const breakdownCounts = useMemo(() => {
    let outstanding = 0;
    let paid = 0;
    let overdue = 0;
    for (const b of feeBreakdown) {
      if (b.pending_paise > 0) outstanding++;
      if (b.status === "Paid" || (b.pending_paise === 0 && b.paid_paise > 0)) paid++;
      if (b.status === "Overdue" || (b.pending_paise > 0 && b.status.toLowerCase() === "overdue")) {
        overdue++;
      }
    }
    return {
      all: feeBreakdown.length,
      outstanding,
      paid,
      overdue,
    };
  }, [feeBreakdown]);

  const filteredBreakdown = useMemo(() => {
    return feeBreakdown.filter((b) => {
      if (breakdownFilter === "outstanding") return b.pending_paise > 0;
      if (breakdownFilter === "paid") {
        return b.status === "Paid" || (b.pending_paise === 0 && b.paid_paise > 0);
      }
      if (breakdownFilter === "overdue") {
        return b.status === "Overdue" || (b.pending_paise > 0 && b.status.toLowerCase() === "overdue");
      }
      return true;
    });
  }, [feeBreakdown, breakdownFilter]);

  const sortedPayments = useMemo(() => {
    return [...payments].sort(
      (a, b) => new Date(b.receipt_date).getTime() - new Date(a.receipt_date).getTime()
    );
  }, [payments]);

  // Print full statement
  const handlePrintStatement = () => {
    if (!ledgerDetails) return;
    const html = generateStudentLedgerHTML(ledgerDetails, schoolName);
    const printWindow = window.open("", "_blank");
    if (printWindow) {
      printWindow.document.write(html);
      printWindow.document.close();
      printWindow.focus();
      setTimeout(() => {
        printWindow.print();
      }, 300);
    }
  };

  const handleDownloadPDF = () => {
    if (!ledgerDetails) return;
    const html = generateStudentLedgerHTML(ledgerDetails, schoolName);
    const printWindow = window.open("", "_blank");
    if (printWindow) {
      printWindow.document.write(html);
      printWindow.document.title = `Fee_Statement_${student?.admission_no || "Student"}`;
      printWindow.document.close();
      printWindow.focus();
      setTimeout(() => {
        printWindow.print();
      }, 300);
    }
  };

  const handleExportLedgerData = () => {
    if (onExportData) {
      onExportData();
      return;
    }
    if (!ledgerDetails) return;
    const blob = new Blob([JSON.stringify(ledgerDetails, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `fee_ledger_${student?.admission_no || studentId}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleWhatsApp = () => {
    if (!student) return;
    const encoded = getWhatsAppFeeMessage(student, schoolName);
    const cleanPhone = student.parent_phone ? student.parent_phone.replace(/[^0-9]/g, "") : "";
    const waUrl = cleanPhone
      ? `https://wa.me/91${cleanPhone}?text=${encoded}`
      : `https://wa.me/?text=${encoded}`;
    window.open(waUrl, "_blank");
  };

  const handlePrintInvoice = (invoice: StudentInvoice) => {
    const html = generateInvoiceHTML(invoice, { name: schoolName });
    const printWindow = window.open("", "_blank");
    if (printWindow) {
      printWindow.document.open();
      printWindow.document.write(html);
      printWindow.document.close();
    }
  };

  const handlePrintReceipt = (p: any) => {
    const printWindow = window.open("", "_blank");
    if (printWindow) {
      printWindow.document.write(`
        <!DOCTYPE html>
        <html><head><meta charset="utf-8"/><title>Receipt - ${p.receipt_no}</title>
        <style>body{font-family:Arial,sans-serif;padding:24px;color:#1e293b}h2{margin:0 0 4px;font-size:18px;}h3{margin:0 0 16px;font-size:14px;color:#475569;}table{width:100%;border-collapse:collapse;margin:16px 0;}th,td{border:1px solid #cbd5e1;padding:8px 12px;font-size:12px;}th{background:#f8fafc;text-align:left;}</style></head>
        <body>
          <h2>${schoolName}</h2>
          <h3>Official Fee Payment Receipt</h3>
          <p><strong>Receipt No:</strong> ${p.receipt_no} &nbsp;|&nbsp; <strong>Date:</strong> ${p.receipt_date}</p>
          <p><strong>Student Name:</strong> ${student?.student_name} &nbsp;|&nbsp; <strong>Admission No:</strong> ${student?.admission_no}</p>
          <p><strong>Class:</strong> ${student?.class_name} - ${student?.section_name}</p>
          <table>
            <thead><tr><th>Description</th><th>Mode</th><th style="text-align:right">Amount Paid</th></tr></thead>
            <tbody>
              <tr>
                <td>Fee Payment (${p.receipt_no})</td>
                <td style="text-transform:uppercase">${p.payment_mode}</td>
                <td style="text-align:right;font-weight:bold">${formatPaise(p.total_paise)}</td>
              </tr>
            </tbody>
          </table>
          <p style="font-size:11px;color:#64748b;">Collected By: ${p.collected_by_name || "School Office"}</p>
          <script>window.print();</script>
        </body></html>
      `);
      printWindow.document.close();
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-12 space-y-3 min-h-[300px]">
        <RefreshCw className="w-7 h-7 text-blue-600 animate-spin" />
        <p className="text-xs text-slate-500 font-medium">Loading student fee records...</p>
      </div>
    );
  }

  if (error || !student || !ledgerDetails) {
    return (
      <div className="flex flex-col items-center justify-center p-12 text-center space-y-3 min-h-[300px]">
        <AlertCircle className="w-9 h-9 text-red-500" />
        <p className="text-sm font-semibold text-slate-800">{error || "Student records not found"}</p>
        <button
          type="button"
          onClick={loadLedger}
          className="px-4 py-2 text-xs font-semibold text-blue-600 bg-blue-50 rounded-lg hover:bg-blue-100 transition-colors cursor-pointer"
        >
          Try Again
        </button>
      </div>
    );
  }

  const { metrics } = ledgerDetails;
  const statusBadge = getStatusBadgeConfig(student.fee_status);

  const grossAssessed = metrics.total_charges_paise || student.total_billed_paise || 0;
  const waiversConcessions = metrics.total_concessions_paise || student.total_concession_paise || 0;
  const netAssessed =
    metrics.net_assessed_paise !== undefined
      ? metrics.net_assessed_paise
      : Math.max(0, grossAssessed - waiversConcessions);
  const totalPaid =
    metrics.total_payments_paise !== undefined
      ? metrics.total_payments_paise
      : student.total_paid_paise || 0;
  const outstandingBalance =
    metrics.closing_balance_paise !== undefined
      ? metrics.closing_balance_paise
      : student.total_pending_paise || 0;
  const overdueBalance =
    metrics.overdue_balance_paise !== undefined
      ? metrics.overdue_balance_paise
      : student.total_overdue_paise || 0;

  const ledgerTxCount = ledgerDetails.transactions?.length || 0;
  const concessionsCount =
    (ledgerDetails.concessions?.length || 0) + (ledgerDetails.advance_credits?.length || 0);
  const transportObligations = feeBreakdown.filter((b) => b.category === "Transport");

  const toggleSection = (key: "ledger" | "concessions" | "transport") => {
    setExpandedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="flex flex-col bg-white">
      {/* Drawer Header (when used inside slide-over drawer) */}
      {showHeader && mode === "drawer" && (
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-white shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-blue-50 border border-slate-200 text-blue-600 flex items-center justify-center font-bold text-xs shrink-0 overflow-hidden">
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
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-bold text-slate-900 truncate">
                  {student.student_name}
                </h2>
                <span className="text-xs font-mono text-slate-500">{student.admission_no}</span>
              </div>
              {student.parent_name && (
                <p className="text-xs text-slate-500 truncate mt-0.5">
                  Parent: {student.parent_name}
                  {student.parent_phone ? ` • ${student.parent_phone}` : ""}
                </p>
              )}
            </div>
          </div>
          {onClose && (
            <button
              aria-label="Close"
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      )}

      {/* Top Action Bar */}
      <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <h3 className="text-sm font-bold text-slate-900">Fee Management</h3>
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${statusBadge.className}`}
          >
            {statusBadge.label}
          </span>
          {student.applicable_fee_structure_name && (
            <span className="text-xs text-slate-500 hidden md:inline">
              • {student.applicable_fee_structure_name}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => onCollectPayment(student.student_id)}
            className="py-2 px-3.5 rounded-xl text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <CreditCard className="w-3.5 h-3.5" />
            <span>Collect Payment</span>
          </button>

          <div className="relative" ref={moreActionsRef}>
            <button
              type="button"
              onClick={() => setIsMoreActionsOpen((prev) => !prev)}
              className="py-2 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              aria-expanded={isMoreActionsOpen}
            >
              <span>More Actions</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {isMoreActionsOpen && (
              <div className="absolute right-0 mt-1.5 w-52 bg-white border border-slate-200 rounded-xl shadow-lg z-30 py-1 text-xs divide-y divide-slate-100">
                <div className="py-1">
                  <button
                    type="button"
                    onClick={() => {
                      handlePrintStatement();
                      setIsMoreActionsOpen(false);
                    }}
                    className="w-full text-left px-3 py-2 flex items-center gap-2 text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5 text-slate-500" />
                    <span>Print Statement</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleDownloadPDF();
                      setIsMoreActionsOpen(false);
                    }}
                    className="w-full text-left px-3 py-2 flex items-center gap-2 text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-slate-500" />
                    <span>Download PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleExportLedgerData();
                      setIsMoreActionsOpen(false);
                    }}
                    className="w-full text-left px-3 py-2 flex items-center gap-2 text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5 text-slate-500" />
                    <span>Export Data</span>
                  </button>
                </div>

                <div className="py-1">
                  <button
                    type="button"
                    onClick={() => {
                      handleWhatsApp();
                      setIsMoreActionsOpen(false);
                    }}
                    className="w-full text-left px-3 py-2 flex items-center gap-2 text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5 text-emerald-600" />
                    <span>WhatsApp Reminder</span>
                  </button>
                  {student.parent_phone && (
                    <button
                      type="button"
                      onClick={() => {
                        window.open(`tel:${student.parent_phone}`);
                        setIsMoreActionsOpen(false);
                      }}
                      className="w-full text-left px-3 py-2 flex items-center gap-2 text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Phone className="w-3.5 h-3.5 text-blue-600" />
                      <span>Call Guardian</span>
                    </button>
                  )}
                </div>

                <div className="py-1">
                  <button
                    type="button"
                    onClick={() => {
                      navigate(`/admin/students/${student.student_id}/edit?step=8`);
                      setIsMoreActionsOpen(false);
                    }}
                    className="w-full text-left px-3 py-2 flex items-center gap-2 text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5 text-blue-600" />
                    <span>Edit Fee Assignment</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      loadLedger();
                      setIsMoreActionsOpen(false);
                    }}
                    className="w-full text-left px-3 py-2 flex items-center gap-2 text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-slate-500" />
                    <span>Refresh Records</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Unified Body Content (No Nested Tabs) */}
      <div className="p-4 sm:p-6 space-y-6">
        {/* A. Fee Summary */}
        <section aria-label="Fee Summary">
          <div
            className={`grid gap-3.5 ${
              overdueBalance > 0
                ? "grid-cols-2 lg:grid-cols-4"
                : "grid-cols-1 sm:grid-cols-3"
            }`}
          >
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs font-medium text-slate-500">Total Assessed Fees</span>
              <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                {formatPaise(netAssessed)}
              </div>
              {waiversConcessions > 0 && (
                <div className="mt-1 text-[11px] text-slate-500">
                  After {formatPaise(waiversConcessions)} waiver
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs font-medium text-slate-500">Total Paid</span>
              <div className="mt-1 text-xl font-bold text-emerald-600 tabular-nums">
                {formatPaise(totalPaid)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                {payments.length} payment{payments.length === 1 ? "" : "s"}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs font-medium text-slate-500">Outstanding Balance</span>
              <div
                className={`mt-1 text-xl font-bold tabular-nums ${
                  outstandingBalance > 0 ? "text-amber-600" : "text-emerald-600"
                }`}
              >
                {formatPaise(outstandingBalance)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                {outstandingBalance === 0
                  ? "All dues settled"
                  : student.next_due_date
                  ? `Next due ${formatDateDisplay(student.next_due_date)}`
                  : "Pending balance"}
              </div>
            </div>

            {overdueBalance > 0 && (
              <div className="bg-red-50/40 border border-red-200 rounded-xl p-4">
                <span className="text-xs font-medium text-red-600 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5" />
                  Overdue Amount
                </span>
                <div className="mt-1 text-xl font-bold text-red-600 tabular-nums">
                  {formatPaise(overdueBalance)}
                </div>
                <div className="mt-1 text-[11px] text-red-600">
                  {student.overdue_days > 0 ? `${student.overdue_days} days past due` : "Past due"}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* B. Fee Breakdown */}
        <section
          aria-label="Fee Breakdown"
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <h4 className="text-sm font-semibold text-slate-900">Fee Breakdown</h4>
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { id: "all", label: `All (${breakdownCounts.all})` },
                  { id: "outstanding", label: `Outstanding (${breakdownCounts.outstanding})` },
                  { id: "paid", label: `Paid (${breakdownCounts.paid})` },
                  { id: "overdue", label: `Overdue (${breakdownCounts.overdue})` },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setBreakdownFilter(pill.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    breakdownFilter === pill.id
                      ? "bg-blue-600 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          {filteredBreakdown.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No fee obligations match the selected filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[680px]">
                <thead className="bg-slate-50/70 border-b border-slate-100 text-slate-500 font-semibold">
                  <tr>
                    <th className="py-2.5 px-4">Fee Description</th>
                    <th className="py-2.5 px-3">Period</th>
                    <th className="py-2.5 px-3 text-right">Assessed Amount</th>
                    <th className="py-2.5 px-3 text-right">Paid Amount</th>
                    <th className="py-2.5 px-3 text-right">Outstanding Amount</th>
                    <th className="py-2.5 px-3">Due Date</th>
                    <th className="py-2.5 px-4 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredBreakdown.map((b) => {
                    const badge = getStatusBadgeConfig(b.status);
                    const assessed = Math.max(0, b.original_amount_paise - b.waived_paise);
                    return (
                      <tr
                        key={b.id}
                        tabIndex={0}
                        onClick={() => setSelectedObligation(b)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedObligation(b);
                          }
                        }}
                        className="hover:bg-slate-50 transition-colors cursor-pointer"
                        title="Click to inspect fee obligation details"
                      >
                        <td className="py-2.5 px-4 font-medium text-slate-800">{b.description}</td>
                        <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                          {b.billing_period}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-800 tabular-nums whitespace-nowrap">
                          {formatPaise(assessed)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-medium text-emerald-600 tabular-nums whitespace-nowrap">
                          {b.paid_paise > 0 ? formatPaise(b.paid_paise) : "—"}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-semibold tabular-nums whitespace-nowrap ${
                            b.pending_paise > 0 ? "text-amber-600" : "text-slate-400"
                          }`}
                        >
                          {formatPaise(b.pending_paise)}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                          {formatDateDisplay(b.due_date)}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-medium ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* C. Payment History */}
        <section
          aria-label="Payment History"
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
            <h4 className="text-sm font-semibold text-slate-900">
              Payment History ({sortedPayments.length})
            </h4>
          </div>

          {ledgerDetails.unreceipted_settlement &&
            ledgerDetails.unreceipted_settlement.total_settled_paise > 0 && (
              <div className="px-4 py-3 bg-emerald-50/50 border-b border-emerald-100 text-xs text-emerald-800 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  Direct / Legacy Settlements Reconciled
                </span>
                <span className="font-bold tabular-nums">
                  {formatPaise(ledgerDetails.unreceipted_settlement.total_settled_paise)}
                </span>
              </div>
            )}

          {sortedPayments.length === 0 ? (
            <div className="p-6 text-center space-y-1">
              <Receipt className="w-6 h-6 mx-auto text-slate-300" />
              <p className="text-xs font-semibold text-slate-700">No payment receipts recorded yet.</p>
              <p className="text-xs text-slate-400">
                When a payment is collected, the receipt details will appear here.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[600px]">
                <thead className="bg-slate-50/70 border-b border-slate-100 text-slate-500 font-semibold">
                  <tr>
                    <th className="py-2.5 px-4">Payment Date</th>
                    <th className="py-2.5 px-3">Receipt Number</th>
                    <th className="py-2.5 px-3">Payment Method</th>
                    <th className="py-2.5 px-3 text-right">Amount</th>
                    <th className="py-2.5 px-3 text-center">Payment Status</th>
                    <th className="py-2.5 px-4 text-right">Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sortedPayments.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                        {formatDateDisplay(p.receipt_date)}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-slate-800 whitespace-nowrap">
                        {p.receipt_no}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 uppercase whitespace-nowrap">
                        {p.payment_mode}
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold text-emerald-600 tabular-nums whitespace-nowrap">
                        {formatPaise(p.total_paise)}
                      </td>
                      <td className="py-2.5 px-3 text-center whitespace-nowrap">
                        <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Paid
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handlePrintReceipt(p)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 text-[11px] font-medium transition-colors cursor-pointer"
                          title="Print / Download Receipt"
                        >
                          <Printer className="w-3 h-3" />
                          <span>Print</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* D. Invoices & Receipts */}
        <section
          aria-label="Invoices and Receipts"
          className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5"
        >
          <div className="flex items-center gap-2 mb-4">
            <FileText className="w-4 h-4 text-blue-600" />
            <h4 className="text-sm font-semibold text-slate-900">Invoices & Receipts</h4>
          </div>
          <StudentInvoicesAndReceiptsTab
            invoices={ledgerDetails.invoices}
            payments={ledgerDetails.payments}
            onPrintInvoice={handlePrintInvoice}
            onPrintReceipt={handlePrintReceipt}
            onCollectPayment={() => onCollectPayment(student.student_id)}
          />
        </section>

        {/* E. Additional Fee Information (Compact Expandable Sections) */}
        <section aria-label="Additional Fee Information" className="space-y-2.5">
          <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider px-1">
            Additional Fee Information
          </h4>

          {/* 1. Ledger / Transaction History */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection("ledger")}
              aria-expanded={expandedSections.ledger}
              className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800">
                <BookOpen className="w-4 h-4 text-slate-500" />
                <span>Ledger / Transaction History</span>
                <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-slate-100 text-slate-600 tabular-nums">
                  {ledgerTxCount}
                </span>
              </span>
              {expandedSections.ledger ? (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronRight className="w-4 h-4 text-slate-400" />
              )}
            </button>
            {expandedSections.ledger && (
              <div className="p-4 border-t border-slate-100">
                <StudentLedgerJournalTab
                  transactions={ledgerDetails.transactions}
                  onPrintLedger={handlePrintStatement}
                  onSelectTransaction={setSelectedTransaction}
                  metrics={{
                    total_charges_paise: ledgerDetails.metrics.total_charges_paise,
                    total_concessions_paise: ledgerDetails.metrics.total_concessions_paise,
                    closing_balance_paise: ledgerDetails.metrics.closing_balance_paise,
                    overdue_balance_paise: ledgerDetails.metrics.overdue_balance_paise,
                  }}
                />
              </div>
            )}
          </div>

          {/* 2. Credits & Concessions */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection("concessions")}
              aria-expanded={expandedSections.concessions}
              className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800">
                <Wallet className="w-4 h-4 text-slate-500" />
                <span>Credits & Concessions</span>
                {concessionsCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-teal-50 text-teal-700 border border-teal-200 tabular-nums">
                    {concessionsCount}
                  </span>
                )}
              </span>
              {expandedSections.concessions ? (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronRight className="w-4 h-4 text-slate-400" />
              )}
            </button>
            {expandedSections.concessions && (
              <div className="p-4 border-t border-slate-100">
                <StudentCreditsAndConcessionsTab
                  concessions={ledgerDetails.concessions}
                  advanceCredits={
                    ledgerDetails.advance_credits || ledgerDetails.advanceCredits || []
                  }
                  totalConcessionsPaise={ledgerDetails.metrics.total_concessions_paise || 0}
                  totalAdvanceCreditPaise={ledgerDetails.metrics.advance_credits_paise || 0}
                  outstandingBalancePaise={ledgerDetails.metrics.closing_balance_paise || 0}
                />
              </div>
            )}
          </div>

          {/* 3. Transport Fee Details */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection("transport")}
              aria-expanded={expandedSections.transport}
              className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800">
                <Bus className="w-4 h-4 text-slate-500" />
                <span>Transport Fee Details</span>
                {transportObligations.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-slate-100 text-slate-600 tabular-nums">
                    {transportObligations.length}
                  </span>
                )}
              </span>
              {expandedSections.transport ? (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronRight className="w-4 h-4 text-slate-400" />
              )}
            </button>
            {expandedSections.transport && (
              <div className="p-4 border-t border-slate-100">
                <StudentTransportTab
                  transportDetails={ledgerDetails.transport_details}
                  transportObligations={transportObligations}
                  onSelectObligation={setSelectedObligation}
                />
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Detail Modal for Deep Inspection */}
      {(selectedObligation || selectedTransaction) && (
        <StudentLedgerDetailModal
          obligation={selectedObligation}
          transaction={selectedTransaction}
          onClose={() => {
            setSelectedObligation(null);
            setSelectedTransaction(null);
          }}
        />
      )}
    </div>
  );
};
