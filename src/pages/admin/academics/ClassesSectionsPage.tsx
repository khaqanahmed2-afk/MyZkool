import React, { useState, useEffect, useCallback } from "react";
import {
  Layers,
  Grid,
  UserCheck,
  Users,
  Plus,
  Archive,
  ChevronUp,
  ChevronDown,
  Search,
  CheckCircle2,
  AlertCircle,
  Edit2,
  X,
} from "lucide-react";
import { academicsRequest } from "../../../lib/academicsApi";
import { AcademicsNavHeader } from "../../../components/admin/academics/AcademicsNavHeader";
import type {
  AcademicSessionRecord,
  AcademicClassRecord,
  AcademicSectionRecord,
  TeacherStaffOption,
  StudentAllocationRow,
} from "../../../types/academics";

type ClassesTab = "classes" | "sections" | "class_teachers" | "student_allocation";

export default function ClassesSectionsPage() {
  const [activeTab, setActiveTab] = useState<ClassesTab>("classes");
  const [sessions, setSessions] = useState<AcademicSessionRecord[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>("");
  const [classes, setClasses] = useState<AcademicClassRecord[]>([]);
  const [teachers, setTeachers] = useState<TeacherStaffOption[]>([]);
  const [allocations, setAllocations] = useState<StudentAllocationRow[]>([]);
  const [includeArchived, setIncludeArchived] = useState(false);

  // Filters for Student Allocation & Sections
  const [selectedClassId, setSelectedClassId] = useState<string>("");
  const [filterSectionId, setFilterSectionId] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Add/Edit Class Modal
  const [showClassModal, setShowClassModal] = useState(false);
  const [editingClass, setEditingClass] = useState<AcademicClassRecord | null>(null);
  const [className, setClassName] = useState("");
  const [classDisplayName, setClassDisplayName] = useState("");
  const [classCode, setClassCode] = useState("");
  const [initialSections, setInitialSections] = useState("A, B");

  // Add/Edit Section Modal
  const [showSectionModal, setShowSectionModal] = useState(false);
  const [editingSection, setEditingSection] = useState<AcademicSectionRecord | null>(null);
  const [secClassId, setSecClassId] = useState("");
  const [secName, setSecName] = useState("");
  const [secCapacity, setSecCapacity] = useState(40);
  const [secRoomNo, setSecRoomNo] = useState("");

  // Roll No inline edits
  const [rollDrafts, setRollDrafts] = useState<Record<string, string>>({});

  const showToastMsg = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const loadSessions = useCallback(async () => {
    try {
      const list = await academicsRequest<AcademicSessionRecord[]>("/sessions");
      setSessions(list);
      setSelectedSessionId((prev) => {
        if (prev && list.some((s) => s.id === prev)) return prev;
        return list.find((s) => s.is_current || s.status === "active")?.id || list[0]?.id || "";
      });
    } catch (err: any) {
      setError(err.message || "Failed to load academic sessions.");
    }
  }, []);

  const loadClassesAndTeachers = useCallback(async () => {
    if (!selectedSessionId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [clsData, teacherData] = await Promise.all([
        academicsRequest<AcademicClassRecord[]>(
          `/classes?academicYearId=${encodeURIComponent(selectedSessionId)}&includeArchived=${includeArchived}`
        ),
        academicsRequest<TeacherStaffOption[]>("/teachers"),
      ]);
      setClasses(clsData);
      setTeachers(teacherData);
      setSelectedClassId((prev) => {
        if (prev && clsData.some((c) => c.id === prev)) return prev;
        return clsData[0]?.id || "";
      });
    } catch (err: any) {
      setError(err.message || "Failed to load classes and sections.");
    } finally {
      setLoading(false);
    }
  }, [selectedSessionId, includeArchived]);

  const loadAllocations = useCallback(async () => {
    if (!selectedSessionId) return;
    try {
      const params = new URLSearchParams({ academicYearId: selectedSessionId });
      if (selectedClassId) params.set("classId", selectedClassId);
      if (filterSectionId) params.set("sectionId", filterSectionId);
      if (searchQuery.trim()) params.set("search", searchQuery.trim());
      const list = await academicsRequest<StudentAllocationRow[]>(`/student-allocations?${params.toString()}`);
      setAllocations(list);
      const rolls: Record<string, string> = {};
      list.forEach((r) => {
        rolls[r.enrollment_id] = r.roll_no || "";
      });
      setRollDrafts(rolls);
    } catch (err: any) {
      setError(err.message || "Failed to load student allocations.");
    }
  }, [selectedSessionId, selectedClassId, filterSectionId, searchQuery]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    loadClassesAndTeachers();
  }, [loadClassesAndTeachers]);

  useEffect(() => {
    if (activeTab === "student_allocation" && selectedSessionId) {
      loadAllocations();
    }
  }, [activeTab, selectedSessionId, loadAllocations]);

  const activeClass = classes.find((c) => c.id === selectedClassId) || null;
  const allSectionsFlat = classes.flatMap((c) =>
    (c.sections || []).map((s) => ({ ...s, className: c.name }))
  );

  const handleSaveClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSessionId) return;
    setSubmitting(true);
    setError(null);
    try {
      if (editingClass) {
        await academicsRequest(`/classes/${editingClass.id}`, {
          method: "PATCH",
          body: {
            name: className.trim(),
            display_name: classDisplayName.trim() || className.trim(),
            code: classCode.trim() || null,
          },
        });
        showToastMsg(`Updated class ${className.trim()}.`);
      } else {
        const secs = initialSections
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        await academicsRequest("/classes", {
          method: "POST",
          body: {
            academic_year_id: selectedSessionId,
            name: className.trim(),
            display_name: classDisplayName.trim() || className.trim(),
            code: classCode.trim() || null,
            initial_sections: secs.length > 0 ? secs : ["A"],
          },
        });
        showToastMsg(`Created class ${className.trim()}.`);
      }
      setShowClassModal(false);
      setEditingClass(null);
      await loadClassesAndTeachers();
    } catch (err: any) {
      setError(err.message || "Failed to save class.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleArchiveClass = async (cls: AcademicClassRecord) => {
    if (cls.status === "archived") {
      try {
        await academicsRequest(`/classes/${cls.id}`, {
          method: "PATCH",
          body: { status: "active" },
        });
        await loadClassesAndTeachers();
        showToastMsg(`Restored class ${cls.name}.`);
      } catch (err: any) {
        setError(err.message || "Failed to restore class.");
      }
      return;
    }

    if (
      !window.confirm(
        `Archive "${cls.name}"? Existing student records, fees, and attendance will never be deleted.`
      )
    ) {
      return;
    }
    try {
      await academicsRequest(`/classes/${cls.id}/archive`, { method: "POST" });
      await loadClassesAndTeachers();
      showToastMsg(`Archived class ${cls.name}.`);
    } catch (err: any) {
      setError(err.message || "Failed to archive class.");
    }
  };

  const handleReorderClass = async (idx: number, dir: "up" | "down") => {
    const targetIdx = dir === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= classes.length) return;
    const current = classes[idx];
    const swap = classes[targetIdx];
    try {
      await Promise.all([
        academicsRequest(`/classes/${current.id}`, {
          method: "PATCH",
          body: { sort_order: swap.sort_order },
        }),
        academicsRequest(`/classes/${swap.id}`, {
          method: "PATCH",
          body: { sort_order: current.sort_order },
        }),
      ]);
      await loadClassesAndTeachers();
    } catch (err: any) {
      setError(err.message || "Failed to reorder classes.");
    }
  };

  const handleSaveSection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSessionId) return;
    setSubmitting(true);
    setError(null);
    try {
      if (editingSection) {
        await academicsRequest(`/sections/${editingSection.id}`, {
          method: "PATCH",
          body: {
            name: secName.trim().toUpperCase(),
            capacity: secCapacity,
            room_no: secRoomNo.trim() || null,
          },
        });
        showToastMsg(`Updated Section ${secName.trim().toUpperCase()}.`);
      } else {
        await academicsRequest("/sections", {
          method: "POST",
          body: {
            academic_year_id: selectedSessionId,
            class_id: secClassId || selectedClassId,
            name: secName.trim().toUpperCase(),
            capacity: secCapacity,
            room_no: secRoomNo.trim() || null,
          },
        });
        showToastMsg(`Created Section ${secName.trim().toUpperCase()}.`);
      }
      setShowSectionModal(false);
      setEditingSection(null);
      await loadClassesAndTeachers();
    } catch (err: any) {
      setError(err.message || "Failed to save section.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssignClassTeacher = async (sectionId: string, staffId: string) => {
    if (!selectedSessionId || !staffId) return;
    setError(null);
    try {
      await academicsRequest("/class-teachers", {
        method: "POST",
        body: {
          academic_year_id: selectedSessionId,
          section_id: sectionId,
          staff_id: staffId,
          is_primary: true,
        },
      });
      await loadClassesAndTeachers();
      showToastMsg("Class teacher assigned.");
    } catch (err: any) {
      setError(err.message || "Failed to assign class teacher.");
    }
  };

  const handleRemoveClassTeacher = async (assignmentId: string) => {
    try {
      await academicsRequest(`/class-teachers/${assignmentId}`, { method: "DELETE" });
      await loadClassesAndTeachers();
      showToastMsg("Class teacher removed.");
    } catch (err: any) {
      setError(err.message || "Failed to remove class teacher.");
    }
  };

  const handleUpdateStudentAllocation = async (
    row: StudentAllocationRow,
    newSectionId: string | null,
    newRollNo?: string
  ) => {
    if (!selectedSessionId) return;
    try {
      await academicsRequest("/student-allocations", {
        method: "PATCH",
        body: {
          academic_year_id: selectedSessionId,
          enrollment_id: row.enrollment_id,
          section_id: newSectionId,
          roll_no: newRollNo !== undefined ? newRollNo : row.roll_no,
        },
      });
      await Promise.all([loadAllocations(), loadClassesAndTeachers()]);
      showToastMsg(`Updated allocation for ${row.full_name}.`);
    } catch (err: any) {
      setError(err.message || "Failed to update student allocation.");
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto pb-12">
      <AcademicsNavHeader
        title="Classes & Sections"
        subtitle="Configure classes, sections, classroom capacities, class teachers, and student allocations."
        sessions={sessions}
        selectedSessionId={selectedSessionId}
        onSessionChange={setSelectedSessionId}
        tabs={[
          { id: "classes", label: "Classes", icon: Layers, badge: classes.length },
          { id: "sections", label: "Sections", icon: Grid, badge: allSectionsFlat.length },
          { id: "class_teachers", label: "Class Teachers", icon: UserCheck },
          { id: "student_allocation", label: "Student Allocation", icon: Users },
        ]}
        activeTab={activeTab}
        onTabChange={(t) => setActiveTab(t as ClassesTab)}
        actions={
          <div className="flex items-center gap-2">
            <label className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-[#5B6478] cursor-pointer px-2">
              <input
                type="checkbox"
                checked={includeArchived}
                onChange={(e) => setIncludeArchived(e.target.checked)}
                className="accent-[#2158E0]"
              />
              <span>Show archived</span>
            </label>
            <button
              type="button"
              disabled={!selectedSessionId}
              onClick={() => {
                setEditingClass(null);
                setClassName("");
                setClassDisplayName("");
                setClassCode("");
                setInitialSections("A, B");
                setShowClassModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2158E0] hover:bg-[#1a4ec4] text-white text-xs font-semibold shadow-xs cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>Add Class</span>
            </button>
          </div>
        }
      />

      {toast && (
        <div className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#1FAE7A] shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {error && (
        <div className="mb-4 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)} className="text-red-500 cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-16 rounded-2xl bg-white border border-[#E6EAF3] animate-pulse" />
          ))}
        </div>
      ) : activeTab === "classes" ? (
        <div className="bg-white border border-[#E6EAF3] rounded-2xl overflow-hidden">
          {classes.length === 0 ? (
            <div className="p-10 text-center">
              <Layers className="w-10 h-10 text-slate-300 mx-auto mb-3" />
              <h3 className="text-base font-bold text-[#141A2E]">No classes found in this session</h3>
              <p className="text-xs text-[#5B6478] mt-1 mb-4">
                Add classes manually or copy structure from a previous academic session.
              </p>
              <button
                type="button"
                onClick={() => setShowClassModal(true)}
                className="px-4 py-2 rounded-xl bg-[#2158E0] text-white text-xs font-semibold cursor-pointer"
              >
                Create First Class
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E6EAF3] bg-[#F8FAFC] text-xs font-semibold text-[#5B6478]">
                    <th className="py-3 px-4">Order</th>
                    <th className="py-3 px-4">Class Name</th>
                    <th className="py-3 px-4">Code</th>
                    <th className="py-3 px-4">Sections</th>
                    <th className="py-3 px-4">Active Students</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6EAF3] text-sm">
                  {classes.map((cls, idx) => (
                    <tr key={cls.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleReorderClass(idx, "up")}
                            aria-label={`Move ${cls.name} up`}
                            className="p-1 text-slate-400 hover:text-[#141A2E] disabled:opacity-30 cursor-pointer"
                          >
                            <ChevronUp className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === classes.length - 1}
                            onClick={() => handleReorderClass(idx, "down")}
                            aria-label={`Move ${cls.name} down`}
                            className="p-1 text-slate-400 hover:text-[#141A2E] disabled:opacity-30 cursor-pointer"
                          >
                            <ChevronDown className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#141A2E]">{cls.name}</div>
                        {cls.display_name && cls.display_name !== cls.name && (
                          <div className="text-xs text-[#5B6478]">{cls.display_name}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs font-mono text-[#5B6478]">{cls.code || "—"}</td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap gap-1">
                          {(cls.sections || []).map((s) => (
                            <span
                              key={s.id}
                              className="px-2 py-0.5 rounded-md bg-blue-50 text-[#2158E0] text-xs font-semibold"
                            >
                              {s.name}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-semibold text-[#141A2E]">{cls.student_count || 0}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            cls.status === "active"
                              ? "bg-emerald-50 text-[#1FAE7A]"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {cls.status === "active" ? "Active" : "Archived"}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingClass(cls);
                              setClassName(cls.name);
                              setClassDisplayName(cls.display_name || "");
                              setClassCode(cls.code || "");
                              setShowClassModal(true);
                            }}
                            className="p-1.5 text-[#5B6478] hover:text-[#2158E0] rounded-lg cursor-pointer"
                            aria-label={`Edit ${cls.name}`}
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleArchiveClass(cls)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E6EAF3] hover:bg-slate-100 text-xs font-semibold text-[#5B6478] cursor-pointer"
                          >
                            <Archive className="w-3.5 h-3.5" />
                            <span>{cls.status === "archived" ? "Restore" : "Archive"}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : activeTab === "sections" ? (
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          <div className="bg-white border border-[#E6EAF3] rounded-2xl p-4 space-y-2">
            <h3 className="text-xs font-bold text-[#5B6478] px-2 pb-1">Select Class</h3>
            {classes.map((cls) => (
              <button
                key={cls.id}
                type="button"
                onClick={() => setSelectedClassId(cls.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
                  selectedClassId === cls.id
                    ? "bg-[#2158E0] text-white"
                    : "text-[#141A2E] hover:bg-[#F8FAFC]"
                }`}
              >
                <span className="truncate">{cls.name}</span>
                <span
                  className={`text-xs px-2 py-0.5 rounded-full ${
                    selectedClassId === cls.id ? "bg-white/20 text-white" : "bg-slate-100 text-[#5B6478]"
                  }`}
                >
                  {cls.sections?.length || 0}
                </span>
              </button>
            ))}
          </div>

          <div className="lg:col-span-3 bg-white border border-[#E6EAF3] rounded-2xl p-5 space-y-4">
            {activeClass ? (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E6EAF3] pb-3">
                  <div>
                    <h2 className="text-base font-bold text-[#141A2E]">{activeClass.name} · Sections</h2>
                    <p className="text-xs text-[#5B6478]">
                      Configure section capacities and classroom numbers.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSection(null);
                      setSecClassId(activeClass.id);
                      setSecName("");
                      setSecCapacity(40);
                      setSecRoomNo("");
                      setShowSectionModal(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2158E0] text-white text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Section</span>
                  </button>
                </div>

                {!activeClass.sections || activeClass.sections.length === 0 ? (
                  <div className="py-10 text-center text-xs text-[#5B6478]">
                    No sections configured for {activeClass.name}.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {activeClass.sections.map((sec) => {
                      const count = sec.student_count || 0;
                      const cap = sec.capacity || 40;
                      const nearCap = count >= cap;
                      return (
                        <div
                          key={sec.id}
                          className="p-4 rounded-xl border border-[#E6EAF3] bg-[#F8FAFC] flex items-start justify-between gap-3"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-[#141A2E]">Section {sec.name}</span>
                              {sec.room_no && (
                                <span className="px-2 py-0.5 rounded-md bg-white border border-[#E6EAF3] text-[11px] font-medium text-[#5B6478]">
                                  Room {sec.room_no}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-[#5B6478] mt-1">
                              Strength:{" "}
                              <span className={`font-semibold ${nearCap ? "text-amber-700" : "text-[#141A2E]"}`}>
                                {count} / {cap}
                              </span>
                            </p>
                            {sec.class_teacher && (
                              <p className="text-xs text-[#1FAE7A] font-medium mt-1">
                                Class teacher: {sec.class_teacher.full_name}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingSection(sec);
                              setSecClassId(sec.class_id);
                              setSecName(sec.name);
                              setSecCapacity(sec.capacity || 40);
                              setSecRoomNo(sec.room_no || "");
                              setShowSectionModal(true);
                            }}
                            className="p-1.5 text-[#5B6478] hover:text-[#2158E0] bg-white border border-[#E6EAF3] rounded-lg cursor-pointer"
                            aria-label={`Edit Section ${sec.name}`}
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              <div className="py-12 text-center text-xs text-[#5B6478]">Select a class to manage sections.</div>
            )}
          </div>
        </div>
      ) : activeTab === "class_teachers" ? (
        <div className="bg-white border border-[#E6EAF3] rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#141A2E]">Class Teacher Assignments</h2>
              <p className="text-xs text-[#5B6478]">
                Assign existing teaching staff from the Staff Directory as primary class teachers per section.
              </p>
            </div>
            {teachers.length === 0 && (
              <span className="text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-xl">
                No active teachers found in Staff Directory yet.
              </span>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E6EAF3] text-xs font-semibold text-[#5B6478]">
                  <th className="py-2.5 px-3">Class & Section</th>
                  <th className="py-2.5 px-3">Classroom</th>
                  <th className="py-2.5 px-3">Students</th>
                  <th className="py-2.5 px-3">Assigned Class Teacher</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6EAF3] text-sm">
                {allSectionsFlat.map((sec) => (
                  <tr key={sec.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 px-3 font-semibold text-[#141A2E]">
                      {sec.className} · Section {sec.name}
                    </td>
                    <td className="py-3 px-3 text-xs text-[#5B6478]">{sec.room_no || "—"}</td>
                    <td className="py-3 px-3 text-xs text-[#5B6478]">
                      {sec.student_count || 0} / {sec.capacity}
                    </td>
                    <td className="py-3 px-3">
                      <select
                        value={sec.class_teacher?.staff_id || ""}
                        onChange={(e) => {
                          if (e.target.value) handleAssignClassTeacher(sec.id, e.target.value);
                        }}
                        className="w-full max-w-xs px-3 py-1.5 text-xs font-medium border border-[#E6EAF3] rounded-lg bg-white"
                      >
                        <option value="">Unassigned</option>
                        {teachers.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.full_name} {t.employee_code ? `(${t.employee_code})` : ""}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-3 text-right">
                      {sec.class_teacher && (
                        <button
                          type="button"
                          onClick={() => handleRemoveClassTeacher(sec.class_teacher!.assignment_id)}
                          className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                        >
                          Unassign
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-[#E6EAF3] rounded-2xl p-5 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={selectedClassId}
                onChange={(e) => {
                  setSelectedClassId(e.target.value);
                  setFilterSectionId("");
                }}
                className="px-3 py-2 text-xs font-semibold border border-[#E6EAF3] rounded-xl bg-[#F8FAFC]"
              >
                <option value="">All Classes</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>

              <select
                value={filterSectionId}
                onChange={(e) => setFilterSectionId(e.target.value)}
                className="px-3 py-2 text-xs font-semibold border border-[#E6EAF3] rounded-xl bg-[#F8FAFC]"
              >
                <option value="">All Sections</option>
                <option value="unassigned">Unassigned section</option>
                {(activeClass?.sections || []).map((s) => (
                  <option key={s.id} value={s.id}>
                    Section {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="relative w-full md:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search student, admission no, roll..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-[#E6EAF3] rounded-xl bg-[#F8FAFC]"
              />
            </div>
          </div>

          {allocations.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#5B6478] border border-dashed border-[#E6EAF3] rounded-xl">
              No active student enrollments match these filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E6EAF3] text-xs font-semibold text-[#5B6478]">
                    <th className="py-2.5 px-3">Admission No</th>
                    <th className="py-2.5 px-3">Student</th>
                    <th className="py-2.5 px-3">Class</th>
                    <th className="py-2.5 px-3">Section</th>
                    <th className="py-2.5 px-3">Roll No</th>
                    <th className="py-2.5 px-3 text-right">Save Roll</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6EAF3] text-sm">
                  {allocations.map((row) => {
                    const clsObj = classes.find((c) => c.id === row.class_id);
                    const clsSections = clsObj?.sections || [];
                    return (
                      <tr key={row.enrollment_id} className="hover:bg-[#F8FAFC]">
                        <td className="py-2.5 px-3 text-xs font-mono text-[#5B6478]">{row.admission_no}</td>
                        <td className="py-2.5 px-3 font-semibold text-[#141A2E]">{row.full_name}</td>
                        <td className="py-2.5 px-3 text-xs text-[#5B6478]">{row.class_name || "—"}</td>
                        <td className="py-2.5 px-3">
                          <select
                            value={row.section_id || ""}
                            onChange={(e) =>
                              handleUpdateStudentAllocation(row, e.target.value || null)
                            }
                            className="px-2.5 py-1.5 text-xs font-medium border border-[#E6EAF3] rounded-lg bg-white"
                          >
                            <option value="">Unassigned</option>
                            {clsSections.map((s) => (
                              <option key={s.id} value={s.id}>
                                Section {s.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            type="text"
                            value={rollDrafts[row.enrollment_id] ?? ""}
                            onChange={(e) =>
                              setRollDrafts((prev) => ({
                                ...prev,
                                [row.enrollment_id]: e.target.value,
                              }))
                            }
                            placeholder="Roll"
                            className="w-20 px-2.5 py-1 text-xs border border-[#E6EAF3] rounded-lg bg-white"
                          />
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateStudentAllocation(
                                row,
                                row.section_id,
                                rollDrafts[row.enrollment_id] || ""
                              )
                            }
                            className="px-2.5 py-1 rounded-lg bg-blue-50 text-[#2158E0] text-xs font-semibold hover:bg-blue-100 cursor-pointer"
                          >
                            Save
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Add/Edit Class Modal */}
      {showClassModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E6EAF3] shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#141A2E]">
                {editingClass ? `Edit ${editingClass.name}` : "Add New Class"}
              </h3>
              <button type="button" onClick={() => setShowClassModal(false)} className="text-slate-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveClass} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#141A2E] mb-1">Class Name</label>
                <input
                  type="text"
                  value={className}
                  onChange={(e) => setClassName(e.target.value)}
                  placeholder="e.g. Nursery, Class 1, Class 10"
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#141A2E] mb-1">Display Name</label>
                  <input
                    type="text"
                    value={classDisplayName}
                    onChange={(e) => setClassDisplayName(e.target.value)}
                    placeholder="Optional"
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#141A2E] mb-1">Code</label>
                  <input
                    type="text"
                    value={classCode}
                    onChange={(e) => setClassCode(e.target.value)}
                    placeholder="e.g. CLS-10"
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  />
                </div>
              </div>
              {!editingClass && (
                <div>
                  <label className="block text-xs font-semibold text-[#141A2E] mb-1">
                    Initial Sections (comma separated)
                  </label>
                  <input
                    type="text"
                    value={initialSections}
                    onChange={(e) => setInitialSections(e.target.value)}
                    placeholder="A, B, C"
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  />
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowClassModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#5B6478] border border-[#E6EAF3] rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#2158E0] rounded-xl cursor-pointer"
                >
                  {submitting ? "Saving..." : editingClass ? "Save Changes" : "Create Class"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add/Edit Section Modal */}
      {showSectionModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E6EAF3] shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#141A2E]">
                {editingSection ? `Edit Section ${editingSection.name}` : "Add Section"}
              </h3>
              <button type="button" onClick={() => setShowSectionModal(false)} className="text-slate-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveSection} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#141A2E] mb-1">Section Name</label>
                <input
                  type="text"
                  value={secName}
                  onChange={(e) => setSecName(e.target.value)}
                  placeholder="e.g. A, B, C"
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#141A2E] mb-1">Capacity</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={secCapacity}
                    onChange={(e) => setSecCapacity(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#141A2E] mb-1">Classroom / Room No</label>
                  <input
                    type="text"
                    value={secRoomNo}
                    onChange={(e) => setSecRoomNo(e.target.value)}
                    placeholder="e.g. Room 204"
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowSectionModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#5B6478] border border-[#E6EAF3] rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#2158E0] rounded-xl cursor-pointer"
                >
                  {submitting ? "Saving..." : editingSection ? "Save Section" : "Add Section"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
