import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  Edit3,
  Download,
  Upload,
  Save,
  Send,
  Lock,
  CheckCircle2,
  AlertCircle,
  X,
} from "lucide-react";
import { academicsRequest } from "../../../lib/academicsApi";
import { examinationsRequest, examinationsDownloadBlob } from "../../../lib/examinationsApi";
import { ExaminationsNavHeader } from "../../../components/admin/examinations/ExaminationsNavHeader";
import type { AcademicSessionRecord, AcademicClassRecord } from "../../../types/academics";
import type {
  ExamRecord,
  ExamSubjectConfigRecord,
  MarksGridBundle,
  MarksRosterRow,
} from "../../../types/examinations";

export default function MarksEntryPage() {
  const [sessions, setSessions] = useState<AcademicSessionRecord[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [exams, setExams] = useState<ExamRecord[]>([]);
  const [classes, setClasses] = useState<AcademicClassRecord[]>([]);
  const [subjectConfigs, setSubjectConfigs] = useState<ExamSubjectConfigRecord[]>([]);

  const [selectedExamId, setSelectedExamId] = useState("");
  const [selectedClassId, setSelectedClassId] = useState("");
  const [selectedSectionId, setSelectedSectionId] = useState("");
  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const [selectedComponentId, setSelectedComponentId] = useState("");

  const [grid, setGrid] = useState<MarksGridBundle | null>(null);
  const [rows, setRows] = useState<MarksRosterRow[]>([]);
  const [changeReason, setChangeReason] = useState("");

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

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

        if (exId) {
          const cfgs = await examinationsRequest<ExamSubjectConfigRecord[]>(
            `/subjects?examId=${encodeURIComponent(exId)}`
          );
          setSubjectConfigs(cfgs);
          const firstCls = exList.find((x) => x.id === exId)?.class_ids?.[0] || clsList[0]?.id || "";
          setSelectedClassId(firstCls);
          const matchingSub = cfgs.find((c) => c.class_id === firstCls);
          if (matchingSub) setSelectedSubjectId(matchingSub.subject_id);
        }
      } catch (err: any) {
        setError(err.message || "Failed to load marks workspace.");
      } finally {
        setLoading(false);
      }
    },
    [selectedExamId]
  );

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (selectedSessionId) loadWorkspace(selectedSessionId);
  }, [selectedSessionId]);

  const classSections = useMemo(
    () => classes.find((c) => c.id === selectedClassId)?.sections || [],
    [classes, selectedClassId]
  );

  const classSubjects = useMemo(
    () => subjectConfigs.filter((s) => s.class_id === selectedClassId),
    [subjectConfigs, selectedClassId]
  );

  const currentSubjectConfig = useMemo(
    () => classSubjects.find((s) => s.subject_id === selectedSubjectId) || null,
    [classSubjects, selectedSubjectId]
  );

  const loadGrid = useCallback(async () => {
    if (!selectedExamId || !selectedClassId || !selectedSubjectId) {
      setGrid(null);
      setRows([]);
      return;
    }
    setError(null);
    try {
      const q = new URLSearchParams({
        examId: selectedExamId,
        classId: selectedClassId,
        subjectId: selectedSubjectId,
      });
      if (selectedSectionId) q.set("sectionId", selectedSectionId);
      if (selectedComponentId) q.set("componentId", selectedComponentId);

      const data = await examinationsRequest<MarksGridBundle>(`/marks/grid?${q.toString()}`);
      setGrid(data);
      setRows(data.rows);
    } catch (err: any) {
      setGrid(null);
      setRows([]);
      setError(err.message || "Failed to load marks roster.");
    }
  }, [selectedExamId, selectedClassId, selectedSectionId, selectedSubjectId, selectedComponentId]);

  useEffect(() => {
    if (selectedExamId && selectedClassId && selectedSubjectId) {
      loadGrid();
    }
  }, [loadGrid, selectedExamId, selectedClassId, selectedSubjectId]);

  const updateRow = (studentId: string, patch: Partial<MarksRosterRow>) => {
    setRows((prev) => prev.map((r) => (r.student_id === studentId ? { ...r, ...patch } : r)));
  };

  const handleSaveDraft = async () => {
    if (!selectedExamId || !selectedClassId || !selectedSubjectId || rows.length === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      await examinationsRequest("/marks/save", {
        method: "PUT",
        body: {
          exam_id: selectedExamId,
          class_id: selectedClassId,
          section_id: selectedSectionId || null,
          subject_id: selectedSubjectId,
          component_id: selectedComponentId || null,
          reason: changeReason.trim() || null,
          entries: rows.map((r) => ({
            student_id: r.student_id,
            attendance_status: r.attendance_status,
            marks_obtained: r.attendance_status === "present" ? r.marks_obtained ?? 0 : null,
            remarks: r.remarks || null,
          })),
        },
      });
      setChangeReason("");
      showToastMsg("Marks saved cleanly.");
      await loadGrid();
    } catch (err: any) {
      setError(err.message || "Failed to save marks.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleBatchTransition = async (action: "submitted" | "approved" | "locked") => {
    if (!grid?.batch?.id) {
      setError("Save marks draft first before submitting or approving.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await examinationsRequest(`/marks/batches/${grid.batch.id}/transition`, {
        method: "POST",
        body: { action },
      });
      showToastMsg(`Batch marked ${action}.`);
      await loadGrid();
    } catch (err: any) {
      setError(err.message || "Failed to update batch status.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadTemplate = async () => {
    if (!selectedExamId || !selectedClassId || !selectedSubjectId) return;
    const q = new URLSearchParams({
      examId: selectedExamId,
      classId: selectedClassId,
      subjectId: selectedSubjectId,
    });
    if (selectedSectionId) q.set("sectionId", selectedSectionId);
    if (selectedComponentId) q.set("componentId", selectedComponentId);
    try {
      await examinationsDownloadBlob(`/marks/template?${q.toString()}`, `marks-template.xlsx`);
    } catch (err: any) {
      setError(err.message || "Failed to download template.");
    }
  };

  const handleImportExcel = async (file: File | undefined) => {
    if (!file || !selectedExamId || !selectedClassId || !selectedSubjectId) return;
    setSubmitting(true);
    setError(null);
    try {
      const base64Content = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Failed to read Excel file."));
        reader.readAsDataURL(file);
      });
      const res = await examinationsRequest<{ imported: number }>("/marks/import", {
        method: "POST",
        body: {
          exam_id: selectedExamId,
          class_id: selectedClassId,
          section_id: selectedSectionId || null,
          subject_id: selectedSubjectId,
          component_id: selectedComponentId || null,
          base64Content,
        },
      });
      showToastMsg(`Imported marks for ${res.imported} students.`);
      await loadGrid();
    } catch (err: any) {
      setError(err.message || "Excel marks import failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === "ArrowDown") {
      e.preventDefault();
      inputRefs.current[idx + 1]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      inputRefs.current[idx - 1]?.focus();
    }
  };

  const isLocked = grid?.batch?.status === "locked";

  return (
    <div className="space-y-6 pb-12">
      <ExaminationsNavHeader
        title="Marks Entry & Verification"
        subtitle="Keyboard-friendly marks entry grid with absent/exempted tracking, Excel import/export, and approval locking."
        sessions={sessions}
        selectedSessionId={selectedSessionId}
        onSessionChange={(id) => setSelectedSessionId(id)}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!grid}
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#141A2E] bg-white border border-[#E6EAF3] rounded-xl hover:bg-[#F8FAFC] disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              Excel Template
            </button>
            <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#2158E0] bg-blue-50 rounded-xl cursor-pointer hover:bg-blue-100">
              <Upload className="w-3.5 h-3.5" />
              Import Excel
              <input
                type="file"
                accept=".xlsx"
                className="hidden"
                disabled={isLocked}
                onChange={(e) => handleImportExcel(e.target.files?.[0])}
              />
            </label>
          </div>
        }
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

      {/* SELECTOR BAR */}
      <div className="bg-white rounded-2xl border border-[#E6EAF3] p-4 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div>
          <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">Examination</label>
          <select
            value={selectedExamId}
            onChange={async (e) => {
              const exId = e.target.value;
              setSelectedExamId(exId);
              const cfgs = await examinationsRequest<ExamSubjectConfigRecord[]>(`/subjects?examId=${encodeURIComponent(exId)}`);
              setSubjectConfigs(cfgs);
              setSelectedComponentId("");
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
          <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">Class</label>
          <select
            value={selectedClassId}
            onChange={(e) => {
              setSelectedClassId(e.target.value);
              setSelectedSectionId("");
              setSelectedComponentId("");
            }}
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
          <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">Section (Opt.)</label>
          <select
            value={selectedSectionId}
            onChange={(e) => setSelectedSectionId(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC]"
          >
            <option value="">All Sections</option>
            {classSections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">Exam Subject</label>
          <select
            value={selectedSubjectId}
            onChange={(e) => {
              setSelectedSubjectId(e.target.value);
              setSelectedComponentId("");
            }}
            className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC]"
          >
            <option value="">Select configured subject...</option>
            {classSubjects.map((s) => (
              <option key={s.subject_id} value={s.subject_id}>
                {s.subject_name} (Max {s.max_marks})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">Component</label>
          <select
            value={selectedComponentId}
            onChange={(e) => setSelectedComponentId(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC]"
          >
            <option value="">Composite / Single Paper</option>
            {(currentSubjectConfig?.components || []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} (Max {c.max_marks})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* GRID */}
      <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <Edit3 className="w-4 h-4 text-[#2158E0]" />
            <h2 className="text-base font-bold text-[#141A2E]">Marks Register ({rows.length} students)</h2>
            {grid && (
              <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-50 text-[#2158E0]">
                Max: {grid.max_marks} · Pass: {grid.passing_marks}
              </span>
            )}
            {grid?.batch && (
              <span className="px-2.5 py-1 rounded-full text-xs font-semibold capitalize bg-[#F8FAFC] border border-[#E6EAF3]">
                Batch: {grid.batch.status}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={submitting || isLocked || rows.length === 0}
              onClick={handleSaveDraft}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#2158E0] rounded-xl hover:bg-blue-700 disabled:opacity-40"
            >
              <Save className="w-3.5 h-3.5" />
              Save Marks
            </button>
            {grid?.batch?.status === "draft" && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleBatchTransition("submitted")}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#1FAE7A] rounded-xl"
              >
                <Send className="w-3.5 h-3.5" />
                Submit
              </button>
            )}
            {grid?.batch?.status === "submitted" && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleBatchTransition("approved")}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-600 rounded-xl"
              >
                Approve
              </button>
            )}
            {grid?.batch?.status === "approved" && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleBatchTransition("locked")}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-800 rounded-xl"
              >
                <Lock className="w-3.5 h-3.5" />
                Lock Batch
              </button>
            )}
          </div>
        </div>

        {loading ? (
          <p className="text-sm text-[#5B6478] py-8 text-center">Loading marks register...</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-[#5B6478] py-8 text-center">
            Select an exam, class, and configured subject above to enter marks.
          </p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[680px]">
                <thead>
                  <tr className="border-b border-[#E6EAF3] text-xs uppercase text-[#5B6478]">
                    <th className="py-2.5 px-3">Roll / Adm</th>
                    <th className="py-2.5 px-3">Student</th>
                    <th className="py-2.5 px-3">Attendance</th>
                    <th className="py-2.5 px-3">Marks (/{grid?.max_marks})</th>
                    <th className="py-2.5 px-3">Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6EAF3] text-sm">
                  {rows.map((r, idx) => (
                    <tr key={r.student_id}>
                      <td className="py-2 px-3 text-xs text-[#5B6478]">
                        <span className="font-bold text-[#141A2E]">{r.roll_number || "—"}</span>
                        <span className="block text-[10px]">{r.admission_no}</span>
                      </td>
                      <td className="py-2 px-3 font-medium text-[#141A2E]">
                        {r.student_name}
                        {r.section_name && <span className="text-xs text-[#5B6478] ml-1.5">({r.section_name})</span>}
                      </td>
                      <td className="py-2 px-3">
                        <select
                          disabled={isLocked}
                          value={r.attendance_status}
                          onChange={(e) => {
                            const st = e.target.value as any;
                            updateRow(r.student_id, {
                              attendance_status: st,
                              marks_obtained: st === "present" ? r.marks_obtained : null,
                            });
                          }}
                          className="px-2.5 py-1.5 text-xs border border-[#E6EAF3] rounded-xl"
                        >
                          <option value="present">Present</option>
                          <option value="absent">Absent</option>
                          <option value="exempted">Exempted</option>
                          <option value="not_assessed">Not Assessed</option>
                          <option value="pending">Pending</option>
                        </select>
                      </td>
                      <td className="py-2 px-3">
                        <input
                          ref={(el) => {
                            inputRefs.current[idx] = el;
                          }}
                          type="number"
                          step="0.5"
                          min={0}
                          max={r.max_marks}
                          disabled={isLocked || r.attendance_status !== "present"}
                          value={r.attendance_status === "present" ? r.marks_obtained ?? "" : ""}
                          onKeyDown={(e) => handleKeyDown(idx, e)}
                          onChange={(e) =>
                            updateRow(r.student_id, {
                              marks_obtained: e.target.value === "" ? null : Number(e.target.value),
                            })
                          }
                          placeholder={r.attendance_status === "present" ? "0" : r.attendance_status}
                          className="w-24 px-2.5 py-1.5 text-sm font-semibold border border-[#E6EAF3] rounded-xl disabled:bg-slate-100"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          disabled={isLocked}
                          value={r.remarks || ""}
                          onChange={(e) => updateRow(r.student_id, { remarks: e.target.value })}
                          placeholder="Optional note"
                          className="w-full px-2.5 py-1.5 text-xs border border-[#E6EAF3] rounded-xl"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {grid?.batch && (
              <div className="pt-2 flex items-center gap-3">
                <input
                  type="text"
                  value={changeReason}
                  onChange={(e) => setChangeReason(e.target.value)}
                  placeholder="Optional audit reason if modifying existing marks..."
                  className="flex-1 px-3 py-2 text-xs border border-[#E6EAF3] rounded-xl"
                />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
