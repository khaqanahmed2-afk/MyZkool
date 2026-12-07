import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  Pencil,
  Loader2,
  Plus,
  Trash2,
  Upload,
  CheckCircle2,
  AlertCircle,
  BookOpen,
} from "lucide-react";
import { hrRequest } from "../../../lib/hrApi";
import { HrPageHeader, formatINR } from "../../../components/admin/hr/HrPageHeader";

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "personal", label: "Personal Details" },
  { key: "employment", label: "Employment" },
  { key: "qualifications", label: "Qualifications" },
  { key: "attendance", label: "Attendance" },
  { key: "leaves", label: "Leaves" },
  { key: "salary", label: "Salary" },
  { key: "documents", label: "Documents" },
  { key: "permissions", label: "Permissions" },
  { key: "activity", label: "Activity Log" },
] as const;

type ProfileTab = (typeof TABS)[number]["key"];

export default function StaffProfilePage() {
  const { staffId } = useParams<{ staffId: string }>();
  const [activeTab, setActiveTab] = useState<ProfileTab>("overview");
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [qualForm, setQualForm] = useState({ degree_name: "", institution: "", board_university: "", passing_year: "" });
  const [expForm, setExpForm] = useState({ organization_name: "", designation: "", from_date: "", to_date: "" });

  async function loadDetail() {
    if (!staffId) return;
    setLoading(true);
    try {
      const res = await hrRequest<any>(`/staff/${staffId}`);
      setDetail(res);
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDetail();
  }, [staffId]);

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !staffId) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        await hrRequest(`/staff/${staffId}/photo`, {
          method: "POST",
          body: { file_name: file.name, mime_type: file.type, base64_content: String(reader.result) },
        });
        setMsg({ type: "ok", text: "Profile photo updated." });
        loadDetail();
      } catch (err: any) {
        setMsg({ type: "err", text: err.message });
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleAddQualification(e: React.FormEvent) {
    e.preventDefault();
    if (!staffId) return;
    try {
      await hrRequest(`/staff/${staffId}/qualifications`, {
        method: "POST",
        body: {
          ...qualForm,
          passing_year: qualForm.passing_year ? Number(qualForm.passing_year) : null,
        },
      });
      setQualForm({ degree_name: "", institution: "", board_university: "", passing_year: "" });
      loadDetail();
    } catch (err: any) {
      setMsg({ type: "err", text: err.message });
    }
  }

  async function handleAddExperience(e: React.FormEvent) {
    e.preventDefault();
    if (!staffId) return;
    try {
      await hrRequest(`/staff/${staffId}/experience`, { method: "POST", body: expForm });
      setExpForm({ organization_name: "", designation: "", from_date: "", to_date: "" });
      loadDetail();
    } catch (err: any) {
      setMsg({ type: "err", text: err.message });
    }
  }

  if (loading || !detail) {
    return (
      <div className="p-12 text-center">
        <Loader2 className="w-6 h-6 animate-spin text-[#2158E0] mx-auto" />
      </div>
    );
  }

  const s = detail.staff;

  return (
    <div className="max-w-7xl mx-auto pb-12">
      <HrPageHeader
        title={s.full_name}
        subtitle={`${s.designation || s.role} • ${s.employee_code || "No Emp Code"} • ${s.department_name || "Unassigned Dept"}`}
        breadcrumb="Staff Profile"
        actions={
          <Link to={`/admin/hr/staff/${s.id}/edit`} className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#2158E0] text-white text-xs font-semibold rounded-xl">
            <Pencil className="w-3.5 h-3.5" /> Edit Staff
          </Link>
        }
      />

      {msg && (
        <div className={`mb-4 flex items-center gap-2 p-3 rounded-xl text-xs font-medium border ${msg.type === "ok" ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-rose-50 border-rose-200 text-rose-700"}`}>
          {msg.type === "ok" ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{msg.text}</span>
        </div>
      )}

      {/* Top Hero Banner */}
      <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          {s.photo_url ? (
            <img src={s.photo_url} alt={s.full_name} className="w-16 h-16 rounded-2xl object-cover border border-slate-200" />
          ) : (
            <div className="w-16 h-16 rounded-2xl bg-blue-50 text-[#2158E0] text-xl font-bold flex items-center justify-center border border-blue-100">
              {(s.first_name?.[0] || "S").toUpperCase()}
            </div>
          )}
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-[#141A2E]">{s.full_name}</h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-50 text-emerald-700 border border-emerald-200">{s.status}</span>
            </div>
            <p className="text-xs text-[#5B6478] mt-0.5">{s.email || "No work email"} • {s.phone || "No mobile"}</p>
            <label className="inline-flex items-center gap-1 mt-2 text-[11px] font-semibold text-[#2158E0] cursor-pointer hover:underline">
              <Upload className="w-3 h-3" /> Change Photo
              <input type="file" accept="image/*" className="hidden" onChange={handlePhotoUpload} />
            </label>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-4 text-xs text-center">
          <div className="p-2.5 bg-slate-50 rounded-xl">
            <div className="text-slate-400">Net Salary</div>
            <div className="font-bold text-[#141A2E]">{detail.currentSalary ? formatINR(detail.currentSalary.net_salary_paise) : "Unset"}</div>
          </div>
          <div className="p-2.5 bg-slate-50 rounded-xl">
            <div className="text-slate-400">Documents</div>
            <div className="font-bold text-[#141A2E]">{detail.documents.length}</div>
          </div>
          <div className="p-2.5 bg-slate-50 rounded-xl">
            <div className="text-slate-400">Portal Access</div>
            <div className="font-bold text-[#141A2E]">{s.portal_access_enabled ? s.erp_role || "Active" : "Disabled"}</div>
          </div>
        </div>
      </div>

      {/* 10-Tab Strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-2 mb-5">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setActiveTab(t.key)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap border cursor-pointer transition ${
              activeTab === t.key ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div className="bg-white rounded-2xl border border-[#E6EAF3] p-6 text-xs">
        {activeTab === "overview" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-2">
              <h3 className="text-sm font-bold text-[#141A2E]">Academic & ERP Responsibilities</h3>
              {(detail.academicAssignments.classTeacherOf.length === 0 && detail.academicAssignments.subjects.length === 0) ? (
                <p className="text-slate-500">No class teacher or subject allocations assigned in Academics module.</p>
              ) : (
                <div className="space-y-2">
                  {detail.academicAssignments.classTeacherOf.map((c: any) => (
                    <div key={c.id} className="p-2.5 rounded-xl bg-blue-50 text-blue-800 flex items-center gap-2">
                      <BookOpen className="w-4 h-4" /> Class Teacher: {c.sections?.classes?.name} {c.sections?.name}
                    </div>
                  ))}
                  {detail.academicAssignments.subjects.map((sub: any) => (
                    <div key={sub.id} className="p-2.5 rounded-xl bg-slate-50 text-slate-700">
                      Subject: <strong>{sub.subjects?.name}</strong> ({sub.sections?.classes?.name} {sub.sections?.name})
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="space-y-2">
              <h3 className="text-sm font-bold text-[#141A2E]">Quick Leave Balances</h3>
              {detail.leaveBalances.length === 0 ? (
                <p className="text-slate-500">No leave balances initialized yet.</p>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {detail.leaveBalances.map((lb: any) => (
                    <div key={lb.id} className="p-3 rounded-xl border border-slate-100 bg-slate-50">
                      <div className="font-bold text-[#141A2E]">{lb.leave_type_name} ({lb.leave_type_code})</div>
                      <div className="text-slate-500 mt-0.5">Available: <strong>{lb.available}</strong> / {lb.allocated}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === "personal" && (
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
            <div><span className="text-slate-400">Gender:</span> <strong className="capitalize">{s.gender || "—"}</strong></div>
            <div><span className="text-slate-400">DOB:</span> <strong>{s.date_of_birth || "—"}</strong></div>
            <div><span className="text-slate-400">Blood Group:</span> <strong>{s.blood_group || "—"}</strong></div>
            <div><span className="text-slate-400">Marital Status:</span> <strong className="capitalize">{s.marital_status || "—"}</strong></div>
            <div><span className="text-slate-400">Emergency Contact:</span> <strong>{s.emergency_contact_name || "—"} ({s.emergency_contact_phone || "—"})</strong></div>
            <div><span className="text-slate-400">Address:</span> <strong>{[s.current_address, s.city, s.state, s.pin_code].filter(Boolean).join(", ") || "—"}</strong></div>
            <div><span className="text-slate-400">Aadhaar (Masked):</span> <strong>{s.aadhaar_last4 || "—"}</strong></div>
            <div><span className="text-slate-400">PAN (Masked):</span> <strong>{s.pan_masked || "—"}</strong></div>
            <div><span className="text-slate-400">Bank (Masked):</span> <strong>{s.bank_account_no_masked || "—"}</strong></div>
          </div>
        )}

        {activeTab === "employment" && (
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
            <div><span className="text-slate-400">Employee Code:</span> <strong>{s.employee_code || "—"}</strong></div>
            <div><span className="text-slate-400">Department:</span> <strong>{s.department_name || "—"}</strong></div>
            <div><span className="text-slate-400">Designation:</span> <strong>{s.designation || s.role}</strong></div>
            <div><span className="text-slate-400">Category:</span> <strong className="capitalize">{s.staff_category || "—"}</strong></div>
            <div><span className="text-slate-400">Employment Type:</span> <strong className="capitalize">{s.employment_type || "—"}</strong></div>
            <div><span className="text-slate-400">Joining Date:</span> <strong>{s.joining_date || "—"}</strong></div>
            <div><span className="text-slate-400">Work Shift:</span> <strong>{s.work_shift || "—"}</strong></div>
            <div><span className="text-slate-400">Reporting Manager:</span> <strong>{s.reporting_manager_name || "—"}</strong></div>
          </div>
        )}

        {activeTab === "qualifications" && (
          <div className="space-y-6">
            <div>
              <h3 className="text-sm font-bold text-[#141A2E] mb-3">Academic Qualifications & Certifications</h3>
              <form onSubmit={handleAddQualification} className="grid grid-cols-1 md:grid-cols-5 gap-2 mb-4">
                <input required placeholder="Degree / Cert (e.g. B.Ed)" value={qualForm.degree_name} onChange={(e) => setQualForm({ ...qualForm, degree_name: e.target.value })} className="px-3 py-2 border border-slate-200 rounded-xl" />
                <input required placeholder="Institution" value={qualForm.institution} onChange={(e) => setQualForm({ ...qualForm, institution: e.target.value })} className="px-3 py-2 border border-slate-200 rounded-xl" />
                <input placeholder="University / Board" value={qualForm.board_university} onChange={(e) => setQualForm({ ...qualForm, board_university: e.target.value })} className="px-3 py-2 border border-slate-200 rounded-xl" />
                <input type="number" placeholder="Passing Year" value={qualForm.passing_year} onChange={(e) => setQualForm({ ...qualForm, passing_year: e.target.value })} className="px-3 py-2 border border-slate-200 rounded-xl" />
                <button type="submit" className="inline-flex items-center justify-center gap-1 px-3 py-2 bg-[#2158E0] text-white rounded-xl font-semibold cursor-pointer">
                  <Plus className="w-3.5 h-3.5" /> Add
                </button>
              </form>
              <div className="space-y-2">
                {detail.qualifications.map((q: any) => (
                  <div key={q.id} className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-100">
                    <div>
                      <strong>{q.degree_name}</strong> — {q.institution} {q.board_university ? `(${q.board_university})` : ""} {q.passing_year ? `• ${q.passing_year}` : ""}
                    </div>
                    <button onClick={async () => { await hrRequest(`/qualifications/${q.id}`, { method: "DELETE" }); loadDetail(); }} className="text-rose-500 p-1 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-sm font-bold text-[#141A2E] mb-3">Prior Employment History</h3>
              <form onSubmit={handleAddExperience} className="grid grid-cols-1 md:grid-cols-5 gap-2 mb-4">
                <input required placeholder="Previous School / Org" value={expForm.organization_name} onChange={(e) => setExpForm({ ...expForm, organization_name: e.target.value })} className="px-3 py-2 border border-slate-200 rounded-xl" />
                <input required placeholder="Designation" value={expForm.designation} onChange={(e) => setExpForm({ ...expForm, designation: e.target.value })} className="px-3 py-2 border border-slate-200 rounded-xl" />
                <input type="date" value={expForm.from_date} onChange={(e) => setExpForm({ ...expForm, from_date: e.target.value })} className="px-3 py-2 border border-slate-200 rounded-xl" />
                <input type="date" value={expForm.to_date} onChange={(e) => setExpForm({ ...expForm, to_date: e.target.value })} className="px-3 py-2 border border-slate-200 rounded-xl" />
                <button type="submit" className="inline-flex items-center justify-center gap-1 px-3 py-2 bg-slate-900 text-white rounded-xl font-semibold cursor-pointer">
                  <Plus className="w-3.5 h-3.5" /> Add
                </button>
              </form>
              <div className="space-y-2">
                {detail.experience.map((ex: any) => (
                  <div key={ex.id} className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-100">
                    <div>
                      <strong>{ex.designation}</strong> at {ex.organization_name} ({ex.from_date || "?"} to {ex.to_date || "Present"})
                    </div>
                    <button onClick={async () => { await hrRequest(`/experience/${ex.id}`, { method: "DELETE" }); loadDetail(); }} className="text-rose-500 p-1 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === "attendance" && (
          <div>
            <h3 className="text-sm font-bold text-[#141A2E] mb-3">Recent Attendance Records (Last 31 Days)</h3>
            {detail.recentAttendance.length === 0 ? (
              <p className="text-slate-500">No attendance marked yet for this staff member.</p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2">
                {detail.recentAttendance.map((a: any) => (
                  <div key={a.id} className="p-2.5 rounded-xl border border-slate-200 bg-slate-50">
                    <div className="font-mono text-[11px] text-slate-500">{a.attendance_date}</div>
                    <div className="font-bold capitalize text-[#141A2E]">{a.status.replace("_", " ")}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === "leaves" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#141A2E]">Leave Entitlements & Balances</h3>
              <Link to="/admin/hr/leaves" className="text-[#2158E0] font-semibold hover:underline">Manage Leaves →</Link>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {detail.leaveBalances.map((lb: any) => (
                <div key={lb.id} className="p-3 rounded-xl border border-slate-200">
                  <div className="font-bold text-[#141A2E]">{lb.leave_type_name}</div>
                  <div className="text-slate-500 mt-1">Allocated: {lb.allocated} • Used: {lb.used} • Pending: {lb.pending} • Available: <strong>{lb.available}</strong></div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === "salary" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#141A2E]">Compensation & Salary History</h3>
              <Link to="/admin/hr/payroll" className="text-[#2158E0] font-semibold hover:underline">Configure in Payroll →</Link>
            </div>
            {detail.currentSalary ? (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-2 md:grid-cols-4 gap-3">
                <div><span className="text-slate-400">Basic Pay:</span> <strong className="block text-sm">{formatINR(detail.currentSalary.basic_pay_paise)}</strong></div>
                <div><span className="text-slate-400">Gross Salary:</span> <strong className="block text-sm">{formatINR(detail.currentSalary.gross_salary_paise)}</strong></div>
                <div><span className="text-slate-400">Deductions:</span> <strong className="block text-sm">{formatINR(detail.currentSalary.total_deductions_paise)}</strong></div>
                <div><span className="text-slate-400">Net Monthly:</span> <strong className="block text-sm text-emerald-700">{formatINR(detail.currentSalary.net_salary_paise)}</strong></div>
              </div>
            ) : (
              <p className="text-slate-500">Salary structure has not been assigned yet.</p>
            )}
          </div>
        )}

        {activeTab === "documents" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#141A2E]">Verified Private Documents</h3>
              <Link to="/admin/hr/documents" className="text-[#2158E0] font-semibold hover:underline">Upload / Manage Documents →</Link>
            </div>
            {detail.documents.length === 0 ? (
              <p className="text-slate-500">No documents uploaded for this staff member.</p>
            ) : (
              <div className="space-y-2">
                {detail.documents.map((d: any) => (
                  <div key={d.id} className="flex items-center justify-between p-3 rounded-xl border border-slate-200">
                    <div>
                      <strong>{d.title}</strong> ({d.doc_type}) • {d.expiry_date ? `Expires ${d.expiry_date}` : "No expiry"}
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-100">{d.verification_status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === "permissions" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#141A2E]">ERP Portal Role & Granular Permissions</h3>
              <Link to="/admin/hr/access" className="text-[#2158E0] font-semibold hover:underline">Manage ERP Access →</Link>
            </div>
            <p>Access Enabled: <strong>{s.portal_access_enabled ? "Yes" : "No"}</strong> • Assigned Role: <strong className="capitalize">{s.erp_role || "None"}</strong></p>
            {Array.isArray(s.extra_permissions) && s.extra_permissions.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {s.extra_permissions.map((p: string) => (
                  <span key={p} className="px-2 py-0.5 bg-indigo-50 text-indigo-700 rounded-md font-mono text-[11px]">{p}</span>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === "activity" && (
          <div className="space-y-2">
            <h3 className="text-sm font-bold text-[#141A2E] mb-2">HR Audit Trail</h3>
            {detail.activityLogs.length === 0 ? (
              <p className="text-slate-500">No audit entries logged yet for this staff record.</p>
            ) : (
              detail.activityLogs.map((log: any) => (
                <div key={log.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between">
                  <span className="font-mono font-semibold">{log.action}</span>
                  <span className="text-slate-400">{new Date(log.created_at).toLocaleString()}</span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
