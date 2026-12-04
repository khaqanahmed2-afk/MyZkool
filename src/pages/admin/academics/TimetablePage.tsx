import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  CalendarClock,
  UserCheck,
  Clock,
  RefreshCw,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Printer,
  Send,
  Sparkles,
  X,
  Edit3,
} from "lucide-react";
import { academicsRequest } from "../../../lib/academicsApi";
import { AcademicsNavHeader } from "../../../components/admin/academics/AcademicsNavHeader";
import { validateTimetableEntryConflicts } from "../../../../packages/shared/src/schemas/timetable";
import type {
  AcademicSessionRecord,
  AcademicClassRecord,
  AcademicSubjectRecord,
  TeacherStaffOption,
  SchoolWorkingDay,
  PeriodTemplate,
  PeriodType,
  TimetableVersion,
  TimetableEntryRecord,
  TeacherSubstitutionRecord,
} from "../../../types/academics";

type TimetableTab = "class" | "teacher" | "periods" | "substitutions";

const WEEKDAY_NAMES: Record<number, string> = {
  0: "Sunday",
  1: "Monday",
  2: "Tuesday",
  3: "Wednesday",
  4: "Thursday",
  5: "Friday",
  6: "Saturday",
};

const WEEKDAY_SHORT: Record<number, string> = {
  0: "Sun",
  1: "Mon",
  2: "Tue",
  3: "Wed",
  4: "Thu",
  5: "Fri",
  6: "Sat",
};

const PERIOD_TYPE_STYLE: Record<PeriodType, string> = {
  teaching: "bg-white text-[#141A2E]",
  break: "bg-amber-50/70 text-amber-800",
  lunch: "bg-orange-50/70 text-orange-800",
  assembly: "bg-indigo-50/70 text-indigo-800",
};

