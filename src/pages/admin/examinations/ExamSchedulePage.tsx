import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  Calendar,
  Building2,
  UserCheck,
  Plus,
  Trash2,
  Printer,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  X,
} from "lucide-react";
import { academicsRequest } from "../../../lib/academicsApi";
import { examinationsRequest } from "../../../lib/examinationsApi";
import { ExaminationsNavHeader } from "../../../components/admin/examinations/ExaminationsNavHeader";
import { validateExamScheduleConflicts } from "../../../../packages/shared/src/schemas/examinations";
import type { AcademicSessionRecord, AcademicClassRecord, AcademicSubjectRecord, TeacherStaffOption } from "../../../types/academics";
import type { ExamRecord, ExamRoomRecord, ExamScheduleEntryRecord } from "../../../types/examinations";

type ScheduleTab = "datesheet" | "rooms" | "invigilators";

export default function ExamSchedulePage() {
  const [activeTab, setActiveTab] = useState<ScheduleTab>("datesheet");
  const [sessions, setSessions] = useState<AcademicSessionRecord[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [exams, setExams] = useState<ExamRecord[]>([]);
  const [selectedExamId, setSelectedExamId] = useState("");

  const [classes, setClasses] = useState<AcademicClassRecord[]>([]);
  const [subjects, setSubjects] = useState<AcademicSubjectRecord[]>([]);
  const [teachers, setTeachers] = useState<TeacherStaffOption[]>([]);
  const [rooms, setRooms] = useState<ExamRoomRecord[]>([]);
  const [schedule, setSchedule] = useState<ExamScheduleEntryRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Schedule entry form
  const [schClassId, setSchClassId] = useState("");
  const [schSubjectId, setSchSubjectId] = useState("");
  const [schDate, setSchDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [schStart, setSchStart] = useState("09:00");
  const [schEnd, setSchEnd] = useState("12:00");
  const [schRoomId, setSchRoomId] = useState("");
  const [schShift, setSchShift] = useState("Morning");

  // Room form
  const [rName, setRName] = useState("");
  const [rCode, setRCode] = useState("");
  const [rCap, setRCap] = useState(30);
  const [rFloor, setRFloor] = useState("");

  // Invigilator assign
  const [invSchedId, setInvSchedId] = useState("");
  const [invStaffId, setInvStaffId] = useState("");
  const [invRole, setInvRole] = useState<"chief" | "invigilator" | "reliever">("invigilator");

  const showToastMsg = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const loadSessions = useCallback(async () => {
    try {
      const list = await academicsRequest<AcademicSessionRecord[]>("/sessions");
      setSessions(list);
      const cur = list.find((s) => s.is_current || s.status === "active") || list[0];
      if (cur) setSelectedSessionId(cur.id);
      else setLoading(false);
    } catch (err: any) {
      setError(err.message || "Failed to load sessions.");
      setLoading(false);
    }
  }, []);

  const loadWorkspace = useCallback(async (ayId: string) => {
    if (!ayId) return;
    setLoading(true);
    setError(null);
    try {
      const [clsList, subList, tList, rList, exList] = await Promise.all([
        academicsRequest<AcademicClassRecord[]>(`/classes?academicYearId=${encodeURIComponent(ayId)}`),
        academicsRequest<AcademicSubjectRecord[]>(`/subjects?academicYearId=${encodeURIComponent(ayId)}`),
        academicsRequest<TeacherStaffOption[]>("/teachers"),
        examinationsRequest<ExamRoomRecord[]>("/rooms"),
        examinationsRequest<ExamRecord[]>(`/exams?academicYearId=${encodeURIComponent(ayId)}`),
      ]);
      setClasses(clsList);
      setSubjects(subList);
      setTeachers(tList);
      setRooms(rList);
      setExams(exList);

      if (clsList[0] && !schClassId) setSchClassId(clsList[0].id);
      if (subList[0] && !schSubjectId) setSchSubjectId(subList[0].id);
      if (tList[0] && !invStaffId) setInvStaffId(tList[0].id);

      const exId = selectedExamId && exList.some((x) => x.id === selectedExamId) ? selectedExamId : exList[0]?.id || "";
      setSelectedExamId(exId);
      if (exId) {
        const sc = await examinationsRequest<ExamScheduleEntryRecord[]>(`/schedule?examId=${encodeURIComponent(exId)}`);
        setSchedule(sc);
        if (sc[0] && !invSchedId) setInvSchedId(sc[0].id);
      } else {
        setSchedule([]);
      }
    } catch (err: any) {
      setError(err.message || "Failed to load exam schedule.");
    } finally {
      setLoading(false);
    }
  }, [selectedExamId, schClassId, schSubjectId, invStaffId, invSchedId]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (selectedSessionId) loadWorkspace(selectedSessionId);
  }, [selectedSessionId]);

  const handleExamChange = async (exId: string) => {
    setSelectedExamId(exId);
    try {
      const sc = await examinationsRequest<ExamScheduleEntryRecord[]>(`/schedule?examId=${encodeURIComponent(exId)}`);
      setSchedule(sc);
      if (sc[0]) setInvSchedId(sc[0].id);
    } catch (err: any) {
      setError(err.message || "Failed to load exam schedule.");
    }
  };

  const liveConflicts = useMemo(() => {
    if (!schClassId || !schSubjectId || !schDate) return null;
    const matchingExisting = schedule.find((e) => e.class_id === schClassId && e.subject_id === schSubjectId);
    return validateExamScheduleConflicts({
      candidate: {
        id: matchingExisting?.id,
        class_id: schClassId,
        subject_id: schSubjectId,
        exam_date: schDate,
        start_time: schStart,
        end_time: schEnd,
        room_id: schRoomId || null,
      },
      existingEntries: schedule,
    });
  }, [schClassId, schSubjectId, schDate, schStart, schEnd, schRoomId, schedule]);

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExamId || !schClassId || !schSubjectId) return;
    if (liveConflicts && !liveConflicts.valid) {
      setError(liveConflicts.conflicts.map((c) => c.message).join(" "));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await examinationsRequest("/schedule", {
        method: "PUT",
        body: {
          exam_id: selectedExamId,
          class_id: schClassId,
          subject_id: schSubjectId,
          exam_date: schDate,
          start_time: schStart,
          end_time: schEnd,
          shift_name: schShift || null,
          room_id: schRoomId || null,
        },
      });
      showToastMsg("Exam paper scheduled.");
      await handleExamChange(selectedExamId);
    } catch (err: any) {
      setError(err.message || "Failed to save exam schedule.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteSchedule = async (id: string) => {
    setSubmitting(true);
    try {
      await examinationsRequest(`/schedule/${id}`, { method: "DELETE" });
      showToastMsg("Schedule entry removed.");
      await handleExamChange(selectedExamId);
    } catch (err: any) {
      setError(err.message || "Failed to delete entry.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rName.trim()) return;
    setSubmitting(true);
    try {
      await examinationsRequest("/rooms", {
        method: "POST",
        body: {
          name: rName.trim(),
          code: rCode.trim() || null,
          capacity: rCap,
          building_floor: rFloor.trim() || null,
        },
      });
      setRName("");
      setRCode("");
      setRFloor("");
      showToastMsg("Exam hall / room added.");
      await loadWorkspace(selectedSessionId);
    } catch (err: any) {
      setError(err.message || "Failed to create room.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssignInvigilator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invSchedId || !invStaffId) return;
    setSubmitting(true);
    setError(null);
    try {
      await examinationsRequest("/invigilators", {
        method: "POST",
        body: {
          schedule_entry_id: invSchedId,
          staff_id: invStaffId,
          role: invRole,
        },
      });
      showToastMsg("Invigilator assigned.");
      await handleExamChange(selectedExamId);
    } catch (err: any) {
      setError(err.message || "Failed to assign invigilator.");
    } finally {
      setSubmitting(false);
    }
  };

  const tabs = [
    { id: "datesheet", label: "Date Sheet", icon: Calendar, badge: schedule.length },
    { id: "rooms", label: "Rooms & Halls", icon: Building2, badge: rooms.length },
    { id: "invigilators", label: "Invigilators", icon: UserCheck },
  ];

  return (
    <div className="space-y-6 pb-12">
      <div className="print:hidden">
        <ExaminationsNavHeader
          title="Exam Schedule & Invigilation"
          subtitle="Build conflict-free date sheets, allocate examination halls, and assign invigilators."
          sessions={sessions}
          selectedSessionId={selectedSessionId}
          onSessionChange={(id) => setSelectedSessionId(id)}
          tabs={tabs}
          activeTab={activeTab}
          onTabChange={(t) => setActiveTab(t as ScheduleTab)}
          actions={
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#141A2E] bg-white border border-[#E6EAF3] rounded-xl hover:bg-[#F8FAFC]"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Date Sheet
            </button>
          }
        />
      </div>

      {toast && (
        <div className="print:hidden flex items-center gap-2 px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-medium">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {error && (
        <div className="print:hidden flex items-center justify-between gap-2 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-medium">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-[#E6EAF3] p-4 shadow-sm flex flex-wrap items-center gap-4">
        <div>
          <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">Examination</label>
          <select
            value={selectedExamId}
            onChange={(e) => handleExamChange(e.target.value)}
            className="px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC] font-medium min-w-[240px]"
          >
            {exams.length === 0 && <option value="">No examinations found</option>}
            {exams.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.name} ({ex.status})
              </option>
            ))}
          </select>
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-8 text-center text-sm text-[#5B6478]">
          Loading exam schedule...
        </div>
      ) : (
        <>
          {activeTab === "datesheet" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <form
                onSubmit={handleSaveSchedule}
                className="print:hidden bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-4 h-fit"
              >
                <h2 className="text-base font-bold text-[#141A2E]">Schedule Paper</h2>
                {liveConflicts && !liveConflicts.valid && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs space-y-1">
                    <div className="flex items-center gap-1.5 font-bold">
                      <AlertTriangle className="w-4 h-4" />
                      <span>Conflict Detected</span>
                    </div>
                    {liveConflicts.conflicts.map((c, idx) => (
                      <p key={idx}>{c.message}</p>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">Class</label>
                    <select
                      value={schClassId}
                      onChange={(e) => setSchClassId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    >
                      {classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">Subject</label>
                    <select
                      value={schSubjectId}
                      onChange={(e) => setSchSubjectId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    >
                      {subjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1">Exam Date</label>
                  <input
                    type="date"
                    required
                    value={schDate}
                    onChange={(e) => setSchDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">Start Time</label>
                    <input
                      type="time"
                      required
                      value={schStart}
                      onChange={(e) => setSchStart(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">End Time</label>
                    <input
                      type="time"
                      required
                      value={schEnd}
                      onChange={(e) => setSchEnd(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">Exam Hall (Opt.)</label>
                    <select
                      value={schRoomId}
                      onChange={(e) => setSchRoomId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    >
                      <option value="">Unassigned</option>
                      {rooms.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} (Cap {r.capacity})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">Shift</label>
                    <input
                      type="text"
                      value={schShift}
                      onChange={(e) => setSchShift(e.target.value)}
                      placeholder="Morning"
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || !selectedExamId || Boolean(liveConflicts && !liveConflicts.valid)}
                  className="w-full py-2.5 text-sm font-semibold text-white bg-[#2158E0] rounded-xl hover:bg-blue-700 disabled:opacity-50"
                >
                  <Plus className="w-4 h-4 inline mr-1" />
                  Save Date Sheet Entry
                </button>
              </form>

              <div className="lg:col-span-2 bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm overflow-x-auto">
                <h2 className="text-base font-bold text-[#141A2E] mb-4">Examination Date Sheet</h2>
                {schedule.length === 0 ? (
                  <p className="text-sm text-[#5B6478] py-8 text-center">No papers scheduled yet.</p>
                ) : (
                  <table className="w-full text-left border-collapse min-w-[560px]">
                    <thead>
                      <tr className="border-b border-[#E6EAF3] text-xs uppercase text-[#5B6478]">
                        <th className="py-2.5 px-3">Date & Time</th>
                        <th className="py-2.5 px-3">Class</th>
                        <th className="py-2.5 px-3">Subject</th>
                        <th className="py-2.5 px-3">Room</th>
                        <th className="py-2.5 px-3">Invigilators</th>
                        <th className="py-2.5 px-3 print:hidden">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6EAF3] text-sm">
                      {schedule.map((s) => (
                        <tr key={s.id}>
                          <td className="py-2.5 px-3">
                            <p className="font-semibold text-[#141A2E]">{s.exam_date}</p>
                            <p className="text-xs text-[#5B6478]">
                              {s.start_time.slice(0, 5)} – {s.end_time.slice(0, 5)}
                            </p>
                          </td>
                          <td className="py-2.5 px-3 font-medium">{s.class_name}</td>
                          <td className="py-2.5 px-3 font-bold text-[#2158E0]">{s.subject_name}</td>
                          <td className="py-2.5 px-3 text-xs text-[#5B6478]">{s.room_name || "TBD"}</td>
                          <td className="py-2.5 px-3 text-xs text-[#5B6478]">
                            {s.invigilators && s.invigilators.length > 0
                              ? s.invigilators.map((i) => i.staff_name).join(", ")
                              : "None"}
                          </td>
                          <td className="py-2.5 px-3 print:hidden">
                            <button
                              type="button"
                              onClick={() => handleDeleteSchedule(s.id)}
                              className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {activeTab === "rooms" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <form
                onSubmit={handleCreateRoom}
                className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-4 h-fit"
              >
                <h2 className="text-base font-bold text-[#141A2E]">Add Examination Hall / Room</h2>
                <div>
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1">Room / Hall Name</label>
                  <input
                    type="text"
                    required
                    value={rName}
                    onChange={(e) => setRName(e.target.value)}
                    placeholder="e.g. Hall A / Room 102"
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">Code</label>
                    <input
                      type="text"
                      value={rCode}
                      onChange={(e) => setRCode(e.target.value)}
                      placeholder="H-A"
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">Seating Capacity</label>
                    <input
                      type="number"
                      min={1}
                      value={rCap}
                      onChange={(e) => setRCap(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1">Floor / Block</label>
                  <input
                    type="text"
                    value={rFloor}
                    onChange={(e) => setRFloor(e.target.value)}
                    placeholder="e.g. Ground Floor, Main Block"
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 text-sm font-semibold text-white bg-[#2158E0] rounded-xl"
                >
                  Save Room
                </button>
              </form>

              <div className="lg:col-span-2 bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm">
                <h2 className="text-base font-bold text-[#141A2E] mb-4">Exam Rooms ({rooms.length})</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {rooms.map((r) => (
                    <div key={r.id} className="p-4 rounded-xl border border-[#E6EAF3] bg-[#F8FAFC]">
                      <p className="text-sm font-bold text-[#141A2E]">
                        {r.name} {r.code ? `(${r.code})` : ""}
                      </p>
                      <p className="text-xs text-[#5B6478] mt-1">
                        Capacity: {r.capacity} seats {r.building_floor ? `· ${r.building_floor}` : ""}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === "invigilators" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <form
                onSubmit={handleAssignInvigilator}
                className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-4 h-fit"
              >
                <h2 className="text-base font-bold text-[#141A2E]">Assign Invigilation Duty</h2>
                <div>
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1">Scheduled Paper</label>
                  <select
                    required
                    value={invSchedId}
                    onChange={(e) => setInvSchedId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  >
                    <option value="">Select scheduled paper...</option>
                    {schedule.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.exam_date} · {s.class_name} · {s.subject_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1">Staff Member</label>
                  <select
                    required
                    value={invStaffId}
                    onChange={(e) => setInvStaffId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  >
                    {teachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.full_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1">Duty Role</label>
                  <select
                    value={invRole}
                    onChange={(e) => setInvRole(e.target.value as any)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  >
                    <option value="invigilator">Invigilator</option>
                    <option value="chief">Chief Superintendent</option>
                    <option value="reliever">Reliever</option>
                  </select>
                </div>

                <button
                  type="submit"
                  disabled={submitting || !invSchedId}
                  className="w-full py-2.5 text-sm font-semibold text-white bg-[#2158E0] rounded-xl"
                >
                  Assign Duty
                </button>
              </form>

              <div className="lg:col-span-2 bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm">
                <h2 className="text-base font-bold text-[#141A2E] mb-4">Invigilation Roster</h2>
                <div className="space-y-3">
                  {schedule.map((s) => (
                    <div key={s.id} className="p-3.5 rounded-xl border border-[#E6EAF3] bg-[#F8FAFC]">
                      <p className="text-sm font-bold text-[#141A2E]">
                        {s.exam_date} ({s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)}) · {s.class_name} ·{" "}
                        {s.subject_name}
                      </p>
                      <p className="text-xs text-[#5B6478] mt-1">
                        {s.invigilators && s.invigilators.length > 0
                          ? s.invigilators.map((i) => `${i.staff_name} (${i.role})`).join(" · ")
                          : "No invigilators assigned yet."}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
