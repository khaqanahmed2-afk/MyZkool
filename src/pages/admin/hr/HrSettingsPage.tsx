import React, { useEffect, useState } from "react";
import { Save, Loader2, CheckCircle2, AlertCircle, Shield, Clock, IndianRupee, Hash } from "lucide-react";
import { hrRequest } from "../../../lib/hrApi";
import type { HrSettings } from "../../../types/hr";
import { HrPageHeader } from "../../../components/admin/hr/HrPageHeader";

export default function HrSettingsPage() {
  const [settings, setSettings] = useState<HrSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    hrRequest<HrSettings>("/settings")
      .then(setSettings)
      .catch((e) => setMsg({ type: "err", text: e.message }))
      .finally(() => setLoading(false));
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    setMsg(null);
    try {
      const updated = await hrRequest<HrSettings>("/settings", { method: "PUT", body: settings });
      setSettings(updated);
      setMsg({ type: "ok", text: "HR & Payroll policies saved successfully." });
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-5xl mx-auto pb-12">
      <HrPageHeader
        title="HR Settings & Statutory Policies"
        subtitle="Configure employee code sequences, shifts, attendance lock windows, PF/ESIC/PT statutory rates, and payslip branding."
        breadcrumb="HR Settings"
      />

      {msg && (
        <div className={`mb-4 flex items-center gap-2 p-3 rounded-xl text-xs font-medium border ${msg.type === "ok" ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-rose-50 border-rose-200 text-rose-700"}`}>
          {msg.type === "ok" ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{msg.text}</span>
        </div>
      )}

      {loading || !settings ? (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-12 text-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#2158E0] mx-auto" />
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-6">
          {/* Employee Code */}
          <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-[#141A2E]">
              <Hash className="w-4 h-4 text-[#2158E0]" />
              Employee Code Generation
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
              <div>
                <label className="block font-semibold mb-1">Code Prefix</label>
                <input value={settings.employee_code_prefix} onChange={(e) => setSettings({ ...settings, employee_code_prefix: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Next Sequence</label>
                <input type="number" min={1} value={settings.employee_code_next_seq} onChange={(e) => setSettings({ ...settings, employee_code_next_seq: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Zero Padding</label>
                <input type="number" min={2} max={8} value={settings.employee_code_padding} onChange={(e) => setSettings({ ...settings, employee_code_padding: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
              </div>
              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                  <input type="checkbox" checked={settings.auto_generate_employee_code} onChange={(e) => setSettings({ ...settings, auto_generate_employee_code: e.target.checked })} />
                  Auto-generate on Create
                </label>
              </div>
            </div>
          </div>

          {/* Shift & Attendance Rules */}
          <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-[#141A2E]">
              <Clock className="w-4 h-4 text-[#2158E0]" />
              Shift Timings, Attendance & Leaves
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
              <div>
                <label className="block font-semibold mb-1">Default Shift Start</label>
                <input type="time" value={settings.default_shift_start?.slice(0, 5)} onChange={(e) => setSettings({ ...settings, default_shift_start: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Default Shift End</label>
                <input type="time" value={settings.default_shift_end?.slice(0, 5)} onChange={(e) => setSettings({ ...settings, default_shift_end: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Late Grace (Minutes)</label>
                <input type="number" min={0} max={180} value={settings.late_grace_minutes} onChange={(e) => setSettings({ ...settings, late_grace_minutes: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Attendance Lock (Days)</label>
                <input type="number" min={0} max={365} value={settings.attendance_lock_days} onChange={(e) => setSettings({ ...settings, attendance_lock_days: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
              </div>
            </div>
          </div>

          {/* Statutory PF, ESIC, PT, LOP & Payslip */}
          <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-[#141A2E]">
              <IndianRupee className="w-4 h-4 text-[#2158E0]" />
              Payroll & Statutory Compliance (India)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="p-3 bg-slate-50 rounded-xl space-y-2">
                <label className="flex items-center gap-2 font-bold">
                  <input type="checkbox" checked={settings.pf_enabled} onChange={(e) => setSettings({ ...settings, pf_enabled: e.target.checked })} />
                  Enable EPF (Provident Fund)
                </label>
                <div>
                  <label className="block text-slate-500 mb-1">Employee Rate (%)</label>
                  <input type="number" step="0.01" value={settings.pf_employee_rate_bps / 100} onChange={(e) => setSettings({ ...settings, pf_employee_rate_bps: Math.round(Number(e.target.value) * 100) })} className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white" />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">PF Basic Wage Ceiling (INR)</label>
                  <input type="number" value={settings.pf_wage_ceiling_paise / 100} onChange={(e) => setSettings({ ...settings, pf_wage_ceiling_paise: Math.round(Number(e.target.value) * 100) })} className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white" />
                </div>
              </div>

              <div className="p-3 bg-slate-50 rounded-xl space-y-2">
                <label className="flex items-center gap-2 font-bold">
                  <input type="checkbox" checked={settings.esic_enabled} onChange={(e) => setSettings({ ...settings, esic_enabled: e.target.checked })} />
                  Enable ESIC
                </label>
                <div>
                  <label className="block text-slate-500 mb-1">Employee Rate (%)</label>
                  <input type="number" step="0.01" value={settings.esic_employee_rate_bps / 100} onChange={(e) => setSettings({ ...settings, esic_employee_rate_bps: Math.round(Number(e.target.value) * 100) })} className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white" />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">ESIC Gross Ceiling (INR)</label>
                  <input type="number" value={settings.esic_wage_ceiling_paise / 100} onChange={(e) => setSettings({ ...settings, esic_wage_ceiling_paise: Math.round(Number(e.target.value) * 100) })} className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white" />
                </div>
              </div>

              <div className="p-3 bg-slate-50 rounded-xl space-y-2">
                <label className="flex items-center gap-2 font-bold">
                  <input type="checkbox" checked={settings.pt_enabled} onChange={(e) => setSettings({ ...settings, pt_enabled: e.target.checked })} />
                  Enable Professional Tax (PT)
                </label>
                <div>
                  <label className="block text-slate-500 mb-1">Default Monthly PT (INR)</label>
                  <input type="number" value={settings.pt_default_amount_paise / 100} onChange={(e) => setSettings({ ...settings, pt_default_amount_paise: Math.round(Number(e.target.value) * 100) })} className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white" />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">LOP Proration Basis</label>
                  <select value={settings.lop_calculation_mode} onChange={(e) => setSettings({ ...settings, lop_calculation_mode: e.target.value as any })} className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white">
                    <option value="calendar_days">Calendar Days (28-31)</option>
                    <option value="fixed_30">Fixed 30 Days / Month</option>
                    <option value="working_days">Scheduled Working Days</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs pt-2">
              <div>
                <label className="block font-semibold mb-1">Payslip Theme</label>
                <select value={settings.payslip_theme} onChange={(e) => setSettings({ ...settings, payslip_theme: e.target.value as any })} className="w-full px-3 py-2 border border-slate-200 rounded-xl">
                  <option value="classic_blue">MyZkool Classic Blue</option>
                  <option value="mint_pastel">Mint Green</option>
                  <option value="lavender_pastel">Royal Lavender</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Signatory Name (Payslips)</label>
                <input value={settings.authorized_signatory_name || ""} onChange={(e) => setSettings({ ...settings, authorized_signatory_name: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" placeholder="e.g. Dr. Anjali Verma" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Signatory Title</label>
                <input value={settings.authorized_signatory_designation || ""} onChange={(e) => setSettings({ ...settings, authorized_signatory_designation: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button type="submit" disabled={saving} className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#2158E0] text-white text-xs font-semibold rounded-xl hover:bg-[#1a49c0] cursor-pointer">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Save HR Settings
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
