import React, { useEffect, useState } from "react";
import { Calendar, CheckCircle2, Clock, AlertCircle, Loader2, Save, Plus, Trash2, Check, X } from "lucide-react";
import { hrRequest } from "../../../lib/hrApi";
import type { HrAttendanceCorrection, HrDepartment, HrHoliday } from "../../../types/hr";
import { HrPageHeader } from "../../../components/admin/hr/HrPageHeader";

export default function HrAttendancePage() {
  const [tab, setTab] = useState<"daily" | "monthly" | "corrections" | "holidays">("daily");
  const [date, setDate] = useState(new Date().toISOString().split("T")[0]);
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [year, setYear] = useState(new Date().getFullYear());
  const [deptId, setDeptId] = useState("all");
  const [departments, setDepartments] = useState<HrDepartment[]>([]);

  const [dailyData, setDailyData] = useState<any>(null);
  const [monthlyData, setMonthlyData] = useState<any>(null);
  const [corrections, setCorrections] = useState<HrAttendanceCorrection[]>([]);
  const [holidays, setHolidays] = useState<HrHoliday[]>([]);

  const [holidayForm, setHolidayForm] = useState({ title: "", holiday_date: "", holiday_type: "school" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  async function loadTab() {
    setLoading(true);
    try {
      const depts = await hrRequest<HrDepartment[]>("/departments");
      setDepartments(depts || []);
      if (tab === "daily") {
        const res = await hrRequest<any>(`/attendance?date=${date}&department_id=${deptId}`);
        setDailyData(res);
      } else if (tab === "monthly") {
        const res = await hrRequest<any>(`/attendance/monthly?month=${month}&year=${year}&department_id=${deptId}`);
        setMonthlyData(res);
      } else if (tab === "corrections") {
        setCorrections(await hrRequest<HrAttendanceCorrection[]>("/attendance/corrections"));
      } else {
        setHolidays(await hrRequest<HrHoliday[]>(`/holidays?year=${year}`));
      }
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadTab();
  }, [tab, date, month, year, deptId]);

  function updateRowStatus(staffId: string, status: string) {
    setDailyData((prev: any) => ({
      ...prev,
      staffRows: prev.staffRows.map((r: any) => (r.staff_id === staffId ? { ...r, status } : r)),
    }));
  }

  function markAllPresent() {
    setDailyData((prev: any) => ({
      ...prev,
      staffRows: prev.staffRows.map((r: any) => (r.is_locked ? r : { ...r, status: "present" })),
    }));
  }

  async function handleSaveAttendance() {
    if (!dailyData?.staffRows?.length) return;
    setSaving(true);
    setMsg(null);
    try {
      const res = await hrRequest<{ savedCount: number }>("/attendance", {
        method: "POST",
        body: {
          attendance_date: date,
          entries: dailyData.staffRows.map((r: any) => ({
            staff_id: r.staff_id,
            status: r.status,
            check_in_time: r.check_in_time || null,
            check_out_time: r.check_out_time || null,
            remarks: r.remarks || null,
          })),
        },
      });
      setMsg({ type: "ok", text: `Saved attendance for ${res.savedCount} staff member(s).` });
      await loadTab();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    } finally {
      setSaving(false);
    }
  }

  async function handleCorrectionDecision(id: string, decision: "approved" | "rejected") {
    try {
      await hrRequest(`/attendance/corrections/${id}/review`, { method: "PUT", body: { decision } });
      setMsg({ type: "ok", text: `Correction request ${decision}.` });
      loadTab();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    }
  }

  async function handleAddHoliday(e: React.FormEvent) {
    e.preventDefault();
    try {
      await hrRequest("/holidays", { method: "POST", body: holidayForm });
      setHolidayForm({ title: "", holiday_date: "", holiday_type: "school" });
      loadTab();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    }
  }

  return (
    <div className="max-w-7xl mx-auto pb-12">
      <HrPageHeader
        title="Staff Attendance & Holidays"
        subtitle="Mark daily staff check-ins, inspect monthly attendance registers, approve corrections, and manage school holidays."
        breadcrumb="Attendance"
      />

      {msg && (
        <div className={`mb-4 flex items-center gap-2 p-3 rounded-xl text-xs font-medium border ${msg.type === "ok" ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-rose-50 border-rose-200 text-rose-700"}`}>
          {msg.type === "ok" ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{msg.text}</span>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-2">
          {[
            { k: "daily", l: "Daily Marking" },
            { k: "monthly", l: "Monthly Register" },
            { k: "corrections", l: "Correction Requests" },
            { k: "holidays", l: "Holidays" },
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

        {(tab === "daily" || tab === "monthly") && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select value={deptId} onChange={(e) => setDeptId(e.target.value)} className="px-3 py-2 border border-slate-200 rounded-xl bg-white">
              <option value="all">All Departments</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            {tab === "daily" ? (
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="px-3 py-2 border border-slate-200 rounded-xl bg-white" />
            ) : (
              <>
                <select value={month} onChange={(e) => setMonth(Number(e.target.value))} className="px-3 py-2 border border-slate-200 rounded-xl bg-white">
                  {Array.from({ length: 12 }, (_, i) => (
                    <option key={i + 1} value={i + 1}>{new Date(2026, i, 1).toLocaleString("en-US", { month: "long" })}</option>
                  ))}
                </select>
                <input type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} className="w-24 px-3 py-2 border border-slate-200 rounded-xl bg-white" />
              </>
            )}
          </div>
        )}
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-12 text-center"><Loader2 className="w-6 h-6 animate-spin text-[#2158E0] mx-auto" /></div>
      ) : tab === "daily" && dailyData ? (
        <div className="space-y-4">
          {dailyData.isHoliday && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold flex items-center gap-2">
              <Calendar className="w-4 h-4" /> Holiday Scheduled: {dailyData.holidayTitle}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-[#E6EAF3] text-xs">
            <div className="flex flex-wrap gap-3">
              <span>Total: <strong>{dailyData.summary.total}</strong></span>
              <span className="text-emerald-700">Present: <strong>{dailyData.summary.present}</strong></span>
              <span className="text-amber-700">Late: <strong>{dailyData.summary.late}</strong></span>
              <span className="text-sky-700">Half Day: <strong>{dailyData.summary.half_day}</strong></span>
              <span className="text-purple-700">On Leave: <strong>{dailyData.summary.on_leave}</strong></span>
              <span className="text-rose-700">Absent: <strong>{dailyData.summary.absent}</strong></span>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={markAllPresent} className="px-3 py-1.5 rounded-lg border border-slate-200 font-semibold hover:bg-slate-50 cursor-pointer">
                Mark All Present
              </button>
              <button onClick={handleSaveAttendance} disabled={saving} className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#2158E0] text-white font-semibold cursor-pointer">
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Save Attendance
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#E6EAF3] overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-[#E6EAF3] text-[#5B6478] uppercase text-[11px]">
                <tr>
                  <th className="px-4 py-3">Staff Member</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Attendance Status</th>
                  <th className="px-4 py-3">In / Out Time</th>
                  <th className="px-4 py-3">Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dailyData.staffRows.map((r: any) => (
                  <tr key={r.staff_id}>
                    <td className="px-4 py-3">
                      <div className="font-bold text-[#141A2E]">{r.full_name}</div>
                      <div className="text-[11px] text-slate-400">{r.employee_code || r.designation}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{r.department_name || "—"}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {["present", "absent", "late", "half_day", "on_leave"].map((st) => (
                          <button
                            key={st}
                            type="button"
                            disabled={r.is_locked}
                            onClick={() => updateRowStatus(r.staff_id, st)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold capitalize border cursor-pointer ${
                              r.status === st
                                ? st === "present"
                                  ? "bg-emerald-600 text-white border-emerald-600"
                                  : st === "absent"
                                  ? "bg-rose-600 text-white border-rose-600"
                                  : "bg-[#2158E0] text-white border-[#2158E0]"
                                : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                            }`}
                          >
                            {st.replace("_", " ")}
                          </button>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="time"
                          value={r.check_in_time?.slice(0, 5) || ""}
                          onChange={(e) =>
                            setDailyData((prev: any) => ({
                              ...prev,
                              staffRows: prev.staffRows.map((x: any) => (x.staff_id === r.staff_id ? { ...x, check_in_time: e.target.value } : x)),
                            }))
                          }
                          className="px-2 py-1 border border-slate-200 rounded-lg text-[11px]"
                        />
                        <span>-</span>
                        <input
                          type="time"
                          value={r.check_out_time?.slice(0, 5) || ""}
                          onChange={(e) =>
                            setDailyData((prev: any) => ({
                              ...prev,
                              staffRows: prev.staffRows.map((x: any) => (x.staff_id === r.staff_id ? { ...x, check_out_time: e.target.value } : x)),
                            }))
                          }
                          className="px-2 py-1 border border-slate-200 rounded-lg text-[11px]"
                        />
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <input
                        value={r.remarks || ""}
                        onChange={(e) =>
                          setDailyData((prev: any) => ({
                            ...prev,
                            staffRows: prev.staffRows.map((x: any) => (x.staff_id === r.staff_id ? { ...x, remarks: e.target.value } : x)),
                          }))
                        }
                        placeholder="Optional note"
                        className="w-full px-2.5 py-1 border border-slate-200 rounded-lg text-[11px]"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : tab === "monthly" && monthlyData ? (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-[#E6EAF3] text-[11px]">
              <tr>
                <th className="px-4 py-3 sticky left-0 bg-slate-50">Staff Member</th>
                <th className="px-3 py-3 text-center text-emerald-700">Present</th>
                <th className="px-3 py-3 text-center text-amber-700">Late</th>
                <th className="px-3 py-3 text-center text-sky-700">Half Day</th>
                <th className="px-3 py-3 text-center text-purple-700">Leave</th>
                <th className="px-3 py-3 text-center text-rose-700">Absent</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {monthlyData.staffSummaries.map((s: any) => (
                <tr key={s.staff_id}>
                  <td className="px-4 py-3 font-semibold">{s.full_name} <span className="text-slate-400 font-normal">({s.employee_code || s.designation})</span></td>
                  <td className="px-3 py-3 text-center font-bold text-emerald-700">{s.counts.present}</td>
                  <td className="px-3 py-3 text-center font-bold text-amber-700">{s.counts.late}</td>
                  <td className="px-3 py-3 text-center font-bold text-sky-700">{s.counts.half_day}</td>
                  <td className="px-3 py-3 text-center font-bold text-purple-700">{s.counts.on_leave}</td>
                  <td className="px-3 py-3 text-center font-bold text-rose-700">{s.counts.absent}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : tab === "corrections" ? (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-[#E6EAF3] text-[11px]">
              <tr>
                <th className="px-4 py-3">Staff</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Change</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {corrections.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No attendance correction requests.</td></tr>
              ) : (
                corrections.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-3 font-semibold">{c.staff_name}</td>
                    <td className="px-4 py-3 font-mono">{c.attendance_date}</td>
                    <td className="px-4 py-3 capitalize">{c.previous_status || "unmarked"} → <strong>{c.new_status}</strong></td>
                    <td className="px-4 py-3">{c.reason}</td>
                    <td className="px-4 py-3 capitalize font-bold">{c.status}</td>
                    <td className="px-4 py-3 text-right space-x-1">
                      {c.status === "pending" && (
                        <>
                          <button onClick={() => handleCorrectionDecision(c.id, "approved")} className="p-1.5 rounded-lg bg-emerald-600 text-white cursor-pointer"><Check className="w-3.5 h-3.5" /></button>
                          <button onClick={() => handleCorrectionDecision(c.id, "rejected")} className="p-1.5 rounded-lg bg-rose-600 text-white cursor-pointer"><X className="w-3.5 h-3.5" /></button>
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-4 text-xs">
          <form onSubmit={handleAddHoliday} className="bg-white rounded-2xl border border-[#E6EAF3] p-4 grid grid-cols-1 md:grid-cols-4 gap-3">
            <input required placeholder="Holiday Title (e.g. Diwali)" value={holidayForm.title} onChange={(e) => setHolidayForm({ ...holidayForm, title: e.target.value })} className="px-3 py-2 border border-slate-200 rounded-xl" />
            <input required type="date" value={holidayForm.holiday_date} onChange={(e) => setHolidayForm({ ...holidayForm, holiday_date: e.target.value })} className="px-3 py-2 border border-slate-200 rounded-xl" />
            <select value={holidayForm.holiday_type} onChange={(e) => setHolidayForm({ ...holidayForm, holiday_type: e.target.value })} className="px-3 py-2 border border-slate-200 rounded-xl">
              <option value="national">National Holiday</option>
              <option value="gazetted">Gazetted Holiday</option>
              <option value="school">School Holiday</option>
              <option value="restricted">Restricted</option>
            </select>
            <button type="submit" className="inline-flex items-center justify-center gap-1 px-4 py-2 bg-[#2158E0] text-white font-semibold rounded-xl cursor-pointer">
              <Plus className="w-3.5 h-3.5" /> Add Holiday
            </button>
          </form>

          <div className="bg-white rounded-2xl border border-[#E6EAF3] divide-y divide-slate-100">
            {holidays.length === 0 ? (
              <div className="p-8 text-center text-slate-400">No holidays configured for {year}.</div>
            ) : (
              holidays.map((h) => (
                <div key={h.id} className="p-4 flex items-center justify-between">
                  <div>
                    <div className="font-bold text-[#141A2E]">{h.title}</div>
                    <div className="text-slate-400">{h.holiday_date} • <span className="capitalize">{h.holiday_type}</span></div>
                  </div>
                  <button onClick={async () => { await hrRequest(`/holidays/${h.id}`, { method: "DELETE" }); loadTab(); }} className="text-rose-500 p-1.5 cursor-pointer">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
