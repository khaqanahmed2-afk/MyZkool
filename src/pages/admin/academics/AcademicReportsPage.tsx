import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  BarChart3,
  Download,
  Printer,
  Users,
  UserCheck,
  BookOpen,
  FileText,
  ClipboardList,
  Layers,
  ArrowRightCircle,
  AlertCircle,
} from "lucide-react";
import { academicsRequest, academicsDownloadBlob } from "../../../lib/academicsApi";
import { AcademicsNavHeader } from "../../../components/admin/academics/AcademicsNavHeader";
import type {
  AcademicSessionRecord,
  AcademicClassRecord,
  AcademicSubjectRecord,
  TeacherStaffOption,
  AcademicReportBundle,
} from "../../../types/academics";

type ReportTab = "strength" | "workload" | "allocation" | "syllabus" | "lesson_plans" | "homework" | "promotion";

export default function AcademicReportsPage() {
  const [activeTab, setActiveTab] = useState<ReportTab>("strength");
  const [sessions, setSessions] = useState<AcademicSessionRecord[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>("");
  const [classes, setClasses] = useState<AcademicClassRecord[]>([]);
  const [subjects, setSubjects] = useState<AcademicSubjectRecord[]>([]);
  const [teachers, setTeachers] = useState<TeacherStaffOption[]>([]);
  const [bundle, setBundle] = useState<AcademicReportBundle | null>(null);

  const [filterClassId, setFilterClassId] = useState("");
  const [filterSectionId, setFilterSectionId] = useState("");
  const [filterSubjectId, setFilterSubjectId] = useState("");
  const [filterStaffId, setFilterStaffId] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const loadMetadata = useCallback(async (ayId: string) => {
    if (!ayId) return;
    try {
      const [clsList, subList, tList] = await Promise.all([
        academicsRequest<AcademicClassRecord[]>(`/classes?academicYearId=${encodeURIComponent(ayId)}`),
        academicsRequest<AcademicSubjectRecord[]>(`/subjects?academicYearId=${encodeURIComponent(ayId)}`),
        academicsRequest<TeacherStaffOption[]>("/teachers"),
      ]);
      setClasses(clsList);
      setSubjects(subList);
      setTeachers(tList);
    } catch (err: any) {
      setError(err.message || "Failed to load report filters.");
    }
  }, []);

  const buildQueryString = useCallback(() => {
    const q = new URLSearchParams({ academicYearId: selectedSessionId });
    if (filterClassId) q.set("classId", filterClassId);
    if (filterSectionId) q.set("sectionId", filterSectionId);
    if (filterSubjectId) q.set("subjectId", filterSubjectId);
    if (filterStaffId) q.set("staffId", filterStaffId);
    if (fromDate) q.set("fromDate", fromDate);
    if (toDate) q.set("toDate", toDate);
    return q.toString();
  }, [selectedSessionId, filterClassId, filterSectionId, filterSubjectId, filterStaffId, fromDate, toDate]);

  const loadReports = useCallback(async () => {
    if (!selectedSessionId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await academicsRequest<AcademicReportBundle>(`/reports?${buildQueryString()}`);
      setBundle(data);
    } catch (err: any) {
      setError(err.message || "Failed to load academic reports.");
    } finally {
      setLoading(false);
    }
  }, [selectedSessionId, buildQueryString]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (selectedSessionId) {
      loadMetadata(selectedSessionId);
    }
  }, [selectedSessionId, loadMetadata]);

  useEffect(() => {
    if (selectedSessionId) {
      loadReports();
    }
  }, [selectedSessionId, loadReports]);

  const sectionsForFilter = useMemo(() => {
    const targetCls = filterClassId ? classes.filter((c) => c.id === filterClassId) : classes;
    return targetCls.flatMap((c) => (c.sections || []).map((s) => ({ id: s.id, label: `${c.name} - ${s.name}` })));
  }, [classes, filterClassId]);

  const handleExportExcel = async () => {
    if (!selectedSessionId) return;
    setExporting(true);
    setError(null);
    try {
      await academicsDownloadBlob(
        `/reports/export?${buildQueryString()}`,
        `academic-reports-${selectedSessionId.slice(0, 8)}.xlsx`
      );
    } catch (err: any) {
      setError(err.message || "Excel export failed.");
    } finally {
      setExporting(false);
    }
  };

  const tabs = [
    { id: "strength", label: "Class Strength", icon: Users },
    { id: "workload", label: "Teacher Workload", icon: UserCheck },
    { id: "allocation", label: "Subject Allocation", icon: Layers },
    { id: "syllabus", label: "Syllabus Progress", icon: BookOpen },
    { id: "lesson_plans", label: "Lesson Plans", icon: FileText },
    { id: "homework", label: "Homework", icon: ClipboardList },
    { id: "promotion", label: "Promotion", icon: ArrowRightCircle },
  ];

  return (
    <div className="space-y-6 pb-12">
      <div className="print:hidden">
        <AcademicsNavHeader
          title="Academic Reports"
          subtitle="Operational reports across class strength, teacher workload, syllabus completion, lesson plans, and homework."
          sessions={sessions}
          selectedSessionId={selectedSessionId}
          onSessionChange={(id) => {
            setSelectedSessionId(id);
            setFilterClassId("");
            setFilterSectionId("");
          }}
          tabs={tabs}
          activeTab={activeTab}
          onTabChange={(t) => setActiveTab(t as ReportTab)}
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
                disabled={exporting || !selectedSessionId}
                onClick={handleExportExcel}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#1FAE7A] rounded-xl hover:bg-emerald-700 disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                {exporting ? "Exporting..." : "Export Excel"}
              </button>
            </div>
          }
        />
      </div>

      {error && (
        <div className="print:hidden flex items-center gap-2 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-medium">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* FILTER STRIP */}
      <div className="print:hidden bg-white rounded-2xl border border-[#E6EAF3] p-4 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <div>
          <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">Class</label>
          <select
            value={filterClassId}
            onChange={(e) => {
              setFilterClassId(e.target.value);
              setFilterSectionId("");
            }}
            className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC]"
          >
            <option value="">All Classes</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">Section</label>
          <select
            value={filterSectionId}
            onChange={(e) => setFilterSectionId(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC]"
          >
            <option value="">All Sections</option>
            {sectionsForFilter.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">Subject</label>
          <select
            value={filterSubjectId}
            onChange={(e) => setFilterSubjectId(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC]"
          >
            <option value="">All Subjects</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">Teacher</label>
          <select
            value={filterStaffId}
            onChange={(e) => setFilterStaffId(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC]"
          >
            <option value="">All Teachers</option>
            {teachers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.full_name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">From Date</label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC]"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">To Date</label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC]"
          />
        </div>
      </div>

      {loading || !bundle ? (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-8 text-center text-sm text-[#5B6478]">
          Generating live academic reports...
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm overflow-x-auto">
          {activeTab === "strength" && (
            <>
              <div className="flex items-center gap-2 mb-4">
                <BarChart3 className="w-4 h-4 text-[#2158E0]" />
                <h2 className="text-base font-bold text-[#141A2E]">Class Strength & Capacity Utilization</h2>
              </div>
              <table className="w-full text-left border-collapse min-w-[600px]">
                <thead>
                  <tr className="border-b border-[#E6EAF3] text-xs uppercase text-[#5B6478]">
                    <th className="py-2.5 px-3">Class</th>
                    <th className="py-2.5 px-3">Section</th>
                    <th className="py-2.5 px-3">Class Teacher</th>
                    <th className="py-2.5 px-3">Enrolled</th>
                    <th className="py-2.5 px-3">Capacity</th>
                    <th className="py-2.5 px-3">Occupancy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6EAF3] text-sm">
                  {bundle.classStrength.map((r, i) => (
                    <tr key={i}>
                      <td className="py-2.5 px-3 font-semibold text-[#141A2E]">{r.class_name}</td>
                      <td className="py-2.5 px-3">{r.section_name}</td>
                      <td className="py-2.5 px-3 text-[#5B6478]">{r.class_teacher}</td>
                      <td className="py-2.5 px-3 font-medium">{r.enrolled_students}</td>
                      <td className="py-2.5 px-3 text-[#5B6478]">{r.capacity}</td>
                      <td className="py-2.5 px-3 font-semibold text-[#2158E0]">{r.occupancy_pct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          {activeTab === "workload" && (
            <>
              <h2 className="text-base font-bold text-[#141A2E] mb-4">Teacher Weekly Workload</h2>
              <table className="w-full text-left border-collapse min-w-[560px]">
                <thead>
                  <tr className="border-b border-[#E6EAF3] text-xs uppercase text-[#5B6478]">
                    <th className="py-2.5 px-3">Employee Code</th>
                    <th className="py-2.5 px-3">Teacher Name</th>
                    <th className="py-2.5 px-3">Assigned Subjects</th>
                    <th className="py-2.5 px-3">Weekly Periods</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6EAF3] text-sm">
                  {bundle.teacherWorkload.map((r) => (
                    <tr key={r.staff_id}>
                      <td className="py-2.5 px-3 text-xs text-[#5B6478]">{r.employee_code || "—"}</td>
                      <td className="py-2.5 px-3 font-semibold text-[#141A2E]">{r.teacher_name}</td>
                      <td className="py-2.5 px-3">{r.assigned_subjects}</td>
                      <td className="py-2.5 px-3 font-bold text-[#2158E0]">{r.weekly_periods}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          {activeTab === "syllabus" && (
            <>
              <h2 className="text-base font-bold text-[#141A2E] mb-4">Section-wise Syllabus Completion</h2>
              <table className="w-full text-left border-collapse min-w-[600px]">
                <thead>
                  <tr className="border-b border-[#E6EAF3] text-xs uppercase text-[#5B6478]">
                    <th className="py-2.5 px-3">Class & Section</th>
                    <th className="py-2.5 px-3">Subject</th>
                    <th className="py-2.5 px-3">Completed</th>
                    <th className="py-2.5 px-3">In Progress</th>
                    <th className="py-2.5 px-3">Total Chapters</th>
                    <th className="py-2.5 px-3">Completion %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6EAF3] text-sm">
                  {bundle.syllabusSummary.map((r, i) => (
                    <tr key={i}>
                      <td className="py-2.5 px-3 font-semibold text-[#141A2E]">
                        {r.class_name} - {r.section_name}
                      </td>
                      <td className="py-2.5 px-3">{r.subject_name}</td>
                      <td className="py-2.5 px-3 text-emerald-700 font-semibold">{r.completed_chapters}</td>
                      <td className="py-2.5 px-3 text-amber-700">{r.in_progress_chapters}</td>
                      <td className="py-2.5 px-3">{r.total_chapters}</td>
                      <td className="py-2.5 px-3 font-bold text-[#2158E0]">{r.completion_pct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          {activeTab === "lesson_plans" && (
            <>
              <h2 className="text-base font-bold text-[#141A2E] mb-4">Lesson Plan Completion Summary</h2>
              <table className="w-full text-left border-collapse min-w-[540px]">
                <thead>
                  <tr className="border-b border-[#E6EAF3] text-xs uppercase text-[#5B6478]">
                    <th className="py-2.5 px-3">Teacher</th>
                    <th className="py-2.5 px-3">Total Plans</th>
                    <th className="py-2.5 px-3">Approved / Completed</th>
                    <th className="py-2.5 px-3">Pending Approval</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6EAF3] text-sm">
                  {bundle.lessonPlanSummary.map((r, i) => (
                    <tr key={i}>
                      <td className="py-2.5 px-3 font-semibold text-[#141A2E]">{r.teacher_name}</td>
                      <td className="py-2.5 px-3">{r.total_plans}</td>
                      <td className="py-2.5 px-3 text-emerald-700 font-semibold">{r.approved_or_completed}</td>
                      <td className="py-2.5 px-3 text-amber-700">{r.pending_approval}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          {activeTab === "homework" && (
            <>
              <h2 className="text-base font-bold text-[#141A2E] mb-4">Homework Submission Summary</h2>
              <table className="w-full text-left border-collapse min-w-[580px]">
                <thead>
                  <tr className="border-b border-[#E6EAF3] text-xs uppercase text-[#5B6478]">
                    <th className="py-2.5 px-3">Homework Title</th>
                    <th className="py-2.5 px-3">Subject</th>
                    <th className="py-2.5 px-3">Due Date</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Submitted</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6EAF3] text-sm">
                  {bundle.homeworkSummary.map((r, i) => (
                    <tr key={i}>
                      <td className="py-2.5 px-3 font-semibold text-[#141A2E]">{r.title}</td>
                      <td className="py-2.5 px-3">{r.subject_name}</td>
                      <td className="py-2.5 px-3 text-[#5B6478]">{r.due_date}</td>
                      <td className="py-2.5 px-3 capitalize">{r.status}</td>
                      <td className="py-2.5 px-3 font-medium">
                        {r.submitted_count} / {r.total_target_students}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          {activeTab === "allocation" && (
            <>
              <h2 className="text-base font-bold text-[#141A2E] mb-4">Subject Allocation Report</h2>
              <table className="w-full text-left border-collapse min-w-[600px]">
                <thead>
                  <tr className="border-b border-[#E6EAF3] text-xs uppercase text-[#5B6478]">
                    <th className="py-2.5 px-3">Class & Section</th>
                    <th className="py-2.5 px-3">Subject</th>
                    <th className="py-2.5 px-3">Category</th>
                    <th className="py-2.5 px-3">Assigned Teacher</th>
                    <th className="py-2.5 px-3">Periods / Week</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6EAF3] text-sm">
                  {bundle.subjectAllocation.map((r, i) => (
                    <tr key={i}>
                      <td className="py-2.5 px-3 font-semibold text-[#141A2E]">
                        {r.class_name} - {r.section_name}
                      </td>
                      <td className="py-2.5 px-3">{r.subject_name}</td>
                      <td className="py-2.5 px-3 capitalize text-xs text-[#5B6478]">{r.category.replace("_", " ")}</td>
                      <td className="py-2.5 px-3">{r.teacher_name}</td>
                      <td className="py-2.5 px-3 font-bold text-[#2158E0]">{r.periods_per_week}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          {activeTab === "promotion" && (
            <>
              <h2 className="text-base font-bold text-[#141A2E] mb-4">Promotion Batches Summary</h2>
              <table className="w-full text-left border-collapse min-w-[600px]">
                <thead>
                  <tr className="border-b border-[#E6EAF3] text-xs uppercase text-[#5B6478]">
                    <th className="py-2.5 px-3">Source → Target Session</th>
                    <th className="py-2.5 px-3">Promoted</th>
                    <th className="py-2.5 px-3">Retained</th>
                    <th className="py-2.5 px-3">Graduated</th>
                    <th className="py-2.5 px-3">Held</th>
                    <th className="py-2.5 px-3">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6EAF3] text-sm">
                  {bundle.promotionSummary.map((r) => (
                    <tr key={r.batch_id}>
                      <td className="py-2.5 px-3 font-semibold text-[#141A2E]">
                        {r.from_year_label} → {r.to_year_label}
                      </td>
                      <td className="py-2.5 px-3 text-emerald-700 font-semibold">{r.promoted}</td>
                      <td className="py-2.5 px-3 text-amber-700">{r.retained}</td>
                      <td className="py-2.5 px-3 text-[#2158E0]">{r.graduated}</td>
                      <td className="py-2.5 px-3">{r.held}</td>
                      <td className="py-2.5 px-3 text-xs text-[#5B6478]">{r.created_at}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      )}
    </div>
  );
}