export default function TimetablePage() {
  const [activeTab, setActiveTab] = useState<TimetableTab>("class");
  const [sessions, setSessions] = useState<AcademicSessionRecord[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>("");

  const [classes, setClasses] = useState<AcademicClassRecord[]>([]);
  const [subjects, setSubjects] = useState<AcademicSubjectRecord[]>([]);
  const [teachers, setTeachers] = useState<TeacherStaffOption[]>([]);
  const [workingDays, setWorkingDays] = useState<SchoolWorkingDay[]>([]);
  const [periods, setPeriods] = useState<PeriodTemplate[]>([]);
  const [versions, setVersions] = useState<TimetableVersion[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState<string>("");
  const [entries, setEntries] = useState<TimetableEntryRecord[]>([]);
  const [substitutions, setSubstitutions] = useState<TeacherSubstitutionRecord[]>([]);

  const [selectedSectionId, setSelectedSectionId] = useState<string>("");
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>("");
  const [subDate, setSubDate] = useState<string>(() => new Date().toISOString().split("T")[0]);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Slot edit modal
  const [editingCell, setEditingCell] = useState<{
    weekday: number;
    period: PeriodTemplate;
    existing?: TimetableEntryRecord;
  } | null>(null);
  const [slotSubjectId, setSlotSubjectId] = useState("");
  const [slotStaffId, setSlotStaffId] = useState("");
  const [slotRoomNo, setSlotRoomNo] = useState("");
  const [slotNotes, setSlotNotes] = useState("");

  // New Version modal
  const [showVersionModal, setShowVersionModal] = useState(false);
  const [verName, setVerName] = useState("");
  const [verEffectiveFrom, setVerEffectiveFrom] = useState(() => new Date().toISOString().split("T")[0]);
  const [verCopyFrom, setVerCopyFrom] = useState("");

  // Period Setup form
  const [pName, setPName] = useState("");
  const [pCode, setPCode] = useState("");
  const [pOrder, setPOrder] = useState(1);
  const [pStart, setPStart] = useState("08:00");
  const [pEnd, setPEnd] = useState("08:45");
  const [pType, setPType] = useState<PeriodType>("teaching");

  // Substitution form
  const [subEntryId, setSubEntryId] = useState("");
  const [subStaffId, setSubStaffId] = useState("");
  const [subReason, setSubReason] = useState("");

  const showToastMsg = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const loadSessions = useCallback(async () => {
    try {
      const list = await academicsRequest<AcademicSessionRecord[]>("/sessions");
      setSessions(list);
      const current = list.find((s) => s.is_current || s.status === "active") || list[0];
      if (current) setSelectedSessionId(current.id);
      else setLoading(false);
    } catch (err: any) {
      setError(err.message || "Failed to load academic sessions.");
      setLoading(false);
    }
  }, []);

  const loadSessionWorkspace = useCallback(
    async (ayId: string, preferredVersionId?: string) => {
      if (!ayId) return;
      setLoading(true);
      setError(null);
      try {
        const [clsList, subList, tList, wdList, pList, vList, substList] = await Promise.all([
          academicsRequest<AcademicClassRecord[]>(`/classes?academicYearId=${encodeURIComponent(ayId)}`),
          academicsRequest<AcademicSubjectRecord[]>(`/subjects?academicYearId=${encodeURIComponent(ayId)}`),
          academicsRequest<TeacherStaffOption[]>("/teachers"),
          academicsRequest<SchoolWorkingDay[]>(`/working-days?academicYearId=${encodeURIComponent(ayId)}`),
          academicsRequest<PeriodTemplate[]>(`/timetable/periods?academicYearId=${encodeURIComponent(ayId)}`),
          academicsRequest<TimetableVersion[]>(`/timetable/versions?academicYearId=${encodeURIComponent(ayId)}`),
          academicsRequest<TeacherSubstitutionRecord[]>(
            `/timetable/substitutions?academicYearId=${encodeURIComponent(ayId)}&date=${encodeURIComponent(subDate)}`
          ),
        ]);
        setClasses(clsList);
        setSubjects(subList);
        setTeachers(tList);
        setWorkingDays(wdList);
        setPeriods(pList);
        setVersions(vList);
        setSubstitutions(substList);
        setPOrder(pList.length + 1);

        // Default selected section
        const allSecs = clsList.flatMap((c) => c.sections || []);
        if (allSecs.length > 0 && (!selectedSectionId || !allSecs.some((s) => s.id === selectedSectionId))) {
          setSelectedSectionId(allSecs[0].id);
        }
        if (tList.length > 0 && (!selectedTeacherId || !tList.some((t) => t.id === selectedTeacherId))) {
          setSelectedTeacherId(tList[0].id);
        }

        const activeVer =
          (preferredVersionId && vList.find((v) => v.id === preferredVersionId)) ||
          vList.find((v) => v.status === "published") ||
          vList.find((v) => v.status === "draft") ||
          vList[0];

        if (activeVer) {
          setSelectedVersionId(activeVer.id);
          const ent = await academicsRequest<TimetableEntryRecord[]>(
            `/timetable/entries?academicYearId=${encodeURIComponent(ayId)}&versionId=${encodeURIComponent(activeVer.id)}`
          );
          setEntries(ent);
        } else {
          setSelectedVersionId("");
          setEntries([]);
        }
      } catch (err: any) {
        setError(err.message || "Failed to load timetable workspace.");
      } finally {
        setLoading(false);
      }
    },
    [selectedSectionId, selectedTeacherId, subDate]
  );

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (selectedSessionId) {
      loadSessionWorkspace(selectedSessionId);
    }
  }, [selectedSessionId]);

  const handleVersionChange = async (versionId: string) => {
    setSelectedVersionId(versionId);
    if (!selectedSessionId || !versionId) return;
    try {
      const ent = await academicsRequest<TimetableEntryRecord[]>(
        `/timetable/entries?academicYearId=${encodeURIComponent(selectedSessionId)}&versionId=${encodeURIComponent(versionId)}`
      );
      setEntries(ent);
    } catch (err: any) {
      setError(err.message || "Failed to load timetable entries.");
    }
  };

  const handleDateChange = async (newDate: string) => {
    setSubDate(newDate);
    if (!selectedSessionId) return;
    try {
      const list = await academicsRequest<TeacherSubstitutionRecord[]>(
        `/timetable/substitutions?academicYearId=${encodeURIComponent(selectedSessionId)}&date=${encodeURIComponent(newDate)}`
      );
      setSubstitutions(list);
    } catch (err: any) {
      setError(err.message || "Failed to load substitutions.");
    }
  };

  const allSections = useMemo(
    () =>
      classes.flatMap((c) =>
        (c.sections || []).map((s) => ({
          ...s,
          className: c.name,
          label: `${c.name} - ${s.name}`,
        }))
      ),
    [classes]
  );

  const activeWorkingDays = useMemo(() => {
    const active = workingDays.filter((w) => w.is_working).map((w) => w.weekday);
    return active.length > 0 ? active : [1, 2, 3, 4, 5, 6];
  }, [workingDays]);

  const currentVersion = useMemo(
    () => versions.find((v) => v.id === selectedVersionId) || null,
    [versions, selectedVersionId]
  );

  const sectionEntriesMap = useMemo(() => {
    const map = new Map<string, TimetableEntryRecord>();
    for (const e of entries) {
      if (e.section_id === selectedSectionId) {
        map.set(`${e.weekday}__${e.period_id}`, e);
      }
    }
    return map;
  }, [entries, selectedSectionId]);

  const teacherEntriesMap = useMemo(() => {
    const map = new Map<string, TimetableEntryRecord>();
    for (const e of entries) {
      if (e.staff_id === selectedTeacherId) {
        map.set(`${e.weekday}__${e.period_id}`, e);
      }
    }
    return map;
  }, [entries, selectedTeacherId]);

  const teacherWeeklyCount = useMemo(
    () => entries.filter((e) => e.staff_id === selectedTeacherId).length,
    [entries, selectedTeacherId]
  );

  const liveConflictPreview = useMemo(() => {
    if (!editingCell || !slotSubjectId || !selectedSectionId) return null;
    return validateTimetableEntryConflicts({
      candidate: {
        id: editingCell.existing?.id,
        section_id: selectedSectionId,
        subject_id: slotSubjectId,
        staff_id: slotStaffId || null,
        weekday: editingCell.weekday,
        period_id: editingCell.period.id,
        room_no: slotRoomNo || null,
      },
      existingEntries: entries.map((e) => ({
        id: e.id,
        section_id: e.section_id,
        subject_id: e.subject_id,
        staff_id: e.staff_id,
        weekday: e.weekday,
        period_id: e.period_id,
        room_no: e.room_no,
      })),
      periods: periods.map((p) => ({
        id: p.id,
        name: p.name,
        start_time: p.start_time,
        end_time: p.end_time,
        period_type: p.period_type,
      })),
      workingWeekdays: activeWorkingDays,
    });
  }, [editingCell, slotSubjectId, slotStaffId, slotRoomNo, selectedSectionId, entries, periods, activeWorkingDays]);

  const openSlotEditor = (weekday: number, period: PeriodTemplate) => {
    if (period.period_type !== "teaching") return;
    if (!selectedVersionId || !selectedSectionId) {
      setError("Create or select a timetable version and section first.");
      return;
    }
    const existing = sectionEntriesMap.get(`${weekday}__${period.id}`);
    setEditingCell({ weekday, period, existing });
    setSlotSubjectId(existing?.subject_id || subjects[0]?.id || "");
    setSlotStaffId(existing?.staff_id || "");
    setSlotRoomNo(existing?.room_no || allSections.find((s) => s.id === selectedSectionId)?.room_no || "");
    setSlotNotes(existing?.notes || "");
    setError(null);
  };

  const handleSaveSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCell || !selectedSessionId || !selectedVersionId || !selectedSectionId || !slotSubjectId) return;
    if (liveConflictPreview && !liveConflictPreview.valid) {
      setError(liveConflictPreview.conflicts.map((c) => c.message).join(" "));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await academicsRequest("/timetable/entries", {
        method: "PUT",
        body: {
          academic_year_id: selectedSessionId,
          version_id: selectedVersionId,
          section_id: selectedSectionId,
          subject_id: slotSubjectId,
          staff_id: slotStaffId || null,
          weekday: editingCell.weekday,
          period_id: editingCell.period.id,
          room_no: slotRoomNo.trim() || null,
          notes: slotNotes.trim() || null,
        },
      });
      setEditingCell(null);
      showToastMsg("Timetable slot saved.");
      await handleVersionChange(selectedVersionId);
    } catch (err: any) {
      setError(err.message || "Failed to save timetable slot.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleClearSlot = async () => {
    if (!editingCell?.existing?.id) return;
    setSubmitting(true);
    setError(null);
    try {
      await academicsRequest(`/timetable/entries/${editingCell.existing.id}`, {
        method: "DELETE",
      });
      setEditingCell(null);
      showToastMsg("Timetable slot cleared.");
      await handleVersionChange(selectedVersionId);
    } catch (err: any) {
      setError(err.message || "Failed to clear timetable slot.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSessionId || !verName.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const created = await academicsRequest<TimetableVersion>("/timetable/versions", {
        method: "POST",
        body: {
          academic_year_id: selectedSessionId,
          name: verName.trim(),
          effective_from: verEffectiveFrom,
          copy_from_version_id: verCopyFrom || null,
        },
      });
      setShowVersionModal(false);
      setVerName("");
      showToastMsg(`Draft timetable "${created.name}" created.`);
      await loadSessionWorkspace(selectedSessionId, created.id);
    } catch (err: any) {
      setError(err.message || "Failed to create timetable version.");
    } finally {
      setSubmitting(false);
    }
  };

  const handlePublishVersion = async () => {
    if (!currentVersion || currentVersion.status === "published") return;
    setSubmitting(true);
    setError(null);
    try {
      await academicsRequest(`/timetable/versions/${currentVersion.id}/publish`, {
        method: "POST",
      });
      showToastMsg(`Timetable "${currentVersion.name}" published.`);
      await loadSessionWorkspace(selectedSessionId, currentVersion.id);
    } catch (err: any) {
      setError(err.message || "Failed to publish timetable version.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreatePeriod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSessionId || !pName.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await academicsRequest("/timetable/periods", {
        method: "POST",
        body: {
          academic_year_id: selectedSessionId,
          name: pName.trim(),
          code: pCode.trim() || null,
          period_order: pOrder,
          start_time: pStart,
          end_time: pEnd,
          period_type: pType,
        },
      });
      setPName("");
      setPCode("");
      showToastMsg("Period added.");
      await loadSessionWorkspace(selectedSessionId, selectedVersionId);
    } catch (err: any) {
      setError(err.message || "Failed to create period.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSeedStandardPeriods = async () => {
    if (!selectedSessionId) return;
    setSubmitting(true);
    setError(null);
    try {
      const defaults: Array<{
        name: string;
        code: string;
        period_order: number;
        start_time: string;
        end_time: string;
        period_type: PeriodType;
      }> = [
        { name: "Period 1", code: "P1", period_order: 1, start_time: "08:00", end_time: "08:45", period_type: "teaching" },
        { name: "Period 2", code: "P2", period_order: 2, start_time: "08:45", end_time: "09:30", period_type: "teaching" },
        { name: "Period 3", code: "P3", period_order: 3, start_time: "09:30", end_time: "10:15", period_type: "teaching" },
        { name: "Short Break", code: "BRK", period_order: 4, start_time: "10:15", end_time: "10:35", period_type: "break" },
        { name: "Period 4", code: "P4", period_order: 5, start_time: "10:35", end_time: "11:20", period_type: "teaching" },
        { name: "Period 5", code: "P5", period_order: 6, start_time: "11:20", end_time: "12:05", period_type: "teaching" },
        { name: "Period 6", code: "P6", period_order: 7, start_time: "12:05", end_time: "12:50", period_type: "teaching" },
      ];
      for (const item of defaults) {
        await academicsRequest("/timetable/periods", {
          method: "POST",
          body: { academic_year_id: selectedSessionId, ...item },
        });
      }
      showToastMsg("Standard 6-period + break schedule created.");
      await loadSessionWorkspace(selectedSessionId, selectedVersionId);
    } catch (err: any) {
      setError(err.message || "Failed to generate standard periods.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeletePeriod = async (periodId: string) => {
    setSubmitting(true);
    setError(null);
    try {
      await academicsRequest(`/timetable/periods/${periodId}`, { method: "DELETE" });
      showToastMsg("Period removed.");
      await loadSessionWorkspace(selectedSessionId, selectedVersionId);
    } catch (err: any) {
      setError(err.message || "Failed to remove period.");
    } finally {
      setSubmitting(false);
    }
  };

  const subWeekday = useMemo(() => new Date(`${subDate}T00:00:00`).getDay(), [subDate]);
  const entriesForSubDate = useMemo(
    () => entries.filter((e) => e.weekday === subWeekday),
    [entries, subWeekday]
  );

  const handleCreateSubstitution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSessionId || !subEntryId || !subStaffId) return;
    setSubmitting(true);
    setError(null);
    try {
      await academicsRequest("/timetable/substitutions", {
        method: "POST",
        body: {
          academic_year_id: selectedSessionId,
          substitution_date: subDate,
          timetable_entry_id: subEntryId,
          substitute_staff_id: subStaffId,
          reason: subReason.trim() || null,
        },
      });
      setSubEntryId("");
      setSubStaffId("");
      setSubReason("");
      showToastMsg("Substitute teacher assigned.");
      await handleDateChange(subDate);
    } catch (err: any) {
      setError(err.message || "Failed to assign substitute teacher.");
    } finally {
      setSubmitting(false);
    }
  };

  const tabs = [
    { id: "class", label: "Class Timetable", icon: CalendarClock },
    { id: "teacher", label: "Teacher Timetable", icon: UserCheck },
    { id: "periods", label: "Period Setup", icon: Clock, badge: periods.length },
    { id: "substitutions", label: "Substitutions", icon: RefreshCw, badge: substitutions.length },
  ];

  return (
    <div className="space-y-6 pb-12">
      <div className="print:hidden">
        <AcademicsNavHeader
          title="Timetable Management"
          subtitle="Configure period timings, draft & publish conflict-free schedules, and manage teacher substitutions."
          sessions={sessions}
          selectedSessionId={selectedSessionId}
          onSessionChange={(id) => setSelectedSessionId(id)}
          tabs={tabs}
          activeTab={activeTab}
          onTabChange={(t) => setActiveTab(t as TimetableTab)}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#141A2E] bg-white border border-[#E6EAF3] rounded-xl hover:bg-[#F8FAFC]"
              >
                <Printer className="w-3.5 h-3.5" />
                Print A4
              </button>
              <button
                type="button"
                onClick={() => setShowVersionModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#2158E0] rounded-xl hover:bg-blue-700"
              >
                <Plus className="w-3.5 h-3.5" />
                New Version
              </button>
            </div>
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
          <button type="button" onClick={() => setError(null)} className="text-red-500 hover:text-red-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-8 text-center text-sm text-[#5B6478]">
          Loading timetable configuration...
        </div>
      ) : (
        <>
          {/* CLASS TIMETABLE & TEACHER TIMETABLE SHARED VERSION BAR */}
          {(activeTab === "class" || activeTab === "teacher") && (
            <div className="bg-white rounded-2xl border border-[#E6EAF3] p-4 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4 print:border-0 print:shadow-none print:p-0">
              <div className="flex flex-wrap items-center gap-3">
                <div>
                  <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">
                    Timetable Version
                  </label>
                  <select
                    value={selectedVersionId}
                    onChange={(e) => handleVersionChange(e.target.value)}
                    className="px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC] font-medium text-[#141A2E]"
                  >
                    {versions.length === 0 && <option value="">No versions yet</option>}
                    {versions.map((v) => (
                      <option key={v.id} value={v.id}>
                        v{v.version_number} · {v.name} ({v.status})
                      </option>
                    ))}
                  </select>
                </div>

                {activeTab === "class" ? (
                  <div>
                    <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">
                      Class & Section
                    </label>
                    <select
                      value={selectedSectionId}
                      onChange={(e) => setSelectedSectionId(e.target.value)}
                      className="px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC] font-medium text-[#141A2E]"
                    >
                      {allSections.length === 0 && <option value="">No sections found</option>}
                      {allSections.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">
                      Select Teacher
                    </label>
                    <select
                      value={selectedTeacherId}
                      onChange={(e) => setSelectedTeacherId(e.target.value)}
                      className="px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC] font-medium text-[#141A2E]"
                    >
                      {teachers.length === 0 && <option value="">No teachers found</option>}
                      {teachers.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.full_name} {t.employee_code ? `(${t.employee_code})` : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 print:hidden">
                {activeTab === "teacher" && selectedTeacherId && (
                  <span className="px-3 py-1.5 rounded-xl bg-blue-50 text-[#2158E0] text-xs font-semibold">
                    Weekly Load: {teacherWeeklyCount} periods
                  </span>
                )}
                {currentVersion && (
                  <span
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold capitalize ${
                      currentVersion.status === "published"
                        ? "bg-emerald-50 text-emerald-700"
                        : currentVersion.status === "draft"
                        ? "bg-amber-50 text-amber-700"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {currentVersion.status}
                  </span>
                )}
                {currentVersion && currentVersion.status === "draft" && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handlePublishVersion}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#1FAE7A] rounded-xl hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Publish Version
                  </button>
                )}
              </div>
            </div>
          )}

          {/* CLASS TIMETABLE MATRIX */}
          {activeTab === "class" && (
            <div className="bg-white rounded-2xl border border-[#E6EAF3] shadow-sm overflow-hidden">
              {periods.length === 0 || versions.length === 0 ? (
                <div className="p-8 text-center space-y-3">
                  <CalendarClock className="w-10 h-10 text-[#9CA3AF] mx-auto" />
                  <h3 className="text-base font-bold text-[#141A2E]">Set up periods & timetable version</h3>
                  <p className="text-sm text-[#5B6478] max-w-md mx-auto">
                    Configure school bell timings in the <strong>Period Setup</strong> tab and create a timetable draft version to begin scheduling classes.
                  </p>
                  <div className="flex justify-center gap-2 pt-2">
                    {periods.length === 0 && (
                      <button
                        type="button"
                        onClick={() => setActiveTab("periods")}
                        className="px-4 py-2 text-xs font-semibold text-[#2158E0] bg-blue-50 rounded-xl hover:bg-blue-100"
                      >
                        Go to Period Setup
                      </button>
                    )}
                    {versions.length === 0 && (
                      <button
                        type="button"
                        onClick={() => setShowVersionModal(true)}
                        className="px-4 py-2 text-xs font-semibold text-white bg-[#2158E0] rounded-xl hover:bg-blue-700"
                      >
                        Create First Version
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left min-w-[680px]">
                    <thead>
                      <tr className="bg-[#F8FAFC] border-b border-[#E6EAF3]">
                        <th className="px-4 py-3 text-xs font-bold text-[#5B6478] uppercase w-40">Period</th>
                        {activeWorkingDays.map((wd) => (
                          <th key={wd} className="px-3 py-3 text-xs font-bold text-[#5B6478] uppercase text-center">
                            {WEEKDAY_SHORT[wd]}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6EAF3]">
                      {periods.map((period) => (
                        <tr key={period.id} className={PERIOD_TYPE_STYLE[period.period_type]}>
                          <td className="px-4 py-3 border-r border-[#E6EAF3] align-top">
                            <p className="text-sm font-bold text-[#141A2E]">{period.name}</p>
                            <p className="text-[11px] text-[#5B6478]">
                              {period.start_time.slice(0, 5)} – {period.end_time.slice(0, 5)}
                            </p>
                            {period.period_type !== "teaching" && (
                              <span className="inline-block mt-1 px-2 py-0.5 rounded text-[10px] font-semibold uppercase bg-white/80 border border-current/20">
                                {period.period_type}
                              </span>
                            )}
                          </td>

                          {period.period_type !== "teaching" ? (
                            <td
                              colSpan={activeWorkingDays.length}
                              className="px-4 py-3 text-center text-xs font-semibold uppercase tracking-wider opacity-80"
                            >
                              — {period.name} ({period.period_type}) —
                            </td>
                          ) : (
                            activeWorkingDays.map((wd) => {
                              const entry = sectionEntriesMap.get(`${wd}__${period.id}`);
                              return (
                                <td key={wd} className="p-2 border-r last:border-r-0 border-[#E6EAF3] align-top">
                                  <button
                                    type="button"
                                    onClick={() => openSlotEditor(wd, period)}
                                    className={`w-full min-h-[68px] p-2 rounded-xl border text-left transition-all ${
                                      entry
                                        ? "bg-[#F8FAFC] border-[#E6EAF3] hover:border-[#2158E0]"
                                        : "border-dashed border-[#D6DCE8] hover:border-[#2158E0] hover:bg-blue-50/40 flex items-center justify-center"
                                    }`}
                                  >
                                    {entry ? (
                                      <div className="space-y-1">
                                        <div className="flex items-center justify-between gap-1">
                                          <span className="text-xs font-bold text-[#141A2E] line-clamp-1">
                                            {entry.subject_name || "Subject"}
                                          </span>
                                          <Edit3 className="w-3 h-3 text-[#9CA3AF] shrink-0 print:hidden" />
                                        </div>
                                        <p className="text-[11px] text-[#5B6478] line-clamp-1">
                                          {entry.teacher_name || "Unassigned teacher"}
                                        </p>
                                        {entry.room_no && (
                                          <p className="text-[10px] font-medium text-[#2158E0]">Rm {entry.room_no}</p>
                                        )}
                                      </div>
                                    ) : (
                                      <span className="text-[11px] text-[#9CA3AF] font-medium print:hidden">+ Assign</span>
                                    )}
                                  </button>
                                </td>
                              );
                            })
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TEACHER TIMETABLE MATRIX */}
          {activeTab === "teacher" && (
            <div className="bg-white rounded-2xl border border-[#E6EAF3] shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left min-w-[680px]">
                  <thead>
                    <tr className="bg-[#F8FAFC] border-b border-[#E6EAF3]">
                      <th className="px-4 py-3 text-xs font-bold text-[#5B6478] uppercase w-40">Period</th>
                      {activeWorkingDays.map((wd) => (
                        <th key={wd} className="px-3 py-3 text-xs font-bold text-[#5B6478] uppercase text-center">
                          {WEEKDAY_SHORT[wd]}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6EAF3]">
                    {periods.map((period) => (
                      <tr key={period.id} className={PERIOD_TYPE_STYLE[period.period_type]}>
                        <td className="px-4 py-3 border-r border-[#E6EAF3]">
                          <p className="text-sm font-bold text-[#141A2E]">{period.name}</p>
                          <p className="text-[11px] text-[#5B6478]">
                            {period.start_time.slice(0, 5)} – {period.end_time.slice(0, 5)}
                          </p>
                        </td>
                        {period.period_type !== "teaching" ? (
                          <td
                            colSpan={activeWorkingDays.length}
                            className="px-4 py-3 text-center text-xs font-semibold uppercase opacity-75"
                          >
                            — {period.name} —
                          </td>
                        ) : (
                          activeWorkingDays.map((wd) => {
                            const entry = teacherEntriesMap.get(`${wd}__${period.id}`);
                            return (
                              <td key={wd} className="p-2 border-r last:border-r-0 border-[#E6EAF3]">
                                {entry ? (
                                  <div className="p-2 rounded-xl bg-blue-50/70 border border-blue-100">
                                    <p className="text-xs font-bold text-[#141A2E]">
                                      {entry.class_name} - {entry.section_name}
                                    </p>
                                    <p className="text-[11px] text-[#2158E0] font-semibold">{entry.subject_name}</p>
                                    {entry.room_no && <p className="text-[10px] text-[#5B6478]">Rm {entry.room_no}</p>}
                                  </div>
                                ) : (
                                  <div className="p-2 text-center text-[11px] text-[#9CA3AF]">Free</div>
                                )}
                              </td>
                            );
                          })
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* PERIOD SETUP TAB */}
          {activeTab === "periods" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <form
                onSubmit={handleCreatePeriod}
                className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-4 h-fit"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-[#141A2E]">Add Period Slot</h2>
                  {periods.length === 0 && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleSeedStandardPeriods}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#2158E0] hover:underline"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Load Standard Preset
                    </button>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1">Period Name</label>
                  <input
                    type="text"
                    required
                    value={pName}
                    onChange={(e) => setPName(e.target.value)}
                    placeholder="e.g. Period 1 or Lunch Break"
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">Short Code</label>
                    <input
                      type="text"
                      value={pCode}
                      onChange={(e) => setPCode(e.target.value)}
                      placeholder="P1"
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">Order</label>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      required
                      value={pOrder}
                      onChange={(e) => setPOrder(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">Start Time</label>
                    <input
                      type="time"
                      required
                      value={pStart}
                      onChange={(e) => setPStart(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">End Time</label>
                    <input
                      type="time"
                      required
                      value={pEnd}
                      onChange={(e) => setPEnd(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1">Slot Type</label>
                  <select
                    value={pType}
                    onChange={(e) => setPType(e.target.value as PeriodType)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  >
                    <option value="teaching">Teaching Period</option>
                    <option value="break">Short Break</option>
                    <option value="lunch">Lunch Break</option>
                    <option value="assembly">Morning Assembly</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 text-sm font-semibold text-white bg-[#2158E0] rounded-xl hover:bg-blue-700 disabled:opacity-50"
                >
                  Save Period
                </button>
              </form>

              <div className="lg:col-span-2 bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm">
                <h2 className="text-base font-bold text-[#141A2E] mb-4">Bell Schedule ({periods.length} slots)</h2>
                {periods.length === 0 ? (
                  <p className="text-sm text-[#5B6478] py-8 text-center">
                    No periods configured yet. Add slots on the left or click Load Standard Preset.
                  </p>
                ) : (
                  <div className="divide-y divide-[#E6EAF3]">
                    {periods.map((p) => (
                      <div key={p.id} className="py-3 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <span className="w-7 h-7 rounded-lg bg-[#F8FAFC] border border-[#E6EAF3] flex items-center justify-center text-xs font-bold text-[#5B6478]">
                            {p.period_order}
                          </span>
                          <div>
                            <p className="text-sm font-bold text-[#141A2E]">
                              {p.name} {p.code ? <span className="text-xs font-normal text-[#5B6478]">({p.code})</span> : null}
                            </p>
                            <p className="text-xs text-[#5B6478]">
                              {p.start_time.slice(0, 5)} – {p.end_time.slice(0, 5)} ·{" "}
                              <span className="capitalize">{p.period_type}</span>
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeletePeriod(p.id)}
                          className="p-2 text-red-500 hover:bg-red-50 rounded-lg"
                          title="Remove period"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SUBSTITUTIONS TAB */}
          {activeTab === "substitutions" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <form
                onSubmit={handleCreateSubstitution}
                className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-4 h-fit"
              >
                <h2 className="text-base font-bold text-[#141A2E]">Assign Substitute Teacher</h2>
                <div>
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1">Substitution Date</label>
                  <input
                    type="date"
                    value={subDate}
                    onChange={(e) => handleDateChange(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  />
                  <p className="text-[11px] text-[#5B6478] mt-1">Weekday: {WEEKDAY_NAMES[subWeekday]}</p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1">Scheduled Class Slot</label>
                  <select
                    required
                    value={subEntryId}
                    onChange={(e) => setSubEntryId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  >
                    <option value="">Select scheduled period...</option>
                    {entriesForSubDate.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.period_name} · {e.class_name}-{e.section_name} · {e.subject_name} (
                        {e.teacher_name || "Unassigned"})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1">Substitute Teacher</label>
                  <select
                    required
                    value={subStaffId}
                    onChange={(e) => setSubStaffId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  >
                    <option value="">Choose substitute teacher...</option>
                    {teachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.full_name} {t.designation ? `(${t.designation})` : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1">Reason (Optional)</label>
                  <input
                    type="text"
                    value={subReason}
                    onChange={(e) => setSubReason(e.target.value)}
                    placeholder="e.g. Medical leave"
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 text-sm font-semibold text-white bg-[#2158E0] rounded-xl hover:bg-blue-700 disabled:opacity-50"
                >
                  Confirm Substitution
                </button>
              </form>

              <div className="lg:col-span-2 bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm">
                <h2 className="text-base font-bold text-[#141A2E] mb-4">
                  Substitutions for {subDate} ({substitutions.length})
                </h2>
                {substitutions.length === 0 ? (
                  <p className="text-sm text-[#5B6478] py-8 text-center">No substitutions recorded for {subDate}.</p>
                ) : (
                  <div className="space-y-3">
                    {substitutions.map((s) => (
                      <div
                        key={s.id}
                        className="p-3.5 rounded-xl border border-[#E6EAF3] bg-[#F8FAFC] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div>
                          <p className="text-sm font-bold text-[#141A2E]">
                            {s.period_name || "Period"} · {s.class_section_label || "Class"} · {s.subject_name}
                          </p>
                          <p className="text-xs text-[#5B6478] mt-0.5">
                            Original: <strong>{s.original_teacher_name || "N/A"}</strong> → Substitute:{" "}
                            <strong className="text-[#2158E0]">{s.substitute_teacher_name || "N/A"}</strong>
                          </p>
                          {s.reason && <p className="text-xs text-[#5B6478] mt-0.5">Reason: {s.reason}</p>}
                        </div>
                        <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 capitalize self-start sm:self-center">
                          {s.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* SLOT EDITOR MODAL */}
      {editingCell && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E6EAF3] max-w-md w-full p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#141A2E]">
                  {WEEKDAY_NAMES[editingCell.weekday]} · {editingCell.period.name}
                </h3>
                <p className="text-xs text-[#5B6478]">
                  {editingCell.period.start_time.slice(0, 5)} – {editingCell.period.end_time.slice(0, 5)}
                </p>
              </div>
              <button type="button" onClick={() => setEditingCell(null)} className="text-[#5B6478] hover:text-[#141A2E]">
                <X className="w-5 h-5" />
              </button>
            </div>

            {liveConflictPreview && !liveConflictPreview.valid && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs space-y-1">
                <div className="flex items-center gap-1.5 font-bold">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Schedule Conflict Detected</span>
                </div>
                {liveConflictPreview.conflicts.map((c, idx) => (
                  <p key={idx}>{c.message}</p>
                ))}
              </div>
            )}

            <form onSubmit={handleSaveSlot} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#5B6478] mb-1">Subject</label>
                <select
                  required
                  value={slotSubjectId}
                  onChange={(e) => setSlotSubjectId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                >
                  <option value="">Select subject...</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} {s.code ? `(${s.code})` : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5B6478] mb-1">Assigned Teacher</label>
                <select
                  value={slotStaffId}
                  onChange={(e) => setSlotStaffId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                >
                  <option value="">Unassigned</option>
                  {teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.full_name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5B6478] mb-1">Room No (Optional)</label>
                <input
                  type="text"
                  value={slotRoomNo}
                  onChange={(e) => setSlotRoomNo(e.target.value)}
                  placeholder="e.g. 204 or Science Lab"
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5B6478] mb-1">Notes</label>
                <input
                  type="text"
                  value={slotNotes}
                  onChange={(e) => setSlotNotes(e.target.value)}
                  placeholder="Optional instructions"
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-2">
                {editingCell.existing ? (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleClearSlot}
                    className="px-3 py-2 text-xs font-semibold text-red-600 bg-red-50 rounded-xl hover:bg-red-100"
                  >
                    Clear Slot
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingCell(null)}
                    className="px-3 py-2 text-xs font-semibold text-[#5B6478] hover:text-[#141A2E]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || Boolean(liveConflictPreview && !liveConflictPreview.valid)}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#2158E0] rounded-xl hover:bg-blue-700 disabled:opacity-50"
                  >
                    Save Slot
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* NEW TIMETABLE VERSION MODAL */}
      {showVersionModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E6EAF3] max-w-md w-full p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#141A2E]">Create Timetable Version</h3>
              <button type="button" onClick={() => setShowVersionModal(false)} className="text-[#5B6478]">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateVersion} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#5B6478] mb-1">Version Name</label>
                <input
                  type="text"
                  required
                  value={verName}
                  onChange={(e) => setVerName(e.target.value)}
                  placeholder="e.g. Term 1 Regular Schedule"
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5B6478] mb-1">Effective From</label>
                <input
                  type="date"
                  required
                  value={verEffectiveFrom}
                  onChange={(e) => setVerEffectiveFrom(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                />
              </div>

              {versions.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1">
                    Copy Entries From Existing Version (Optional)
                  </label>
                  <select
                    value={verCopyFrom}
                    onChange={(e) => setVerCopyFrom(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  >
                    <option value="">Start blank draft</option>
                    {versions.map((v) => (
                      <option key={v.id} value={v.id}>
                        v{v.version_number} · {v.name} ({v.status})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowVersionModal(false)}
                  className="px-3 py-2 text-xs font-semibold text-[#5B6478]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#2158E0] rounded-xl hover:bg-blue-700 disabled:opacity-50"
                >
                  Create Draft
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
