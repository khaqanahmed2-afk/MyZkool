import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  BookOpen,
  ListTree,
  CheckSquare,
  Trash2,
  CheckCircle2,
  AlertCircle,
  X,
} from "lucide-react";
import { academicsRequest } from "../../../lib/academicsApi";
import { AcademicsNavHeader } from "../../../components/admin/academics/AcademicsNavHeader";
import type {
  AcademicSessionRecord,
  AcademicClassRecord,
  AcademicSubjectRecord,
  SyllabusRecord,
} from "../../../types/academics";

type SyllabusTab = "setup" | "chapters" | "progress";

export default function SyllabusPage() {
  const [activeTab, setActiveTab] = useState<SyllabusTab>("setup");
  const [sessions, setSessions] = useState<AcademicSessionRecord[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>("");
  const [classes, setClasses] = useState<AcademicClassRecord[]>([]);
  const [subjects, setSubjects] = useState<AcademicSubjectRecord[]>([]);
  const [syllabi, setSyllabi] = useState<SyllabusRecord[]>([]);

  const [selectedClassId, setSelectedClassId] = useState<string>("");
  const [selectedSectionId, setSelectedSectionId] = useState<string>("");
  const [selectedSyllabusId, setSelectedSyllabusId] = useState<string>("");

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Create syllabus
  const [newTitle, setNewTitle] = useState("");
  const [newSubjectId, setNewSubjectId] = useState("");
  const [newDesc, setNewDesc] = useState("");

  // Unit / Chapter / Topic forms
  const [unitTitle, setUnitTitle] = useState("");
  const [selectedUnitId, setSelectedUnitId] = useState("");
  const [chTitle, setChTitle] = useState("");
  const [chTargetDate, setChTargetDate] = useState("");
  const [chPeriods, setChPeriods] = useState(4);
  const [selectedChapterId, setSelectedChapterId] = useState("");
  const [topicTitle, setTopicTitle] = useState("");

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
    async (ayId: string, secId?: string, clsId?: string) => {
      if (!ayId) return;
      setLoading(true);
      setError(null);
      try {
        const [clsList, subList] = await Promise.all([
          academicsRequest<AcademicClassRecord[]>(`/classes?academicYearId=${encodeURIComponent(ayId)}`),
          academicsRequest<AcademicSubjectRecord[]>(`/subjects?academicYearId=${encodeURIComponent(ayId)}`),
        ]);
        setClasses(clsList);
        setSubjects(subList);

        const activeClsId = clsId || selectedClassId || clsList[0]?.id || "";
        if (activeClsId && activeClsId !== selectedClassId) setSelectedClassId(activeClsId);

        const clsObj = clsList.find((c) => c.id === activeClsId);
        const activeSecId = secId || selectedSectionId || clsObj?.sections?.[0]?.id || "";
        if (activeSecId && activeSecId !== selectedSectionId) setSelectedSectionId(activeSecId);
        if (!newSubjectId && subList[0]) setNewSubjectId(subList[0].id);

        const sylQuery = new URLSearchParams({ academicYearId: ayId });
        if (activeSecId) sylQuery.set("sectionId", activeSecId);
        if (activeClsId) sylQuery.set("classId", activeClsId);
        const sylList = await academicsRequest<SyllabusRecord[]>(`/syllabi?${sylQuery.toString()}`);
        setSyllabi(sylList);
        if (sylList.length > 0 && (!selectedSyllabusId || !sylList.some((s) => s.id === selectedSyllabusId))) {
          setSelectedSyllabusId(sylList[0].id);
        }
      } catch (err: any) {
        setError(err.message || "Failed to load syllabus workspace.");
      } finally {
        setLoading(false);
      }
    },
    [selectedClassId, selectedSectionId, selectedSyllabusId, newSubjectId]
  );

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (selectedSessionId) loadWorkspace(selectedSessionId);
  }, [selectedSessionId]);

  const currentClassSections = useMemo(
    () => classes.find((c) => c.id === selectedClassId)?.sections || [],
    [classes, selectedClassId]
  );

  const currentSyllabus = useMemo(
    () => syllabi.find((s) => s.id === selectedSyllabusId) || syllabi[0] || null,
    [syllabi, selectedSyllabusId]
  );

  const allChaptersInSyllabus = useMemo(
    () => (currentSyllabus ? currentSyllabus.units.flatMap((u) => u.chapters.map((c) => ({ ...c, unitTitle: u.title }))) : []),
    [currentSyllabus]
  );

  const handleClassChange = (clsId: string) => {
    setSelectedClassId(clsId);
    const firstSec = classes.find((c) => c.id === clsId)?.sections?.[0]?.id || "";
    setSelectedSectionId(firstSec);
    setSelectedSyllabusId("");
    loadWorkspace(selectedSessionId, firstSec, clsId);
  };

  const handleSectionChange = (secId: string) => {
    setSelectedSectionId(secId);
    loadWorkspace(selectedSessionId, secId, selectedClassId);
  };

  const handleCreateSyllabus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSessionId || !selectedClassId || !newSubjectId || !newTitle.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const created = await academicsRequest<SyllabusRecord>("/syllabi", {
        method: "POST",
        body: {
          academic_year_id: selectedSessionId,
          class_id: selectedClassId,
          subject_id: newSubjectId,
          title: newTitle.trim(),
          description: newDesc.trim() || null,
        },
      });
      setNewTitle("");
      setNewDesc("");
      setSelectedSyllabusId(created.id);
      showToastMsg("Syllabus created.");
      await loadWorkspace(selectedSessionId, selectedSectionId, selectedClassId);
    } catch (err: any) {
      setError(err.message || "Failed to create syllabus.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentSyllabus || !unitTitle.trim()) return;
    setSubmitting(true);
    try {
      const u = await academicsRequest<any>("/syllabus-units", {
        method: "POST",
        body: {
          syllabus_id: currentSyllabus.id,
          title: unitTitle.trim(),
          sort_order: currentSyllabus.units.length + 1,
        },
      });
      setUnitTitle("");
      setSelectedUnitId(u.id);
      showToastMsg("Unit added.");
      await loadWorkspace(selectedSessionId, selectedSectionId, selectedClassId);
    } catch (err: any) {
      setError(err.message || "Failed to add unit.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddChapter = async (e: React.FormEvent) => {
    e.preventDefault();
    const uId = selectedUnitId || currentSyllabus?.units[0]?.id;
    if (!uId || !chTitle.trim()) return;
    setSubmitting(true);
    try {
      const unitObj = currentSyllabus?.units.find((u) => u.id === uId);
      const ch = await academicsRequest<any>("/syllabus-chapters", {
        method: "POST",
        body: {
          unit_id: uId,
          title: chTitle.trim(),
          target_date: chTargetDate || null,
          planned_periods: chPeriods,
          sort_order: (unitObj?.chapters.length || 0) + 1,
        },
      });
      setChTitle("");
      setSelectedChapterId(ch.id);
      showToastMsg("Chapter added.");
      await loadWorkspace(selectedSessionId, selectedSectionId, selectedClassId);
    } catch (err: any) {
      setError(err.message || "Failed to add chapter.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddTopic = async (e: React.FormEvent) => {
    e.preventDefault();
    const chId = selectedChapterId || allChaptersInSyllabus[0]?.id;
    if (!chId || !topicTitle.trim()) return;
    setSubmitting(true);
    try {
      await academicsRequest("/syllabus-topics", {
        method: "POST",
        body: {
          chapter_id: chId,
          title: topicTitle.trim(),
          sort_order: 1,
        },
      });
      setTopicTitle("");
      showToastMsg("Topic added.");
      await loadWorkspace(selectedSessionId, selectedSectionId, selectedClassId);
    } catch (err: any) {
      setError(err.message || "Failed to add topic.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteNode = async (kind: "units" | "chapters" | "topics", id: string) => {
    setSubmitting(true);
    try {
      await academicsRequest(`/syllabus-${kind}/${id}`, { method: "DELETE" });
      showToastMsg("Removed item.");
      await loadWorkspace(selectedSessionId, selectedSectionId, selectedClassId);
    } catch (err: any) {
      setError(err.message || "Failed to delete syllabus item.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleProgressChange = async (
    chapterId: string,
    status: "not_started" | "in_progress" | "completed",
    periodsTaken: number
  ) => {
    if (!selectedSessionId || !selectedSectionId) {
      setError("Select a section to record section-wise syllabus completion.");
      return;
    }
    setSubmitting(true);
    try {
      await academicsRequest("/syllabus-progress", {
        method: "PUT",
        body: {
          academic_year_id: selectedSessionId,
          section_id: selectedSectionId,
          chapter_id: chapterId,
          status,
          periods_taken: periodsTaken,
        },
      });
      showToastMsg("Section progress saved.");
      await loadWorkspace(selectedSessionId, selectedSectionId, selectedClassId);
    } catch (err: any) {
      setError(err.message || "Failed to update progress.");
    } finally {
      setSubmitting(false);
    }
  };

  const tabs = [
    { id: "setup", label: "Syllabus Setup", icon: BookOpen },
    { id: "chapters", label: "Chapters & Topics", icon: ListTree },
    { id: "progress", label: "Progress Tracking", icon: CheckSquare },
  ];

  return (
    <div className="space-y-6 pb-12">
      <AcademicsNavHeader
        title="Syllabus Management"
        subtitle="Build class-level curriculum units & chapters while tracking completion independently per section."
        sessions={sessions}
        selectedSessionId={selectedSessionId}
        onSessionChange={(id) => setSelectedSessionId(id)}
        tabs={tabs}
        activeTab={activeTab}
        onTabChange={(t) => setActiveTab(t as SyllabusTab)}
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

      {/* FILTER BAR */}
      <div className="bg-white rounded-2xl border border-[#E6EAF3] p-4 shadow-sm flex flex-wrap items-center gap-4">
        <div>
          <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">Class</label>
          <select
            value={selectedClassId}
            onChange={(e) => handleClassChange(e.target.value)}
            className="px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC] font-medium"
          >
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">
            Section (For Progress)
          </label>
          <select
            value={selectedSectionId}
            onChange={(e) => handleSectionChange(e.target.value)}
            className="px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC] font-medium"
          >
            {currentClassSections.length === 0 && <option value="">No sections</option>}
            {currentClassSections.map((s) => (
              <option key={s.id} value={s.id}>
                Section {s.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">Subject Syllabus</label>
          <select
            value={currentSyllabus?.id || ""}
            onChange={(e) => setSelectedSyllabusId(e.target.value)}
            className="px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC] font-medium min-w-[200px]"
          >
            {syllabi.length === 0 && <option value="">No syllabi created for this class</option>}
            {syllabi.map((s) => (
              <option key={s.id} value={s.id}>
                {s.subject_name} · {s.title}
              </option>
            ))}
          </select>
        </div>

        {currentSyllabus && (
          <div className="ml-auto flex items-center gap-3 bg-[#F8FAFC] border border-[#E6EAF3] rounded-xl px-4 py-2">
            <div>
              <p className="text-[11px] font-semibold uppercase text-[#5B6478]">Overall Completion</p>
              <p className="text-lg font-bold text-[#2158E0]">{currentSyllabus.completion_pct ?? 0}%</p>
            </div>
          </div>
        )}
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-8 text-center text-sm text-[#5B6478]">
          Loading syllabus...
        </div>
      ) : (
        <>
          {activeTab === "setup" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <form
                onSubmit={handleCreateSyllabus}
                className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-4 h-fit"
              >
                <h2 className="text-base font-bold text-[#141A2E]">Create Class Syllabus</h2>
                <div>
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1">Subject</label>
                  <select
                    required
                    value={newSubjectId}
                    onChange={(e) => setNewSubjectId(e.target.value)}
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
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1">Syllabus Title</label>
                  <input
                    type="text"
                    required
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="e.g. Class 10 Mathematics Annual Syllabus"
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1">Notes / Overview</label>
                  <textarea
                    rows={3}
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                    placeholder="Board alignment, textbooks, reference materials"
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 text-sm font-semibold text-white bg-[#2158E0] rounded-xl hover:bg-blue-700 disabled:opacity-50"
                >
                  Create Syllabus
                </button>
              </form>

              <div className="lg:col-span-2 bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm">
                <h2 className="text-base font-bold text-[#141A2E] mb-4">
                  Subject Syllabi ({syllabi.length})
                </h2>
                {syllabi.length === 0 ? (
                  <p className="text-sm text-[#5B6478] py-8 text-center">
                    No syllabi created for this class yet. Use the form to create one.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {syllabi.map((s) => (
                      <div
                        key={s.id}
                        onClick={() => setSelectedSyllabusId(s.id)}
                        className={`p-4 rounded-xl border cursor-pointer transition-all ${
                          currentSyllabus?.id === s.id
                            ? "border-[#2158E0] bg-blue-50/40"
                            : "border-[#E6EAF3] hover:border-[#2158E0]/50"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <p className="text-sm font-bold text-[#141A2E]">
                              {s.subject_name} · {s.title}
                            </p>
                            <p className="text-xs text-[#5B6478] mt-0.5">
                              {s.units.length} units · {s.units.reduce((sum, u) => sum + u.chapters.length, 0)} chapters
                            </p>
                          </div>
                          <div className="text-right">
                            <span className="text-sm font-bold text-[#1FAE7A]">{s.completion_pct ?? 0}%</span>
                            <p className="text-[10px] text-[#5B6478]">Section Progress</p>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === "chapters" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="space-y-5">
                <form
                  onSubmit={handleAddUnit}
                  className="bg-white rounded-2xl border border-[#E6EAF3] p-4 shadow-sm space-y-3"
                >
                  <h3 className="text-sm font-bold text-[#141A2E]">1. Add Unit</h3>
                  <input
                    type="text"
                    required
                    value={unitTitle}
                    onChange={(e) => setUnitTitle(e.target.value)}
                    placeholder="e.g. Unit I: Number Systems"
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  />
                  <button
                    type="submit"
                    disabled={submitting || !currentSyllabus}
                    className="w-full py-2 text-xs font-semibold text-white bg-[#2158E0] rounded-xl disabled:opacity-50"
                  >
                    Add Unit
                  </button>
                </form>

                <form
                  onSubmit={handleAddChapter}
                  className="bg-white rounded-2xl border border-[#E6EAF3] p-4 shadow-sm space-y-3"
                >
                  <h3 className="text-sm font-bold text-[#141A2E]">2. Add Chapter</h3>
                  <select
                    value={selectedUnitId || currentSyllabus?.units[0]?.id || ""}
                    onChange={(e) => setSelectedUnitId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  >
                    {(currentSyllabus?.units || []).map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.title}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    value={chTitle}
                    onChange={(e) => setChTitle(e.target.value)}
                    placeholder="Chapter title"
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="date"
                      value={chTargetDate}
                      onChange={(e) => setChTargetDate(e.target.value)}
                      className="px-3 py-2 text-xs border border-[#E6EAF3] rounded-xl"
                    />
                    <input
                      type="number"
                      min={1}
                      value={chPeriods}
                      onChange={(e) => setChPeriods(Number(e.target.value))}
                      placeholder="Periods"
                      className="px-3 py-2 text-xs border border-[#E6EAF3] rounded-xl"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting || !currentSyllabus?.units.length}
                    className="w-full py-2 text-xs font-semibold text-white bg-[#2158E0] rounded-xl disabled:opacity-50"
                  >
                    Add Chapter
                  </button>
                </form>

                <form
                  onSubmit={handleAddTopic}
                  className="bg-white rounded-2xl border border-[#E6EAF3] p-4 shadow-sm space-y-3"
                >
                  <h3 className="text-sm font-bold text-[#141A2E]">3. Add Topic</h3>
                  <select
                    value={selectedChapterId || allChaptersInSyllabus[0]?.id || ""}
                    onChange={(e) => setSelectedChapterId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  >
                    {allChaptersInSyllabus.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.title}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    value={topicTitle}
                    onChange={(e) => setTopicTitle(e.target.value)}
                    placeholder="Topic name"
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  />
                  <button
                    type="submit"
                    disabled={submitting || allChaptersInSyllabus.length === 0}
                    className="w-full py-2 text-xs font-semibold text-white bg-[#1FAE7A] rounded-xl disabled:opacity-50"
                  >
                    Add Topic
                  </button>
                </form>
              </div>

              <div className="lg:col-span-2 bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-4">
                <h2 className="text-base font-bold text-[#141A2E]">
                  {currentSyllabus ? `${currentSyllabus.subject_name} · Structure` : "Curriculum Tree"}
                </h2>
                {!currentSyllabus || currentSyllabus.units.length === 0 ? (
                  <p className="text-sm text-[#5B6478] py-8 text-center">No units or chapters added yet.</p>
                ) : (
                  <div className="space-y-4">
                    {currentSyllabus.units.map((u) => (
                      <div key={u.id} className="border border-[#E6EAF3] rounded-xl p-4 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-sm font-bold text-[#141A2E]">{u.title}</h3>
                          <button
                            type="button"
                            onClick={() => handleDeleteNode("units", u.id)}
                            className="p-1 text-red-500 hover:bg-red-50 rounded"
                            title="Delete Unit"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        {u.chapters.length === 0 ? (
                          <p className="text-xs text-[#9CA3AF]">No chapters in this unit.</p>
                        ) : (
                          <div className="space-y-2.5 pl-3 border-l-2 border-[#E6EAF3]">
                            {u.chapters.map((ch) => (
                              <div key={ch.id} className="bg-[#F8FAFC] rounded-xl p-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <p className="text-sm font-semibold text-[#141A2E]">{ch.title}</p>
                                  <div className="flex items-center gap-2">
                                    <span className="text-[11px] text-[#5B6478]">
                                      {ch.planned_periods} periods {ch.target_date ? `· Target ${ch.target_date}` : ""}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteNode("chapters", ch.id)}
                                      className="p-1 text-red-500 hover:bg-red-50 rounded"
                                      title="Delete Chapter"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  </div>
                                </div>
                                {ch.topics.length > 0 && (
                                  <div className="flex flex-wrap gap-1.5 mt-2">
                                    {ch.topics.map((t) => (
                                      <span
                                        key={t.id}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded-md bg-white border border-[#E6EAF3] text-[#5B6478]"
                                      >
                                        <span>{t.title}</span>
                                        <button
                                          type="button"
                                          onClick={() => handleDeleteNode("topics", t.id)}
                                          className="text-red-400 hover:text-red-600"
                                          title="Delete Topic"
                                        >
                                          <X className="w-3 h-3" />
                                        </button>
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === "progress" && (
            <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-[#141A2E]">
                    Section Completion Tracking ({currentSyllabus?.completion_pct ?? 0}%)
                  </h2>
                  <p className="text-xs text-[#5B6478]">
                    Completion status is tracked independently per section (Section A and Section B can progress at different paces).
                  </p>
                </div>
                <div className="w-44 h-2.5 bg-[#E6EAF3] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#1FAE7A] rounded-full transition-all"
                    style={{ width: `${currentSyllabus?.completion_pct ?? 0}%` }}
                  />
                </div>
              </div>

              {allChaptersInSyllabus.length === 0 ? (
                <p className="text-sm text-[#5B6478] py-8 text-center">
                  Add units and chapters in Chapters & Topics first.
                </p>
              ) : (
                <div className="divide-y divide-[#E6EAF3]">
                  {allChaptersInSyllabus.map((ch) => {
                    const st = ch.progress?.status || "not_started";
                    const taken = ch.progress?.periods_taken ?? 0;
                    return (
                      <div key={ch.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <p className="text-[11px] font-semibold uppercase text-[#5B6478]">{ch.unitTitle}</p>
                          <p className="text-sm font-bold text-[#141A2E]">{ch.title}</p>
                          <p className="text-xs text-[#5B6478]">
                            Planned: {ch.planned_periods} periods
                            {ch.progress?.completed_date ? ` · Completed ${ch.progress.completed_date}` : ""}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            disabled={submitting}
                            value={st}
                            onChange={(e) => handleProgressChange(ch.id, e.target.value as any, taken)}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-xl border ${
                              st === "completed"
                                ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                                : st === "in_progress"
                                ? "bg-amber-50 border-amber-200 text-amber-700"
                                : "bg-[#F8FAFC] border-[#E6EAF3] text-[#5B6478]"
                            }`}
                          >
                            <option value="not_started">Not Started</option>
                            <option value="in_progress">In Progress</option>
                            <option value="completed">Completed</option>
                          </select>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
