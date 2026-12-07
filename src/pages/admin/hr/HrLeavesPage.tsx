import React, { useEffect, useState } from "react";
import { Plus, Check, X, Loader2, CheckCircle2, AlertCircle, CalendarDays } from "lucide-react";
import { hrRequest } from "../../../lib/hrApi";
import type { HrLeaveBalance, HrLeaveRequest, HrLeaveType, HrStaffRecord } from "../../../types/hr";
import { HrPageHeader } from "../../../components/admin/hr/HrPageHeader";

export default function HrLeavesPage() {
  const [tab, setTab] = useState<"requests" | "balances" | "policies">("requests");
  const [requests, setRequests] = useState<HrLeaveRequest[]>([]);
  const [balances, setBalances] = useState<HrLeaveBalance[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<HrLeaveType[]>([]);
  const [staffList, setStaffList] = useState<HrStaffRecord[]>([]);
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [applyOpen, setApplyOpen] = useState(false);
  const [applyForm, setApplyForm] = useState({
    staff_id: "",
    leave_type_id: "",
    start_date: new Date().toISOString().split("T")[0],
    end_date: new Date().toISOString().split("T")[0],
    is_half_day: false,
    half_day_session: "first_half",
    reason: "",
  });

  const [typeModalOpen, setTypeModalOpen] = useState(false);
  const [typeForm, setTypeForm] = useState({
    name: "",
    code: "",
    annual_quota: 12,
    is_paid: true,
    allow_carry_forward: false,
    max_carry_forward: 0,
    requires_document: false,
  });

  async function loadAll() {
    setLoading(true);
    try {
      const [reqs, bals, types, staff] = await Promise.all([
        hrRequest<HrLeaveRequest[]>("/leaves/requests"),
        hrRequest<HrLeaveBalance[]>(`/leaves/balances?year=${year}`),
        hrRequest<HrLeaveType[]>("/leaves/types"),
        hrRequest<HrStaffRecord[]>("/staff"),
      ]);
      setRequests(reqs || []);
      setBalances(bals || []);
      setLeaveTypes(types || []);
      setStaffList(staff || []);
      if (!applyForm.staff_id && staff?.length) setApplyForm((f) => ({ ...f, staff_id: staff[0].id }));
      if (!applyForm.leave_type_id && types?.length) setApplyForm((f) => ({ ...f, leave_type_id: types[0].id }));
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [year]);

  async function handleApplyLeave(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      await hrRequest("/leaves/requests", {
        method: "POST",
        body: {
          ...applyForm,
          end_date: applyForm.is_half_day ? applyForm.start_date : applyForm.end_date,
        },
      });
      setApplyOpen(false);
      setMsg({ type: "ok", text: "Leave application submitted and balance reserved." });
      loadAll();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    }
  }

  async function handleReview(reqId: string, decision: "approved" | "rejected") {
    try {
      await hrRequest(`/leaves/requests/${reqId}/review`, { method: "PUT", body: { decision } });
      setMsg({
        type: "ok",
        text: `Leave request ${decision}.${decision === "approved" ? " Staff attendance synced to On Leave." : ""}`,
      });
      loadAll();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    }
  }

  async function handleInitBalances() {
    try {
      const res = await hrRequest<{ allocatedRows: number }>("/leaves/balances/initialize", {
        method: "POST",
        body: { year },
      });
      setMsg({ type: "ok", text: `Initialized ${res.allocatedRows} staff leave quota ledger rows for ${year}.` });
      loadAll();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    }
  }

  async function handleSaveLeaveType(e: React.FormEvent) {
    e.preventDefault();
    try {
      await hrRequest("/leaves/types", { method: "POST", body: typeForm });
      setTypeModalOpen(false);
      setTypeForm({ name: "", code: "", annual_quota: 12, is_paid: true, allow_carry_forward: false, max_carry_forward: 0, requires_document: false });
      loadAll();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    }
  }

  return (
    <div className="max-w-7xl mx-auto pb-12">
      <HrPageHeader
        title="Leave Management"
        subtitle="Manage staff leave applications, half-day requests, approval workflow, yearly quotas, and paid/LWP payroll impact."
        breadcrumb="Leave Management"
        actions={
          <>
            <button onClick={handleInitBalances} className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold cursor-pointer">
              Sync {year} Quotas
            </button>
            <button onClick={() => setApplyOpen(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2158E0] text-white text-xs font-semibold cursor-pointer">
              <Plus className="w-4 h-4" /> Apply Leave
            </button>
          </>
        }
      />

      {msg && (
        <div className={`mb-4 flex items-center gap-2 p-3 rounded-xl text-xs font-medium border ${msg.type === "ok" ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-rose-50 border-rose-200 text-rose-700"}`}>
          {msg.type === "ok" ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{msg.text}</span>
        </div>
      )}

      <div className="flex items-center justify-between gap-2 mb-5">
        <div className="flex items-center gap-2">
          {[
            { k: "requests", l: `Leave Requests (${requests.length})` },
            { k: "balances", l: "Staff Leave Balances" },
            { k: "policies", l: "Leave Policies" },
          ].map((t) => (
            <button
              key={t.k}
              onClick={() => setTab(t.k as any)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                tab === t.k ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-600 border-slate-200"
              }`}
            >
              {t.l}
            </button>
          ))}
        </div>
        {tab === "policies" && (
          <button onClick={() => setTypeModalOpen(true)} className="px-3.5 py-2 rounded-xl bg-[#2158E0] text-white text-xs font-semibold cursor-pointer">
            + Add Leave Policy
          </button>
        )}
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-12 text-center"><Loader2 className="w-6 h-6 animate-spin text-[#2158E0] mx-auto" /></div>
      ) : tab === "requests" ? (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-[#E6EAF3] text-[11px]">
              <tr>
                <th className="px-4 py-3">Staff Member</th>
                <th className="px-4 py-3">Leave Type</th>
                <th className="px-4 py-3">Dates & Duration</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {requests.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No leave requests submitted yet.</td></tr>
              ) : (
                requests.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3">
                      <div className="font-bold text-[#141A2E]">{r.staff_name}</div>
                      <div className="text-[11px] text-slate-400">{r.department_name || r.employee_code || "—"}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold text-white" style={{ backgroundColor: r.color_hex || "#2563EB" }}>
                        {r.leave_type_code || r.leave_type_name}
                      </span>
                      <span className="ml-1.5 text-[11px] text-slate-500">{r.is_paid ? "Paid" : "Unpaid (LWP)"}</span>
                    </td>
                    <td className="px-4 py-3 font-medium">
                      {r.start_date} {r.end_date !== r.start_date ? `→ ${r.end_date}` : ""} ({r.total_days}d)
                    </td>
                    <td className="px-4 py-3 max-w-xs truncate">{r.reason}</td>
                    <td className="px-4 py-3 capitalize font-bold">{r.status}</td>
                    <td className="px-4 py-3 text-right space-x-1">
                      {r.status === "pending" && (
                        <>
                          <button onClick={() => handleReview(r.id, "approved")} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer">
                            <Check className="w-3 h-3" /> Approve
                          </button>
                          <button onClick={() => handleReview(r.id, "rejected")} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 text-white font-semibold cursor-pointer">
                            <X className="w-3 h-3" /> Reject
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : tab === "balances" ? (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-[#E6EAF3] text-[11px]">
              <tr>
                <th className="px-4 py-3">Staff</th>
                <th className="px-4 py-3">Leave Type</th>
                <th className="px-4 py-3 text-right">Allocated</th>
                <th className="px-4 py-3 text-right">Used</th>
                <th className="px-4 py-3 text-right">Pending</th>
                <th className="px-4 py-3 text-right">Available</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {balances.map((b: any) => (
                <tr key={b.id}>
                  <td className="px-4 py-3 font-semibold">{b.staff_name || b.staff_id}</td>
                  <td className="px-4 py-3">{b.leave_type_name} ({b.leave_type_code})</td>
                  <td className="px-4 py-3 text-right">{b.allocated}</td>
                  <td className="px-4 py-3 text-right">{b.used}</td>
                  <td className="px-4 py-3 text-right">{b.pending}</td>
                  <td className="px-4 py-3 text-right font-bold text-emerald-700">{b.available}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {leaveTypes.map((lt) => (
            <div key={lt.id} className="bg-white rounded-2xl border border-[#E6EAF3] p-5 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold text-white" style={{ backgroundColor: lt.color_hex }}>
                  {lt.code}
                </span>
                <span className="font-semibold text-slate-500">{lt.is_paid ? "Paid Leave" : "Unpaid (LWP)"}</span>
              </div>
              <h3 className="text-sm font-bold text-[#141A2E]">{lt.name}</h3>
              <p className="text-slate-600">Annual Quota: <strong>{lt.annual_quota} days/year</strong></p>
              <p className="text-slate-400">Carry Forward: {lt.allow_carry_forward ? `Up to ${lt.max_carry_forward}d` : "No"}</p>
            </div>
          ))}
        </div>
      )}

      {applyOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleApplyLeave} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-3 text-xs shadow-xl">
            <h2 className="text-base font-bold text-[#141A2E]">Submit Leave Application</h2>
            <div>
              <label className="block font-semibold mb-1">Staff Member</label>
              <select required value={applyForm.staff_id} onChange={(e) => setApplyForm({ ...applyForm, staff_id: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl">
                {staffList.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Leave Type</label>
              <select required value={applyForm.leave_type_id} onChange={(e) => setApplyForm({ ...applyForm, leave_type_id: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl">
                {leaveTypes.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.code})</option>)}
              </select>
            </div>
            <label className="flex items-center gap-2 font-semibold">
              <input type="checkbox" checked={applyForm.is_half_day} onChange={(e) => setApplyForm({ ...applyForm, is_half_day: e.target.checked })} />
              Half Day Leave (0.5 day)
            </label>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Start Date</label>
                <input type="date" required value={applyForm.start_date} onChange={(e) => setApplyForm({ ...applyForm, start_date: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
              </div>
              {!applyForm.is_half_day && (
                <div>
                  <label className="block font-semibold mb-1">End Date</label>
                  <input type="date" required value={applyForm.end_date} onChange={(e) => setApplyForm({ ...applyForm, end_date: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
                </div>
              )}
            </div>
            <div>
              <label className="block font-semibold mb-1">Reason *</label>
              <textarea required rows={2} value={applyForm.reason} onChange={(e) => setApplyForm({ ...applyForm, reason: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setApplyOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#2158E0] text-white font-semibold cursor-pointer">Submit Leave</button>
            </div>
          </form>
        </div>
      )}

      {typeModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleSaveLeaveType} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-3 text-xs shadow-xl">
            <h2 className="text-base font-bold text-[#141A2E]">Create Leave Type Policy</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Name *</label>
                <input required value={typeForm.name} onChange={(e) => setTypeForm({ ...typeForm, name: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" placeholder="Paternity Leave" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Code *</label>
                <input required value={typeForm.code} onChange={(e) => setTypeForm({ ...typeForm, code: e.target.value.toUpperCase() })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" placeholder="PL" />
              </div>
            </div>
            <div>
              <label className="block font-semibold mb-1">Annual Quota (Days)</label>
              <input type="number" min={0} value={typeForm.annual_quota} onChange={(e) => setTypeForm({ ...typeForm, annual_quota: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <label className="flex items-center gap-2 font-semibold">
              <input type="checkbox" checked={typeForm.is_paid} onChange={(e) => setTypeForm({ ...typeForm, is_paid: e.target.checked })} />
              Paid Leave (Does not deduct LWP)
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setTypeModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200">Cancel</button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#2158E0] text-white font-semibold cursor-pointer">Save Policy</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
