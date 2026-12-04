import React, { useState, useEffect, useCallback } from "react";
import { Calculator, Send, CheckCircle2, AlertCircle, Eye, ShieldAlert, History, X } from "lucide-react";
import { academicsRequest } from "../../../lib/academicsApi";
import { examinationsRequest } from "../../../lib/examinationsApi";
import { ExaminationsNavHeader } from "../../../components/admin/examinations/ExaminationsNavHeader";
import type { AcademicSessionRecord, AcademicClassRecord } from "../../../types/academics";
import type { ExamRecord, ExamResultRunRecord, ExamResultRowRecord } from "../../../types/examinations";

export default function ResultsPage() {
  const [sessions, setSessions] = useState<AcademicSessionRecord[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [exams, setExams] = useState<ExamRecord[]>([]);
  const [classes, setClasses] = useState<AcademicClassRecord[]>([]);

  const [selectedExamId, setSelectedExamId] = useState("");
  const [selectedClassId, setSelectedClassId] = useState("");
  const [correctionReason, setCorrectionReason] = useState("");

  const [runs, setRuns] = useState<ExamResultRunRecord[]>([]);
  const [selectedRunId, setSelectedRunId] = useState("");
  const [rows, setRows] = useState<ExamResultRowRecord[]>([]);
  const [corrections, setCorrections] = useState<any[]>([]);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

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

  const loadRunsForExam = useCallback(async (exId: string, preferredRunId?: string) => {
    if (!exId) {
      setRuns([]);
      setRows([]);
      return;
    }
    try {
      const [list, corrList] = await Promise.all([
        examinationsRequest<ExamResultRunRecord[]>(`/results/runs?examId=${encodeURIComponent(exId)}`),
        examinationsRequest<any[]>(`/results/corrections?examId=${encodeURIComponent(exId)}`),
      ]);
      setRuns(list);
      setCorrections(corrList);
      const target =
        (preferredRunId && list.find((r) => r.id === preferredRunId)) ||
        list.find((r) => r.status === "published") ||
        list[0];
      if (target) {
        setSelectedRunId(target.id);
        const det = await examinationsRequest<ExamResultRowRecord[]>(`/results/runs/${target.id}`);
        setRows(det);
      } else {
        setSelectedRunId("");
        setRows([]);
      }
    } catch (err: any) {
      setError(err.message || "Failed to load result runs.");
    }
  }, []);

  const loadWorkspace = useCallback(
    async (ayId: string) => {
      if (!ayId) return;
      setLoading(true);
      setError(null);
      try {
        const [clsList, exList] = await Promise.all([
          academicsRequest<AcademicClassRecord[]>(`/classes?academicYearId=${encodeURIComponent(ayId)}`),
          examinationsRequest<ExamRecord[]>(`/exams?academicYearId=${encodeURIComponent(ayId)}`),
        ]);
        setClasses(clsList);
        setExams(exList);
        const exId = selectedExamId && exList.some((x) => x.id === selectedExamId) ? selectedExamId : exList[0]?.id || "";
        setSelectedExamId(exId);
        if (clsList[0] && !selectedClassId) setSelectedClassId(clsList[0].id);
        if (exId) await loadRunsForExam(exId);
      } catch (err: any) {
        setError(err.message || "Failed to load results.");
      } finally {
        setLoading(false);
      }
    },
    [selectedExamId, selectedClassId, loadRunsForExam]
  );

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (selectedSessionId) loadWorkspace(selectedSessionId);
  }, [selectedSessionId]);

  const handleCompute = async () => {
    if (!selectedExamId || !selectedClassId) return;
    setSubmitting(true);
    setError(null);
    try {
      const run = await examinationsRequest<ExamResultRunRecord>("/results/compute", {
        method: "POST",
        body: {
          exam_id: selectedExamId,
          class_id: selectedClassId,
          reason: correctionReason.trim() || null,
        },
      });
      setCorrectionReason("");
      showToastMsg(`Computed Result Version v${run.version_number}.`);
      await loadRunsForExam(selectedExamId, run.id);
    } catch (err: any) {
      setError(err.message || "Result calculation failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const handlePublishRun = async (runId: string) => {
    setSubmitting(true);
    setError(null);
    try {
      await examinationsRequest(`/results/runs/${runId}/publish`, {
        method: "POST",
        body: { notes: "Official publication" },
      });
      showToastMsg("Result version published officially.");
      await loadRunsForExam(selectedExamId, runId);
    } catch (err: any) {
      setError(err.message || "Failed to publish result.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      <ExaminationsNavHeader
        title="Result Processing & Publication"
        subtitle="Compute versioned class results from approved marks, inspect pass/compartment analytics, and publish immutable result runs."
        sessions={sessions}
        selectedSessionId={selectedSessionId}
        onSessionChange={(id) => setSelectedSessionId(id)}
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

      {/* COMPUTE CONTROLS */}
      <div className="bg-white rounded-2xl border border-[#E6EAF3] p-4 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
        <div>
          <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">Examination</label>
          <select
            value={selectedExamId}
            onChange={(e) => {
              setSelectedExamId(e.target.value);
              loadRunsForExam(e.target.value);
            }}
            className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC]"
          >
            {exams.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">Class to Process</label>
          <select
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC]"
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
            Correction Note (If Re-computing)
          </label>
          <input
            type="text"
            value={correctionReason}
            onChange={(e) => setCorrectionReason(e.target.value)}
            placeholder="e.g. Re-totaling mark update"
            className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
          />
        </div>

        <button
          type="button"
          disabled={submitting || !selectedExamId || !selectedClassId}
          onClick={handleCompute}
          className="inline-flex items-center justify-center gap-1.5 py-2.5 px-4 text-sm font-semibold text-white bg-[#2158E0] rounded-xl hover:bg-blue-700 disabled:opacity-50"
        >
          <Calculator className="w-4 h-4" />
          Compute New Run
        </button>
      </div>

      {/* VERSION RUNS LIST */}
      <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-3">
        <h2 className="text-base font-bold text-[#141A2E]">Result Computation Versions ({runs.length})</h2>
        {loading ? (
          <p className="text-sm text-[#5B6478] py-4">Loading...</p>
        ) : runs.length === 0 ? (
          <p className="text-sm text-[#5B6478] py-6 text-center">
            No result runs computed yet. Select an exam & class above and click Compute New Run.
          </p>
        ) : (
          <div className="space-y-2.5">
            {runs.map((run) => (
              <div
                key={run.id}
                className={`p-4 rounded-xl border flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
                  selectedRunId === run.id ? "border-[#2158E0] bg-blue-50/30" : "border-[#E6EAF3]"
                }`}
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-[#141A2E]">
                      {run.class_name} · Version v{run.version_number}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-semibold capitalize ${
                        run.status === "published"
                          ? "bg-emerald-50 text-emerald-700"
                          : run.status === "superseded"
                          ? "bg-slate-100 text-slate-600"
                          : "bg-amber-50 text-amber-700"
                      }`}
                    >
                      {run.status}
                    </span>
                  </div>
                  <p className="text-xs text-[#5B6478] mt-1">
                    Students: {run.total_students} · Pass: <strong className="text-emerald-700">{run.passed_count}</strong>{" "}
                    · Compartment: <strong>{run.compartment_count}</strong> · Fail:{" "}
                    <strong className="text-red-600">{run.failed_count}</strong> · Avg: {run.average_percentage}% · Top:{" "}
                    {run.highest_percentage}%
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      setSelectedRunId(run.id);
                      const det = await examinationsRequest<ExamResultRowRecord[]>(`/results/runs/${run.id}`);
                      setRows(det);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#141A2E] bg-[#F8FAFC] border border-[#E6EAF3] rounded-xl"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Inspect
                  </button>
                  {run.status === "computed" && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handlePublishRun(run.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#1FAE7A] rounded-xl hover:bg-emerald-700"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Publish Official Result
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* TABULAR MARKSHEET PREVIEW */}
      {rows.length > 0 && (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm overflow-x-auto">
          <h2 className="text-base font-bold text-[#141A2E] mb-4">Student Result Ledger ({rows.length})</h2>
          <table className="w-full text-left border-collapse min-w-[720px]">
            <thead>
              <tr className="border-b border-[#E6EAF3] text-xs uppercase text-[#5B6478]">
                <th className="py-2.5 px-3">Rank</th>
                <th className="py-2.5 px-3">Roll / Adm</th>
                <th className="py-2.5 px-3">Student</th>
                <th className="py-2.5 px-3">Total Marks</th>
                <th className="py-2.5 px-3">%</th>
                <th className="py-2.5 px-3">Grade</th>
                <th className="py-2.5 px-3">Outcome</th>
                <th className="py-2.5 px-3">Moderation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6EAF3] text-sm">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="py-2.5 px-3 font-bold text-[#2158E0]">{r.rank_in_class ? `#${r.rank_in_class}` : "—"}</td>
                  <td className="py-2.5 px-3 text-xs text-[#5B6478]">
                    {r.roll_number || r.admission_no}
                  </td>
                  <td className="py-2.5 px-3 font-semibold text-[#141A2E]">
                    {r.student_name}
                    {r.section_name && <span className="text-xs text-[#5B6478] ml-1">({r.section_name})</span>}
                  </td>
                  <td className="py-2.5 px-3 font-medium">
                    {r.total_obtained} / {r.total_max}
                  </td>
                  <td className="py-2.5 px-3 font-bold">{r.percentage}%</td>
                  <td className="py-2.5 px-3 font-semibold">{r.overall_grade || "—"}</td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-semibold capitalize ${
                        r.result_status === "pass"
                          ? "bg-emerald-50 text-emerald-700"
                          : r.result_status === "compartment"
                          ? "bg-amber-50 text-amber-700"
                          : "bg-red-50 text-red-700"
                      }`}
                    >
                      {r.result_status}
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={async () => {
                        const nextWithheld = !r.is_withheld;
                        setSubmitting(true);
                        try {
                          await examinationsRequest(`/results/${r.id}/withhold`, {
                            method: "PATCH",
                            body: { is_withheld: nextWithheld, remarks: nextWithheld ? "Moderated hold" : null },
                          });
                          showToastMsg(nextWithheld ? "Result withheld." : "Result released.");
                          const det = await examinationsRequest<ExamResultRowRecord[]>(`/results/runs/${selectedRunId}`);
                          setRows(det);
                        } catch (err: any) {
                          setError(err.message || "Failed to update moderation status.");
                        } finally {
                          setSubmitting(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold border border-[#E6EAF3] rounded-lg hover:border-[#2158E0]"
                    >
                      <ShieldAlert className="w-3 h-3" />
                      {r.is_withheld ? "Release" : "Withhold"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {corrections.length > 0 && (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-2.5">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#2158E0]" />
            <h2 className="text-base font-bold text-[#141A2E]">Result Corrections Audit Log ({corrections.length})</h2>
          </div>
          {corrections.map((c: any) => (
            <div key={c.id} className="p-3 rounded-xl border border-[#E6EAF3] bg-[#F8FAFC] text-xs flex justify-between gap-2">
              <span className="font-medium text-[#141A2E]">{c.reason}</span>
              <span className="text-[#5B6478]">{String(c.corrected_at || "").split("T")[0]}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
