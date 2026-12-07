import React, { useEffect, useState, useRef } from "react";
import { Link } from "react-router-dom";
import ExcelJS from "exceljs";
import {
  UserPlus,
  Search,
  Download,
  Upload,
  Eye,
  Pencil,
  Archive,
  Bus,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Users,
} from "lucide-react";
import { hrDownloadBlob, hrRequest } from "../../../lib/hrApi";
import type { HrDepartment, HrStaffRecord } from "../../../types/hr";
import { HrPageHeader } from "../../../components/admin/hr/HrPageHeader";

const STATUS_BADGE: Record<string, string> = {
  active: "bg-emerald-50 text-emerald-700 border-emerald-200",
  probation: "bg-amber-50 text-amber-700 border-amber-200",
  on_leave: "bg-sky-50 text-sky-700 border-sky-200",
  suspended: "bg-rose-50 text-rose-700 border-rose-200",
  resigned: "bg-slate-100 text-slate-600 border-slate-200",
  terminated: "bg-rose-50 text-rose-700 border-rose-200",
  retired: "bg-slate-100 text-slate-600 border-slate-200",
  inactive: "bg-slate-100 text-slate-500 border-slate-200",
  archived: "bg-slate-100 text-slate-400 border-slate-200",
};

export default function StaffDirectoryPage() {
  const [staff, setStaff] = useState<HrStaffRecord[]>([]);
  const [departments, setDepartments] = useState<HrDepartment[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function loadDirectory() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set("search", search.trim());
      if (deptFilter !== "all") qs.set("department_id", deptFilter);
      if (categoryFilter !== "all") qs.set("staff_category", categoryFilter);
      if (statusFilter !== "all") qs.set("status", statusFilter);
      if (statusFilter === "archived") qs.set("includeArchived", "true");

      const [staffRes, deptRes] = await Promise.all([
        hrRequest<HrStaffRecord[]>(`/staff?${qs.toString()}`),
        hrRequest<HrDepartment[]>("/departments"),
      ]);
      setStaff(staffRes || []);
      setDepartments(deptRes || []);
    } catch (e: any) {
      setMsg({ type: "err", text: e.message || "Failed to load staff directory." });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDirectory();
  }, [deptFilter, categoryFilter, statusFilter]);

  async function handleArchive(st: HrStaffRecord) {
    const reason = prompt(`Enter exit/archive reason for ${st.full_name}:`, "Resigned / Left School");
    if (reason === null) return;
    try {
      await hrRequest(`/staff/${st.id}`, { method: "DELETE", body: { reason } });
      setMsg({ type: "ok", text: `${st.full_name} moved to archived records and ERP access disabled.` });
      loadDirectory();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    }
  }

  async function handleDownloadTemplate() {
    setBusyAction("template");
    try {
      await hrDownloadBlob("/staff/import-template", "myzkool-staff-import-template.xlsx");
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleExcelUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusyAction("import");
    setMsg(null);
    try {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await file.arrayBuffer());
      const ws = wb.getWorksheet("Staff Data") || wb.worksheets[0];
      if (!ws) throw new Error("Worksheet not found in Excel file.");

      const rows: any[] = [];
      ws.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return;
        const vals = row.values as any[];
        const firstName = String(vals[2] || "").trim();
        if (!firstName && !vals[1]) return;
        rows.push({
          _rowNumber: rowNumber,
          employee_code: vals[1] ? String(vals[1]).trim() : undefined,
          first_name: firstName,
          last_name: vals[3] ? String(vals[3]).trim() : undefined,
          email: vals[4] ? String(vals[4]).trim() : undefined,
          phone: vals[5] ? String(vals[5]).trim() : undefined,
          role: vals[6] ? String(vals[6]).trim().toLowerCase() : "teacher",
          staff_category: vals[7] ? String(vals[7]).trim().toLowerCase() : "teaching",
          department_name: vals[8] ? String(vals[8]).trim() : undefined,
          designation: vals[9] ? String(vals[9]).trim() : undefined,
          employment_type: vals[10] ? String(vals[10]).trim().toLowerCase() : "permanent",
          joining_date: vals[11] instanceof Date ? vals[11].toISOString().split("T")[0] : vals[11] ? String(vals[11]).trim() : undefined,
          gender: vals[12] ? String(vals[12]).trim().toLowerCase() : undefined,
          highest_qualification: vals[13] ? String(vals[13]).trim() : undefined,
          basic_pay_inr: vals[14] ? Number(vals[14]) : 0,
        });
      });

      const res = await hrRequest<{ importedCount: number; errors: { row: number; message: string }[] }>("/staff/bulk-import", {
        method: "POST",
        body: { rows },
      });
      setMsg({
        type: res.errors.length > 0 && res.importedCount === 0 ? "err" : "ok",
        text: `Imported ${res.importedCount} staff records.${res.errors.length ? ` ${res.errors.length} row(s) skipped: ${res.errors[0].message}` : ""}`,
      });
      await loadDirectory();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message || "Bulk import failed." });
    } finally {
      setBusyAction(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleSyncTransport() {
    setBusyAction("sync");
    try {
      const res = await hrRequest<{ syncedCount: number }>("/staff/sync-transport", { method: "POST" });
      setMsg({ type: "ok", text: `Synced ${res.syncedCount} transport driver/attendant profile(s) into HR directory.` });
      await loadDirectory();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="max-w-7xl mx-auto pb-12">
      <HrPageHeader
        title="Staff Directory"
        subtitle="Manage all teaching, administrative, accounts, support, and transport personnel across your school."
        breadcrumb="Staff Directory"
        actions={
          <>
            <button
              onClick={handleSyncTransport}
              disabled={busyAction !== null}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-200 text-slate-700 text-xs font-semibold rounded-xl hover:bg-slate-50 cursor-pointer"
            >
              <Bus className="w-3.5 h-3.5" />
              {busyAction === "sync" ? "Syncing..." : "Sync Fleet Crew"}
            </button>
            <button
              onClick={handleDownloadTemplate}
              disabled={busyAction !== null}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-200 text-slate-700 text-xs font-semibold rounded-xl hover:bg-slate-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Import Template
            </button>
            <input ref={fileInputRef} type="file" accept=".xlsx" className="hidden" onChange={handleExcelUpload} />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={busyAction !== null}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-200 text-slate-700 text-xs font-semibold rounded-xl hover:bg-slate-50 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              {busyAction === "import" ? "Importing..." : "Bulk Import (.xlsx)"}
            </button>
            <Link
              to="/admin/hr/staff/new"
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#2158E0] text-white text-xs font-semibold rounded-xl hover:bg-[#1a49c0] shadow-xs"
            >
              <UserPlus className="w-4 h-4" />
              Add Staff
            </Link>
          </>
        }
      />

      {msg && (
        <div className={`mb-4 flex items-center gap-2 p-3 rounded-xl text-xs font-medium border ${msg.type === "ok" ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-rose-50 border-rose-200 text-rose-700"}`}>
          {msg.type === "ok" ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{msg.text}</span>
        </div>
      )}

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-[#E6EAF3] p-4 mb-5 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && loadDirectory()}
            placeholder="Search by name, employee code, email, phone, or designation..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
        </div>
        <select value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)} className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white">
          <option value="all">All Departments</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white">
          <option value="all">All Categories</option>
          <option value="teaching">Teaching</option>
          <option value="administrative">Administrative</option>
          <option value="non_teaching">Non-Teaching</option>
          <option value="transport">Transport</option>
          <option value="support">Support</option>
        </select>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white">
          <option value="all">Active & Probation</option>
          <option value="active">Active</option>
          <option value="probation">Probation</option>
          <option value="on_leave">On Leave</option>
          <option value="archived">Archived</option>
        </select>
        <button onClick={loadDirectory} className="px-4 py-2 bg-slate-900 text-white text-xs font-semibold rounded-xl cursor-pointer">
          Apply
        </button>
      </div>

      {/* Staff Table */}
      <div className="bg-white rounded-2xl border border-[#E6EAF3] overflow-hidden shadow-2xs">
        {loading ? (
          <div className="p-12 text-center">
            <Loader2 className="w-6 h-6 animate-spin text-[#2158E0] mx-auto mb-2" />
            <p className="text-xs text-[#5B6478]">Loading staff directory...</p>
          </div>
        ) : staff.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <Users className="w-10 h-10 text-slate-300 mx-auto" />
            <h3 className="text-sm font-bold text-[#141A2E]">No staff members found</h3>
            <p className="text-xs text-[#5B6478] max-w-sm mx-auto">
              Add your first faculty or administrative staff member via the 8-step wizard or import via Excel.
            </p>
            <Link to="/admin/hr/staff/new" className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#2158E0] text-white text-xs font-semibold rounded-xl">
              <UserPlus className="w-4 h-4" /> Add Staff Member
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-[#E6EAF3] text-[#5B6478] uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Staff Member</th>
                  <th className="px-4 py-3 font-semibold">Emp Code</th>
                  <th className="px-4 py-3 font-semibold">Department & Designation</th>
                  <th className="px-4 py-3 font-semibold">Contact</th>
                  <th className="px-4 py-3 font-semibold">ERP Access</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staff.map((st) => (
                  <tr key={st.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <Link to={`/admin/hr/staff/${st.id}`} className="flex items-center gap-3 group">
                        {st.photo_url ? (
                          <img src={st.photo_url} alt={st.full_name} className="w-9 h-9 rounded-full object-cover border border-slate-200" />
                        ) : (
                          <div className="w-9 h-9 rounded-full bg-blue-50 text-[#2158E0] font-bold flex items-center justify-center border border-blue-100">
                            {(st.first_name?.[0] || "S").toUpperCase()}
                          </div>
                        )}
                        <div>
                          <div className="font-bold text-[#141A2E] group-hover:text-[#2158E0]">{st.full_name}</div>
                          <div className="text-[11px] text-slate-400 capitalize">{st.staff_category?.replace("_", " ") || st.role}</div>
                        </div>
                      </Link>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600">{st.employee_code || "—"}</td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-800">{st.designation || st.role}</div>
                      <div className="text-[11px] text-slate-400">{st.department_name || "Unassigned"}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-slate-700">{st.phone || "—"}</div>
                      <div className="text-[11px] text-slate-400">{st.email || "No email"}</div>
                    </td>
                    <td className="px-4 py-3">
                      {st.portal_access_enabled ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 capitalize">
                          <ShieldCheck className="w-3 h-3" /> {st.erp_role || "Enabled"}
                        </span>
                      ) : (
                        <span className="text-slate-400 text-[11px]">No Login</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border capitalize ${STATUS_BADGE[st.status] || STATUS_BADGE.inactive}`}>
                        {st.status.replace("_", " ")}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <Link to={`/admin/hr/staff/${st.id}`} className="inline-flex p-1.5 rounded-lg hover:bg-slate-100 text-slate-600" title="View 10-Tab Profile">
                        <Eye className="w-3.5 h-3.5" />
                      </Link>
                      <Link to={`/admin/hr/staff/${st.id}/edit`} className="inline-flex p-1.5 rounded-lg hover:bg-slate-100 text-slate-600" title="Edit Wizard">
                        <Pencil className="w-3.5 h-3.5" />
                      </Link>
                      {st.status !== "archived" && (
                        <button onClick={() => handleArchive(st)} className="inline-flex p-1.5 rounded-lg hover:bg-rose-50 text-rose-500 cursor-pointer" title="Archive">
                          <Archive className="w-3.5 h-3.5" />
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
    </div>
  );
}
