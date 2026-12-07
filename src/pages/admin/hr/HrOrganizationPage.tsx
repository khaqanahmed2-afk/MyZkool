import React, { useEffect, useState } from "react";
import { Building2, Briefcase, Plus, Pencil, Trash2, Users, Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import { hrRequest } from "../../../lib/hrApi";
import type { HrDepartment, HrDesignation, HrStaffCategory, HrStaffRecord } from "../../../types/hr";
import { HrPageHeader } from "../../../components/admin/hr/HrPageHeader";

const CATEGORY_OPTIONS: { value: HrStaffCategory; label: string }[] = [
  { value: "teaching", label: "Teaching" },
  { value: "administrative", label: "Administrative" },
  { value: "non_teaching", label: "Non-Teaching" },
  { value: "transport", label: "Transport & Fleet" },
  { value: "support", label: "Support & Security" },
];

const ERP_ROLES = [
  { value: "teacher", label: "Teacher" },
  { value: "accountant", label: "Accountant" },
  { value: "admin", label: "School Admin / VP" },
  { value: "exam_controller", label: "Exam Controller" },
  { value: "driver", label: "Driver / Transport" },
];

export default function HrOrganizationPage() {
  const [tab, setTab] = useState<"departments" | "designations">("departments");
  const [departments, setDepartments] = useState<HrDepartment[]>([]);
  const [designations, setDesignations] = useState<HrDesignation[]>([]);
  const [staffList, setStaffList] = useState<HrStaffRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Department modal state
  const [deptModalOpen, setDeptModalOpen] = useState(false);
  const [editingDept, setEditingDept] = useState<HrDepartment | null>(null);
  const [deptForm, setDeptForm] = useState({
    name: "",
    code: "",
    category: "teaching" as HrStaffCategory,
    head_staff_id: "",
    description: "",
    sort_order: 10,
    is_active: true,
  });

  // Designation modal state
  const [desigModalOpen, setDesigModalOpen] = useState(false);
  const [editingDesig, setEditingDesig] = useState<HrDesignation | null>(null);
  const [desigForm, setDesigForm] = useState({
    title: "",
    code: "",
    department_id: "",
    staff_category: "teaching" as HrStaffCategory,
    level_order: 10,
    default_erp_role: "teacher",
    description: "",
    is_active: true,
  });

  const [saving, setSaving] = useState(false);

  async function loadAll() {
    setLoading(true);
    setError(null);
    try {
      const [depts, desigs, staff] = await Promise.all([
        hrRequest<HrDepartment[]>("/departments"),
        hrRequest<HrDesignation[]>("/designations"),
        hrRequest<HrStaffRecord[]>("/staff"),
      ]);
      setDepartments(depts || []);
      setDesignations(desigs || []);
      setStaffList(staff || []);
    } catch (e: any) {
      setError(e.message || "Failed to load organization structure.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  function openNewDept() {
    setEditingDept(null);
    setDeptForm({ name: "", code: "", category: "teaching", head_staff_id: "", description: "", sort_order: 10, is_active: true });
    setDeptModalOpen(true);
  }

  function openEditDept(d: HrDepartment) {
    setEditingDept(d);
    setDeptForm({
      name: d.name,
      code: d.code || "",
      category: d.category,
      head_staff_id: d.head_staff_id || "",
      description: d.description || "",
      sort_order: d.sort_order ?? 10,
      is_active: d.is_active,
    });
    setDeptModalOpen(true);
  }

  async function handleSaveDept(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload = { ...deptForm, head_staff_id: deptForm.head_staff_id || null };
      if (editingDept) {
        await hrRequest(`/departments/${editingDept.id}`, { method: "PUT", body: payload });
        setSuccess("Department updated.");
      } else {
        await hrRequest("/departments", { method: "POST", body: payload });
        setSuccess("Department created.");
      }
      setDeptModalOpen(false);
      await loadAll();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteDept(d: HrDepartment) {
    if (!confirm(`Delete department "${d.name}"?`)) return;
    try {
      await hrRequest(`/departments/${d.id}`, { method: "DELETE" });
      setSuccess("Department deleted.");
      await loadAll();
    } catch (e: any) {
      setError(e.message);
    }
  }

  function openNewDesig() {
    setEditingDesig(null);
    setDesigForm({
      title: "",
      code: "",
      department_id: "",
      staff_category: "teaching",
      level_order: 10,
      default_erp_role: "teacher",
      description: "",
      is_active: true,
    });
    setDesigModalOpen(true);
  }

  function openEditDesig(d: HrDesignation) {
    setEditingDesig(d);
    setDesigForm({
      title: d.title,
      code: d.code || "",
      department_id: d.department_id || "",
      staff_category: d.staff_category,
      level_order: d.level_order ?? 10,
      default_erp_role: d.default_erp_role || "teacher",
      description: d.description || "",
      is_active: d.is_active,
    });
    setDesigModalOpen(true);
  }

  async function handleSaveDesig(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload = { ...desigForm, department_id: desigForm.department_id || null };
      if (editingDesig) {
        await hrRequest(`/designations/${editingDesig.id}`, { method: "PUT", body: payload });
        setSuccess("Designation updated.");
      } else {
        await hrRequest("/designations", { method: "POST", body: payload });
        setSuccess("Designation created.");
      }
      setDesigModalOpen(false);
      await loadAll();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteDesig(d: HrDesignation) {
    if (!confirm(`Delete designation "${d.title}"?`)) return;
    try {
      await hrRequest(`/designations/${d.id}`, { method: "DELETE" });
      setSuccess("Designation deleted.");
      await loadAll();
    } catch (e: any) {
      setError(e.message);
    }
  }

  return (
    <div className="max-w-7xl mx-auto pb-12">
      <HrPageHeader
        title="Departments & Designations"
        subtitle="Configure school departments, reporting hierarchy, and job titles across teaching & non-teaching staff."
        breadcrumb="Departments & Designations"
        actions={
          <button
            onClick={() => (tab === "departments" ? openNewDept() : openNewDesig())}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#2158E0] text-white text-xs font-semibold rounded-xl hover:bg-[#1a49c0] transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {tab === "departments" ? "Add Department" : "Add Designation"}
          </button>
        }
      />

      {error && (
        <div className="mb-4 flex items-center gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="mb-4 flex items-center gap-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-medium">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex items-center gap-2 mb-5">
        <button
          onClick={() => setTab("departments")}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
            tab === "departments" ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
          }`}
        >
          <Building2 className="w-4 h-4" />
          Departments ({departments.length})
        </button>
        <button
          onClick={() => setTab("designations")}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
            tab === "designations" ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
          }`}
        >
          <Briefcase className="w-4 h-4" />
          Designations ({designations.length})
        </button>
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-12 text-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#2158E0] mx-auto mb-2" />
          <p className="text-xs text-[#5B6478]">Loading organization structure...</p>
        </div>
      ) : tab === "departments" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {departments.map((d) => (
            <div key={d.id} className="bg-white rounded-2xl border border-[#E6EAF3] p-5 flex flex-col justify-between shadow-2xs">
              <div>
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div>
                    <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-blue-50 text-[#2158E0] mb-1.5">
                      {d.category.replace("_", " ")}
                    </span>
                    <h3 className="text-base font-bold text-[#141A2E]">{d.name}</h3>
                    {d.code && <p className="text-xs text-slate-400 font-mono">Code: {d.code}</p>}
                  </div>
                  <div className="flex items-center gap-1">
                    <button onClick={() => openEditDept(d)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer" title="Edit">
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => handleDeleteDept(d)} className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-500 cursor-pointer" title="Delete">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                {d.description && <p className="text-xs text-[#5B6478] line-clamp-2 mt-1">{d.description}</p>}
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="text-slate-500">
                  HOD: <strong className="text-slate-700">{d.head_staff_name || "Not assigned"}</strong>
                </span>
                <span className="inline-flex items-center gap-1 font-semibold text-[#141A2E] bg-slate-100 px-2.5 py-0.5 rounded-full">
                  <Users className="w-3 h-3" /> {d.staff_count || 0}
                </span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-[#E6EAF3] text-[#5B6478] uppercase text-[11px]">
              <tr>
                <th className="px-4 py-3 font-semibold">Designation Title</th>
                <th className="px-4 py-3 font-semibold">Code</th>
                <th className="px-4 py-3 font-semibold">Department</th>
                <th className="px-4 py-3 font-semibold">Category</th>
                <th className="px-4 py-3 font-semibold">Default ERP Role</th>
                <th className="px-4 py-3 font-semibold text-right">Active Staff</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {designations.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-semibold text-[#141A2E]">{d.title}</td>
                  <td className="px-4 py-3 font-mono text-slate-500">{d.code || "—"}</td>
                  <td className="px-4 py-3 text-slate-600">{d.department_name || "All Departments"}</td>
                  <td className="px-4 py-3 capitalize text-slate-600">{d.staff_category.replace("_", " ")}</td>
                  <td className="px-4 py-3 capitalize text-slate-700 font-medium">{(d.default_erp_role || "teacher").replace("_", " ")}</td>
                  <td className="px-4 py-3 text-right font-semibold">{d.staff_count || 0}</td>
                  <td className="px-4 py-3 text-right">
                    <button onClick={() => openEditDesig(d)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer mr-1">
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => handleDeleteDesig(d)} className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-500 cursor-pointer">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Department Modal */}
      {deptModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleSaveDept} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <h2 className="text-base font-bold text-[#141A2E]">{editingDept ? "Edit Department" : "New Department"}</h2>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Department Name *</label>
                <input required value={deptForm.name} onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Code</label>
                  <input value={deptForm.code} onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" placeholder="e.g. SCI" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Category</label>
                  <select value={deptForm.category} onChange={(e) => setDeptForm({ ...deptForm, category: e.target.value as HrStaffCategory })} className="w-full px-3 py-2 border border-slate-200 rounded-xl">
                    {CATEGORY_OPTIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Head of Department (HOD)</label>
                <select value={deptForm.head_staff_id} onChange={(e) => setDeptForm({ ...deptForm, head_staff_id: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl">
                  <option value="">None selected</option>
                  {staffList.map((s) => <option key={s.id} value={s.id}>{s.full_name} ({s.employee_code || s.role})</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Description</label>
                <textarea rows={2} value={deptForm.description} onChange={(e) => setDeptForm({ ...deptForm, description: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setDeptModalOpen(false)} className="px-4 py-2 text-xs font-semibold rounded-xl border border-slate-200">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold rounded-xl bg-[#2158E0] text-white">
                {saving ? "Saving..." : "Save Department"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Designation Modal */}
      {desigModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleSaveDesig} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <h2 className="text-base font-bold text-[#141A2E]">{editingDesig ? "Edit Designation" : "New Designation"}</h2>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Designation Title *</label>
                <input required value={desigForm.title} onChange={(e) => setDesigForm({ ...desigForm, title: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Code</label>
                  <input value={desigForm.code} onChange={(e) => setDesigForm({ ...desigForm, code: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Category</label>
                  <select value={desigForm.staff_category} onChange={(e) => setDesigForm({ ...desigForm, staff_category: e.target.value as HrStaffCategory })} className="w-full px-3 py-2 border border-slate-200 rounded-xl">
                    {CATEGORY_OPTIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Department</label>
                  <select value={desigForm.department_id} onChange={(e) => setDesigForm({ ...desigForm, department_id: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl">
                    <option value="">Any Department</option>
                    {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Default ERP Role</label>
                  <select value={desigForm.default_erp_role} onChange={(e) => setDesigForm({ ...desigForm, default_erp_role: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl">
                    {ERP_ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                  </select>
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setDesigModalOpen(false)} className="px-4 py-2 text-xs font-semibold rounded-xl border border-slate-200">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold rounded-xl bg-[#2158E0] text-white">
                {saving ? "Saving..." : "Save Designation"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
