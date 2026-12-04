import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  Settings2,
  ClipboardCheck,
  BookOpen,
  Users,
  Plus,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Archive,
  Trash2,
  X,
} from "lucide-react";
import { academicsRequest } from "../../../lib/academicsApi";
import { examinationsRequest } from "../../../lib/examinationsApi";
import { ExaminationsNavHeader } from "../../../components/admin/examinations/ExaminationsNavHeader";
import type { AcademicSessionRecord, AcademicTerm, AcademicClassRecord, AcademicSubjectRecord } from "../../../types/academics";
import type {
  ExamTypeRecord,
  ExamRecord,
  ExamSubjectConfigRecord,
  ExamParticipantRecord,
} from "../../../types/examinations";

type SetupTab = "types" | "exams" | "subjects" | "participants";

export default function ExamSetupPage() {
  const [activeTab, setActiveTab] = useState<SetupTab>("exams");
  const [sessions, setSessions] = useState<AcademicSessionRecord[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [terms, setTerms] = useState<AcademicTerm[]>([]);
  const [classes, setClasses] = useState<AcademicClassRecord[]>([]);
  const [subjects, setSubjects] = useState<AcademicSubjectRecord[]>([]);

  const [examTypes, setExamTypes] = useState<ExamTypeRecord[]>([]);
  const [exams, setExams] = useState<ExamRecord[]>([]);
  const [selectedExamId, setSelectedExamId] = useState("");
  const [selectedClassId, setSelectedClassId] = useState("");

  const [subjectConfigs, setSubjectConfigs] = useState<ExamSubjectConfigRecord[]>([]);
  const [participants, setParticipants] = useState<ExamParticipantRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // New exam type
  const [etName, setEtName] = useState("");
  const [etCode, setEtCode] = useState("");
  const [etWeight, setEtWeight] = useState(100);

  // New exam
  const [exName, setExName] = useState("");
  const [exCode, setExCode] = useState("");
  const [exTypeId, setExTypeId] = useState("");
  const [exTermId, setExTermId] = useState("");
  const [exStart, setExStart] = useState("");
  const [exEnd, setExEnd] = useState("");
  const [exClassIds, setExClassIds] = useState<string[]>([]);

  // Subject config form
  const [cfgSubId, setCfgSubId] = useState("");
  const [cfgMaxMarks, setCfgMaxMarks] = useState(100);
  const [cfgPassMarks, setCfgPassMarks] = useState(33);
  const [cfgOptional, setCfgOptional] = useState(false);
  const [cfgUseComponents, setCfgUseComponents] = useState(false);
  const [cfgComponents, setCfgComponents] = useState<
    Array<{
      name: string;
      component_type: "theory" | "practical" | "internal" | "oral" | "project" | "other";
      max_marks: number;
      passing_marks: number;
    }>
  >([
    { name: "Theory", component_type: "theory", max_marks: 80, passing_marks: 27 },
    { name: "Internal / Practical", component_type: "practical", max_marks: 20, passing_marks: 6 },
  ]);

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

  const loadWorkspace = useCallback(
    async (ayId: string, preferredExamId?: string) => {
      if (!ayId) return;
      setLoading(true);
      setError(null);
      try {
        const [tList, clsList, subList, etList, exList] = await Promise.all([
          academicsRequest<AcademicTerm[]>(`/terms?academicYearId=${encodeURIComponent(ayId)}`),
          academicsRequest<AcademicClassRecord[]>(`/classes?academicYearId=${encodeURIComponent(ayId)}`),
          academicsRequest<AcademicSubjectRecord[]>(`/subjects?academicYearId=${encodeURIComponent(ayId)}`),
          examinationsRequest<ExamTypeRecord[]>("/types"),
          examinationsRequest<ExamRecord[]>(`/exams?academicYearId=${encodeURIComponent(ayId)}`),
        ]);
        setTerms(tList);
        setClasses(clsList);
        setSubjects(subList);
        setExamTypes(etList);
        setExams(exList);

        if (etList[0] && !exTypeId) setExTypeId(etList[0].id);
        if (subList[0] && !cfgSubId) setCfgSubId(subList[0].id);

        const activeEx =
          (preferredExamId && exList.find((x) => x.id === preferredExamId)) ||
          exList.find((x) => x.id === selectedExamId) ||
          exList[0];

        if (activeEx) {
          setSelectedExamId(activeEx.id);
          const defaultCls = activeEx.class_ids?.[0] || clsList[0]?.id || "";
          if (!selectedClassId || !(activeEx.class_ids || []).includes(selectedClassId)) {
            setSelectedClassId(defaultCls);
          }
          const [sc, pt] = await Promise.all([
            examinationsRequest<ExamSubjectConfigRecord[]>(`/subjects?examId=${encodeURIComponent(activeEx.id)}`),
            examinationsRequest<ExamParticipantRecord[]>(`/exams/${activeEx.id}/participants`),
          ]);
          setSubjectConfigs(sc);
          setParticipants(pt);
        } else {
          setSelectedExamId("");
          setSubjectConfigs([]);
          setParticipants([]);
        }
      } catch (err: any) {
        setError(err.message || "Failed to load exam setup.");
      } finally {
        setLoading(false);
      }
    },
    [exTypeId, cfgSubId, selectedExamId, selectedClassId]
  );

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (selectedSessionId) loadWorkspace(selectedSessionId);
  }, [selectedSessionId]);

  const handleExamChange = async (examId: string) => {
    setSelectedExamId(examId);
    const examObj = exams.find((x) => x.id === examId);
    if (examObj?.class_ids?.[0]) setSelectedClassId(examObj.class_ids[0]);
    try {
      const [sc, pt] = await Promise.all([
        examinationsRequest<ExamSubjectConfigRecord[]>(`/subjects?examId=${encodeURIComponent(examId)}`),
        examinationsRequest<ExamParticipantRecord[]>(`/exams/${examId}/participants`),
      ]);
      setSubjectConfigs(sc);
      setParticipants(pt);
    } catch (err: any) {
      setError(err.message || "Failed to load exam details.");
    }
  };

  const handleCreateExamType = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!etName.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await examinationsRequest("/types", {
        method: "POST",
        body: {
          name: etName.trim(),
          code: etCode.trim() || null,
          default_weightage_pct: etWeight,
          sort_order: examTypes.length + 1,
        },
      });
      setEtName("");
      setEtCode("");
      showToastMsg("Exam type created.");
      await loadWorkspace(selectedSessionId);
    } catch (err: any) {
      setError(err.message || "Failed to create exam type.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleArchiveExamType = async (id: string) => {
    setSubmitting(true);
    try {
      await examinationsRequest(`/types/${id}/archive`, { method: "POST" });
      showToastMsg("Exam type archived.");
      await loadWorkspace(selectedSessionId);
    } catch (err: any) {
      setError(err.message || "Failed to archive exam type.");
    } finally {
      setSubmitting(false);
    }
  };

  const toggleExamClass = (clsId: string) => {
    setExClassIds((prev) => (prev.includes(clsId) ? prev.filter((id) => id !== clsId) : [...prev, clsId]));
  };

  const handleCreateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSessionId || !exTypeId || !exName.trim() || exClassIds.length === 0) {
      setError("Provide exam name, exam type, and select at least one class.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const created = await examinationsRequest<ExamRecord>("/exams", {
        method: "POST",
        body: {
          academic_year_id: selectedSessionId,
          term_id: exTermId || null,
          exam_type_id: exTypeId,
          name: exName.trim(),
          code: exCode.trim() || null,
          start_date: exStart || null,
          end_date: exEnd || null,
          class_ids: exClassIds,
        },
      });
      setExName("");
      setExCode("");
      setExClassIds([]);
      showToastMsg(`Exam "${created.name}" created with participant snapshot.`);
      await loadWorkspace(selectedSessionId, created.id);
    } catch (err: any) {
      setError(err.message || "Failed to create examination.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleExamStatus = async (examId: string, status: string) => {
    setSubmitting(true);
    try {
      await examinationsRequest(`/exams/${examId}/status`, {
        method: "PATCH",
        body: { status },
      });
      showToastMsg(`Exam status changed to ${status}.`);
      await loadWorkspace(selectedSessionId, examId);
    } catch (err: any) {
      setError(err.message || "Failed to update exam status.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveSubjectConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExamId || !selectedClassId || !cfgSubId) return;
    setSubmitting(true);
    setError(null);
    try {
      const components = cfgUseComponents
        ? cfgComponents.map((c) => ({
            name: c.name,
            component_type: c.component_type,
            max_marks: c.max_marks,
            passing_marks: c.passing_marks,
            weightage_pct: 100,
          }))
        : [];
      const totalMax = cfgUseComponents
        ? cfgComponents.reduce((sum, c) => sum + Number(c.max_marks || 0), 0)
        : cfgMaxMarks;
      await examinationsRequest("/subjects", {
        method: "PUT",
        body: {
          exam_id: selectedExamId,
          class_id: selectedClassId,
          subject_id: cfgSubId,
          max_marks: totalMax,
          passing_marks: cfgPassMarks,
          is_optional: cfgOptional,
          include_in_result: true,
          components,
        },
      });
      showToastMsg("Exam subject configuration saved.");
      await handleExamChange(selectedExamId);
    } catch (err: any) {
      setError(err.message || "Failed to save subject configuration.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSyncParticipants = async () => {
    if (!selectedExamId) return;
    setSubmitting(true);
    try {
      const res = await examinationsRequest<{ synced: number }>(`/exams/${selectedExamId}/participants/sync`, {
        method: "POST",
      });
      showToastMsg(`Participant snapshot synced (${res.synced} students checked).`);
      await handleExamChange(selectedExamId);
    } catch (err: any) {
      setError(err.message || "Failed to sync participants.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleEligibilityChange = async (partId: string, status: string) => {
    setSubmitting(true);
    try {
      await examinationsRequest(`/participants/${partId}`, {
        method: "PATCH",
        body: { eligibility_status: status },
      });
      showToastMsg("Student eligibility updated.");
      await handleExamChange(selectedExamId);
    } catch (err: any) {
      setError(err.message || "Failed to update eligibility.");
    } finally {
      setSubmitting(false);
    }
  };

  const currentExam = useMemo(() => exams.find((x) => x.id === selectedExamId) || null, [exams, selectedExamId]);
  const filteredSubjectConfigs = useMemo(
    () => (selectedClassId ? subjectConfigs.filter((s) => s.class_id === selectedClassId) : subjectConfigs),
    [subjectConfigs, selectedClassId]
  );

  const tabs = [
    { id: "exams", label: "Examinations", icon: ClipboardCheck, badge: exams.length },
    { id: "types", label: "Exam Types", icon: Settings2, badge: examTypes.length },
    { id: "subjects", label: "Subject Config", icon: BookOpen, badge: subjectConfigs.length },
    { id: "participants", label: "Participants", icon: Users, badge: participants.length },
  ];

  return (
    <div className="space-y-6 pb-12">
      <ExaminationsNavHeader
        title="Exam Setup & Configuration"
        subtitle="Configure exam types, create examinations, map class subjects & assessment components, and manage eligible participants."
        sessions={sessions}
        selectedSessionId={selectedSessionId}
        onSessionChange={(id) => setSelectedSessionId(id)}
        tabs={tabs}
        activeTab={activeTab}
        onTabChange={(t) => setActiveTab(t as SetupTab)}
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

      {loading ? (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-8 text-center text-sm text-[#5B6478]">
          Loading examination configuration...
        </div>
      ) : (
        <>
          {activeTab === "types" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <form
                onSubmit={handleCreateExamType}
                className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-4 h-fit"
              >
                <h2 className="text-base font-bold text-[#141A2E]">Create Exam Type</h2>
                <div>
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1">Exam Type Name</label>
                  <input
                    type="text"
                    required
                    value={etName}
                    onChange={(e) => setEtName(e.target.value)}
                    placeholder="e.g. Unit Test, Half Yearly, Annual"
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">Code</label>
                    <input
                      type="text"
                      value={etCode}
                      onChange={(e) => setEtCode(e.target.value)}
                      placeholder="UT1 / HY"
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">Default Weightage %</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={etWeight}
                      onChange={(e) => setEtWeight(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 text-sm font-semibold text-white bg-[#2158E0] rounded-xl hover:bg-blue-700 disabled:opacity-50"
                >
                  Save Exam Type
                </button>
              </form>

              <div className="lg:col-span-2 bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm">
                <h2 className="text-base font-bold text-[#141A2E] mb-4">Configured Exam Types</h2>
                {examTypes.length === 0 ? (
                  <p className="text-sm text-[#5B6478] py-8 text-center">No exam types configured yet.</p>
                ) : (
                  <div className="divide-y divide-[#E6EAF3]">
                    {examTypes.map((et) => (
                      <div key={et.id} className="py-3 flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-bold text-[#141A2E]">
                            {et.name} {et.code ? <span className="text-xs font-normal text-[#5B6478]">({et.code})</span> : null}
                          </p>
                          <p className="text-xs text-[#5B6478]">Default weightage: {et.default_weightage_pct}%</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleArchiveExamType(et.id)}
                          className="p-2 text-[#5B6478] hover:text-red-600 rounded-lg"
                          title="Archive exam type"
                        >
                          <Archive className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === "exams" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <form
                onSubmit={handleCreateExam}
                className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-4 h-fit"
              >
                <h2 className="text-base font-bold text-[#141A2E]">Create Examination</h2>
                <div>
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1">Exam Type</label>
                  <select
                    required
                    value={exTypeId}
                    onChange={(e) => setExTypeId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  >
                    <option value="">Select exam type...</option>
                    {examTypes.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1">Academic Term (Optional)</label>
                  <select
                    value={exTermId}
                    onChange={(e) => setExTermId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  >
                    <option value="">Whole Session / Independent</option>
                    {terms.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">Exam Name</label>
                    <input
                      type="text"
                      required
                      value={exName}
                      onChange={(e) => setExName(e.target.value)}
                      placeholder="e.g. Half Yearly Examination 2026"
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">Code</label>
                    <input
                      type="text"
                      value={exCode}
                      onChange={(e) => setExCode(e.target.value)}
                      placeholder="HY26"
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">Start Date</label>
                    <input
                      type="date"
                      value={exStart}
                      onChange={(e) => setExStart(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">End Date</label>
                    <input
                      type="date"
                      value={exEnd}
                      onChange={(e) => setExEnd(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1.5">Applicable Classes</label>
                  <div className="flex flex-wrap gap-1.5">
                    {classes.map((c) => {
                      const active = exClassIds.includes(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => toggleExamClass(c.id)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                            active
                              ? "bg-[#2158E0] border-[#2158E0] text-white"
                              : "bg-[#F8FAFC] border-[#E6EAF3] text-[#5B6478]"
                          }`}
                        >
                          {c.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 text-sm font-semibold text-white bg-[#2158E0] rounded-xl hover:bg-blue-700 disabled:opacity-50"
                >
                  <Plus className="w-4 h-4 inline mr-1" />
                  Create Examination
                </button>
              </form>

              <div className="lg:col-span-2 bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-3">
                <h2 className="text-base font-bold text-[#141A2E]">Examinations ({exams.length})</h2>
                {exams.length === 0 ? (
                  <p className="text-sm text-[#5B6478] py-8 text-center">No examinations created in this session.</p>
                ) : (
                  exams.map((ex) => (
                    <div
                      key={ex.id}
                      onClick={() => handleExamChange(ex.id)}
                      className={`p-4 rounded-xl border cursor-pointer transition-all ${
                        selectedExamId === ex.id ? "border-[#2158E0] bg-blue-50/30" : "border-[#E6EAF3]"
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-bold text-[#141A2E]">{ex.name}</h3>
                            <span className="px-2 py-0.5 text-[11px] rounded-full bg-[#F8FAFC] border border-[#E6EAF3] font-semibold capitalize">
                              {ex.status.replace("_", " ")}
                            </span>
                          </div>
                          <p className="text-xs text-[#5B6478] mt-1">
                            {ex.exam_type_name} {ex.term_name ? `· ${ex.term_name}` : ""} · Classes:{" "}
                            {(ex.class_names || []).join(", ")} · Participants: {ex.participant_count ?? 0}
                          </p>
                        </div>

                        <select
                          value={ex.status}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => handleExamStatus(ex.id, e.target.value)}
                          className="px-2.5 py-1.5 text-xs border border-[#E6EAF3] rounded-xl bg-white"
                        >
                          <option value="draft">Draft</option>
                          <option value="scheduled">Scheduled</option>
                          <option value="marks_entry">Marks Entry</option>
                          <option value="moderation">Moderation</option>
                          <option value="published">Published</option>
                          <option value="archived">Archived</option>
                        </select>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {activeTab === "subjects" && (
            <div className="space-y-4">
              <div className="bg-white rounded-2xl border border-[#E6EAF3] p-4 shadow-sm flex flex-wrap items-center gap-4">
                <div>
                  <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">Examination</label>
                  <select
                    value={selectedExamId}
                    onChange={(e) => handleExamChange(e.target.value)}
                    className="px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC] font-medium"
                  >
                    {exams.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">Class</label>
                  <select
                    value={selectedClassId}
                    onChange={(e) => setSelectedClassId(e.target.value)}
                    className="px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC] font-medium"
                  >
                    {classes
                      .filter((c) => !currentExam?.class_ids?.length || currentExam.class_ids.includes(c.id))
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <form
                  onSubmit={handleSaveSubjectConfig}
                  className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-4 h-fit"
                >
                  <h2 className="text-base font-bold text-[#141A2E]">Configure Exam Subject</h2>
                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">Subject</label>
                    <select
                      value={cfgSubId}
                      onChange={(e) => setCfgSubId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    >
                      {subjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <label className="flex items-center gap-2 text-xs font-medium text-[#141A2E]">
                    <input
                      type="checkbox"
                      checked={cfgUseComponents}
                      onChange={(e) => setCfgUseComponents(e.target.checked)}
                    />
                    Configure assessment components (Theory, Practical, Internal, Oral)
                  </label>

                  {cfgUseComponents ? (
                    <div className="space-y-2 border border-[#E6EAF3] rounded-xl p-3 bg-[#F8FAFC]">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-[#141A2E]">
                          Total: {cfgComponents.reduce((s, c) => s + Number(c.max_marks || 0), 0)} marks
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setCfgComponents((prev) => [
                              ...prev,
                              { name: "Internal", component_type: "internal", max_marks: 10, passing_marks: 3 },
                            ])
                          }
                          className="text-xs font-semibold text-[#2158E0]"
                        >
                          + Component
                        </button>
                      </div>
                      {cfgComponents.map((c, idx) => (
                        <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                          <input
                            type="text"
                            required
                            value={c.name}
                            onChange={(e) =>
                              setCfgComponents((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x))
                              )
                            }
                            placeholder="Name"
                            className="col-span-4 px-2 py-1 text-xs border border-[#E6EAF3] rounded-lg bg-white"
                          />
                          <select
                            value={c.component_type}
                            onChange={(e) =>
                              setCfgComponents((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, component_type: e.target.value as any } : x))
                              )
                            }
                            className="col-span-3 px-1.5 py-1 text-xs border border-[#E6EAF3] rounded-lg bg-white"
                          >
                            <option value="theory">Theory</option>
                            <option value="practical">Practical</option>
                            <option value="internal">Internal</option>
                            <option value="oral">Oral</option>
                            <option value="project">Project</option>
                            <option value="other">Other</option>
                          </select>
                          <input
                            type="number"
                            min={1}
                            value={c.max_marks}
                            onChange={(e) =>
                              setCfgComponents((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, max_marks: Number(e.target.value) } : x))
                              )
                            }
                            placeholder="Max"
                            className="col-span-2 px-1.5 py-1 text-xs border border-[#E6EAF3] rounded-lg bg-white"
                          />
                          <input
                            type="number"
                            min={0}
                            value={c.passing_marks}
                            onChange={(e) =>
                              setCfgComponents((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, passing_marks: Number(e.target.value) } : x))
                              )
                            }
                            placeholder="Pass"
                            className="col-span-2 px-1.5 py-1 text-xs border border-[#E6EAF3] rounded-lg bg-white"
                          />
                          <button
                            type="button"
                            onClick={() => setCfgComponents((prev) => prev.filter((_, i) => i !== idx))}
                            className="col-span-1 text-red-500 flex justify-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-semibold text-[#5B6478] mb-1">Maximum Marks</label>
                      <input
                        type="number"
                        min={1}
                        value={cfgMaxMarks}
                        onChange={(e) => setCfgMaxMarks(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">Passing Marks</label>
                    <input
                      type="number"
                      min={0}
                      value={cfgPassMarks}
                      onChange={(e) => setCfgPassMarks(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    />
                  </div>

                  <label className="flex items-center gap-2 text-xs font-medium text-[#141A2E]">
                    <input
                      type="checkbox"
                      checked={cfgOptional}
                      onChange={(e) => setCfgOptional(e.target.checked)}
                    />
                    Optional / Elective Subject
                  </label>

                  <button
                    type="submit"
                    disabled={submitting || !selectedExamId || !selectedClassId}
                    className="w-full py-2.5 text-sm font-semibold text-white bg-[#2158E0] rounded-xl hover:bg-blue-700 disabled:opacity-50"
                  >
                    Save Subject Config
                  </button>
                </form>

                <div className="lg:col-span-2 bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm">
                  <h2 className="text-base font-bold text-[#141A2E] mb-4">
                    Subject Marking Scheme ({filteredSubjectConfigs.length})
                  </h2>
                  {filteredSubjectConfigs.length === 0 ? (
                    <p className="text-sm text-[#5B6478] py-8 text-center">No subjects configured for this class yet.</p>
                  ) : (
                    <div className="space-y-3">
                      {filteredSubjectConfigs.map((sc) => (
                        <div key={sc.id} className="p-3.5 rounded-xl border border-[#E6EAF3] bg-[#F8FAFC]">
                          <div className="flex items-center justify-between">
                            <p className="text-sm font-bold text-[#141A2E]">
                              {sc.class_name} · {sc.subject_name}
                            </p>
                            <span className="text-xs font-semibold text-[#2158E0]">
                              Max {sc.max_marks} · Pass {sc.passing_marks}
                            </span>
                          </div>
                          {sc.components.length > 0 && (
                            <div className="flex flex-wrap gap-2 mt-2">
                              {sc.components.map((c) => (
                                <span
                                  key={c.id}
                                  className="px-2 py-0.5 rounded-md bg-white border border-[#E6EAF3] text-[11px] text-[#5B6478]"
                                >
                                  {c.name}: {c.max_marks} marks
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === "participants" && (
            <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[#141A2E]">
                    Exam Participant Snapshot ({participants.length} students)
                  </h2>
                  <p className="text-xs text-[#5B6478]">
                    Students enrolled in the exam's classes. Detained or withheld students will be held back from admit card issuance.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={submitting || !selectedExamId}
                  onClick={handleSyncParticipants}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#2158E0] bg-blue-50 rounded-xl hover:bg-blue-100"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Sync Newly Enrolled Students
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[600px]">
                  <thead>
                    <tr className="border-b border-[#E6EAF3] text-xs uppercase text-[#5B6478]">
                      <th className="py-2.5 px-3">Adm No</th>
                      <th className="py-2.5 px-3">Student</th>
                      <th className="py-2.5 px-3">Class & Section</th>
                      <th className="py-2.5 px-3">Eligibility Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6EAF3] text-sm">
                    {participants.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2.5 px-3 text-xs text-[#5B6478]">{p.admission_no}</td>
                        <td className="py-2.5 px-3 font-semibold text-[#141A2E]">{p.full_name}</td>
                        <td className="py-2.5 px-3">
                          {p.class_name} {p.section_name ? `- ${p.section_name}` : ""}
                        </td>
                        <td className="py-2.5 px-3">
                          <select
                            value={p.eligibility_status}
                            onChange={(e) => handleEligibilityChange(p.id, e.target.value)}
                            className="px-2.5 py-1 text-xs border border-[#E6EAF3] rounded-xl"
                          >
                            <option value="eligible">Eligible</option>
                            <option value="detained">Detained</option>
                            <option value="exempted">Exempted</option>
                            <option value="withheld">Withheld</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
