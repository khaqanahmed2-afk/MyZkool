import React, { useState, useEffect, useCallback } from "react";
import { BarChart3, Download, Printer, Trophy, BookOpen, AlertCircle } from "lucide-react";
import { academicsRequest } from "../../../lib/academicsApi";
import { examinationsRequest, examinationsDownloadBlob } from "../../../lib/examinationsApi";
import { ExaminationsNavHeader } from "../../../components/admin/examinations/ExaminationsNavHeader";
import type { AcademicSessionRecord } from "../../../types/academics";
import type { ExamRecord, ExamAnalyticsBundle } from "../../../types/examinations";

type ExamReportTab = "classes" | "subjects" | "toppers";

export default function ExamReportsPage() {
  const [activeTab, setActiveTab] = useState<ExamReportTab>("classes");
  const [sessions, setSessions] = useState<AcademicSessionRecord[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [exams, setExams] = useState<ExamRecord[]>([]);
  const [selectedExamId, setSelectedExamId] = useState("");
  const [analytics, setAnalytics] = useState<ExamAnalyticsBundle | null>(null);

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

  const loadAnalytics = useCallback(async (exId: string) => {
    if (!exId) {
      setAnalytics(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await examinationsRequest<ExamAnalyticsBundle>(
        `/reports/analytics?examId=${encodeURIComponent(exId)}`
      );
      setAnalytics(data);
    } catch (err: any) {
      setError(err.message || "Failed to load exam analytics.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadWorkspace = useCallback(
    async (ayId: string) => {
      if (!ayId) return;
      setLoading(true);
      try {
        const exList = await examinationsRequest<ExamRecord[]>(`/exams?academicYearId=${encodeURIComponent(ayId)}`);
        setExams(exList);
        const exId = selectedExamId && exList.some((x) => x.id === selectedExamId) ? selectedExamId : exList[0]?.id || "";
        setSelectedExamId(exId);
        if (exId) await loadAnalytics(exId);
        else setLoading(false);
      } catch (err: any) {
        setError(err.message || "Failed to load examinations.");
        setLoading(false);
      }
    },
    [selectedExamId, loadAnalytics]
  );

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (selectedSessionId) loadWorkspace(selectedSessionId);
  }, [selectedSessionId]);

  const handleExport = async () => {
    if (!selectedExamId) return;
    setExporting(true);
    try {
      await examinationsDownloadBlob(`/reports/export?examId=${encodeURIComponent(selectedExamId)}`, `exam-analytics.xlsx`);
    } catch (err: any) {
      setError(err.message || "Excel export failed.");
    } finally {
      setExporting(false);
    }
  };

  const tabs = [
    { id: "classes", label: "Class Pass Summary", icon: BarChart3 },
    { id: "subjects", label: "Subject Analysis", icon: BookOpen },
    { id: "toppers", label: "Merit / Toppers", icon: Trophy },
  ];

  return (
    <div className="space-y-6 pb-12">
      <div className="print:hidden">
        <ExaminationsNavHeader
          title="Examination Reports & Analytics"
          subtitle="Analyze class pass rates, subject averages & failure counts, and merit toppers with Excel export."
          sessions={sessions}
          selectedSessionId={selectedSessionId}
          onSessionChange={(id) => setSelectedSessionId(id)}
          tabs={tabs}
          activeTab={activeTab}
          onTabChange={(t) => setActiveTab(t as ExamReportTab)}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#141A2E] bg-white border border-[#E6EAF3] rounded-xl"
              >
                <Printer className="w-3.5 h-3.5" />
                Print A4
              </button>
              <button
                type="button"
                disabled={exporting || !selectedExamId}
                onClick={handleExport}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#1FAE7A] rounded-xl disabled:opacity-50"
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

      <div className="print:hidden bg-white rounded-2xl border border-[#E6EAF3] p-4 shadow-sm flex flex-wrap items-center gap-4">
        <div>
          <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">Examination</label>
          <select
            value={selectedExamId}
            onChange={(e) => {
              setSelectedExamId(e.target.value);
              loadAnalytics(e.target.value);
            }}
            className="px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC] min-w-[240px]"
          >
            {exams.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name} ({x.status})
              </option>
            ))}
          </select>
        </div>
      </div>

      {loading || !analytics ? (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-8 text-center text-sm text-[#5B6478]">
          Loading examination analytics...
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm overflow-x-auto">
          {activeTab === "classes" && (
            <>
              <h2 className="text-base font-bold text-[#141A2E] mb-4">Class-wise Pass / Compartment Summary</h2>
              <table className="w-full text-left border-collapse min-w-[600px]">
                <thead>
                  <tr className="border-b border-[#E6EAF3] text-xs uppercase text-[#5B6478]">
                    <th className="py-2.5 px-3">Class</th>
                    <th className="py-2.5 px-3">Total</th>
                    <th className="py-2.5 px-3">Passed</th>
                    <th className="py-2.5 px-3">Compartment</th>
                    <th className="py-2.5 px-3">Failed</th>
                    <th className="py-2.5 px-3">Pass %</th>
                    <th className="py-2.5 px-3">Avg %</th>
                    <th className="py-2.5 px-3">Highest %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6EAF3] text-sm">
                  {analytics.classStats.map((r, i) => (
                    <tr key={i}>
                      <td className="py-2.5 px-3 font-bold text-[#141A2E]">{r.class_name}</td>
                      <td className="py-2.5 px-3">{r.total_students}</td>
                      <td className="py-2.5 px-3 text-emerald-700 font-semibold">{r.passed_count}</td>
                      <td className="py-2.5 px-3 text-amber-700">{r.compartment_count}</td>
                      <td className="py-2.5 px-3 text-red-600">{r.failed_count}</td>
                      <td className="py-2.5 px-3 font-bold text-[#2158E0]">{r.pass_pct}%</td>
                      <td className="py-2.5 px-3">{r.average_pct}%</td>
                      <td className="py-2.5 px-3">{r.highest_pct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          {activeTab === "subjects" && (
            <>
              <h2 className="text-base font-bold text-[#141A2E] mb-4">Subject-wise Performance</h2>
              <table className="w-full text-left border-collapse min-w-[620px]">
                <thead>
                  <tr className="border-b border-[#E6EAF3] text-xs uppercase text-[#5B6478]">
                    <th className="py-2.5 px-3">Class</th>
                    <th className="py-2.5 px-3">Subject</th>
                    <th className="py-2.5 px-3">Appeared</th>
                    <th className="py-2.5 px-3">Passed</th>
                    <th className="py-2.5 px-3">Absent</th>
                    <th className="py-2.5 px-3">Average</th>
                    <th className="py-2.5 px-3">Highest</th>
                    <th className="py-2.5 px-3">Pass %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6EAF3] text-sm">
                  {analytics.subjectStats.map((r, i) => (
                    <tr key={i}>
                      <td className="py-2.5 px-3 font-semibold">{r.class_name}</td>
                      <td className="py-2.5 px-3 font-bold text-[#141A2E]">{r.subject_name}</td>
                      <td className="py-2.5 px-3">{r.appeared_count}</td>
                      <td className="py-2.5 px-3 text-emerald-700 font-semibold">{r.passed_count}</td>
                      <td className="py-2.5 px-3 text-[#5B6478]">{r.absent_count}</td>
                      <td className="py-2.5 px-3">{r.average_marks}</td>
                      <td className="py-2.5 px-3">{r.highest_marks}</td>
                      <td className="py-2.5 px-3 font-bold text-[#2158E0]">{r.pass_pct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          {activeTab === "toppers" && (
            <>
              <h2 className="text-base font-bold text-[#141A2E] mb-4">Merit & Toppers List</h2>
              <table className="w-full text-left border-collapse min-w-[560px]">
                <thead>
                  <tr className="border-b border-[#E6EAF3] text-xs uppercase text-[#5B6478]">
                    <th className="py-2.5 px-3">Rank</th>
                    <th className="py-2.5 px-3">Adm No</th>
                    <th className="py-2.5 px-3">Student Name</th>
                    <th className="py-2.5 px-3">Class & Section</th>
                    <th className="py-2.5 px-3">%</th>
                    <th className="py-2.5 px-3">Grade</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6EAF3] text-sm">
                  {analytics.toppers.map((t, i) => (
                    <tr key={i}>
                      <td className="py-2.5 px-3 font-bold text-[#2158E0]">#{t.rank}</td>
                      <td className="py-2.5 px-3 text-xs text-[#5B6478]">{t.admission_no}</td>
                      <td className="py-2.5 px-3 font-semibold text-[#141A2E]">{t.student_name}</td>
                      <td className="py-2.5 px-3">
                        {t.class_name} {t.section_name ? `- ${t.section_name}` : ""}
                      </td>
                      <td className="py-2.5 px-3 font-bold">{t.percentage}%</td>
                      <td className="py-2.5 px-3">{t.overall_grade}</td>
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
