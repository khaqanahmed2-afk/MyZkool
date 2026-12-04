import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Award, Printer, MessageSquare, Settings, CheckCircle2, AlertCircle, X } from "lucide-react";
import { academicsRequest } from "../../../lib/academicsApi";
import { examinationsRequest } from "../../../lib/examinationsApi";
import { ExaminationsNavHeader } from "../../../components/admin/examinations/ExaminationsNavHeader";
import type { AcademicSessionRecord, AcademicClassRecord } from "../../../types/academics";
import type { ExamRecord, ReportCardTemplateRecord, StudentReportCardBundle } from "../../../types/examinations";

export default function ReportCardsPage() {
  const [sessions, setSessions] = useState<AcademicSessionRecord[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [exams, setExams] = useState<ExamRecord[]>([]);
  const [classes, setClasses] = useState<AcademicClassRecord[]>([]);

  const [selectedExamId, setSelectedExamId] = useState("");
  const [selectedClassId, setSelectedClassId] = useState("");
  const [cards, setCards] = useState<StudentReportCardBundle[]>([]);
  const [printStudentId, setPrintStudentId] = useState<string | null>(null);

  // Remark modal
  const [remarkTarget, setRemarkTarget] = useState<StudentReportCardBundle | null>(null);
  const [ctRemark, setCtRemark] = useState("");
  const [prRemark, setPrRemark] = useState("");
  const [promotedLabel, setPromotedLabel] = useState("");
  const [conductGrade, setConductGrade] = useState("");

  // Template modal
  const [templates, setTemplates] = useState<ReportCardTemplateRecord[]>([]);
  const [showTplModal, setShowTplModal] = useState(false);
  const [tplName, setTplName] = useState("Annual Academic Progress Card");
  const [tplShowAttendance, setTplShowAttendance] = useState(true);
  const [tplShowRank, setTplShowRank] = useState(true);
  const [tplShowCtRemark, setTplShowCtRemark] = useState(true);
  const [tplShowPrRemark, setTplShowPrRemark] = useState(true);
  const [tplHeaderNote, setTplHeaderNote] = useState("");
  const [tplFooterNote, setTplFooterNote] = useState("");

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

  const loadCards = useCallback(async (exId: string, clsId?: string) => {
    if (!exId) {
      setCards([]);
      return;
    }
    try {
      const q = new URLSearchParams({ examId: exId });
      if (clsId) q.set("classId", clsId);
      const list = await examinationsRequest<StudentReportCardBundle[]>(`/report-cards?${q.toString()}`);
      setCards(list);
    } catch (err: any) {
      setError(err.message || "Failed to load report cards.");
    }
  }, []);

  const loadWorkspace = useCallback(
    async (ayId: string) => {
      if (!ayId) return;
      setLoading(true);
      setError(null);
      try {
        const [clsList, exList, tplList] = await Promise.all([
          academicsRequest<AcademicClassRecord[]>(`/classes?academicYearId=${encodeURIComponent(ayId)}`),
          examinationsRequest<ExamRecord[]>(`/exams?academicYearId=${encodeURIComponent(ayId)}`),
          examinationsRequest<ReportCardTemplateRecord[]>("/report-cards/templates"),
        ]);
        setClasses(clsList);
        setExams(exList);
        setTemplates(tplList);
        if (tplList[0]) {
          setTplName(tplList[0].name);
          setTplShowAttendance(tplList[0].show_attendance);
          setTplShowRank(tplList[0].show_rank);
          setTplShowCtRemark(tplList[0].show_class_teacher_remark);
          setTplShowPrRemark(tplList[0].show_principal_remark);
          setTplHeaderNote(tplList[0].header_note || "");
          setTplFooterNote(tplList[0].footer_note || "");
        }
        const exId = selectedExamId && exList.some((x) => x.id === selectedExamId) ? selectedExamId : exList[0]?.id || "";
        setSelectedExamId(exId);
        if (exId) await loadCards(exId, selectedClassId || undefined);
      } catch (err: any) {
        setError(err.message || "Failed to load report card workspace.");
      } finally {
        setLoading(false);
      }
    },
    [selectedExamId, selectedClassId, loadCards]
  );

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (selectedSessionId) loadWorkspace(selectedSessionId);
  }, [selectedSessionId]);

  const handleSaveRemark = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remarkTarget || !selectedExamId) return;
    setSubmitting(true);
    try {
      await examinationsRequest("/report-cards/remarks", {
        method: "PUT",
        body: {
          exam_id: selectedExamId,
          student_id: remarkTarget.student_id,
          class_teacher_remark: ctRemark.trim() || null,
          principal_remark: prRemark.trim() || null,
          promoted_to_class_label: promotedLabel.trim() || null,
          conduct_grade: conductGrade.trim() || null,
        },
      });
      setRemarkTarget(null);
      showToastMsg("Report card remarks saved.");
      await loadCards(selectedExamId, selectedClassId || undefined);
    } catch (err: any) {
      setError(err.message || "Failed to save remarks.");
    } finally {
      setSubmitting(false);
    }
  };

  const printableCards = useMemo(
    () => (printStudentId ? cards.filter((c) => c.student_id === printStudentId) : cards),
    [cards, printStudentId]
  );

  return (
    <div className="space-y-6 pb-12">
      <div className="print:hidden">
        <ExaminationsNavHeader
          title="Report Cards"
          subtitle="Generate A4 printable progress cards combining published marks, grades, attendance summary, and teacher remarks."
          sessions={sessions}
          selectedSessionId={selectedSessionId}
          onSessionChange={(id) => setSelectedSessionId(id)}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowTplModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#141A2E] bg-white border border-[#E6EAF3] rounded-xl hover:bg-[#F8FAFC]"
              >
                <Settings className="w-3.5 h-3.5" />
                Template
              </button>
              <button
                type="button"
                disabled={cards.length === 0}
                onClick={() => {
                  setPrintStudentId(null);
                  setTimeout(() => window.print(), 100);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#2158E0] rounded-xl hover:bg-blue-700 disabled:opacity-50"
              >
                <Printer className="w-3.5 h-3.5" />
                Print All ({cards.length})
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
          <button type="button" onClick={() => setError(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="print:hidden bg-white rounded-2xl border border-[#E6EAF3] p-4 shadow-sm flex flex-wrap items-center gap-4">
        <div>
          <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">Examination</label>
          <select
            value={selectedExamId}
            onChange={(e) => {
              setSelectedExamId(e.target.value);
              loadCards(e.target.value, selectedClassId || undefined);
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

        <div>
          <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">Class</label>
          <select
            value={selectedClassId}
            onChange={(e) => {
              setSelectedClassId(e.target.value);
              loadCards(selectedExamId, e.target.value || undefined);
            }}
            className="px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC]"
          >
            <option value="">All Classes</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* SCREEN LIST */}
      <div className="print:hidden bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm overflow-x-auto">
        <div className="flex items-center gap-2 mb-4">
          <Award className="w-4 h-4 text-[#1FAE7A]" />
          <h2 className="text-base font-bold text-[#141A2E]">Generated Report Cards ({cards.length})</h2>
        </div>

        {loading ? (
          <p className="text-sm text-[#5B6478] py-8 text-center">Loading report cards...</p>
        ) : cards.length === 0 ? (
          <p className="text-sm text-[#5B6478] py-8 text-center">
            No computed or published result runs found for this examination yet. Compute results in Results first.
          </p>
        ) : (
          <table className="w-full text-left border-collapse min-w-[680px]">
            <thead>
              <tr className="border-b border-[#E6EAF3] text-xs uppercase text-[#5B6478]">
                <th className="py-2.5 px-3">Roll / Adm</th>
                <th className="py-2.5 px-3">Student</th>
                <th className="py-2.5 px-3">Class</th>
                <th className="py-2.5 px-3">Score & %</th>
                <th className="py-2.5 px-3">Attendance</th>
                <th className="py-2.5 px-3">Outcome</th>
                <th className="py-2.5 px-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6EAF3] text-sm">
              {cards.map((c) => (
                <tr key={c.student_id}>
                  <td className="py-2.5 px-3 text-xs text-[#5B6478]">{c.roll_number || c.admission_no}</td>
                  <td className="py-2.5 px-3 font-semibold text-[#141A2E]">{c.student_name}</td>
                  <td className="py-2.5 px-3">
                    {c.class_name} {c.section_name ? `- ${c.section_name}` : ""}
                  </td>
                  <td className="py-2.5 px-3 font-bold">
                    {c.total_obtained}/{c.total_max} ({c.percentage}%)
                  </td>
                  <td className="py-2.5 px-3 text-xs text-[#5B6478]">
                    {c.attendance_summary.present_days}/{c.attendance_summary.total_days} ({c.attendance_summary.attendance_pct}%)
                  </td>
                  <td className="py-2.5 px-3 capitalize font-semibold">{c.result_status}</td>
                  <td className="py-2.5 px-3 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setRemarkTarget(c);
                        setCtRemark(c.remarks.class_teacher_remark || "");
                        setPrRemark(c.remarks.principal_remark || "");
                        setPromotedLabel(c.remarks.promoted_to_class_label || "");
                        setConductGrade(c.remarks.conduct_grade || "");
                      }}
                      className="p-1.5 text-[#5B6478] hover:text-[#2158E0] rounded-lg"
                      title="Edit Remarks"
                    >
                      <MessageSquare className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPrintStudentId(c.student_id);
                        setTimeout(() => window.print(), 100);
                      }}
                      className="p-1.5 text-[#2158E0] hover:bg-blue-50 rounded-lg"
                      title="Print Report Card"
                    >
                      <Printer className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* PRINT-ONLY A4 REPORT CARDS */}
      <div className="hidden print:block space-y-6">
        {printableCards.map((c) => (
          <div key={c.student_id} className="border-2 border-slate-800 p-6 rounded-lg break-after-page bg-white text-slate-900">
            <div className="text-center border-b-2 border-slate-300 pb-3 mb-4">
              <h1 className="text-xl font-bold uppercase">Academic Progress Report Card</h1>
              <p className="text-sm font-semibold">
                {c.exam_name} · Session {c.session_label}
              </p>
              {tplHeaderNote && <p className="text-xs text-slate-600 mt-0.5">{tplHeaderNote}</p>}
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs mb-4">
              <p><strong>Student Name:</strong> {c.student_name}</p>
              <p><strong>Admission No:</strong> {c.admission_no}</p>
              <p><strong>Class & Section:</strong> {c.class_name} {c.section_name ? `- ${c.section_name}` : ""}</p>
              <p><strong>Exam Roll No:</strong> {c.roll_number || "—"}</p>
              {c.father_name && <p><strong>Father Name:</strong> {c.father_name}</p>}
              {tplShowAttendance && (
                <p>
                  <strong>Attendance:</strong> {c.attendance_summary.present_days} / {c.attendance_summary.total_days} days (
                  {c.attendance_summary.attendance_pct}%)
                </p>
              )}
              {tplShowRank && c.rank_in_class && (
                <p><strong>Class Rank:</strong> #{c.rank_in_class}</p>
              )}
            </div>

            <table className="w-full text-xs border-collapse border border-slate-400 mb-4">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-400 p-2 text-left">Subject</th>
                  <th className="border border-slate-400 p-2 text-right">Max Marks</th>
                  <th className="border border-slate-400 p-2 text-right">Marks Obtained</th>
                  <th className="border border-slate-400 p-2 text-center">Grade</th>
                  <th className="border border-slate-400 p-2 text-center">Status</th>
                </tr>
              </thead>
              <tbody>
                {c.subjects.map((s) => (
                  <tr key={s.subject_id}>
                    <td className="border border-slate-400 p-2 font-semibold">{s.subject_name}</td>
                    <td className="border border-slate-400 p-2 text-right">{s.max_marks}</td>
                    <td className="border border-slate-400 p-2 text-right">
                      {s.attendance_status === "present" ? s.marks_obtained : s.attendance_status.toUpperCase()}
                    </td>
                    <td className="border border-slate-400 p-2 text-center">{s.grade || "—"}</td>
                    <td className="border border-slate-400 p-2 text-center">{s.is_pass ? "Pass" : "Needs Work"}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="grid grid-cols-4 gap-2 text-xs bg-slate-50 border border-slate-300 p-3 mb-4">
              <p><strong>Total:</strong> {c.total_obtained}/{c.total_max}</p>
              <p><strong>Percentage:</strong> {c.percentage}%</p>
              <p><strong>Overall Grade:</strong> {c.overall_grade || "—"}</p>
              <p><strong>Result:</strong> <span className="uppercase">{c.result_status}</span></p>
            </div>

            {(c.remarks.class_teacher_remark || c.remarks.principal_remark || c.remarks.promoted_to_class_label) && (
              <div className="text-xs space-y-1 mb-6">
                {tplShowCtRemark && c.remarks.class_teacher_remark && (
                  <p><strong>Class Teacher Remark:</strong> {c.remarks.class_teacher_remark}</p>
                )}
                {tplShowPrRemark && c.remarks.principal_remark && (
                  <p><strong>Principal Remark:</strong> {c.remarks.principal_remark}</p>
                )}
                {c.remarks.promoted_to_class_label && (
                  <p><strong>Promoted / Next Class:</strong> {c.remarks.promoted_to_class_label}</p>
                )}
              </div>
            )}

            <div className="flex justify-between pt-8 text-xs font-semibold">
              <span>Class Teacher</span>
              <span>Exam Controller</span>
              <span>Principal / Head of School</span>
            </div>
            {tplFooterNote && <p className="text-[10px] text-slate-500 mt-3 text-center">{tplFooterNote}</p>}
          </div>
        ))}
      </div>

      {/* REMARKS MODAL */}
      {remarkTarget && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E6EAF3] max-w-md w-full p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#141A2E]">Remarks · {remarkTarget.student_name}</h3>
              <button type="button" onClick={() => setRemarkTarget(null)}>
                <X className="w-5 h-5 text-[#5B6478]" />
              </button>
            </div>
            <form onSubmit={handleSaveRemark} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#5B6478] mb-1">Class Teacher Remark</label>
                <textarea
                  rows={2}
                  value={ctRemark}
                  onChange={(e) => setCtRemark(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5B6478] mb-1">Principal Remark</label>
                <textarea
                  rows={2}
                  value={prRemark}
                  onChange={(e) => setPrRemark(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5B6478] mb-1">Conduct Grade (Opt.)</label>
                <input
                  type="text"
                  value={conductGrade}
                  onChange={(e) => setConductGrade(e.target.value)}
                  placeholder="Excellent / A"
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5B6478] mb-1">Promoted To Class (Opt.)</label>
                <input
                  type="text"
                  value={promotedLabel}
                  onChange={(e) => setPromotedLabel(e.target.value)}
                  placeholder="e.g. Promoted to Class 10"
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setRemarkTarget(null)} className="px-3 py-2 text-xs font-semibold text-[#5B6478]">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#2158E0] rounded-xl"
                >
                  Save Remarks
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* REPORT CARD TEMPLATE MODAL */}
      {showTplModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-2xl border border-[#E6EAF3] max-w-md w-full p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#141A2E]">Report Card Template Settings</h3>
              <button type="button" onClick={() => setShowTplModal(false)}>
                <X className="w-5 h-5 text-[#5B6478]" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setSubmitting(true);
                try {
                  await examinationsRequest("/report-cards/templates", {
                    method: "PUT",
                    body: {
                      id: templates[0]?.id,
                      name: tplName,
                      show_attendance: tplShowAttendance,
                      show_rank: tplShowRank,
                      show_class_teacher_remark: tplShowCtRemark,
                      show_principal_remark: tplShowPrRemark,
                      show_grading_legend: true,
                      header_note: tplHeaderNote || null,
                      footer_note: tplFooterNote || null,
                      is_default: true,
                    },
                  });
                  setShowTplModal(false);
                  showToastMsg("Report card template updated.");
                  await loadWorkspace(selectedSessionId);
                } catch (err: any) {
                  setError(err.message || "Failed to save template.");
                } finally {
                  setSubmitting(false);
                }
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-xs font-semibold text-[#5B6478] mb-1">Template Name</label>
                <input
                  type="text"
                  required
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                />
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs font-medium">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={tplShowAttendance} onChange={(e) => setTplShowAttendance(e.target.checked)} />
                  Show Attendance %
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={tplShowRank} onChange={(e) => setTplShowRank(e.target.checked)} />
                  Show Class Rank
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={tplShowCtRemark} onChange={(e) => setTplShowCtRemark(e.target.checked)} />
                  Class Teacher Remark
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={tplShowPrRemark} onChange={(e) => setTplShowPrRemark(e.target.checked)} />
                  Principal Remark
                </label>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5B6478] mb-1">Header Note</label>
                <input
                  type="text"
                  value={tplHeaderNote}
                  onChange={(e) => setTplHeaderNote(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5B6478] mb-1">Footer Note</label>
                <input
                  type="text"
                  value={tplFooterNote}
                  onChange={(e) => setTplFooterNote(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowTplModal(false)} className="px-3 py-2 text-xs text-[#5B6478]">
                  Cancel
                </button>
                <button type="submit" disabled={submitting} className="px-4 py-2 text-xs font-semibold text-white bg-[#2158E0] rounded-xl">
                  Save Template
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
