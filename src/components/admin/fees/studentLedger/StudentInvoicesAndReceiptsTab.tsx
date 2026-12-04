import React, { useState } from "react";
import {
  FileText,
  Receipt,
  Printer,
  Download,
  ChevronRight,
  ChevronDown,
  Info,
} from "lucide-react";
import { formatPaise, formatDateDisplay, getStatusBadgeConfig } from "./ledgerFormatters";
import type { StudentInvoice } from "../../../../types/fees";
import type { StudentLedgerDetails } from "../../../../types/studentFeeLedger";

type PaymentItem = StudentLedgerDetails["payments"][number];

interface Props {
  invoices: StudentInvoice[];
  payments: PaymentItem[];
  uninvoicedCount?: number;
  onPrintInvoice: (invoice: StudentInvoice) => void;
  onDownloadInvoice?: (invoice: StudentInvoice) => void;
  onPrintReceipt: (payment: PaymentItem) => void;
  onDownloadReceipt?: (payment: PaymentItem) => void;
  onCollectPayment?: () => void;
}

/**
 * Documents Tab (Invoices & Receipts)
 * Uses canonical StudentInvoice fields (`invoice_no`, `billing_period`, `invoice_date`, `line_items`).
 * Never fabricates missing invoice numbers or receipts.
 */
