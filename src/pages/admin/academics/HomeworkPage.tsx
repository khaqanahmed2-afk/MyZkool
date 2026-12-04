import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  ClipboardList,
  PlusCircle,
  Users,
  BarChart3,
  CheckCircle2,
  AlertCircle,
  Paperclip,
  X,
} from "lucide-react";
import { academicsRequest } from "../../../lib/academicsApi";
import { AcademicsNavHeader } from "../../../components/admin/academics/AcademicsNavHeader";
import type {
  AcademicSessionRecord,
  AcademicClassRecord,
  AcademicSubjectRecord,
  TeacherStaffOption,
  HomeworkRecord,
  HomeworkSubmissionRow,
} from "../../../types/academics";

type HomeworkTab = "all" | "create" | "submissions" | "reports";

export default function HomeworkPage() {
  const [activeTab, setActiveTab] = useState<HomeworkTab>("all");
  const [sessions, setSessions] = useState<AcademicSessionRecord[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>("");
  const [classes, setClasses] = useState<AcademicClassRecord[]>([]);
  const [subjects, setSubjects] = useState<AcademicSubjectRecord[]>([]);
  const [teachers, setTeachers] = useState<TeacherStaffOption[]>([]);
  const [homeworks, setHomeworks] = useState<HomeworkRecord[]>([]);

  const [selectedHomeworkId, setSelectedHomeworkId] = useState<string>("");
  const [roster, setRoster] = useState<HomeworkSubmissionRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Create form
  const [hwTitle, setHwTitle] = useState("");
  const [hwInstructions, setHwInstructions] = useState("");
  const [hwSubjectId, setHwSubjectId] = useState("");
  const [hwStaffId, setHwStaffId] = useState("");
  const [hwAssignDate, setHwAssignDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [hwDueDate, setHwDueDate] = useState(() => new Date(Date.now() + 2 * 86400000).toISOString().split("T")[0]);
  const [hwMode, setHwMode] = useState<"offline" | "online" | "none">("offline");
  const [hwMaxMarks, setHwMaxMarks] = useState<string>("");
  const [selectedTargets, setSelectedTargets] = useState<Array<{ class_id: string; section_id: string }>>([]);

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
      const [clsList, subList, tList, hwList] = await Promise.all([
        academicsRequest<AcademicClassRecord[]>(`/classes?academicYearId=${encodeURIComponent(ayId)}`),
        academicsRequest<AcademicSubjectRecord[]>(`/subjects?academicYearId=${encodeURIComponent(ayId)}`),
        academicsRequest<TeacherStaffOption[]>("/teachers"),
        academicsRequest<HomeworkRecord[]>(`/homework?academicYearId=${encodeURIComponent(ayId)}`),
      ]);
      setClasses(clsList);
      setSubjects(subList);
      setTeachers(tList);
      setHomeworks(hwList);

      if (subList[0] && !hwSubjectId) setHwSubjectId(subList[0].id);
      if (tList[0] && !hwStaffId) setHwStaffId(tList[0].id);
      if (hwList[0] && !selectedHomeworkId) {
        setSelectedHomeworkId(hwList[0].id);
      }
    } catch (err: any) {
      setError(err.message || "Failed to load homework.");
    } finally {
      setLoading(false);
    }
  }, [hwSubjectId, hwStaffId, selectedHomeworkId]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (selectedSessionId) loadWorkspace(selectedSessionId);
  }, [selectedSessionId]);

  const loadRoster = useCallback(async (hwId: string) => {
    if (!hwId) {
      setRoster([]);
      return;
    }
    try {
      const rows = await academicsRequest<HomeworkSubmissionRow[]>(`/homework/${hwId}/submissions`);
      setRoster(rows);
    } catch (err: any) {
      setError(err.message || "Failed to load student submission roster.");
    }
  }, []);

  useEffect(() => {
    if (activeTab === "submissions" && selectedHomeworkId) {
      loadRoster(selectedHomeworkId);
    }
  }, [activeTab, selectedHomeworkId, loadRoster]);

  const allSections = useMemo(
    () =>
      classes.flatMap((c) =>
        (c.sections || []).map((s) => ({
          class_id: c.id,
          section_id: s.id,
          label: `${c.name} - ${s.name}`,
        }))
      ),
    [classes]
  );

  const toggleTargetSection = (class_id: string, section_id: string) => {
    setSelectedTargets((prev) =>
      prev.some((t) => t.section_id === section_id)
        ? prev.filter((t) => t.section_id !== section_id)
        : [...prev, { class_id, section_id }]
    );
  };

  const handleCreateHomework = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSessionId || !hwSubjectId || !hwTitle.trim() || selectedTargets.length === 0) {
      setError("Please fill all required fields and select at least one target class section.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await academicsRequest("/homework", {
        method: "POST",
        body: {
          academic_year_id: selectedSessionId,
          subject_id: hwSubjectId,
          staff_id: hwStaffId || null,
          title: hwTitle.trim(),
          instructions: hwInstructions.trim(),
          assignment_date: hwAssignDate,
          due_date: hwDueDate,
          submission_mode: hwMode,
          max_marks: hwMaxMarks ? Number(hwMaxMarks) : null,
          status: "published",
          targets: selectedTargets,
        },
      });
      setHwTitle("");
      setHwInstructions("");
      setHwMaxMarks("");
      setSelectedTargets([]);
      setActiveTab("all");
      showToastMsg("Homework published.");
      await loadWorkspace(selectedSessionId);
    } catch (err: any) {
      setError(err.message || "Failed to create homework.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (hwId: string, status: "draft" | "published" | "closed" | "archived") => {
    setSubmitting(true);
    try {
      await academicsRequest(`/homework/${hwId}/status`, {
        method: "PATCH",
        body: { status },
      });
      showToastMsg(`Homework marked ${status}.`);
      await loadWorkspace(selectedSessionId);
    } catch (err: any) {
      setError(err.message || "Failed to update homework status.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAttachment = async (hwId: string, file: File | undefined) => {
    if (!file) return;
    setSubmitting(true);
    try {
      const base64Content = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Failed to read file."));
        reader.readAsDataURL(file);
      });
      await academicsRequest(`/homework/${hwId}/attachments`, {
        method: "POST",
        body: {
          fileName: file.name,
          mimeType: file.type || "application/octet-stream",
          base64Content,
        },
      });
      showToastMsg(`Attached "${file.name}".`);
      await loadWorkspace(selectedSessionId);
    } catch (err: any) {
      setError(err.message || "Attachment upload failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const updateRosterRow = (studentId: string, patch: Partial<HomeworkSubmissionRow>) => {
    setRoster((prev) => prev.map((r) => (r.student_id === studentId ? { ...r, ...patch } : r)));
  };

  const handleSaveSubmissions = async () => {
    if (!selectedHomeworkId || roster.length === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      await academicsRequest(`/homework/${selectedHomeworkId}/submissions`, {
        method: "PUT",
        body: {
          entries: roster.map((r) => ({
            student_id: r.student_id,
            student_enrollment_id: r.student_enrollment_id,
            status: r.status,
            marks_obtained: r.marks_obtained,
            feedback: r.feedback || null,
          })),
        },
      });
      showToastMsg("Student submissions saved.");
      await loadWorkspace(selectedSessionId);
    } catch (err: any) {
      setError(err.message || "Failed to save submissions.");
    } finally {
      setSubmitting(false);
    }
  };

  const tabs = [
    { id: "all", label: "All Homework", icon: ClipboardList, badge: homeworks.length },
    { id: "create", label: "Create Homework", icon: PlusCircle },
    { id: "submissions", label: "Submissions", icon: Users },
    { id: "reports", label: "Reports", icon: BarChart3 },
  ];

  return (
    <div className="space-y-6 pb-12">
      <AcademicsNavHeader
        title="Homework Management"
        subtitle="Assign subject homework across sections, manage offline or online submissions, and track completion."
        sessions={sessions}
        selectedSessionId={selectedSessionId}
        onSessionChange={(id) => setSelectedSessionId(id)}
        tabs={tabs}
        activeTab={activeTab}
        onTabChange={(t) => setActiveTab(t as HomeworkTab)}
      />

      {toast && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-medium">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between gap-2 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-medium">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {activeTab === "create" && (
        <form onSubmit={handleCreateHomework} className="bg-white rounded-2xl border border-[#E6EAF3] p-6 shadow-sm space-y-4 max-w-3xl">
          <h2 className="text-base font-bold text-[#141A2E]">Assign New Homework</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#5B6478] mb-1">Homework Title</label>
              <input
                type="text"
                required
                value={hwTitle}
                onChange={(e) => setHwTitle(e.target.value)}
                placeholder="e.g. Chapter 4 Worksheet"
                className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5B6478] mb-1">Subject</label>
              <select
                required
                value={hwSubjectId}
                onChange={(e) => setHwSubjectId(e.target.value)}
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

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#5B6478] mb-1">Assigned Date</label>
              <input
                type="date"
                required
                value={hwAssignDate}
                onChange={(e) => setHwAssignDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5B6478] mb-1">Due Date</label>
              <input
                type="date"
                required
                value={hwDueDate}
                onChange={(e) => setHwDueDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5B6478] mb-1">Submission Mode</label>
              <select
                value={hwMode}
                onChange={(e) => setHwMode(e.target.value as any)}
                className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
              >
                <option value="offline">Offline (Classroom)</option>
                <option value="online">Online</option>
                <option value="none">No Submission Required</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5B6478] mb-1">Max Marks (Opt.)</label>
              <input
                type="number"
                min={0}
                value={hwMaxMarks}
                onChange={(e) => setHwMaxMarks(e.target.value)}
                placeholder="10"
                className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#5B6478] mb-1">Assigned By Teacher</label>
            <select
              value={hwStaffId}
              onChange={(e) => setHwStaffId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
            >
              <option value="">Select teacher...</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.full_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#5B6478] mb-1.5">Target Class Sections</label>
            <div className="flex flex-wrap gap-2">
              {allSections.map((sec) => {
                const checked = selectedTargets.some((t) => t.section_id === sec.section_id);
                return (
                  <button
                    key={sec.section_id}
                    type="button"
                    onClick={() => toggleTargetSection(sec.class_id, sec.section_id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                      checked
                        ? "bg-[#2158E0] border-[#2158E0] text-white"
                        : "bg-[#F8FAFC] border-[#E6EAF3] text-[#5B6478] hover:border-[#2158E0]"
                    }`}
                  >
                    {sec.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#5B6478] mb-1">Instructions</label>
            <textarea
              required
              rows={4}
              value={hwInstructions}
              onChange={(e) => setHwInstructions(e.target.value)}
              placeholder="Write detailed questions, page numbers, or submission guidelines..."
              className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-[#2158E0] rounded-xl hover:bg-blue-700 disabled:opacity-50"
            >
              Publish Homework
            </button>
          </div>
        </form>
      )}

      {activeTab === "all" && (
        <div className="space-y-4">
          {loading ? (
            <div className="bg-white rounded-2xl border border-[#E6EAF3] p-8 text-center text-sm text-[#5B6478]">
              Loading homework assignments...
            </div>
          ) : homeworks.length === 0 ? (
            <div className="bg-white rounded-2xl border border-[#E6EAF3] p-8 text-center text-sm text-[#5B6478]">
              No homework assigned in this academic session yet.
            </div>
          ) : (
            homeworks.map((hw) => (
              <div key={hw.id} className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-bold text-[#141A2E]">{hw.title}</h3>
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize bg-[#F8FAFC] border border-[#E6EAF3]">
                        {hw.status}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize bg-blue-50 text-[#2158E0]">
                        {hw.submission_mode}
                      </span>
                    </div>
                    <p className="text-xs text-[#5B6478] mt-1">
                      {hw.subject_name} · Assigned {hw.assignment_date} · Due <strong>{hw.due_date}</strong> ·{" "}
                      Targets: {hw.targets.map((t) => `${t.class_name}-${t.section_name}`).join(", ")}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedHomeworkId(hw.id);
                        setActiveTab("submissions");
                      }}
                      className="px-3 py-1.5 text-xs font-semibold text-[#2158E0] bg-blue-50 rounded-xl hover:bg-blue-100"
                    >
                      Track Submissions
                    </button>
                    <label className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#5B6478] bg-[#F8FAFC] border border-[#E6EAF3] rounded-xl cursor-pointer">
                      <Paperclip className="w-3 h-3" />
                      Attach
                      <input
                        type="file"
                        className="hidden"
                        onChange={(e) => handleAttachment(hw.id, e.target.files?.[0])}
                      />
                    </label>
                    <select
                      value={hw.status}
                      onChange={(e) => handleStatusChange(hw.id, e.target.value as any)}
                      className="px-2.5 py-1.5 text-xs border border-[#E6EAF3] rounded-xl"
                    >
                      <option value="draft">Draft</option>
                      <option value="published">Published</option>
                      <option value="closed">Closed</option>
                      <option value="archived">Archived</option>
                    </select>
                  </div>
                </div>
                <p className="text-sm text-[#141A2E]/85 whitespace-pre-line">{hw.instructions}</p>
                {hw.attachments && hw.attachments.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {hw.attachments.map((att) => (
                      <a
                        key={att.id}
                        href={att.signed_url || "#"}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-[#2158E0] text-xs font-medium hover:underline"
                      >
                        <Paperclip className="w-3 h-3" />
                        {att.file_name}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {activeTab === "submissions" && (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">
                Select Homework Assignment
              </label>
              <select
                value={selectedHomeworkId}
                onChange={(e) => setSelectedHomeworkId(e.target.value)}
                className="px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC] font-medium min-w-[260px]"
              >
                {homeworks.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.title} ({h.subject_name} · Due {h.due_date})
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={submitting || roster.length === 0}
              onClick={handleSaveSubmissions}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#1FAE7A] rounded-xl hover:bg-emerald-700 disabled:opacity-50"
            >
              Save Submission Tracking
            </button>
          </div>

          {roster.length === 0 ? (
            <p className="text-sm text-[#5B6478] py-8 text-center">
              No enrolled students matched the selected homework sections.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[640px]">
                <thead>
                  <tr className="border-b border-[#E6EAF3] text-xs uppercase text-[#5B6478]">
                    <th className="py-2.5 px-3">Roll</th>
                    <th className="py-2.5 px-3">Student</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Marks</th>
                    <th className="py-2.5 px-3">Teacher Feedback</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6EAF3] text-sm">
                  {roster.map((row) => (
                    <tr key={row.student_id}>
                      <td className="py-2.5 px-3 text-xs text-[#5B6478]">{row.roll_no || "—"}</td>
                      <td className="py-2.5 px-3 font-medium text-[#141A2E]">
                        {row.full_name}
                        <span className="block text-[11px] text-[#5B6478]">{row.admission_no}</span>
                      </td>
                      <td className="py-2.5 px-3">
                        <select
                          value={row.status}
                          onChange={(e) => updateRosterRow(row.student_id, { status: e.target.value as any })}
                          className="px-2.5 py-1.5 text-xs border border-[#E6EAF3] rounded-xl"
                        >
                          <option value="pending">Pending</option>
                          <option value="submitted">Submitted</option>
                          <option value="late">Late</option>
                          <option value="reviewed">Reviewed</option>
                          <option value="exempted">Exempted</option>
                        </select>
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="number"
                          step="0.5"
                          value={row.marks_obtained ?? ""}
                          onChange={(e) =>
                            updateRosterRow(row.student_id, {
                              marks_obtained: e.target.value === "" ? null : Number(e.target.value),
                            })
                          }
                          className="w-20 px-2.5 py-1.5 text-xs border border-[#E6EAF3] rounded-xl"
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="text"
                          value={row.feedback || ""}
                          onChange={(e) => updateRosterRow(row.student_id, { feedback: e.target.value })}
                          placeholder="Feedback..."
                          className="w-full px-2.5 py-1.5 text-xs border border-[#E6EAF3] rounded-xl"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activeTab === "reports" && (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm overflow-x-auto">
          <h2 className="text-base font-bold text-[#141A2E] mb-4">Homework Completion Overview</h2>
          <table className="w-full text-left border-collapse min-w-[600px]">
            <thead>
              <tr className="border-b border-[#E6EAF3] text-xs uppercase text-[#5B6478]">
                <th className="py-2.5 px-3">Title</th>
                <th className="py-2.5 px-3">Subject</th>
                <th className="py-2.5 px-3">Due Date</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Submitted / Tracked</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6EAF3] text-sm">
              {homeworks.map((h) => (
                <tr key={h.id}>
                  <td className="py-2.5 px-3 font-semibold text-[#141A2E]">{h.title}</td>
                  <td className="py-2.5 px-3 text-[#5B6478]">{h.subject_name}</td>
                  <td className="py-2.5 px-3 text-[#5B6478]">{h.due_date}</td>
                  <td className="py-2.5 px-3 capitalize">{h.status}</td>
                  <td className="py-2.5 px-3 font-medium">
                    {h.submission_summary?.submitted_count ?? 0} / {h.submission_summary?.total_students ?? 0}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
