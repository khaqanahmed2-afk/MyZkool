import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  Check,
  Loader2,
  AlertCircle,
  User,
  Phone,
  Briefcase,
  Landmark,
  GraduationCap,
  IndianRupee,
  Shield,
  FileCheck2,
} from "lucide-react";
import { hrRequest } from "../../../lib/hrApi";
import type { HrDepartment, HrDesignation, HrSalaryStructure, HrStaffRecord } from "../../../types/hr";
import { HrPageHeader, formatINR } from "../../../components/admin/hr/HrPageHeader";

const STEPS = [
  { id: 1, title: "Personal Details", icon: User },
  { id: 2, title: "Contact & Emergency", icon: Phone },
  { id: 3, title: "Employment & Org", icon: Briefcase },
  { id: 4, title: "Statutory & Bank", icon: Landmark },
  { id: 5, title: "Qualifications", icon: GraduationCap },
  { id: 6, title: "Salary Assignment", icon: IndianRupee },
  { id: 7, title: "ERP Portal Access", icon: Shield },
  { id: 8, title: "Review & Save", icon: FileCheck2 },
];

export default function StaffOnboardingWizardPage() {
  const { staffId } = useParams<{ staffId?: string }>();
  const isEdit = Boolean(staffId);
  const navigate = useNavigate();

  const [step, setStep] = useState(1);
  const [departments, setDepartments] = useState<HrDepartment[]>([]);
  const [designations, setDesignations] = useState<HrDesignation[]>([]);
  const [structures, setStructures] = useState<HrSalaryStructure[]>([]);
  const [managers, setManagers] = useState<HrStaffRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState<any>({
    employee_code: "",
    first_name: "",
    middle_name: "",
    last_name: "",
    gender: "female",
    date_of_birth: "",
    blood_group: "",
    marital_status: "married",
    nationality: "Indian",
    email: "",
    personal_email: "",
    phone: "",
    alternate_phone: "",
    emergency_contact_name: "",
    emergency_contact_relation: "",
    emergency_contact_phone: "",
    current_address: "",
    permanent_address: "",
    city: "",
    state: "",
    pin_code: "",
    role: "teacher",
    staff_category: "teaching",
    department_id: "",
    designation_id: "",
    designation: "",
    employment_type: "permanent",
    joining_date: new Date().toISOString().split("T")[0],
    probation_end_date: "",
    reporting_manager_id: "",
    work_shift: "Day Shift (08:00 - 15:00)",
    status: "active",
    aadhaar_number: "",
    pan_number: "",
    uan_number: "",
    pf_account_no: "",
    esic_number: "",
    bank_name: "",
    bank_account_number: "",
    ifsc_code: "",
    bank_branch: "",
    account_holder_name: "",
    tax_regime: "new",
    highest_qualification: "",
    specialization: "",
    experience_years: 0,
    basic_pay_inr: 0,
    salary_structure_id: "",
    portal_access_enabled: false,
    erp_role: "teacher",
    notes: "",
  });

  useEffect(() => {
    async function init() {
      setLoading(true);
      try {
        const [depts, desigs, structs, staffList] = await Promise.all([
          hrRequest<HrDepartment[]>("/departments"),
          hrRequest<HrDesignation[]>("/designations"),
          hrRequest<HrSalaryStructure[]>("/payroll/structures").catch(() => []),
          hrRequest<HrStaffRecord[]>("/staff"),
        ]);
        setDepartments(depts || []);
        setDesignations(desigs || []);
        setStructures(structs || []);
        setManagers(staffList || []);

        if (staffId) {
          const detail = await hrRequest<any>(`/staff/${staffId}`);
          const s = detail.staff;
          setForm((prev: any) => ({
            ...prev,
            ...s,
            department_id: s.department_id || "",
            designation_id: s.designation_id || "",
            reporting_manager_id: s.reporting_manager_id || "",
            basic_pay_inr: detail.currentSalary ? Math.round(detail.currentSalary.basic_pay_paise / 100) : 0,
            salary_structure_id: detail.currentSalary?.structure_id || "",
            erp_role: s.erp_role || (s.role === "accountant" ? "accountant" : "teacher"),
          }));
        }
      } catch (e: any) {
        setError(e.message || "Failed to load wizard metadata.");
      } finally {
        setLoading(false);
      }
    }
    init();
  }, [staffId]);

  function handleDesignationChange(desigId: string) {
    const found = designations.find((d) => d.id === desigId);
    setForm((prev: any) => ({
      ...prev,
      designation_id: desigId,
      designation: found?.title || prev.designation,
      staff_category: found?.staff_category || prev.staff_category,
      department_id: found?.department_id || prev.department_id,
      erp_role: found?.default_erp_role || prev.erp_role,
    }));
  }

  async function handleSubmit() {
    if (!form.first_name?.trim()) {
      setError("First name is required (Step 1).");
      setStep(1);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload = {
        ...form,
        department_id: form.department_id || null,
        designation_id: form.designation_id || null,
        reporting_manager_id: form.reporting_manager_id || null,
        salary_structure_id: form.salary_structure_id || null,
        experience_years: Number(form.experience_years || 0),
        basic_pay_paise: Math.max(0, Math.round(Number(form.basic_pay_inr || 0) * 100)),
      };
      delete payload.basic_pay_inr;

      if (isEdit && staffId) {
        await hrRequest(`/staff/${staffId}`, { method: "PUT", body: payload });
        navigate(`/admin/hr/staff/${staffId}`);
      } else {
        const created = await hrRequest<HrStaffRecord>("/staff", { method: "POST", body: payload });
        navigate(`/admin/hr/staff/${created.id}`);
      }
    } catch (e: any) {
      setError(e.message || "Failed to save staff member.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto p-12 text-center">
        <Loader2 className="w-6 h-6 animate-spin text-[#2158E0] mx-auto" />
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto pb-12">
      <HrPageHeader
        title={isEdit ? "Edit Staff Profile" : "Add Staff Member (8-Step Onboarding)"}
        subtitle="Capture personal, statutory, qualification, compensation, and portal access details."
        breadcrumb={isEdit ? "Edit Staff" : "Add Staff"}
      />

      {error && (
        <div className="mb-4 flex items-center gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Stepper */}
      <div className="bg-white rounded-2xl border border-[#E6EAF3] p-3 mb-6 grid grid-cols-4 md:grid-cols-8 gap-1.5">
        {STEPS.map((st) => {
          const Icon = st.icon;
          const active = step === st.id;
          const done = step > st.id;
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => setStep(st.id)}
              className={`flex flex-col items-center p-2 rounded-xl text-center transition cursor-pointer ${
                active ? "bg-[#2158E0] text-white" : done ? "bg-emerald-50 text-emerald-700" : "text-slate-500 hover:bg-slate-50"
              }`}
            >
              {done ? <Check className="w-4 h-4 mb-1" /> : <Icon className="w-4 h-4 mb-1" />}
              <span className="text-[10px] font-semibold leading-tight">{st.title}</span>
            </button>
          );
        })}
      </div>

      {/* Form Card */}
      <div className="bg-white rounded-2xl border border-[#E6EAF3] p-6 text-xs space-y-5 shadow-2xs">
        {step === 1 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block font-semibold mb-1">First Name *</label>
              <input required value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Middle Name</label>
              <input value={form.middle_name || ""} onChange={(e) => setForm({ ...form, middle_name: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Last Name</label>
              <input value={form.last_name || ""} onChange={(e) => setForm({ ...form, last_name: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Gender</label>
              <select value={form.gender || ""} onChange={(e) => setForm({ ...form, gender: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl">
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Date of Birth</label>
              <input type="date" value={form.date_of_birth || ""} onChange={(e) => setForm({ ...form, date_of_birth: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Blood Group</label>
              <input value={form.blood_group || ""} onChange={(e) => setForm({ ...form, blood_group: e.target.value })} placeholder="e.g. O+" className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block font-semibold mb-1">Official Work Email</label>
              <input type="email" value={form.email || ""} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Mobile Number</label>
              <input value={form.phone || ""} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Emergency Contact Phone</label>
              <input value={form.emergency_contact_phone || ""} onChange={(e) => setForm({ ...form, emergency_contact_phone: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Emergency Contact Name</label>
              <input value={form.emergency_contact_name || ""} onChange={(e) => setForm({ ...form, emergency_contact_name: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold mb-1">Current Address</label>
              <input value={form.current_address || ""} onChange={(e) => setForm({ ...form, current_address: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <div>
              <label className="block font-semibold mb-1">City</label>
              <input value={form.city || ""} onChange={(e) => setForm({ ...form, city: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <div>
              <label className="block font-semibold mb-1">State</label>
              <input value={form.state || ""} onChange={(e) => setForm({ ...form, state: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <div>
              <label className="block font-semibold mb-1">PIN Code</label>
              <input value={form.pin_code || ""} onChange={(e) => setForm({ ...form, pin_code: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block font-semibold mb-1">Employee Code (blank = auto)</label>
              <input value={form.employee_code || ""} onChange={(e) => setForm({ ...form, employee_code: e.target.value })} placeholder="Auto EMP-0001" className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Primary Role *</label>
              <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl">
                <option value="teacher">Teacher / Faculty</option>
                <option value="principal">Principal</option>
                <option value="vice_principal">Vice Principal</option>
                <option value="coordinator">Academic Coordinator</option>
                <option value="accountant">Accountant</option>
                <option value="librarian">Librarian</option>
                <option value="lab_assistant">Lab Assistant</option>
                <option value="clerk">Office Clerk</option>
                <option value="driver">Driver</option>
                <option value="attendant">Attendant</option>
                <option value="security">Security</option>
                <option value="peon">Peon / Support</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Designation Template</label>
              <select value={form.designation_id || ""} onChange={(e) => handleDesignationChange(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-xl">
                <option value="">Custom Designation</option>
                {designations.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Designation Title</label>
              <input value={form.designation || ""} onChange={(e) => setForm({ ...form, designation: e.target.value })} placeholder="e.g. PGT Mathematics" className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Department</label>
              <select value={form.department_id || ""} onChange={(e) => setForm({ ...form, department_id: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl">
                <option value="">Unassigned</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Staff Category</label>
              <select value={form.staff_category} onChange={(e) => setForm({ ...form, staff_category: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl">
                <option value="teaching">Teaching</option>
                <option value="administrative">Administrative</option>
                <option value="non_teaching">Non-Teaching</option>
                <option value="transport">Transport</option>
                <option value="support">Support</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Employment Type</label>
              <select value={form.employment_type} onChange={(e) => setForm({ ...form, employment_type: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl">
                <option value="permanent">Permanent</option>
                <option value="probation">Probation</option>
                <option value="contract">Contractual</option>
                <option value="visiting">Visiting</option>
                <option value="part_time">Part-Time</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Joining Date</label>
              <input type="date" value={form.joining_date || ""} onChange={(e) => setForm({ ...form, joining_date: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Reporting Manager</label>
              <select value={form.reporting_manager_id || ""} onChange={(e) => setForm({ ...form, reporting_manager_id: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl">
                <option value="">None</option>
                {managers.filter((m) => m.id !== staffId).map((m) => <option key={m.id} value={m.id}>{m.full_name}</option>)}
              </select>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block font-semibold mb-1">Aadhaar Number (Stored Masked Last-4)</label>
              <input value={form.aadhaar_number || ""} onChange={(e) => setForm({ ...form, aadhaar_number: e.target.value })} placeholder="XXXX XXXX 1234" className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <div>
              <label className="block font-semibold mb-1">PAN Number (Masked Storage)</label>
              <input value={form.pan_number || ""} onChange={(e) => setForm({ ...form, pan_number: e.target.value })} placeholder="ABCDE1234F" className="w-full px-3 py-2 border border-slate-200 rounded-xl uppercase" />
            </div>
            <div>
              <label className="block font-semibold mb-1">UAN / EPF Number</label>
              <input value={form.uan_number || ""} onChange={(e) => setForm({ ...form, uan_number: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Bank Name</label>
              <input value={form.bank_name || ""} onChange={(e) => setForm({ ...form, bank_name: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Bank Account No (Masked)</label>
              <input value={form.bank_account_number || ""} onChange={(e) => setForm({ ...form, bank_account_number: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <div>
              <label className="block font-semibold mb-1">IFSC Code</label>
              <input value={form.ifsc_code || ""} onChange={(e) => setForm({ ...form, ifsc_code: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl uppercase" />
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block font-semibold mb-1">Highest Qualification</label>
              <input value={form.highest_qualification || ""} onChange={(e) => setForm({ ...form, highest_qualification: e.target.value })} placeholder="e.g. M.Sc Mathematics, B.Ed" className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Subject Specialization</label>
              <input value={form.specialization || ""} onChange={(e) => setForm({ ...form, specialization: e.target.value })} placeholder="e.g. Physics / Senior Secondary" className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Prior Experience (Years)</label>
              <input type="number" step="0.5" min={0} value={form.experience_years || 0} onChange={(e) => setForm({ ...form, experience_years: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <p className="md:col-span-3 text-slate-500">Additional individual degrees, CTET/TET certificates, and school work histories can be added in the Staff Profile's Qualifications tab.</p>
          </div>
        )}

        {step === 6 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold mb-1">Monthly Basic Pay (INR)</label>
              <input type="number" min={0} value={form.basic_pay_inr} onChange={(e) => setForm({ ...form, basic_pay_inr: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Salary Structure Template (Optional)</label>
              <select value={form.salary_structure_id || ""} onChange={(e) => setForm({ ...form, salary_structure_id: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl">
                <option value="">Custom Basic Pay</option>
                {structures.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <p className="md:col-span-2 text-slate-500">Detailed allowances, PF/ESIC/PT exemptions, and TDS can be configured under Payroll or the Staff Profile's Salary tab.</p>
          </div>
        )}

        {step === 7 && (
          <div className="space-y-4">
            <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
              <input type="checkbox" checked={Boolean(form.portal_access_enabled)} onChange={(e) => setForm({ ...form, portal_access_enabled: e.target.checked })} />
              Enable MyZkool ERP Login & Role Provisioning
            </label>
            {form.portal_access_enabled && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                <div>
                  <label className="block font-semibold mb-1">Login Email *</label>
                  <input type="email" value={form.email || ""} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">ERP Role</label>
                  <select value={form.erp_role} onChange={(e) => setForm({ ...form, erp_role: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl">
                    <option value="teacher">Teacher (Academics & Marks)</option>
                    <option value="accountant">Accountant (Fees & Payroll)</option>
                    <option value="admin">School Admin / Vice Principal</option>
                    <option value="exam_controller">Exam Controller</option>
                    <option value="driver">Driver / Transport App</option>
                  </select>
                </div>
              </div>
            )}
          </div>
        )}

        {step === 8 && (
          <div className="space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
            <h3 className="text-sm font-bold text-[#141A2E]">Confirm Staff Onboarding Details</h3>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-xs">
              <div><span className="text-slate-400">Name:</span> <strong>{[form.first_name, form.middle_name, form.last_name].filter(Boolean).join(" ")}</strong></div>
              <div><span className="text-slate-400">Role / Category:</span> <strong className="capitalize">{form.role} ({form.staff_category})</strong></div>
              <div><span className="text-slate-400">Designation:</span> <strong>{form.designation || "—"}</strong></div>
              <div><span className="text-slate-400">Email / Phone:</span> <strong>{form.email || "—"} / {form.phone || "—"}</strong></div>
              <div><span className="text-slate-400">Joining Date:</span> <strong>{form.joining_date || "—"}</strong></div>
              <div><span className="text-slate-400">Monthly Basic Pay:</span> <strong>{formatINR((form.basic_pay_inr || 0) * 100)}</strong></div>
              <div><span className="text-slate-400">Portal Access:</span> <strong>{form.portal_access_enabled ? `Enabled (${form.erp_role})` : "Disabled"}</strong></div>
            </div>
          </div>
        )}

        {/* Footer buttons */}
        <div className="flex items-center justify-between pt-4 border-t border-slate-100">
          <button
            type="button"
            disabled={step === 1}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="inline-flex items-center gap-1 px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-semibold disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" /> Previous
          </button>

          {step < 8 ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(8, s + 1))}
              className="inline-flex items-center gap-1 px-5 py-2 rounded-xl bg-[#2158E0] text-white font-semibold cursor-pointer"
            >
              Next Step <ChevronRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={handleSubmit}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              {isEdit ? "Update Staff Profile" : "Complete Onboarding"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
