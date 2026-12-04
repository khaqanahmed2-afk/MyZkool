import React from "react";
import {
  ChevronDown,
  ChevronRight,
  Bus,
  Wallet,
  Percent,
  BookOpen,
  History,
  Printer,
  RefreshCw,
} from "lucide-react";
import { formatPaise, formatDateDisplay, getStatusBadgeConfig } from "./ledgerFormatters";
import type {
  StudentLedgerDetails,
  StudentAdditionalFinancialDetails,
  LedgerTransactionItem,
} from "../../../../types/studentFeeLedger";

interface Props {
  isOpen: boolean;
  loading: boolean;
  error: string | null;
  ledger: StudentLedgerDetails;
  additionalData: StudentAdditionalFinancialDetails | null;
  canViewTransactionLedger?: boolean;
  onToggle: () => void;
  onRetryLoad: () => void;
  onInspectTransaction: (tx: LedgerTransactionItem) => void;
  onPrintStatement: () => void;
}

/**
 * Single Collapsed "Additional Financial Details" Section
 * Lazy-loads secondary financial details on expansion and hides empty subsections.
 */
export const StudentAdditionalDetailsSection: React.FC<Props> = ({
  isOpen,
  loading,
  error,
  ledger,
  additionalData,
  canViewTransactionLedger = true,
  onToggle,
  onRetryLoad,
  onInspectTransaction,
  onPrintStatement,
}) => {
  const concessions = additionalData?.concessions ?? ledger.concessions ?? [];
  const advanceCredits = (additionalData?.advance_credits ?? ledger.advance_credits ?? []).filter(
    (c) => c.amount_paise > 0
  );
  const refunds = additionalData?.refunds ?? ledger.refunds ?? [];
  const cancelledItems = additionalData?.cancelled_items ?? ledger.cancelled_items ?? [];
  const transport = additionalData?.transport_details ?? ledger.transport_details;
  const transactions = additionalData?.transactions ?? ledger.transactions ?? [];

  const hasPreviousBalance = ledger.metrics.opening_balance_paise > 0;
  const hasAdvanceCredit = advanceCredits.length > 0 || (ledger.metrics.advance_credits_paise || 0) > 0;
  const hasConcessions = concessions.length > 0 || ledger.metrics.total_concessions_paise > 0;
  const hasTransport = Boolean(transport?.has_transport || (transport?.total_billed_paise || 0) > 0);
  const hasRefundsOrCancelled = refunds.length > 0 || cancelledItems.length > 0;

  return (
    <div className="border border-[#E6EAF3] rounded-xl bg-white overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-[#F8FAFC] transition-colors cursor-pointer"
        aria-expanded={isOpen}
      >
        <div className="flex items-center gap-2">
          {isOpen ? (
            <ChevronDown className="w-4 h-4 text-slate-500" />
          ) : (
            <ChevronRight className="w-4 h-4 text-slate-500" />
          )}
          <span className="text-xs font-semibold text-[#141A2E]">Additional Financial Details</span>
        </div>
        <span className="text-[11px] text-[#5B6478]">
          {isOpen ? "Hide details" : "Previous balance, credits, concessions, transport & ledger"}
        </span>
      </button>

      {isOpen && (
        <div className="border-t border-[#E6EAF3] bg-[#F8FAFC]/60 p-4 space-y-5">
          {loading && !additionalData ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500">
              <RefreshCw className="w-4 h-4 animate-spin text-[#2563EB]" />
              <span>Loading financial details...</span>
            </div>
          ) : error ? (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between text-xs text-rose-700">
              <span>{error}</span>
              <button
                type="button"
                onClick={onRetryLoad}
                className="px-2.5 py-1 bg-white border border-rose-200 rounded-lg font-medium hover:bg-rose-50 cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : (
            <>
              {/* Summary Strip for Non-Empty Balances & Credits */}
              {(hasPreviousBalance || hasAdvanceCredit) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {hasPreviousBalance && (
                    <div className="p-3.5 bg-white border border-[#E6EAF3] rounded-xl flex items-start gap-3">
                      <History className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
                      <div className="space-y-0.5 text-xs">
                        <div className="font-semibold text-[#141A2E]">Previous Year Balance</div>
                        <div className="text-base font-bold text-amber-800 tabular-nums">
                          {formatPaise(ledger.metrics.opening_balance_paise)}
                        </div>
                        <div className="text-[11px] text-[#5B6478]">
                          Carried forward into total assessed fees for this session
                        </div>
                      </div>
                    </div>
                  )}

                  {hasAdvanceCredit && (
                    <div className="p-3.5 bg-white border border-blue-200/80 rounded-xl flex items-start gap-3">
                      <Wallet className="w-4 h-4 text-[#2563EB] mt-0.5 shrink-0" />
                      <div className="space-y-1 text-xs flex-1">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[#141A2E]">Available Advance Credit</span>
                          <span className="text-base font-bold text-[#1D4ED8] tabular-nums">
                            {formatPaise(ledger.metrics.advance_credits_paise || 0)}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#5B6478]">
                          Can be applied when collecting the next payment.
                        </div>
                        {advanceCredits.slice(0, 3).map((ac) => (
                          <div key={ac.id} className="text-[11px] text-slate-600 flex justify-between pt-0.5">
                            <span>{ac.receipt_no ? `From ${ac.receipt_no}` : ac.note}</span>
                            <span className="font-mono font-medium">{formatPaise(ac.remaining_paise)} left</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Discounts & Concessions */}
              {hasConcessions && (
                <div className="bg-white border border-[#E6EAF3] rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#141A2E]">
                      <Percent className="w-3.5 h-3.5 text-teal-600" />
                      <span>Discounts & Concessions</span>
                    </div>
                    <span className="text-xs font-bold text-teal-700 tabular-nums">
                      Total: {formatPaise(ledger.metrics.total_concessions_paise)}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {concessions.map((c) => {
                      const badge = getStatusBadgeConfig(c.status);
                      return (
                        <div key={c.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                          <div>
                            <div className="font-medium text-slate-800">{c.rule_name}</div>
                            <div className="text-[11px] text-slate-500">{c.reason}</div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-semibold text-teal-700 tabular-nums">
                              {formatPaise(c.applied_amount_paise)}
                            </div>
                            <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] ${badge.className}`}>
                              {badge.label}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Compact Transport Summary */}
              {hasTransport && transport && (
                <div className="bg-white border border-[#E6EAF3] rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#141A2E]">
                      <Bus className="w-3.5 h-3.5 text-[#2563EB]" />
                      <span>Transport Details</span>
                    </div>
                    {transport.status && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 text-[#1D4ED8] border border-blue-200 capitalize">
                        {transport.status.replace("_", " ")}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <div className="text-[11px] text-[#5B6478]">Route</div>
                      <div className="font-semibold text-slate-800">{transport.route_name || "Assigned Route"}</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#5B6478]">Stop</div>
                      <div className="font-semibold text-slate-800">{transport.stop_name || "—"}</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#5B6478]">Monthly Fee</div>
                      <div className="font-semibold text-slate-800 tabular-nums">
                        {transport.monthly_fee_paise ? formatPaise(transport.monthly_fee_paise) : "—"}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#5B6478]">Effective From</div>
                      <div className="font-semibold text-slate-800">
                        {transport.effective_from ? formatDateDisplay(transport.effective_from) : "—"}
                      </div>
                    </div>
                  </div>
                  {(transport.total_billed_paise || 0) > 0 && (
                    <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-4 text-[11px] text-slate-600 tabular-nums">
                      <span>Billed: <strong>{formatPaise(transport.total_billed_paise || 0)}</strong></span>
                      <span>Paid: <strong className="text-emerald-700">{formatPaise(transport.total_paid_paise || 0)}</strong></span>
                      <span>Balance: <strong>{formatPaise(transport.total_pending_paise || 0)}</strong></span>
                    </div>
                  )}
                </div>
              )}

              {/* Refunds & Cancelled Charges (only when present) */}
              {hasRefundsOrCancelled && (
                <div className="bg-white border border-[#E6EAF3] rounded-xl p-4 space-y-2.5 text-xs">
                  <div className="font-semibold text-[#141A2E]">Refunds & Voided Charges</div>
                  {refunds.map((rf) => (
                    <div key={rf.id} className="flex items-center justify-between py-1.5 border-b border-slate-100 last:border-b-0">
                      <div>
                        <span className="font-medium text-slate-800">Refund: {rf.reason}</span>
                        <span className="ml-2 text-[11px] text-slate-500">{formatDateDisplay(rf.created_at)}</span>
                      </div>
                      <div className="font-semibold text-slate-800 tabular-nums">
                        {formatPaise(rf.amount_paise)} ({rf.status})
                      </div>
                    </div>
                  ))}
                  {cancelledItems.map((ci) => (
                    <div key={ci.id} className="flex items-center justify-between py-1.5 border-b border-slate-100 last:border-b-0 text-slate-500">
                      <span className="line-through">{ci.description} ({ci.billing_period})</span>
                      <span>Cancelled (excluded from totals)</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Transaction Ledger (authorized staff only) */}
              {canViewTransactionLedger && (
                <div className="bg-white border border-[#E6EAF3] rounded-xl overflow-hidden">
                  <div className="px-4 py-3 border-b border-[#E6EAF3] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#141A2E]">
                      <BookOpen className="w-3.5 h-3.5 text-[#2563EB]" />
                      <span>Transaction History</span>
                    </div>
                    <button
                      type="button"
                      onClick={onPrintStatement}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:text-[#2563EB] hover:bg-blue-50 rounded-lg border border-[#E6EAF3] transition-colors cursor-pointer"
                    >
                      <Printer className="w-3 h-3" />
                      <span>Print Statement</span>
                    </button>
                  </div>

                  {transactions.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400">
                      No account transactions recorded for this session.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-[#F8FAFC] border-b border-[#E6EAF3] text-[11px] font-semibold text-[#5B6478]">
                            <th className="py-2 px-3">Date</th>
                            <th className="py-2 px-3">Description</th>
                            <th className="py-2 px-3 hidden sm:table-cell">Reference</th>
                            <th className="py-2 px-3 text-right">Fee Added</th>
                            <th className="py-2 px-3 text-right">Payment / Credit</th>
                            <th className="py-2 px-3 text-right">Balance</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {transactions.map((tx) => (
                            <tr
                              key={tx.id}
                              onClick={() => onInspectTransaction(tx)}
                              className="hover:bg-blue-50/30 cursor-pointer transition-colors"
                            >
                              <td className="py-2.5 px-3 text-[#5B6478] whitespace-nowrap">
                                {formatDateDisplay(tx.date)}
                              </td>
                              <td className="py-2.5 px-3 font-medium text-slate-800">
                                {tx.description}
                              </td>
                              <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500 hidden sm:table-cell">
                                {tx.ref_no}
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums text-slate-700">
                                {tx.debit_paise > 0 ? formatPaise(tx.debit_paise) : "—"}
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums text-emerald-700 font-medium">
                                {tx.credit_paise > 0 ? formatPaise(tx.credit_paise) : "—"}
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#141A2E]">
                                {formatPaise(tx.running_balance_paise)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
