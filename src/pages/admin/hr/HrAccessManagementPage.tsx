import React, { useEffect, useState } from "react";
import { ShieldCheck, ShieldOff, Mail, Loader2, CheckCircle2, AlertCircle, Settings2 } from "lucide-react";
import { hrRequest } from "../../../lib/hrApi";
import { HrPageHeader } from "../../../components/admin/hr/HrPageHeader";

const ERP_ROLE_OPTIONS = [
  { value: "teacher", label: "Teacher (Academics & Marks)" },
  { value: "accountant", label: "Accountant (Fees & Payroll)" },
  { value: "exam_controller", label: "Exam Controller" },
  { value: "admin", label: "School Admin / Vice Principal" },
  { value: "driver", label: "Driver / Transport Crew" },
];

const EXTRA_PERMISSION_OPTIONS = [
  { key: "students.write", label: "Manage Student Admissions" },
  { key: "fees.collect", label: "Collect Tuition Fees" },
  { key: "academics.timetable.manage", label: "Manage Timetables" },
  { key: "exams.results.publish", label: "Publish Exam Results" },
  { key: "hr.attendance.manage", label: "Mark Staff Attendance" },
  { key: "hr.leaves.approve", label: "Approve Staff Leaves" },
  { key: "hr.payroll.read", label: "View Payroll" },
  { key: "hr.payroll.manage", label: "Run Monthly Payroll" },
  { key: "hr.sensitive.view", label: "View Statutory/Bank PII" },
];

export default function HrAccessManagementPage() {
  const [staffAccess, setStaffAccess] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [editing, setEditing] = useState<any | null>(null);
  const [form, setForm] = useState({ email: "", erp_role: "teacher", extra_permissions: [] as string[], active: true });
  const [saving, setSaving] = useState(false);

  async function loadData() {
    setLoading(true);
    try {
      const res = await hrRequest<{ staffAccess: any[] }>("/access");
      setStaffAccess(res.staffAccess || []);
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  function openProvisionModal(row: any) {
    setEditing(row);
    setForm({
      email: row.email || "",
      erp_role: row.erp_role || "teacher",
      extra_permissions: Array.isArray(row.extra_permissions) ? row.extra_permissions : [],
      active: true,
    });
  }

  function togglePerm(perm: string) {
    setForm((prev) => ({
      ...prev,
      extra_permissions: prev.extra_permissions.includes(perm)
        ? prev.extra_permissions.filter((p) => p !== perm)
        : [...prev.extra_permissions, perm],
    }));
  }

  async function handleSaveAccess(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setMsg(null);
    try {
      const res = await hrRequest<{ status: string; linked: boolean }>("/access/grant", {
        method: "POST",
        body: {
          staff_id: editing.staff_id,
          email: form.email,
          erp_role: form.erp_role,
          extra_permissions: form.extra_permissions,
          active: form.active,
        },
      });
      setMsg({
        type: "ok",
        text: res.linked
          ? `ERP access updated for ${editing.full_name} (${form.erp_role}).`
          : `Portal invitation created for ${form.email}. Access auto-links on login/signup.`,
      });
      setEditing(null);
      await loadData();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    } finally {
      setSaving(false);
    }
  }

  async function handleRevoke(row: any) {
    if (!confirm(`Revoke ERP portal access for ${row.full_name}?`)) return;
    try {
      await hrRequest("/access/revoke", { method: "POST", body: { staff_id: row.staff_id } });
      setMsg({ type: "ok", text: `ERP access revoked for ${row.full_name}.` });
      await loadData();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    }
  }

  return (
    <div className="max-w-7xl mx-auto pb-12">
      <HrPageHeader
        title="Staff ERP Access & Permissions"
        subtitle="Provision school portal login access, assign RBAC roles, and customize module permissions per staff member."
        breadcrumb="Access Management"
      />

      {msg && (
        <div className={`mb-4 flex items-center gap-2 p-3 rounded-xl text-xs font-medium border ${msg.type === "ok" ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-rose-50 border-rose-200 text-rose-700"}`}>
          {msg.type === "ok" ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{msg.text}</span>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-[#E6EAF3] overflow-hidden shadow-2xs">
        {loading ? (
          <div className="p-12 text-center"><Loader2 className="w-6 h-6 animate-spin text-[#2158E0] mx-auto" /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-[#E6EAF3] text-[#5B6478] uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Staff Member</th>
                  <th className="px-4 py-3 font-semibold">Department</th>
                  <th className="px-4 py-3 font-semibold">Login Email</th>
                  <th className="px-4 py-3 font-semibold">ERP Role</th>
                  <th className="px-4 py-3 font-semibold">Extra Permissions</th>
                  <th className="px-4 py-3 font-semibold">Portal Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staffAccess.map((row) => (
                  <tr key={row.staff_id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-bold text-[#141A2E]">{row.full_name}</div>
                      <div className="text-[11px] text-slate-400">{row.employee_code || row.designation || row.staff_role}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{row.department_name || "—"}</td>
                    <td className="px-4 py-3 text-slate-700">{row.email || <span className="text-slate-400">Not set</span>}</td>
                    <td className="px-4 py-3 capitalize font-semibold text-indigo-700">{row.erp_role.replace("_", " ")}</td>
                    <td className="px-4 py-3">
                      {row.extra_permissions?.length > 0 ? (
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">+{row.extra_permissions.length} custom</span>
                      ) : (
                        <span className="text-slate-400">Role Default</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {row.user_id && row.portal_access_enabled ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <ShieldCheck className="w-3 h-3" /> Active User
                        </span>
                      ) : row.invitation?.status === "pending" ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                          <Mail className="w-3 h-3" /> Invited
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500">
                          Disabled
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                      <button
                        onClick={() => openProvisionModal(row)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#2158E0] text-white font-semibold cursor-pointer"
                      >
                        <Settings2 className="w-3 h-3" /> Configure
                      </button>
                      {(row.portal_access_enabled || row.invitation?.status === "pending") && (
                        <button
                          onClick={() => handleRevoke(row)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 font-semibold cursor-pointer"
                        >
                          <ShieldOff className="w-3 h-3" /> Revoke
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleSaveAccess} className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl text-xs">
            <h2 className="text-base font-bold text-[#141A2E]">Configure ERP Access — {editing.full_name}</h2>
            <div>
              <label className="block font-semibold mb-1">Work Email (Used to sign in to MyZkool) *</label>
              <input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Primary ERP Role</label>
              <select value={form.erp_role} onChange={(e) => setForm({ ...form, erp_role: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl">
                {ERP_ROLE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-2">Granular Extra Permissions</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto p-3 rounded-xl bg-slate-50 border border-slate-200">
                {EXTRA_PERMISSION_OPTIONS.map((p) => (
                  <label key={p.key} className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={form.extra_permissions.includes(p.key)} onChange={() => togglePerm(p.key)} />
                    <span>{p.label}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 rounded-xl border border-slate-200 font-semibold">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-[#2158E0] text-white font-semibold cursor-pointer">
                {saving ? "Saving..." : "Grant / Save Access"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
