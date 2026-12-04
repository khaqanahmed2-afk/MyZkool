import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  FileText,
  PlusCircle,
  Clock,
  CheckCircle2,
  AlertCircle,
  Paperclip,
  Send,
  ThumbsUp,
  ThumbsDown,
  X,
} from "lucide-react";
import { academicsRequest } from "../../../lib/academicsApi";
import { AcademicsNavHeader } from "../../../components/admin/academics/AcademicsNavHeader";
import type {
  AcademicSessionRecord,
  AcademicClassRecord,
  AcademicSubjectRecord,
  TeacherStaffOption,
  LessonPlanRecord,
  SyllabusRecord,
} from "../../../types/academics";

type LPTab = "all" | "create" | "pending" | "completed";

export default function LessonPlansPage() {
  const [activeTab, setActiveTab] = useState<LPTab>("all");
  const [sessions, setSessions] = useState<AcademicSessionRecord[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>("");
  const [classes, setClasses] = useState<AcademicClassRecord[]>([]);
  const [subjects, setSubjects] = useState<AcademicSubjectRecord[]>([]);
  const [teachers, setTeachers] = useState<TeacherStaffOption[]>([]);
  const [plans, setPlans] = useState<LessonPlanRecord[]>([]);
  const [syllabi, setSyllabi] = useState<SyllabusRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Form
  const [sectionId, setSectionId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [staffId, setStaffId] = useState("");
  const [chapterId, setChapterId] = useState("");
  const [selectedTopicIds, setSelectedTopicIds] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [teachingDate, setTeachingDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [objectives, setObjectives] = useState("");
  const [method, setMethod] = useState("");
  const [resources, setResources] = useState("");
  const [activities, setActivities] = useState("");
  const [assessment, setAssessment] = useState("");
  const [submitImmediately, setSubmitImmediately] = useState(false);

  // Chapter syllabus progress prompt on lesson completion
  const [progressPrompt, setProgressPrompt] = useState<{
    section_id: string;
    chapter_id: string;
    chapter_title: string;
  } | null>(null);
  const [progressStatus, setProgressStatus] = useState<"in_progress" | "completed">("in_progress");
  const [periodsTaken, setPeriodsTaken] = useState(1);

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
      const [clsList, subList, tList, lpList, sylList] = await Promise.all([
        academicsRequest<AcademicClassRecord[]>(`/classes?academicYearId=${encodeURIComponent(ayId)}`),
        academicsRequest<AcademicSubjectRecord[]>(`/subjects?academicYearId=${encodeURIComponent(ayId)}`),
        academicsRequest<TeacherStaffOption[]>("/teachers"),
        academicsRequest<LessonPlanRecord[]>(`/lesson-plans?academicYearId=${encodeURIComponent(ayId)}`),
        academicsRequest<SyllabusRecord[]>(`/syllabi?academicYearId=${encodeURIComponent(ayId)}`),
      ]);
      setClasses(clsList);
      setSubjects(subList);
      setTeachers(tList);
      setPlans(lpList);
      setSyllabi(sylList);

      const firstSec = clsList.flatMap((c) => c.sections || [])[0];
      if (firstSec && !sectionId) setSectionId(firstSec.id);
      if (subList[0] && !subjectId) setSubjectId(subList[0].id);
      if (tList[0] && !staffId) setStaffId(tList[0].id);
    } catch (err: any) {
      setError(err.message || "Failed to load lesson plans.");
    } finally {
      setLoading(false);
    }
  }, [sectionId, subjectId, staffId]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (selectedSessionId) loadWorkspace(selectedSessionId);
  }, [selectedSessionId]);

  const allSections = useMemo(
    () =>
      classes.flatMap((c) =>
        (c.sections || []).map((s) => ({
          id: s.id,
          class_id: c.id,
          label: `${c.name} - ${s.name}`,
        }))
      ),
    [classes]
  );

  const availableChapters = useMemo(() => {
    const sec = allSections.find((s) => s.id === sectionId);
    const matchingSyllabi = syllabi.filter(
      (sy) => (!sec || sy.class_id === sec.class_id) && (!subjectId || sy.subject_id === subjectId)
    );
    return matchingSyllabi.flatMap((sy) => sy.units.flatMap((u) => u.chapters));
  }, [syllabi, allSections, sectionId, subjectId]);

  const availableTopics = useMemo(
    () => availableChapters.find((ch) => ch.id === chapterId)?.topics || [],
    [availableChapters, chapterId]
  );

  const filteredPlans = useMemo(() => {
    if (activeTab === "pending") return plans.filter((p) => p.status === "submitted");
    if (activeTab === "completed") return plans.filter((p) => p.status === "completed" || p.status === "delivered");
    return plans;
  }, [plans, activeTab]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSessionId || !sectionId || !subjectId || !title.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await academicsRequest("/lesson-plans", {
        method: "POST",
        body: {
          academic_year_id: selectedSessionId,
          section_id: sectionId,
          subject_id: subjectId,
          staff_id: staffId || null,
          chapter_id: chapterId || null,
          topic_ids: selectedTopicIds,
          title: title.trim(),
          teaching_date: teachingDate,
          objectives: objectives || null,
          teaching_method: method || null,
          resources_needed: resources || null,
          classroom_activities: activities || null,
          assessment_details: assessment || null,
          status: submitImmediately ? "submitted" : "draft",
        },
      });
      setTitle("");
      setChapterId("");
      setSelectedTopicIds([]);
      setObjectives("");
      setMethod("");
      setResources("");
      setActivities("");
      setAssessment("");
      setActiveTab("all");
      showToastMsg(submitImmediately ? "Lesson plan submitted for approval." : "Lesson plan saved as draft.");
      await loadWorkspace(selectedSessionId);
    } catch (err: any) {
      setError(err.message || "Failed to create lesson plan.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleTransition = async (
    lp: LessonPlanRecord,
    action: "submitted" | "approved" | "rejected" | "delivered" | "completed"
  ) => {
    let feedback: string | undefined;
    if (action === "rejected") {
      const note = window.prompt("Enter review feedback / reason for rejection:", "Please add classroom activities and assessment details.");
      if (note === null) return;
      feedback = note;
    }
    setSubmitting(true);
    setError(null);
    try {
      await academicsRequest(`/lesson-plans/${lp.id}/transition`, {
        method: "POST",
        body: { action, feedback },
      });
      showToastMsg(`Lesson plan marked as ${action}.`);
      await loadWorkspace(selectedSessionId);
      if (action === "completed" && lp.chapter_id) {
        setProgressPrompt({
          section_id: lp.section_id,
          chapter_id: lp.chapter_id,
          chapter_title: lp.chapter_title || "Linked Syllabus Chapter",
        });
      }
    } catch (err: any) {
      setError(err.message || "Failed to update lesson plan status.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateLinkedSyllabusProgress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!progressPrompt || !selectedSessionId) return;
    setSubmitting(true);
    try {
      await academicsRequest("/syllabus-progress", {
        method: "PUT",
        body: {
          academic_year_id: selectedSessionId,
          section_id: progressPrompt.section_id,
          chapter_id: progressPrompt.chapter_id,
          status: progressStatus,
          periods_taken: periodsTaken,
        },
      });
      showToastMsg("Syllabus chapter progress updated.");
      setProgressPrompt(null);
    } catch (err: any) {
      setError(err.message || "Failed to update syllabus progress.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleUploadAttachment = async (planId: string, file: File | undefined) => {
    if (!file) return;
    setSubmitting(true);
    setError(null);
    try {
      const base64Content = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Failed to read file."));
        reader.readAsDataURL(file);
      });
      await academicsRequest(`/lesson-plans/${planId}/attachments`, {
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

  const tabs = [
    { id: "all", label: "All Plans", icon: FileText, badge: plans.length },
    { id: "create", label: "Create Plan", icon: PlusCircle },
    { id: "pending", label: "Pending Approval", icon: Clock, badge: plans.filter((p) => p.status === "submitted").length },
    { id: "completed", label: "Completed", icon: CheckCircle2 },
  ];

  return (
    <div className="space-y-6 pb-12">
      <AcademicsNavHeader
        title="Lesson Plans"
        subtitle="Create structured lesson plans, attach teaching resources, and track review & completion status."
        sessions={sessions}
        selectedSessionId={selectedSessionId}
        onSessionChange={(id) => setSelectedSessionId(id)}
        tabs={tabs}
        activeTab={activeTab}
        onTabChange={(t) => setActiveTab(t as LPTab)}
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

      {activeTab === "create" ? (
        <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-[#E6EAF3] p-6 shadow-sm space-y-4 max-w-3xl">
          <h2 className="text-base font-bold text-[#141A2E]">Create Lesson Plan</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#5B6478] mb-1">Class & Section</label>
              <select
                required
                value={sectionId}
                onChange={(e) => setSectionId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
              >
                {allSections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5B6478] mb-1">Subject</label>
              <select
                required
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5B6478] mb-1">Teacher</label>
              <select
                value={staffId}
                onChange={(e) => setStaffId(e.target.value)}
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
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#5B6478] mb-1">Lesson Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Quadratic Equations by Factorization"
                className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5B6478] mb-1">Teaching Date</label>
              <input
                type="date"
                required
                value={teachingDate}
                onChange={(e) => setTeachingDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#5B6478] mb-1">Syllabus Chapter (Optional)</label>
              <select
                value={chapterId}
                onChange={(e) => {
                  setChapterId(e.target.value);
                  setSelectedTopicIds([]);
                }}
                className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
              >
                <option value="">Independent / No Chapter Link</option>
                {availableChapters.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.title}
                  </option>
                ))}
              </select>
            </div>
            {availableTopics.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-[#5B6478] mb-1">Associated Topics</label>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {availableTopics.map((t) => {
                    const active = selectedTopicIds.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() =>
                          setSelectedTopicIds((prev) =>
                            prev.includes(t.id) ? prev.filter((id) => id !== t.id) : [...prev, t.id]
                          )
                        }
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium border ${
                          active
                            ? "bg-[#2158E0] border-[#2158E0] text-white"
                            : "bg-[#F8FAFC] border-[#E6EAF3] text-[#5B6478]"
                        }`}
                      >
                        {t.title}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#5B6478] mb-1">Learning Objectives</label>
              <textarea
                rows={3}
                value={objectives}
                onChange={(e) => setObjectives(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5B6478] mb-1">Teaching Methodology</label>
              <textarea
                rows={3}
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5B6478] mb-1">Classroom Activities</label>
              <textarea
                rows={2}
                value={activities}
                onChange={(e) => setActivities(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5B6478] mb-1">Required Resources & Assessment</label>
              <textarea
                rows={2}
                value={resources}
                onChange={(e) => setResources(e.target.value)}
                placeholder="Charts, lab equipment, exit quiz..."
                className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#141A2E]">
            <input
              type="checkbox"
              checked={submitImmediately}
              onChange={(e) => setSubmitImmediately(e.target.checked)}
            />
            Submit immediately for coordinator/admin approval
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-[#2158E0] rounded-xl hover:bg-blue-700 disabled:opacity-50"
            >
              {submitImmediately ? "Create & Submit" : "Save Draft"}
            </button>
          </div>
        </form>
      ) : loading ? (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-8 text-center text-sm text-[#5B6478]">
          Loading lesson plans...
        </div>
      ) : filteredPlans.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-8 text-center text-sm text-[#5B6478]">
          No lesson plans found in this view.
        </div>
      ) : (
        <div className="space-y-4">
          {filteredPlans.map((lp) => (
            <div key={lp.id} className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-[#141A2E]">{lp.title}</h3>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize bg-[#F8FAFC] border border-[#E6EAF3] text-[#141A2E]">
                      {lp.status}
                    </span>
                  </div>
                  <p className="text-xs text-[#5B6478] mt-1">
                    {lp.class_name} - {lp.section_name} · {lp.subject_name} · {lp.teacher_name || "Unassigned"} ·{" "}
                    Teaching Date: <strong>{lp.teaching_date}</strong>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {lp.status === "draft" && (
                    <button
                      type="button"
                      onClick={() => handleTransition(lp, "submitted")}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#2158E0] rounded-xl"
                    >
                      <Send className="w-3 h-3" />
                      Submit
                    </button>
                  )}
                  {lp.status === "submitted" && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleTransition(lp, "approved")}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#1FAE7A] rounded-xl"
                      >
                        <ThumbsUp className="w-3 h-3" />
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTransition(lp, "rejected")}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-red-600 bg-red-50 rounded-xl"
                      >
                        <ThumbsDown className="w-3 h-3" />
                        Reject
                      </button>
                    </>
                  )}
                  {(lp.status === "approved" || lp.status === "delivered") && (
                    <button
                      type="button"
                      onClick={() => handleTransition(lp, "completed")}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      Mark Completed
                    </button>
                  )}

                  <label className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#5B6478] bg-[#F8FAFC] border border-[#E6EAF3] rounded-xl cursor-pointer hover:border-[#2158E0]">
                    <Paperclip className="w-3 h-3" />
                    Attach
                    <input
                      type="file"
                      className="hidden"
                      onChange={(e) => handleUploadAttachment(lp.id, e.target.files?.[0])}
                    />
                  </label>
                </div>
              </div>

              {(lp.objectives || lp.teaching_method) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-[#5B6478] bg-[#F8FAFC] rounded-xl p-3">
                  {lp.objectives && (
                    <div>
                      <span className="font-semibold text-[#141A2E]">Objectives: </span>
                      {lp.objectives}
                    </div>
                  )}
                  {lp.teaching_method && (
                    <div>
                      <span className="font-semibold text-[#141A2E]">Method: </span>
                      {lp.teaching_method}
                    </div>
                  )}
                </div>
              )}

              {lp.attachments && lp.attachments.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {lp.attachments.map((att) => (
                    <a
                      key={att.id}
                      href={att.signed_url || "#"}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 text-[#2158E0] text-xs font-medium hover:underline"
                    >
                      <Paperclip className="w-3 h-3" />
                      {att.file_name}
                    </a>
                  ))}
                </div>
              )}
              {lp.chapter_title && (
                <p className="text-[11px] text-[#5B6478]">
                  Linked Syllabus Chapter: <strong className="text-[#141A2E]">{lp.chapter_title}</strong>
                </p>
              )}
            </div>
          ))}
        </div>
      )}

      {/* SYLLABUS PROGRESS SYNC MODAL AFTER LESSON COMPLETION */}
      {progressPrompt && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E6EAF3] max-w-md w-full p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#141A2E]">Update Chapter Syllabus Progress</h3>
              <button type="button" onClick={() => setProgressPrompt(null)}>
                <X className="w-5 h-5 text-[#5B6478]" />
              </button>
            </div>
            <p className="text-xs text-[#5B6478]">
              Lesson marked completed. Optionally update section syllabus completion for{" "}
              <strong className="text-[#141A2E]">{progressPrompt.chapter_title}</strong>:
            </p>
            <form onSubmit={handleUpdateLinkedSyllabusProgress} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#5B6478] mb-1">Chapter Status</label>
                <select
                  value={progressStatus}
                  onChange={(e) => setProgressStatus(e.target.value as any)}
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                >
                  <option value="in_progress">In Progress</option>
                  <option value="completed">Completed (All topics finished)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5B6478] mb-1">Periods Taken So Far</label>
                <input
                  type="number"
                  min={1}
                  value={periodsTaken}
                  onChange={(e) => setPeriodsTaken(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setProgressPrompt(null)}
                  className="px-3 py-2 text-xs font-semibold text-[#5B6478]"
                >
                  Skip for Now
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#1FAE7A] rounded-xl"
                >
                  Update Progress
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
