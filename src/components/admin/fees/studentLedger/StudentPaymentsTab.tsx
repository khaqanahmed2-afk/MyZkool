import React, { useMemo } from "react";
import { Receipt, Eye, Printer, Download, RotateCcw, AlertCircle, CreditCard } from "lucide-react";
import { formatPaise, formatDateDisplay, getStatusBadgeConfig } from "./ledgerFormatters";
import type { StudentLedgerDetails } from "../../../../types/studentFeeLedger";

type PaymentItem = StudentLedgerDetails["payments"][number];

interface Props {
  ledger: StudentLedgerDetails;
  canCancelReceipts?: boolean;
  onViewReceipt: (payment: PaymentItem) => void;
  onPrintReceipt: (payment: PaymentItem) => void;
  onDownloadReceipt: (payment: PaymentItem) => void;
  onCancelReceipt: (payment: PaymentItem) => void;
  onCollectPayment: () => void;
}

const MODE_LABELS: Record<string, string> = {
  cash: "Cash",
  upi: "UPI",
  card: "Card",
  cheque: "Cheque",
  bank_transfer: "Bank Transfer",
  dd: "Demand Draft",
  online: "Online",
  other: "Other",
};

export const StudentPaymentsTab: React.FC<Props> = ({
  ledger,
  canCancelReceipts = true,
  onViewReceipt,
  onPrintReceipt,
  onDownloadReceipt,
  onCancelReceipt,
  onCollectPayment,
}) => {
  const sortedPayments = useMemo(() => {
    return [...(ledger.payments || [])].sort((a, b) => {
      if (a.receipt_date !== b.receipt_date) {
        return (b.receipt_date || "").localeCompare(a.receipt_date || "");
      }
      return (b.receipt_no || "").localeCompare(a.receipt_no || "");
    });
  }, [ledger.payments]);

  const unreceipted = ledger.unreceipted_settlement;
  const hasUnreceipted = Boolean(unreceipted && unreceipted.total_settled_paise > 0);

  return (
    <div className="space-y-4">
      {sortedPayments.length === 0 ? (
        <div className="p-8 text-center bg-slate-50/70 rounded-xl border border-dashed border-slate-200 space-y-2.5">
          <Receipt className="w-7 h-7 mx-auto text-slate-300" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-800">No payments recorded yet</p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Recorded fee payments and official receipts for this academic year will appear here.
            </p>
          </div>
          {ledger.metrics.closing_balance_paise > 0 && (
            <button
              type="button"
              onClick={onCollectPayment}
              className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors cursor-pointer"
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>Collect Payment</span>
            </button>
          )}
        </div>
      ) : (
        <div className="border border-[#E6EAF3] rounded-xl overflow-hidden bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E6EAF3] text-[11px] font-semibold text-[#5B6478]">
                  <th className="py-2.5 px-3.5">Payment Date</th>
                  <th className="py-2.5 px-3">Receipt Number</th>
                  <th className="py-2.5 px-3">Payment Mode</th>
                  <th className="py-2.5 px-3 text-right">Amount</th>
                  <th className="py-2.5 px-3 text-center">Status</th>
                  <th className="py-2.5 px-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {sortedPayments.map((pmt) => {
                  const isCancelled = pmt.status === "cancelled" || pmt.status === "bounced";
                  const badge = getStatusBadgeConfig(pmt.status === "active" ? "Paid" : pmt.status);
                  const modeLabel = MODE_LABELS[String(pmt.payment_mode || "").toLowerCase()] || String(pmt.payment_mode || "Cash").toUpperCase();

                  return (
                    <tr
                      key={pmt.id}
                      className={`transition-colors ${
                        isCancelled ? "bg-slate-50/70 text-slate-400" : "hover:bg-blue-50/30"
                      }`}
                    >
                      <td className="py-3 px-3.5 whitespace-nowrap font-medium text-slate-700">
                        {formatDateDisplay(pmt.receipt_date)}
                      </td>
                      <td className="py-3 px-3 font-mono font-semibold text-[#141A2E]">
                        <button
                          type="button"
                          onClick={() => onViewReceipt(pmt)}
                          className="hover:text-[#2563EB] hover:underline cursor-pointer text-left"
                        >
                          {pmt.receipt_no}
                        </button>
                        {isCancelled && pmt.cancel_reason && (
                          <div className="text-[10px] font-sans font-normal text-rose-600 mt-0.5">
                            Reason: {pmt.cancel_reason}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <span className="inline-block px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-medium">
                          {modeLabel}
                        </span>
                        {pmt.reference_no && (
                          <span className="ml-1.5 text-[10px] text-slate-400 font-mono">
                            #{pmt.reference_no}
                          </span>
                        )}
                      </td>
                      <td
                        className={`py-3 px-3 text-right tabular-nums font-bold ${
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
                            onClick={() => onViewReceipt(pmt)}
                            title="View Receipt Details"
                            className="p-1.5 text-slate-500 hover:text-[#2563EB] hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onPrintReceipt(pmt)}
                            title="Print Receipt"
                            className="p-1.5 text-slate-500 hover:text-[#2563EB] hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDownloadReceipt(pmt)}
                            title="Download Receipt"
                            className="p-1.5 text-slate-500 hover:text-[#2563EB] hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          {pmt.status === "active" && canCancelReceipts && (
                            <button
                              type="button"
                              onClick={() => onCancelReceipt(pmt)}
                              title="Cancel Receipt"
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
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

      {/* Separate Notice ONLY for authentic unreceipted historical settlements */}
      {hasUnreceipted && unreceipted && (
        <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200/80 flex items-start gap-2.5 text-xs">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1 flex-1 min-w-0">
            <div className="font-semibold text-amber-900">
              Historical / Unreceipted Settlements: {formatPaise(unreceipted.total_settled_paise)}
            </div>
            <p className="text-[11px] text-amber-800 leading-relaxed">
              {unreceipted.description}
            </p>
            {unreceipted.settled_dues.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {unreceipted.settled_dues.map((sd) => (
                  <span
                    key={sd.due_id}
                    className="inline-block px-2 py-0.5 bg-white border border-amber-200 rounded-md text-[10px] font-medium text-amber-900"
                  >
                    {sd.due_description}: {formatPaise(sd.paid_paise)}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
