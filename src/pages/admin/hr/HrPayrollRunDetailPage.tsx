import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Download, Lock, CheckCircle2, FileText, Loader2, AlertCircle, DollarSign } from "lucide-react";
import { hrDownloadBlob, hrRequest } from "../../../lib/hrApi";
import type { HrPayrollItem, HrPayrollRun } from "../../../types/hr";
import { HrPageHeader, formatINR } from "../../../components/admin/hr/HrPageHeader";

export default function HrPayrollRunDetailPage() {
  const { payrollId } = useParams<{ payrollId: string }>();
  const [run, setRun] = useState<HrPayrollRun | null>(null);
  const [items, setItems] = useState<HrPayrollItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  async function loadDetail() {
    if (!payrollId) return;
    setLoading(true);
    try {
      const res = await hrRequest<{ run: HrPayrollRun; items: HrPayrollItem[] }>(`/payroll/runs/${payrollId}`);
      setRun(res.run);
      setItems(res.items || []);
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDetail();
  }, [payrollId]);

  async function handleTransition(status: "reviewed" | "finalized" | "paid") {
    if (!payrollId) return;
    if (status === "finalized" && !confirm("Finalize and lock this payroll run? Adjustments will be disabled.")) return;
    try {
      await hrRequest(`/payroll/runs/${payrollId}/status`, { method: "PUT", body: { status } });
      setMsg({ type: "ok", text: `Payroll run marked as ${status}.` });
      loadDetail();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    }
  }

  async function handleMarkItemPaid(itemId: string) {
    const ref = prompt("Enter Bank UTR / Transaction Reference (optional):", `UTR-${Date.now().toString().slice(-6)}`);
    if (ref === null) return;
    try {
      await hrRequest(`/payroll/items/${itemId}/payment`, {
        method: "PUT",
        body: { payment_status: "paid", payment_mode: "bank_transfer", payment_reference: ref },
      });
      loadDetail();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    }
  }

  async function handleAddBonus(item: HrPayrollItem) {
    const inr = prompt(`Enter Bonus / Arrears amount in INR for ${item.staff_snapshot.full_name}:`, String((item.bonus_paise || 0) / 100));
    if (inr === null) return;
    try {
      await hrRequest(`/payroll/items/${item.id}`, {
        method: "PUT",
        body: { bonus_paise: Math.max(0, Math.round(Number(inr) * 100)) },
      });
      loadDetail();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    }
  }

  if (loading || !run) {
    return <div className="p-12 text-center"><Loader2 className="w-6 h-6 animate-spin text-[#2158E0] mx-auto" /></div>;
  }

  const isLocked = run.status === "finalized" || run.status === "paid";

  return (
    <div className="max-w-7xl mx-auto pb-12">
      <HrPageHeader
        title={`Payroll Register — ${run.period_label}`}
        subtitle={`Status: ${run.status.toUpperCase()} • ${run.total_staff_count} Staff Members • Net Payable: ${formatINR(run.total_net_paise)}`}
        breadcrumb={run.period_label}
        actions={
          <>
            <button
              onClick={() => hrDownloadBlob(`/payroll/runs/${run.id}/bank-advice`, `salary-bank-advice-${run.pay_year}-${run.pay_month}.xlsx`)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Bank Advice (.xlsx)
            </button>
            {run.status === "draft" && (
              <button onClick={() => handleTransition("reviewed")} className="px-3.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold cursor-pointer">
                Mark Reviewed
              </button>
            )}
            {(run.status === "draft" || run.status === "reviewed") && (
              <button onClick={() => handleTransition("finalized")} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2158E0] text-white text-xs font-semibold cursor-pointer">
                <Lock className="w-3.5 h-3.5" /> Finalize Payroll
              </button>
            )}
            {run.status === "finalized" && (
              <button onClick={() => handleTransition("paid")} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer">
                <CheckCircle2 className="w-3.5 h-3.5" /> Mark All Settled (Paid)
              </button>
            )}
          </>
        }
      />

      {msg && (
        <div className={`mb-4 flex items-center gap-2 p-3 rounded-xl text-xs font-medium border ${msg.type === "ok" ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-rose-50 border-rose-200 text-rose-700"}`}>
          {msg.type === "ok" ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{msg.text}</span>
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-5 text-xs">
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-4">
          <div className="text-slate-400">Total Gross Earnings</div>
          <div className="text-lg font-bold text-[#141A2E] mt-1">{formatINR(run.total_gross_paise)}</div>
        </div>
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-4">
          <div className="text-slate-400">Total Deductions</div>
          <div className="text-lg font-bold text-rose-600 mt-1">{formatINR(run.total_deductions_paise)}</div>
        </div>
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-4">
          <div className="text-slate-400">Net Salary Payable</div>
          <div className="text-lg font-bold text-emerald-700 mt-1">{formatINR(run.total_net_paise)}</div>
        </div>
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-4">
          <div className="text-slate-400">Employer PF + ESIC</div>
          <div className="text-lg font-bold text-slate-700 mt-1">{formatINR((run.total_employer_pf_paise || 0) + (run.total_employer_esic_paise || 0))}</div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-[#E6EAF3] overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 border-b border-[#E6EAF3] text-[11px]">
            <tr>
              <th className="px-4 py-3">Payslip #</th>
              <th className="px-4 py-3">Staff Member</th>
              <th className="px-4 py-3 text-center">Payable / LOP</th>
              <th className="px-4 py-3 text-right">Gross</th>
              <th className="px-4 py-3 text-right">PF / PT / TDS</th>
              <th className="px-4 py-3 text-right">Net Pay</th>
              <th className="px-4 py-3">Payment</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((item) => (
              <tr key={item.id}>
                <td className="px-4 py-3 font-mono font-semibold">{item.payslip_number}</td>
                <td className="px-4 py-3">
                  <div className="font-bold text-[#141A2E]">{item.staff_snapshot.full_name}</div>
                  <div className="text-[11px] text-slate-400">{item.staff_snapshot.employee_code || item.staff_snapshot.designation}</div>
                </td>
                <td className="px-4 py-3 text-center">
                  <strong>{item.payable_days}</strong>/{item.calendar_days} <span className="text-rose-600">(LOP {item.lop_days})</span>
                </td>
                <td className="px-4 py-3 text-right font-mono">{formatINR(item.gross_earnings_paise)}</td>
                <td className="px-4 py-3 text-right font-mono text-rose-600">{formatINR(item.total_deductions_paise)}</td>
                <td className="px-4 py-3 text-right font-mono font-bold text-emerald-700">{formatINR(item.net_pay_paise)}</td>
                <td className="px-4 py-3">
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${item.payment_status === "paid" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
                    {item.payment_status}
                  </span>
                </td>
                <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                  {!isLocked && (
                    <button onClick={() => handleAddBonus(item)} className="px-2 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                      + Bonus
                    </button>
                  )}
                  {item.payment_status !== "paid" && (
                    <button onClick={() => handleMarkItemPaid(item.id)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer">
                      <DollarSign className="w-3 h-3" /> Mark Paid
                    </button>
                  )}
                  <Link to={`/admin/hr/payroll/payslip/${item.id}`} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 text-white font-semibold">
                    <FileText className="w-3 h-3" /> Payslip
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
