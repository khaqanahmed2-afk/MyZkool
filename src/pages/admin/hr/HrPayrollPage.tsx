import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Play,
  IndianRupee,
  FileText,
  Layers,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  Plus,
} from "lucide-react";
import { hrRequest } from "../../../lib/hrApi";
import type { HrPayrollRun, HrSalaryComponent, HrSalaryStructure } from "../../../types/hr";
import { HrPageHeader, formatINR } from "../../../components/admin/hr/HrPageHeader";

export default function HrPayrollPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<"runs" | "salaries" | "components">("runs");
  const [runs, setRuns] = useState<HrPayrollRun[]>([]);
  const [staffSalaries, setStaffSalaries] = useState<any[]>([]);
  const [components, setComponents] = useState<HrSalaryComponent[]>([]);
  const [structures, setStructures] = useState<HrSalaryStructure[]>([]);

  const [payMonth, setPayMonth] = useState(new Date().getMonth() + 1);
  const [payYear, setPayYear] = useState(new Date().getFullYear());
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Salary assign modal
  const [assignModal, setAssignModal] = useState<any | null>(null);
  const [salForm, setSalForm] = useState({
    basic_inr: 25000,
    hra_inr: 10000,
    da_inr: 2500,
    ta_inr: 2000,
    tds_inr: 0,
    pf_applicable: true,
    esic_applicable: false,
    pt_applicable: true,
    payment_mode: "bank_transfer",
  });

  // Component modal
  const [compOpen, setCompOpen] = useState(false);
  const [compForm, setCompForm] = useState({ name: "", code: "", component_type: "earning", calculation_type: "fixed", default_amount_inr: 0 });

  async function loadAll() {
    setLoading(true);
    try {
      const [r, s, c, st] = await Promise.all([
        hrRequest<HrPayrollRun[]>("/payroll/runs"),
        hrRequest<any[]>("/payroll/staff-salaries"),
        hrRequest<HrSalaryComponent[]>("/payroll/components"),
        hrRequest<HrSalaryStructure[]>("/payroll/structures"),
      ]);
      setRuns(r || []);
      setStaffSalaries(s || []);
      setComponents(c || []);
      setStructures(st || []);
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleGeneratePayroll() {
    setRunning(true);
    setMsg(null);
    try {
      const res = await hrRequest<{ run: HrPayrollRun }>("/payroll/runs/generate", {
        method: "POST",
        body: { pay_month: payMonth, pay_year: payYear },
      });
      navigate(`/admin/hr/payroll/${res.run.id}`);
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    } finally {
      setRunning(false);
    }
  }

  function openSalaryAssign(row: any) {
    const existing = row.salary_assignment;
    const findAmt = (code: string) => {
      const line = existing?.earnings?.find((e: any) => e.code === code);
      return line ? Math.round(line.amount_paise / 100) : 0;
    };
    setAssignModal(row);
    setSalForm({
      basic_inr: existing ? Math.round(existing.basic_pay_paise / 100) : 25000,
      hra_inr: existing ? findAmt("HRA") : 10000,
      da_inr: existing ? findAmt("DA") : 2500,
      ta_inr: existing ? findAmt("TA") : 2000,
      tds_inr: existing ? Math.round((existing.tds_monthly_paise || 0) / 100) : 0,
      pf_applicable: existing ? existing.pf_applicable : true,
      esic_applicable: existing ? existing.esic_applicable : false,
      pt_applicable: existing ? existing.pt_applicable : true,
      payment_mode: existing?.payment_mode || "bank_transfer",
    });
  }

  async function handleSaveSalary(e: React.FormEvent) {
    e.preventDefault();
    if (!assignModal) return;
    setMsg(null);
    try {
      const earnings = [
        { code: "BASIC", name: "Basic Pay", amount_paise: Math.round(salForm.basic_inr * 100) },
        { code: "HRA", name: "House Rent Allowance (HRA)", amount_paise: Math.round(salForm.hra_inr * 100) },
        { code: "DA", name: "Dearness Allowance (DA)", amount_paise: Math.round(salForm.da_inr * 100) },
        { code: "TA", name: "Conveyance & Allowance", amount_paise: Math.round(salForm.ta_inr * 100) },
      ].filter((e) => e.code === "BASIC" || e.amount_paise > 0);

      await hrRequest("/payroll/staff-salaries", {
        method: "POST",
        body: {
          staff_id: assignModal.staff_id,
          basic_pay_paise: Math.round(salForm.basic_inr * 100),
          earnings,
          deductions: [],
          pf_applicable: salForm.pf_applicable,
          esic_applicable: salForm.esic_applicable,
          pt_applicable: salForm.pt_applicable,
          tds_monthly_paise: Math.round(salForm.tds_inr * 100),
          payment_mode: salForm.payment_mode,
        },
      });
      setAssignModal(null);
      setMsg({ type: "ok", text: `Updated compensation package for ${assignModal.full_name}.` });
      await loadAll();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    }
  }

  async function handleSaveComponent(e: React.FormEvent) {
    e.preventDefault();
    try {
      await hrRequest("/payroll/components", {
        method: "POST",
        body: {
          name: compForm.name,
          code: compForm.code,
          component_type: compForm.component_type,
          calculation_type: compForm.calculation_type,
          default_amount_paise: Math.round(compForm.default_amount_inr * 100),
          percentage_bps: 0,
        },
      });
      setCompOpen(false);
      setCompForm({ name: "", code: "", component_type: "earning", calculation_type: "fixed", default_amount_inr: 0 });
      loadAll();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    }
  }

  return (
    <div className="max-w-7xl mx-auto pb-12">
      <HrPageHeader
        title="Payroll & Compensation"
        subtitle="Configure salary structures, Indian statutory deductions (PF/ESIC/PT/TDS), generate monthly payroll runs, and issue A4 PDF payslips."
        breadcrumb="Payroll"
      />

      {msg && (
        <div className={`mb-4 flex items-center gap-2 p-3 rounded-xl text-xs font-medium border ${msg.type === "ok" ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-rose-50 border-rose-200 text-rose-700"}`}>
          {msg.type === "ok" ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{msg.text}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-2">
          {[
            { k: "runs", l: `Payroll Runs (${runs.length})`, icon: FileText },
            { k: "salaries", l: `Staff Salaries (${staffSalaries.length})`, icon: IndianRupee },
            { k: "components", l: `Pay Components (${components.length})`, icon: Layers },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.k}
                onClick={() => setTab(t.k as any)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                  tab === t.k ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-600 border-slate-200"
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {t.l}
              </button>
            );
          })}
        </div>

        {tab === "runs" && (
          <div className="flex items-center gap-2 text-xs bg-white p-1.5 rounded-xl border border-slate-200">
            <select value={payMonth} onChange={(e) => setPayMonth(Number(e.target.value))} className="px-2.5 py-1.5 rounded-lg bg-slate-50 font-semibold">
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i + 1} value={i + 1}>{new Date(2026, i, 1).toLocaleString("en-US", { month: "long" })}</option>
              ))}
            </select>
            <input type="number" value={payYear} onChange={(e) => setPayYear(Number(e.target.value))} className="w-20 px-2.5 py-1.5 rounded-lg bg-slate-50 font-semibold" />
            <button onClick={handleGeneratePayroll} disabled={running} className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#2158E0] text-white font-semibold cursor-pointer">
              {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              Run / Recalculate Payroll
            </button>
          </div>
        )}
        {tab === "components" && (
          <button onClick={() => setCompOpen(true)} className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-[#2158E0] text-white text-xs font-semibold cursor-pointer">
            <Plus className="w-3.5 h-3.5" /> Add Component
          </button>
        )}
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-12 text-center"><Loader2 className="w-6 h-6 animate-spin text-[#2158E0] mx-auto" /></div>
      ) : tab === "runs" ? (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-[#E6EAF3] text-[11px]">
              <tr>
                <th className="px-4 py-3">Pay Period</th>
                <th className="px-4 py-3">Staff Included</th>
                <th className="px-4 py-3 text-right">Total Gross</th>
                <th className="px-4 py-3 text-right">Total Deductions</th>
                <th className="px-4 py-3 text-right">Net Payable</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {runs.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-400">No monthly payroll runs generated yet. Assign staff salaries first, then click "Run Payroll".</td></tr>
              ) : (
                runs.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-bold text-[#141A2E]">{r.period_label}</td>
                    <td className="px-4 py-3">{r.total_staff_count} staff</td>
                    <td className="px-4 py-3 text-right font-mono">{formatINR(r.total_gross_paise)}</td>
                    <td className="px-4 py-3 text-right font-mono text-rose-600">{formatINR(r.total_deductions_paise)}</td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-emerald-700">{formatINR(r.total_net_paise)}</td>
                    <td className="px-4 py-3 capitalize font-bold">{r.status}</td>
                    <td className="px-4 py-3 text-right">
                      <Link to={`/admin/hr/payroll/${r.id}`} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 text-white font-semibold">
                        Open Register <ArrowRight className="w-3 h-3" />
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : tab === "salaries" ? (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-[#E6EAF3] text-[11px]">
              <tr>
                <th className="px-4 py-3">Staff Member</th>
                <th className="px-4 py-3">Department</th>
                <th className="px-4 py-3 text-right">Basic Pay</th>
                <th className="px-4 py-3 text-right">Gross Salary</th>
                <th className="px-4 py-3 text-right">Deductions</th>
                <th className="px-4 py-3 text-right">Net Salary</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {staffSalaries.map((row) => {
                const sal = row.salary_assignment;
                return (
                  <tr key={row.staff_id}>
                    <td className="px-4 py-3">
                      <div className="font-bold text-[#141A2E]">{row.full_name}</div>
                      <div className="text-[11px] text-slate-400">{row.employee_code || row.designation}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{row.department_name || "—"}</td>
                    <td className="px-4 py-3 text-right font-mono">{sal ? formatINR(sal.basic_pay_paise) : "—"}</td>
                    <td className="px-4 py-3 text-right font-mono">{sal ? formatINR(sal.gross_salary_paise) : "—"}</td>
                    <td className="px-4 py-3 text-right font-mono text-rose-600">{sal ? formatINR(sal.total_deductions_paise) : "—"}</td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-emerald-700">{sal ? formatINR(sal.net_salary_paise) : "Not Assigned"}</td>
                    <td className="px-4 py-3 text-right">
                      <button onClick={() => openSalaryAssign(row)} className="px-3 py-1.5 rounded-lg bg-[#2158E0] text-white font-semibold cursor-pointer">
                        {sal ? "Revise Package" : "Assign Salary"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {components.map((c) => (
            <div key={c.id} className="bg-white rounded-2xl border border-[#E6EAF3] p-4 text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-mono font-bold text-slate-700">{c.code}</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${c.component_type === "earning" ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
                  {c.component_type}
                </span>
              </div>
              <h3 className="text-sm font-bold text-[#141A2E]">{c.name}</h3>
              <p className="text-slate-500 capitalize">Mode: {c.calculation_type.replace(/_/g, " ")} {c.percentage_bps ? `(${(c.percentage_bps / 100).toFixed(2)}%)` : ""}</p>
            </div>
          ))}
        </div>
      )}

      {assignModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleSaveSalary} className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 text-xs shadow-xl">
            <h2 className="text-base font-bold text-[#141A2E]">Assign Monthly Compensation — {assignModal.full_name}</h2>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="block font-semibold mb-1">Basic Pay (INR) *</label><input type="number" min={0} required value={salForm.basic_inr} onChange={(e) => setSalForm({ ...salForm, basic_inr: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div>
              <div><label className="block font-semibold mb-1">HRA (INR)</label><input type="number" min={0} value={salForm.hra_inr} onChange={(e) => setSalForm({ ...salForm, hra_inr: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div>
              <div><label className="block font-semibold mb-1">DA (INR)</label><input type="number" min={0} value={salForm.da_inr} onChange={(e) => setSalForm({ ...salForm, da_inr: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div>
              <div><label className="block font-semibold mb-1">Conveyance & Allowance (INR)</label><input type="number" min={0} value={salForm.ta_inr} onChange={(e) => setSalForm({ ...salForm, ta_inr: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div>
              <div><label className="block font-semibold mb-1">Monthly TDS Deduction (INR)</label><input type="number" min={0} value={salForm.tds_inr} onChange={(e) => setSalForm({ ...salForm, tds_inr: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div>
              <div>
                <label className="block font-semibold mb-1">Payment Mode</label>
                <select value={salForm.payment_mode} onChange={(e) => setSalForm({ ...salForm, payment_mode: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl">
                  <option value="bank_transfer">Bank Transfer (NEFT/IMPS)</option>
                  <option value="cheque">Cheque</option>
                  <option value="cash">Cash</option>
                </select>
              </div>
            </div>
            <div className="flex flex-wrap gap-4 pt-1">
              <label className="flex items-center gap-1.5 font-semibold"><input type="checkbox" checked={salForm.pf_applicable} onChange={(e) => setSalForm({ ...salForm, pf_applicable: e.target.checked })} /> EPF Applicable</label>
              <label className="flex items-center gap-1.5 font-semibold"><input type="checkbox" checked={salForm.esic_applicable} onChange={(e) => setSalForm({ ...salForm, esic_applicable: e.target.checked })} /> ESIC Applicable</label>
              <label className="flex items-center gap-1.5 font-semibold"><input type="checkbox" checked={salForm.pt_applicable} onChange={(e) => setSalForm({ ...salForm, pt_applicable: e.target.checked })} /> Prof Tax (PT)</label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAssignModal(null)} className="px-4 py-2 rounded-xl border border-slate-200">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#2158E0] text-white font-semibold cursor-pointer">Save Salary Package</button>
            </div>
          </form>
        </div>
      )}

      {compOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleSaveComponent} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-3 text-xs shadow-xl">
            <h2 className="text-base font-bold text-[#141A2E]">Add Salary Component</h2>
            <div><label className="block font-semibold mb-1">Component Name *</label><input required value={compForm.name} onChange={(e) => setCompForm({ ...compForm, name: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="block font-semibold mb-1">Code *</label><input required value={compForm.code} onChange={(e) => setCompForm({ ...compForm, code: e.target.value.toUpperCase() })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div>
              <div>
                <label className="block font-semibold mb-1">Type</label>
                <select value={compForm.component_type} onChange={(e) => setCompForm({ ...compForm, component_type: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl">
                  <option value="earning">Earning</option>
                  <option value="deduction">Deduction</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCompOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#2158E0] text-white font-semibold cursor-pointer">Create Component</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