export const StudentInvoicesAndReceiptsTab: React.FC<Props> = ({
  invoices,
  payments,
  uninvoicedCount = 0,
  onPrintInvoice,
  onDownloadInvoice,
  onPrintReceipt,
  onDownloadReceipt,
  onCollectPayment,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<"invoices" | "receipts">("invoices");
  const [expandedInvoiceId, setExpandedInvoiceId] = useState<string | null>(null);

  const toggleInvoice = (id: string) => {
    setExpandedInvoiceId((prev) => (prev === id ? null : id));
  };

  return (
    <div className="space-y-4">
      {/* Compact Header & Segmented Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="text-xs text-[#5B6478]">
          Download or print official student fee invoices and payment receipts.
        </div>

        <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl text-xs font-medium self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setActiveSubTab("invoices")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
              activeSubTab === "invoices"
                ? "bg-white text-[#1D4ED8] shadow-2xs font-semibold"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Invoices</span>
            <span className="px-1.5 rounded-full text-[10px] bg-slate-200/70 text-slate-700 font-mono">
              {invoices.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab("receipts")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
              activeSubTab === "receipts"
                ? "bg-white text-[#1D4ED8] shadow-2xs font-semibold"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>Receipts</span>
            <span className="px-1.5 rounded-full text-[10px] bg-slate-200/70 text-slate-700 font-mono">
              {payments.length}
            </span>
          </button>
        </div>
      </div>

      {/* Invoices View */}
      {activeSubTab === "invoices" && (
        <div className="space-y-3">
          {invoices.length === 0 ? (
            <div className="p-8 text-center bg-slate-50/70 rounded-xl border border-dashed border-slate-200 space-y-1.5">
              <FileText className="w-7 h-7 mx-auto text-slate-300" />
              <p className="text-sm font-semibold text-slate-800">No generated invoices yet</p>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                Issued invoices appear here once fee obligations with invoice numbers exist.
              </p>
            </div>
          ) : (
            <div className="border border-[#E6EAF3] rounded-xl overflow-hidden bg-white">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F8FAFC] border-b border-[#E6EAF3] text-[11px] font-semibold text-[#5B6478]">
                      <th className="py-2.5 px-3 w-8"></th>
                      <th className="py-2.5 px-3">Invoice No</th>
                      <th className="py-2.5 px-3">Billing Period</th>
                      <th className="py-2.5 px-3 hidden sm:table-cell">Issue Date</th>
                      <th className="py-2.5 px-3 hidden md:table-cell">Due Date</th>
                      <th className="py-2.5 px-3 text-right">Amount</th>
                      <th className="py-2.5 px-3 text-right">Balance</th>
                      <th className="py-2.5 px-3 text-center">Status</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {invoices.map((inv) => {
                      const isExpanded = expandedInvoiceId === inv.id;
                      const badge = getStatusBadgeConfig(inv.status);

                      return (
                        <React.Fragment key={inv.id}>
                          <tr className="hover:bg-blue-50/30 transition-colors">
                            <td className="py-3 px-3">
                              <button
                                type="button"
                                onClick={() => toggleInvoice(inv.id)}
                                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                                aria-label="Toggle invoice items"
                              >
                                {isExpanded ? (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </td>
                            <td className="py-3 px-3 font-mono font-semibold text-[#141A2E] whitespace-nowrap">
                              {inv.invoice_no}
                            </td>
                            <td className="py-3 px-3 font-medium text-slate-700">
                              {inv.billing_period}
                            </td>
                            <td className="py-3 px-3 text-[#5B6478] whitespace-nowrap hidden sm:table-cell">
                              {formatDateDisplay(inv.invoice_date)}
                            </td>
                            <td className="py-3 px-3 text-[#5B6478] whitespace-nowrap hidden md:table-cell">
                              {formatDateDisplay(inv.due_date)}
                            </td>
                            <td className="py-3 px-3 text-right tabular-nums font-medium text-[#141A2E]">
                              {formatPaise(inv.total_paise)}
                            </td>
                            <td
                              className={`py-3 px-3 text-right tabular-nums font-semibold ${
                                inv.status === "overdue"
                                  ? "text-rose-700"
                                  : inv.balance_paise > 0
                                  ? "text-[#141A2E]"
                                  : "text-emerald-700"
                              }`}
                            >
                              {formatPaise(inv.balance_paise)}
                            </td>
                            <td className="py-3 px-3 text-center whitespace-nowrap">
                              <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold ${badge.className}`}>
                                {badge.label}
                              </span>
                            </td>
                            <td className="py-3 px-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => onPrintInvoice(inv)}
                                  title="Print Invoice"
                                  className="inline-flex items-center gap-1 px-2 py-1 text-slate-600 hover:text-[#2563EB] hover:bg-blue-50 rounded-md border border-slate-200 text-[11px] font-medium transition-colors cursor-pointer"
                                >
                                  <Printer className="w-3 h-3" />
                                  <span className="hidden sm:inline">Print</span>
                                </button>
                                {onDownloadInvoice && (
                                  <button
                                    type="button"
                                    onClick={() => onDownloadInvoice(inv)}
                                    title="Download Invoice"
                                    className="p-1.5 text-slate-500 hover:text-[#2563EB] hover:bg-blue-50 rounded-md border border-slate-200 transition-colors cursor-pointer"
                                  >
                                    <Download className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr>
                              <td colSpan={9} className="p-3 bg-[#F8FAFC] border-t border-b border-[#E6EAF3]">
                                <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
                                  <table className="w-full text-left text-[11px]">
                                    <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-100">
                                      <tr>
                                        <th className="py-1.5 px-3">Fee Head</th>
                                        <th className="py-1.5 px-3 text-right">Amount</th>
                                        <th className="py-1.5 px-3 text-right">Concession</th>
                                        <th className="py-1.5 px-3 text-right">Net Payable</th>
                                        <th className="py-1.5 px-3 text-right">Paid</th>
                                        <th className="py-1.5 px-3 text-right">Balance</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                      {(inv.line_items || []).map((li, idx) => (
                                        <tr key={li.due_id || idx}>
                                          <td className="py-1.5 px-3 font-medium text-slate-800">
                                            {li.fee_head_name || "Fee Particular"}
                                          </td>
                                          <td className="py-1.5 px-3 text-right tabular-nums text-slate-600">
                                            {formatPaise(li.gross_paise)}
                                          </td>
                                          <td className="py-1.5 px-3 text-right tabular-nums text-teal-700">
                                            {li.concession_paise > 0 ? `-${formatPaise(li.concession_paise)}` : "—"}
                                          </td>
                                          <td className="py-1.5 px-3 text-right tabular-nums font-medium text-slate-900">
                                            {formatPaise(li.net_paise)}
                                          </td>
                                          <td className="py-1.5 px-3 text-right tabular-nums text-emerald-700">
                                            {li.paid_paise > 0 ? formatPaise(li.paid_paise) : "—"}
                                          </td>
                                          <td className="py-1.5 px-3 text-right tabular-nums font-semibold text-slate-900">
                                            {formatPaise(li.balance_paise)}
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
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {uninvoicedCount > 0 && (
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2 text-xs text-slate-600">
              <Info className="w-4 h-4 text-slate-400 shrink-0" />
              <span>
                {uninvoicedCount} fee {uninvoicedCount === 1 ? "charge has" : "charges have"} no assigned invoice number yet.
              </span>
            </div>
          )}
        </div>
      )}

      {/* Receipts View */}
      {activeSubTab === "receipts" && (
        <div className="space-y-3">
          {payments.length === 0 ? (
            <div className="p-8 text-center bg-slate-50/70 rounded-xl border border-dashed border-slate-200 space-y-2">
              <Receipt className="w-7 h-7 mx-auto text-slate-300" />
              <p className="text-sm font-semibold text-slate-800">No payment receipts recorded yet</p>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                Official receipts will appear here once payments are collected.
              </p>
              {onCollectPayment && (
                <button
                  type="button"
                  onClick={onCollectPayment}
                  className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors cursor-pointer"
                >
                  Collect Payment
                </button>
              )}
            </div>
          ) : (
            <div className="border border-[#E6EAF3] rounded-xl overflow-hidden bg-white">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F8FAFC] border-b border-[#E6EAF3] text-[11px] font-semibold text-[#5B6478]">
                      <th className="py-2.5 px-3.5">Receipt No</th>
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Payment Mode</th>
                      <th className="py-2.5 px-3 text-right">Amount</th>
                      <th className="py-2.5 px-3 text-center">Status</th>
                      <th className="py-2.5 px-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {payments.map((pmt) => {
                      const isCancelled = pmt.status === "cancelled" || pmt.status === "bounced";
                      const badge = getStatusBadgeConfig(pmt.status === "active" ? "Paid" : pmt.status);
                      return (
                        <tr key={pmt.id} className="hover:bg-blue-50/30 transition-colors">
                          <td className="py-3 px-3.5 font-mono font-semibold text-[#141A2E]">
                            {pmt.receipt_no}
                          </td>
                          <td className="py-3 px-3 text-[#5B6478] whitespace-nowrap">
                            {formatDateDisplay(pmt.receipt_date)}
                          </td>
                          <td className="py-3 px-3 capitalize text-slate-700">
                            {String(pmt.payment_mode || "cash").replace("_", " ")}
                          </td>
                          <td
                            className={`py-3 px-3 text-right tabular-nums font-semibold ${
                              isCancelled ? "text-slate-400 line-through" : "text-emerald-700"
                            }`}
                          >
                            {formatPaise(pmt.total_paise)}
                          </td>
                          <td className="py-3 px-3 text-center whitespace-nowrap">
                            <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold ${badge.className}`}>
                              {pmt.status === "active" ? "Active" : badge.label}
                            </span>
                          </td>
                          <td className="py-3 px-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => onPrintReceipt(pmt)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-slate-600 hover:text-[#2563EB] hover:bg-blue-50 rounded-md border border-slate-200 text-[11px] font-medium transition-colors cursor-pointer"
                              >
                                <Printer className="w-3 h-3" />
                                <span className="hidden sm:inline">Print</span>
                              </button>
                              {onDownloadReceipt && (
                                <button
                                  type="button"
                                  onClick={() => onDownloadReceipt(pmt)}
                                  title="Download Receipt"
                                  className="p-1.5 text-slate-500 hover:text-[#2563EB] hover:bg-blue-50 rounded-md border border-slate-200 transition-colors cursor-pointer"
                                >
                                  <Download className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
