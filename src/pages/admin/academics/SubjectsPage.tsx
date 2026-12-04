import React, { useState, useEffect, useCallback } from "react";
import {
  BookOpen,
  Layers,
  UserCheck,
  Plus,
  Archive,
  Edit2,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { academicsRequest } from "../../../lib/academicsApi";
import { AcademicsNavHeader } from "../../../components/admin/academics/AcademicsNavHeader";
import { STANDARD_SUBJECT_PRESETS } from "../../../types/curriculum";
import type {
  AcademicSessionRecord,
  AcademicClassRecord,
  AcademicSubjectRecord,
  AcademicSubjectType,
  ClassSubjectMapping,
  SubjectCategory,
  TeacherStaffOption,
  TeacherSubjectAssignmentRecord,
  StudentAllocationRow,
  StudentElectiveEnrollmentRecord,
} from "../../../types/academics";

type SubjectsTab = "directory" | "class_subjects" | "teacher_allocation" | "student_electives";

const TYPE_LABELS: Record<AcademicSubjectType, string> = {
  core: "Compulsory",
  compulsory: "Compulsory",
  elective: "Elective",
  co_scholastic: "Co-scholastic",
  activity: "Co-scholastic",
  other: "Other",
};

export default function SubjectsPage() {
  const [activeTab, setActiveTab] = useState<SubjectsTab>("directory");
  const [sessions, setSessions] = useState<AcademicSessionRecord[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>("");
  const [subjects, setSubjects] = useState<AcademicSubjectRecord[]>([]);
  const [classes, setClasses] = useState<AcademicClassRecord[]>([]);
  const [classSubjects, setClassSubjects] = useState<ClassSubjectMapping[]>([]);
  const [teachers, setTeachers] = useState<TeacherStaffOption[]>([]);
  const [teacherAssignments, setTeacherAssignments] = useState<TeacherSubjectAssignmentRecord[]>([]);
  const [studentRows, setStudentRows] = useState<StudentAllocationRow[]>([]);
  const [electiveEnrollments, setElectiveEnrollments] = useState<StudentElectiveEnrollmentRecord[]>([]);
  const [selectedStudentEnrollmentId, setSelectedStudentEnrollmentId] = useState<string>("");
  const [includeArchived, setIncludeArchived] = useState(false);

  const [selectedClassId, setSelectedClassId] = useState<string>("");
  const [selectedSectionId, setSelectedSectionId] = useState<string>("");

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Subject modal
  const [showSubjectModal, setShowSubjectModal] = useState(false);
  const [editingSubject, setEditingSubject] = useState<AcademicSubjectRecord | null>(null);
  const [subName, setSubName] = useState("");
  const [subCode, setSubCode] = useState("");
  const [subType, setSubType] = useState<AcademicSubjectType>("compulsory");
  const [subTheory, setSubTheory] = useState(true);
  const [subPractical, setSubPractical] = useState(false);

  // Add class-subject modal
  const [assignSubjectId, setAssignSubjectId] = useState("");
  const [assignCategory, setAssignCategory] = useState<SubjectCategory>("compulsory");
  const [assignPeriods, setAssignPeriods] = useState(5);

  // Add teacher allocation form
  const [allocSubjectId, setAllocSubjectId] = useState("");
  const [allocStaffId, setAllocStaffId] = useState("");
  const [allocPeriods, setAllocPeriods] = useState(5);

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

  const loadData = useCallback(async () => {
    if (!selectedSessionId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [subList, clsList, csList, teacherList, tsList, allocList, elecList] = await Promise.all([
        academicsRequest<AcademicSubjectRecord[]>(
          `/subjects?academicYearId=${encodeURIComponent(selectedSessionId)}&includeArchived=${includeArchived}`
        ),
        academicsRequest<AcademicClassRecord[]>(
          `/classes?academicYearId=${encodeURIComponent(selectedSessionId)}`
        ),
        academicsRequest<ClassSubjectMapping[]>(
          `/class-subjects?academicYearId=${encodeURIComponent(selectedSessionId)}`
        ),
        academicsRequest<TeacherStaffOption[]>("/teachers"),
        academicsRequest<TeacherSubjectAssignmentRecord[]>(
          `/teacher-subjects?academicYearId=${encodeURIComponent(selectedSessionId)}`
        ),
        academicsRequest<StudentAllocationRow[]>(
          `/student-allocation?academicYearId=${encodeURIComponent(selectedSessionId)}`
        ),
        academicsRequest<StudentElectiveEnrollmentRecord[]>(
          `/student-electives?academicYearId=${encodeURIComponent(selectedSessionId)}`
        ),
      ]);
      setSubjects(subList);
      setClasses(clsList);
      setClassSubjects(csList);
      setTeachers(teacherList);
      setTeacherAssignments(tsList);
      setStudentRows(allocList);
      setElectiveEnrollments(elecList);
      if (allocList[0] && !selectedStudentEnrollmentId) {
        setSelectedStudentEnrollmentId(allocList[0].enrollment_id);
      }

      setSelectedClassId((prev) => {
        const chosen = prev && clsList.some((c) => c.id === prev) ? prev : clsList[0]?.id || "";
        const chosenCls = clsList.find((c) => c.id === chosen);
        setSelectedSectionId((prevSec) => {
          if (prevSec && chosenCls?.sections?.some((s) => s.id === prevSec)) return prevSec;
          return chosenCls?.sections?.[0]?.id || "";
        });
        return chosen;
      });
    } catch (err: any) {
      setError(err.message || "Failed to load subjects data.");
    } finally {
      setLoading(false);
    }
  }, [selectedSessionId, includeArchived]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const activeClass = classes.find((c) => c.id === selectedClassId) || null;
  const activeClassSubjects = classSubjects.filter((cs) => cs.class_id === selectedClassId);
  const unassignedSubjectsForClass = subjects.filter(
    (s) => s.status === "active" && !activeClassSubjects.some((cs) => cs.subject_id === s.id)
  );
  const sectionAssignments = teacherAssignments.filter((a) => a.section_id === selectedSectionId);

  const handleSaveSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSessionId) return;
    setSubmitting(true);
    setError(null);
    try {
      if (editingSubject) {
        await academicsRequest(`/subjects/${editingSubject.id}`, {
          method: "PATCH",
          body: {
            name: subName.trim(),
            code: subCode.trim() || null,
            subject_type: subType,
            theory_applicable: subTheory,
            practical_applicable: subPractical,
          },
        });
        showToastMsg(`Updated subject ${subName.trim()}.`);
      } else {
        await academicsRequest("/subjects", {
          method: "POST",
          body: {
            academic_year_id: selectedSessionId,
            name: subName.trim(),
            code: subCode.trim() || null,
            subject_type: subType,
            theory_applicable: subTheory,
            practical_applicable: subPractical,
          },
        });
        showToastMsg(`Added subject ${subName.trim()}.`);
      }
      setShowSubjectModal(false);
      setEditingSubject(null);
      await loadData();
    } catch (err: any) {
      setError(err.message || "Failed to save subject.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleImportPresets = async () => {
    if (!selectedSessionId) return;
    setSubmitting(true);
    setError(null);
    try {
      let created = 0;
      for (const preset of STANDARD_SUBJECT_PRESETS) {
        const exists = subjects.some(
          (s) => s.name.trim().toLowerCase() === preset.name.trim().toLowerCase()
        );
        if (!exists) {
          await academicsRequest("/subjects", {
            method: "POST",
            body: {
              academic_year_id: selectedSessionId,
              name: preset.name,
              code: preset.code,
              subject_type:
                preset.subject_type === "core"
                  ? "compulsory"
                  : preset.subject_type === "activity"
                  ? "co_scholastic"
                  : preset.subject_type,
              theory_applicable: preset.subject_type !== "activity",
              practical_applicable: preset.code === "CS" || preset.code === "PHY" || preset.code === "CHE" || preset.code === "BIO",
            },
          });
          created++;
        }
      }
      await loadData();
      showToastMsg(created > 0 ? `Imported ${created} standard subjects.` : "All standard subjects already exist.");
    } catch (err: any) {
      setError(err.message || "Failed to import standard subjects.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleSubjectArchive = async (sub: AcademicSubjectRecord) => {
    try {
      await academicsRequest(`/subjects/${sub.id}`, {
        method: "PATCH",
        body: { status: sub.status === "active" ? "archived" : "active" },
      });
      await loadData();
      showToastMsg(`${sub.name} ${sub.status === "active" ? "archived" : "restored"}.`);
    } catch (err: any) {
      setError(err.message || "Failed to update subject status.");
    }
  };

  const handleAssignSubjectToClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSessionId || !selectedClassId || !assignSubjectId) return;
    setSubmitting(true);
    setError(null);
    const subj = subjects.find((s) => s.id === assignSubjectId);
    try {
      await academicsRequest("/class-subjects", {
        method: "PUT",
        body: {
          academic_year_id: selectedSessionId,
          class_id: selectedClassId,
          subject_id: assignSubjectId,
          category: assignCategory,
          periods_per_week: assignPeriods,
          has_theory: subj?.theory_applicable ?? true,
          has_practical: subj?.practical_applicable ?? false,
          is_active: true,
        },
      });
      setAssignSubjectId("");
      await loadData();
      showToastMsg("Subject mapped to class.");
    } catch (err: any) {
      setError(err.message || "Failed to map subject to class.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemoveClassSubject = async (mappingId: string) => {
    try {
      await academicsRequest(`/class-subjects/${mappingId}`, { method: "DELETE" });
      await loadData();
      showToastMsg("Subject removed from class.");
    } catch (err: any) {
      setError(err.message || "Failed to remove subject mapping.");
    }
  };

  const handleAssignTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSessionId || !selectedSectionId || !allocSubjectId || !allocStaffId) return;
    setSubmitting(true);
    setError(null);
    try {
      await academicsRequest("/teacher-subjects", {
        method: "POST",
        body: {
          academic_year_id: selectedSessionId,
          section_id: selectedSectionId,
          subject_id: allocSubjectId,
          staff_id: allocStaffId,
          periods_per_week: allocPeriods,
        },
      });
      setAllocSubjectId("");
      setAllocStaffId("");
      await loadData();
      showToastMsg("Teacher assigned to subject.");
    } catch (err: any) {
      setError(err.message || "Failed to assign teacher.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemoveTeacherAssignment = async (id: string) => {
    try {
      await academicsRequest(`/teacher-subjects/${id}`, { method: "DELETE" });
      await loadData();
      showToastMsg("Teacher allocation removed.");
    } catch (err: any) {
      setError(err.message || "Failed to remove teacher allocation.");
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto pb-12">
      <AcademicsNavHeader
        title="Subjects & Allocations"
        subtitle="Manage subject catalog, compulsory/elective/co-scholastic class mappings, and section teacher allocations."
        sessions={sessions}
        selectedSessionId={selectedSessionId}
        onSessionChange={setSelectedSessionId}
        tabs={[
          { id: "directory", label: "Subject Directory", icon: BookOpen, badge: subjects.length },
          { id: "class_subjects", label: "Class Subjects", icon: Layers },
          { id: "teacher_allocation", label: "Teacher Allocation", icon: UserCheck },
          { id: "student_electives", label: "Student Electives", icon: CheckCircle2 },
        ]}
        activeTab={activeTab}
        onTabChange={(t) => setActiveTab(t as SubjectsTab)}
        actions={
          <div className="flex flex-wrap items-center gap-2">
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
              disabled={!selectedSessionId || submitting}
              onClick={handleImportPresets}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E6EAF3] bg-white hover:bg-[#F8FAFC] text-[#141A2E] text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#2158E0]" />
              <span>Load Standard Subjects</span>
            </button>
            <button
              type="button"
              disabled={!selectedSessionId}
              onClick={() => {
                setEditingSubject(null);
                setSubName("");
                setSubCode("");
                setSubType("compulsory");
                setSubTheory(true);
                setSubPractical(false);
                setShowSubjectModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2158E0] hover:bg-[#1a4ec4] text-white text-xs font-semibold shadow-xs cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>Add Subject</span>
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
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-16 rounded-2xl bg-white border border-[#E6EAF3] animate-pulse" />
          ))}
        </div>
      ) : activeTab === "directory" ? (
        <div className="bg-white border border-[#E6EAF3] rounded-2xl overflow-hidden">
          {subjects.length === 0 ? (
            <div className="p-10 text-center">
              <BookOpen className="w-10 h-10 text-slate-300 mx-auto mb-3" />
              <h3 className="text-base font-bold text-[#141A2E]">No subjects configured yet</h3>
              <p className="text-xs text-[#5B6478] mt-1 mb-4">
                Add subjects individually or click "Load Standard Subjects" to populate common K-12 subjects.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E6EAF3] bg-[#F8FAFC] text-xs font-semibold text-[#5B6478]">
                    <th className="py-3 px-4">Subject Name</th>
                    <th className="py-3 px-4">Code</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Assessment Mode</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6EAF3] text-sm">
                  {subjects.map((sub) => (
                    <tr key={sub.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-3 px-4 font-semibold text-[#141A2E]">{sub.name}</td>
                      <td className="py-3 px-4 text-xs font-mono text-[#5B6478]">{sub.code || "—"}</td>
                      <td className="py-3 px-4">
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-[#2158E0]">
                          {TYPE_LABELS[sub.subject_type] || sub.subject_type}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#5B6478]">
                        {[
                          sub.theory_applicable ? "Theory" : null,
                          sub.practical_applicable ? "Practical" : null,
                        ]
                          .filter(Boolean)
                          .join(" + ") || "Assessment"}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            sub.status === "active"
                              ? "bg-emerald-50 text-[#1FAE7A]"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {sub.status === "active" ? "Active" : "Archived"}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingSubject(sub);
                              setSubName(sub.name);
                              setSubCode(sub.code || "");
                              setSubType(sub.subject_type);
                              setSubTheory(sub.theory_applicable);
                              setSubPractical(sub.practical_applicable);
                              setShowSubjectModal(true);
                            }}
                            className="p-1.5 text-[#5B6478] hover:text-[#2158E0] rounded-lg cursor-pointer"
                            aria-label={`Edit ${sub.name}`}
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleSubjectArchive(sub)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E6EAF3] text-xs font-semibold text-[#5B6478] hover:bg-slate-100 cursor-pointer"
                          >
                            <Archive className="w-3.5 h-3.5" />
                            <span>{sub.status === "active" ? "Archive" : "Restore"}</span>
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
      ) : activeTab === "class_subjects" ? (
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          <div className="bg-white border border-[#E6EAF3] rounded-2xl p-4 space-y-1.5">
            <h3 className="text-xs font-bold text-[#5B6478] px-2 pb-1">Select Class</h3>
            {classes.map((cls) => {
              const count = classSubjects.filter((cs) => cs.class_id === cls.id).length;
              return (
                <button
                  key={cls.id}
                  type="button"
                  onClick={() => setSelectedClassId(cls.id)}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-semibold cursor-pointer ${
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
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-3 bg-white border border-[#E6EAF3] rounded-2xl p-5 space-y-5">
            <div className="border-b border-[#E6EAF3] pb-3">
              <h2 className="text-base font-bold text-[#141A2E]">
                {activeClass ? `${activeClass.name} · Curriculum Subjects` : "Select a Class"}
              </h2>
              <p className="text-xs text-[#5B6478]">
                Assign compulsory, elective, or co-scholastic subjects and weekly period counts.
              </p>
            </div>

            {activeClass && (
              <form
                onSubmit={handleAssignSubjectToClass}
                className="grid grid-cols-1 sm:grid-cols-4 gap-3 bg-[#F8FAFC] p-3.5 rounded-xl border border-[#E6EAF3]"
              >
                <select
                  value={assignSubjectId}
                  onChange={(e) => setAssignSubjectId(e.target.value)}
                  className="px-3 py-2 text-xs font-medium border border-[#E6EAF3] rounded-xl bg-white"
                  required
                >
                  <option value="">Select subject to add...</option>
                  {unassignedSubjectsForClass.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} {s.code ? `(${s.code})` : ""}
                    </option>
                  ))}
                </select>

                <select
                  value={assignCategory}
                  onChange={(e) => setAssignCategory(e.target.value as SubjectCategory)}
                  className="px-3 py-2 text-xs font-medium border border-[#E6EAF3] rounded-xl bg-white"
                >
                  <option value="compulsory">Compulsory</option>
                  <option value="elective">Elective</option>
                  <option value="co_scholastic">Co-scholastic</option>
                </select>

                <input
                  type="number"
                  min={0}
                  max={60}
                  value={assignPeriods}
                  onChange={(e) => setAssignPeriods(Number(e.target.value))}
                  placeholder="Periods / week"
                  className="px-3 py-2 text-xs font-medium border border-[#E6EAF3] rounded-xl bg-white"
                />

                <button
                  type="submit"
                  disabled={submitting || !assignSubjectId}
                  className="px-4 py-2 rounded-xl bg-[#2158E0] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Add to Class
                </button>
              </form>
            )}

            {activeClassSubjects.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#5B6478]">
                No subjects assigned to this class yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E6EAF3] text-xs font-semibold text-[#5B6478]">
                      <th className="py-2.5 px-3">Subject</th>
                      <th className="py-2.5 px-3">Category</th>
                      <th className="py-2.5 px-3">Periods / Week</th>
                      <th className="py-2.5 px-3">Components</th>
                      <th className="py-2.5 px-3 text-right">Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6EAF3] text-sm">
                    {activeClassSubjects.map((cs) => (
                      <tr key={cs.id} className="hover:bg-[#F8FAFC]">
                        <td className="py-2.5 px-3 font-semibold text-[#141A2E]">
                          {cs.subject?.name || "Subject"}{" "}
                          {cs.subject?.code && (
                            <span className="text-xs font-mono text-[#5B6478]">({cs.subject.code})</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-xs capitalize text-[#5B6478]">
                          {cs.category.replace("_", "-")}
                        </td>
                        <td className="py-2.5 px-3 text-xs font-semibold text-[#141A2E]">
                          {cs.periods_per_week}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-[#5B6478]">
                          {[cs.has_theory ? "Theory" : null, cs.has_practical ? "Practical" : null]
                            .filter(Boolean)
                            .join(" + ") || "—"}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleRemoveClassSubject(cs.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                            aria-label="Remove subject"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="bg-white border border-[#E6EAF3] rounded-2xl p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E6EAF3] pb-3">
            <div>
              <h2 className="text-base font-bold text-[#141A2E]">Teacher Subject Allocation</h2>
              <p className="text-xs text-[#5B6478]">
                Assign subject teachers per class section. Feeds directly into Timetable, Lesson Plans, and Marks Entry permissions.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={selectedClassId}
                onChange={(e) => {
                  const cid = e.target.value;
                  setSelectedClassId(cid);
                  const cls = classes.find((c) => c.id === cid);
                  setSelectedSectionId(cls?.sections?.[0]?.id || "");
                }}
                className="px-3 py-2 text-xs font-semibold border border-[#E6EAF3] rounded-xl bg-[#F8FAFC]"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>

              <select
                value={selectedSectionId}
                onChange={(e) => setSelectedSectionId(e.target.value)}
                className="px-3 py-2 text-xs font-semibold border border-[#E6EAF3] rounded-xl bg-[#F8FAFC]"
              >
                {(activeClass?.sections || []).map((s) => (
                  <option key={s.id} value={s.id}>
                    Section {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {selectedSectionId && (
            <form
              onSubmit={handleAssignTeacher}
              className="grid grid-cols-1 sm:grid-cols-4 gap-3 bg-[#F8FAFC] p-3.5 rounded-xl border border-[#E6EAF3]"
            >
              <select
                value={allocSubjectId}
                onChange={(e) => setAllocSubjectId(e.target.value)}
                className="px-3 py-2 text-xs font-medium border border-[#E6EAF3] rounded-xl bg-white"
                required
              >
                <option value="">Select subject...</option>
                {(activeClassSubjects.length > 0
                  ? activeClassSubjects.map((cs) => cs.subject!).filter(Boolean)
                  : subjects.filter((s) => s.status === "active")
                ).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>

              <select
                value={allocStaffId}
                onChange={(e) => setAllocStaffId(e.target.value)}
                className="px-3 py-2 text-xs font-medium border border-[#E6EAF3] rounded-xl bg-white"
                required
              >
                <option value="">Select teacher...</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.full_name} {t.employee_code ? `(${t.employee_code})` : ""}
                  </option>
                ))}
              </select>

              <input
                type="number"
                min={0}
                max={60}
                value={allocPeriods}
                onChange={(e) => setAllocPeriods(Number(e.target.value))}
                placeholder="Periods / week"
                className="px-3 py-2 text-xs font-medium border border-[#E6EAF3] rounded-xl bg-white"
              />

              <button
                type="submit"
                disabled={submitting || !allocSubjectId || !allocStaffId}
                className="px-4 py-2 rounded-xl bg-[#2158E0] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Assign Teacher
              </button>
            </form>
          )}

          {sectionAssignments.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#5B6478]">
              No subject teachers assigned to this section yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E6EAF3] text-xs font-semibold text-[#5B6478]">
                    <th className="py-2.5 px-3">Subject</th>
                    <th className="py-2.5 px-3">Teacher</th>
                    <th className="py-2.5 px-3">Periods / Week</th>
                    <th className="py-2.5 px-3 text-right">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6EAF3] text-sm">
                  {sectionAssignments.map((a) => (
                    <tr key={a.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 px-3 font-semibold text-[#141A2E]">
                        {a.subject?.name || "Subject"}
                      </td>
                      <td className="py-2.5 px-3 text-[#141A2E]">
                        {a.staff?.full_name || "Teacher"}{" "}
                        {a.staff?.employee_code && (
                          <span className="text-xs font-mono text-[#5B6478]">
                            ({a.staff.employee_code})
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-xs font-semibold text-[#141A2E]">
                        {a.periods_per_week}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleRemoveTeacherAssignment(a.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                          aria-label="Remove teacher allocation"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: STUDENT ELECTIVES */}
      {!loading && activeTab === "student_electives" && (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-[#141A2E]">Student Elective Subject Selections</h2>
              <p className="text-xs text-[#5B6478]">
                Assign individual elective or co-scholastic subjects per student enrollment.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={selectedClassId}
                onChange={(e) => {
                  const cid = e.target.value;
                  setSelectedClassId(cid);
                  const firstStu = studentRows.find((s) => s.class_id === cid);
                  if (firstStu) setSelectedStudentEnrollmentId(firstStu.enrollment_id);
                }}
                className="px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC]"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={selectedStudentEnrollmentId}
                onChange={(e) => setSelectedStudentEnrollmentId(e.target.value)}
                className="px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC] min-w-[220px]"
              >
                {studentRows
                  .filter((s) => !selectedClassId || s.class_id === selectedClassId)
                  .map((s) => (
                    <option key={s.enrollment_id} value={s.enrollment_id}>
                      {s.full_name} ({s.admission_no})
                    </option>
                  ))}
              </select>
            </div>
          </div>

          {(() => {
            const stu = studentRows.find((s) => s.enrollment_id === selectedStudentEnrollmentId);
            const electiveSubjects = subjects.filter(
              (s) => s.status === "active" && (s.subject_type === "elective" || s.subject_type === "co_scholastic")
            );
            const activeSubjectIds = electiveEnrollments
              .filter((e) => e.student_enrollment_id === selectedStudentEnrollmentId && e.status === "active")
              .map((e) => e.subject_id);

            if (!stu) {
              return <p className="text-sm text-[#5B6478] py-6 text-center">No enrolled students found for this class.</p>;
            }
            if (electiveSubjects.length === 0) {
              return (
                <p className="text-sm text-[#5B6478] py-6 text-center">
                  No elective or co-scholastic subjects found. Add elective subjects in Subject Directory first.
                </p>
              );
            }

            const handleToggleElective = async (subjectId: string) => {
              if (!selectedSessionId) return;
              const nextIds = activeSubjectIds.includes(subjectId)
                ? activeSubjectIds.filter((id) => id !== subjectId)
                : [...activeSubjectIds, subjectId];
              setSubmitting(true);
              try {
                await academicsRequest("/student-electives", {
                  method: "PUT",
                  body: {
                    academic_year_id: selectedSessionId,
                    student_enrollment_id: stu.enrollment_id,
                    student_id: stu.student_id,
                    subject_ids: nextIds,
                  },
                });
                showToastMsg(`Updated electives for ${stu.full_name}.`);
                await loadData();
              } catch (err: any) {
                setError(err.message || "Failed to update student electives.");
              } finally {
                setSubmitting(false);
              }
            };

            return (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {electiveSubjects.map((sub) => {
                  const selected = activeSubjectIds.includes(sub.id);
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      disabled={submitting}
                      onClick={() => handleToggleElective(sub.id)}
                      className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                        selected
                          ? "bg-blue-50/70 border-[#2158E0] text-[#141A2E]"
                          : "bg-[#F8FAFC] border-[#E6EAF3] text-[#5B6478] hover:border-[#2158E0]"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold">{sub.name}</span>
                        <span className="text-[11px] font-semibold uppercase">{selected ? "Enrolled" : "Add"}</span>
                      </div>
                      <p className="text-xs mt-1 capitalize">{sub.subject_type.replace("_", " ")}</p>
                    </button>
                  );
                })}
              </div>
            );
          })()}
        </div>
      )}

      {/* Add/Edit Subject Modal */}
      {showSubjectModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E6EAF3] shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#141A2E]">
                {editingSubject ? `Edit ${editingSubject.name}` : "Add Subject"}
              </h3>
              <button type="button" onClick={() => setShowSubjectModal(false)} className="text-slate-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveSubject} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#141A2E] mb-1">Subject Name</label>
                <input
                  type="text"
                  value={subName}
                  onChange={(e) => setSubName(e.target.value)}
                  placeholder="e.g. Mathematics"
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#141A2E] mb-1">Subject Code</label>
                  <input
                    type="text"
                    value={subCode}
                    onChange={(e) => setSubCode(e.target.value)}
                    placeholder="e.g. MAT"
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#141A2E] mb-1">Category</label>
                  <select
                    value={subType}
                    onChange={(e) => setSubType(e.target.value as AcademicSubjectType)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  >
                    <option value="compulsory">Compulsory</option>
                    <option value="elective">Elective</option>
                    <option value="co_scholastic">Co-scholastic</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>
              <div className="flex items-center gap-6 pt-1">
                <label className="flex items-center gap-2 text-xs font-semibold text-[#141A2E] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={subTheory}
                    onChange={(e) => setSubTheory(e.target.checked)}
                    className="w-4 h-4 accent-[#2158E0]"
                  />
                  <span>Theory applicable</span>
                </label>
                <label className="flex items-center gap-2 text-xs font-semibold text-[#141A2E] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={subPractical}
                    onChange={(e) => setSubPractical(e.target.checked)}
                    className="w-4 h-4 accent-[#2158E0]"
                  />
                  <span>Practical applicable</span>
                </label>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowSubjectModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#5B6478] border border-[#E6EAF3] rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#2158E0] rounded-xl cursor-pointer"
                >
                  {submitting ? "Saving..." : editingSubject ? "Save Changes" : "Add Subject"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
