import React, { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { Printer, ArrowLeft, Loader2 } from "lucide-react";
import { hrRequest, getHrAuthHeaders } from "../../../lib/hrApi";
import { HrPageHeader, formatINR } from "../../../components/admin/hr/HrPageHeader";

export default function HrPayslipViewPage() {
  const { payslipId } = useParams<{ payslipId: string }>();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!payslipId) return;
    hrRequest<any>(`/payroll/payslips/${payslipId}`)
      .then(setData)
      .finally(() => setLoading(false));
  }, [payslipId]);

  async function handlePrintPdf() {
    if (!payslipId) return;
    const headers = await getHrAuthHeaders(false);
    const res = await fetch(`/api/hr/payroll/payslips/${payslipId}/html`, { headers });
    const html = await res.text();
    const win = window.open("", "_blank");
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      win.focus();
      setTimeout(() => win.print(), 350);
    }
  }

  if (loading || !data) {
    return <div className="p-12 text-center"><Loader2 className="w-6 h-6 animate-spin text-[#2158E0] mx-auto" /></div>;
  }

  const { item, run, school, settings } = data;
  const s = item.staff_snapshot || {};

  return (
    <div className="max-w-4xl mx-auto pb-12">
      <HrPageHeader
        title={`Salary Slip — ${item.payslip_number}`}
        subtitle={`${s.full_name} • ${run?.period_label}`}
        breadcrumb="Payslip"
        actions={
          <>
            <Link to={`/admin/hr/payroll/${item.payroll_run_id}`} className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold">
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Register
            </Link>
            <button onClick={handlePrintPdf} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2158E0] text-white text-xs font-semibold cursor-pointer">
              <Printer className="w-4 h-4" /> Print / Save A4 PDF
            </button>
          </>
        }
      />

      <div className="bg-white rounded-2xl border border-[#E6EAF3] overflow-hidden shadow-sm text-xs">
        <div className="bg-[#1E3A8A] text-white p-6 flex justify-between items-center">
          <div>
            <h2 className="text-lg font-bold">{school?.name}</h2>
            <p className="opacity-85 mt-0.5">{[school?.address, school?.city, school?.state].filter(Boolean).join(", ")}</p>
          </div>
          <div className="text-right">
            <div className="text-[11px] uppercase tracking-wider opacity-80">Payslip</div>
            <div className="text-base font-bold">{run?.period_label}</div>
            <div className="font-mono opacity-90">{item.payslip_number}</div>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 p-5 bg-slate-50 border-b border-slate-200">
          <div><span className="text-slate-400">Name:</span> <strong className="block">{s.full_name}</strong></div>
          <div><span className="text-slate-400">Emp Code:</span> <strong className="block">{s.employee_code || "—"}</strong></div>
          <div><span className="text-slate-400">Designation:</span> <strong className="block">{s.designation || "—"}</strong></div>
          <div><span className="text-slate-400">Department:</span> <strong className="block">{s.department_name || "—"}</strong></div>
          <div><span className="text-slate-400">Payable Days:</span> <strong className="block">{item.payable_days} / {item.calendar_days} (LOP {item.lop_days})</strong></div>
          <div><span className="text-slate-400">Bank A/C:</span> <strong className="block">{s.bank_account_no_masked || "—"}</strong></div>
          <div><span className="text-slate-400">PAN / UAN:</span> <strong className="block">{s.pan_masked || "—"} / {s.uan_number || "—"}</strong></div>
          <div><span className="text-slate-400">Status:</span> <strong className="block uppercase">{item.payment_status}</strong></div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200">
          <div className="p-5">
            <h3 className="font-bold text-slate-700 uppercase text-[11px] mb-3">Earnings</h3>
            <div className="space-y-2">
              {(item.earnings_breakdown || []).map((e: any, idx: number) => (
                <div key={idx} className="flex justify-between py-1 border-b border-slate-100">
                  <span>{e.name}</span>
                  <span className="font-mono font-semibold">{formatINR(e.amount_paise)}</span>
                </div>
              ))}
              <div className="flex justify-between pt-2 font-bold text-[#141A2E]">
                <span>Gross Earnings</span>
                <span className="font-mono">{formatINR(item.gross_earnings_paise)}</span>
              </div>
            </div>
          </div>

          <div className="p-5">
            <h3 className="font-bold text-slate-700 uppercase text-[11px] mb-3">Deductions</h3>
            <div className="space-y-2">
              {(item.deductions_breakdown || []).length === 0 ? (
                <p className="text-slate-400">No statutory or custom deductions.</p>
              ) : (
                item.deductions_breakdown.map((d: any, idx: number) => (
                  <div key={idx} className="flex justify-between py-1 border-b border-slate-100">
                    <span>{d.name}</span>
                    <span className="font-mono font-semibold text-rose-600">{formatINR(d.amount_paise)}</span>
                  </div>
                ))
              )}
              <div className="flex justify-between pt-2 font-bold text-[#141A2E]">
                <span>Total Deductions</span>
                <span className="font-mono text-rose-600">{formatINR(item.total_deductions_paise)}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="p-6 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
          <div>
            <div className="text-slate-500">Net Salary Payable</div>
            <div className="text-2xl font-extrabold text-[#1E3A8A] font-mono">{formatINR(item.net_pay_paise)}</div>
          </div>
          <div className="text-right text-slate-500">
            <div className="font-bold text-slate-800">{settings?.authorized_signatory_name || "Authorized Signatory"}</div>
            <div>{settings?.authorized_signatory_designation || "Principal / Accounts"}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
