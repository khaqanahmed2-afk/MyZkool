import React, { useState, useEffect, useCallback, useMemo } from "react";
import { ArrowRightCircle, Users, History, CheckCircle2, AlertCircle, X } from "lucide-react";
import { academicsRequest } from "../../../lib/academicsApi";
import { examinationsRequest } from "../../../lib/examinationsApi";
import { AcademicsNavHeader } from "../../../components/admin/academics/AcademicsNavHeader";
import type { AcademicSessionRecord, AcademicClassRecord } from "../../../types/academics";
import type { ExamRecord, PromotionCandidateRow } from "../../../types/examinations";

type PromotionTab = "setup" | "review" | "history";

interface EditableDecision extends PromotionCandidateRow {
  decision: "promote" | "retain" | "graduate" | "hold";
  target_class_id: string;
  target_section_id: string;
  target_roll_no: string;
  override_reason: string;
}

export default function AcademicsPromotionPage() {
  const [activeTab, setActiveTab] = useState<PromotionTab>("setup");
  const [sessions, setSessions] = useState<AcademicSessionRecord[]>([]);
  const [sourceYearId, setSourceYearId] = useState("");
  const [targetYearId, setTargetYearId] = useState("");

  const [sourceClasses, setSourceClasses] = useState<AcademicClassRecord[]>([]);
  const [targetClasses, setTargetClasses] = useState<AcademicClassRecord[]>([]);
  const [exams, setExams] = useState<ExamRecord[]>([]);

  const [sourceClassId, setSourceClassId] = useState("");
  const [defaultTargetClassId, setDefaultTargetClassId] = useState("");
  const [selectedExamId, setSelectedExamId] = useState("");
  const [carryForwardDues, setCarryForwardDues] = useState(true);

  const [rows, setRows] = useState<EditableDecision[]>([]);
  const [history, setHistory] = useState<any[]>([]);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToastMsg = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const loadSessionsAndHistory = useCallback(async () => {
    setLoading(true);
    try {
      const [sessList, hist] = await Promise.all([
        academicsRequest<AcademicSessionRecord[]>("/sessions"),
        academicsRequest<any[]>("/promotion/history"),
      ]);
      setSessions(sessList);
      setHistory(hist);
      const cur = sessList.find((s) => s.is_current || s.status === "active") || sessList[0];
      if (cur) setSourceYearId(cur.id);
      const next = sessList.find((s) => cur && s.id !== cur.id && s.start_year >= cur.start_year) || sessList[0];
      if (next && cur && next.id !== cur.id) setTargetYearId(next.id);
    } catch (err: any) {
      setError(err.message || "Failed to load sessions.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSessionsAndHistory();
  }, [loadSessionsAndHistory]);

  useEffect(() => {
    if (!sourceYearId) return;
    Promise.all([
      academicsRequest<AcademicClassRecord[]>(`/classes?academicYearId=${encodeURIComponent(sourceYearId)}`),
      examinationsRequest<ExamRecord[]>(`/exams?academicYearId=${encodeURIComponent(sourceYearId)}`),
    ])
      .then(([clsList, exList]) => {
        setSourceClasses(clsList);
        setExams(exList);
        if (clsList[0]) setSourceClassId(clsList[0].id);
        const pub = exList.find((e) => e.status === "published") || exList[0];
        if (pub) setSelectedExamId(pub.id);
      })
      .catch((err: any) => setError(err.message || "Failed to load source session classes."));
  }, [sourceYearId]);

  useEffect(() => {
    if (!targetYearId) return;
    academicsRequest<AcademicClassRecord[]>(`/classes?academicYearId=${encodeURIComponent(targetYearId)}`)
      .then((clsList) => {
        setTargetClasses(clsList);
        if (clsList[0]) setDefaultTargetClassId(clsList[0].id);
      })
      .catch((err: any) => setError(err.message || "Failed to load target session classes."));
  }, [targetYearId]);

  const targetSectionsForClass = useMemo(() => {
    const map = new Map<string, Array<{ id: string; name: string }>>();
    for (const c of targetClasses) {
      map.set(
        c.id,
        (c.sections || []).map((s) => ({ id: s.id, name: s.name }))
      );
    }
    return map;
  }, [targetClasses]);

  const handlePreview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceYearId || !targetYearId || !sourceClassId) {
      setError("Select source session, target session, and source class.");
      return;
    }
    if (sourceYearId === targetYearId) {
      setError("Source and target academic sessions must be different.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await academicsRequest<{ candidates: PromotionCandidateRow[]; isHighestClass: boolean }>(
        "/promotion/preview",
        {
          method: "POST",
          body: {
            source_academic_year_id: sourceYearId,
            target_academic_year_id: targetYearId,
            source_class_id: sourceClassId,
            exam_id: selectedExamId || null,
          },
        }
      );

      // Try matching retain class in target session by name, and promote class by next sort_order or selected default
      const srcObj = sourceClasses.find((c) => c.id === sourceClassId);
      const sameNameInTarget = targetClasses.find(
        (c) => srcObj && c.name.trim().toLowerCase() === srcObj.name.trim().toLowerCase()
      );
      const nextSortInTarget =
        targetClasses.find((c) => srcObj && c.sort_order > srcObj.sort_order)?.id || defaultTargetClassId || "";

      setRows(
        res.candidates.map((c) => {
          const decision = c.recommended_decision;
          const targetClassId =
            decision === "retain" ? sameNameInTarget?.id || defaultTargetClassId : nextSortInTarget;
          const secs = targetSectionsForClass.get(targetClassId) || [];
          const matchingSec = secs.find(
            (s) => c.current_section_name && s.name.toLowerCase() === c.current_section_name.toLowerCase()
          );
          return {
            ...c,
            decision,
            target_class_id: targetClassId,
            target_section_id: matchingSec?.id || secs[0]?.id || "",
            target_roll_no: c.roll_no || "",
            override_reason: "",
          };
        })
      );
      setActiveTab("review");
    } catch (err: any) {
      setError(err.message || "Failed to prepare promotion preview.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleExecutePromotion = async () => {
    if (rows.length === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await academicsRequest<{ batch_id: string; processed: number }>("/promotion/execute", {
        method: "POST",
        body: {
          source_academic_year_id: sourceYearId,
          target_academic_year_id: targetYearId,
          source_class_id: sourceClassId,
          carry_forward_fee_dues: carryForwardDues,
          entries: rows.map((r) => ({
            student_id: r.student_id,
            source_enrollment_id: r.source_enrollment_id,
            decision: r.decision,
            target_class_id: r.decision === "promote" || r.decision === "retain" ? r.target_class_id || null : null,
            target_section_id:
              r.decision === "promote" || r.decision === "retain" ? r.target_section_id || null : null,
            target_roll_no: r.target_roll_no || null,
            override_reason: r.override_reason || null,
          })),
        },
      });
      showToastMsg(`Promotion batch completed for ${res.processed} students.`);
      setRows([]);
      await loadSessionsAndHistory();
      setActiveTab("history");
    } catch (err: any) {
      setError(err.message || "Promotion execution failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const tabs = [
    { id: "setup", label: "Promotion Setup", icon: ArrowRightCircle },
    { id: "review", label: "Student Review", icon: Users, badge: rows.length },
    { id: "history", label: "Promotion History", icon: History, badge: history.length },
  ];

  return (
    <div className="space-y-6 pb-12">
      <AcademicsNavHeader
        title="Student Promotion"
        subtitle="Promote, retain, or graduate students across academic sessions while preserving historical records and carrying forward dues cleanly."
        tabs={tabs}
        activeTab={activeTab}
        onTabChange={(t) => setActiveTab(t as PromotionTab)}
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
          Loading academic sessions...
        </div>
      ) : (
        <>
          {activeTab === "setup" && (
            <form
              onSubmit={handlePreview}
              className="bg-white rounded-2xl border border-[#E6EAF3] p-6 shadow-sm space-y-5 max-w-3xl"
            >
              <h2 className="text-base font-bold text-[#141A2E]">Configure Class Promotion Mapping</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1">Current (Source) Session</label>
                  <select
                    value={sourceYearId}
                    onChange={(e) => setSourceYearId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  >
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label} ({s.status})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1">Next (Target) Session</label>
                  <select
                    value={targetYearId}
                    onChange={(e) => setTargetYearId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  >
                    <option value="">Select target session...</option>
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label} ({s.status})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1">Source Class</label>
                  <select
                    value={sourceClassId}
                    onChange={(e) => setSourceClassId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  >
                    {sourceClasses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1">
                    Default Target Class (Target Session)
                  </label>
                  <select
                    value={defaultTargetClassId}
                    onChange={(e) => setDefaultTargetClassId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  >
                    {targetClasses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5B6478] mb-1">
                  Published Examination for Eligibility Check (Optional)
                </label>
                <select
                  value={selectedExamId}
                  onChange={(e) => setSelectedExamId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                >
                  <option value="">Promote without exam eligibility filter</option>
                  {exams.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.name} ({ex.status})
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-[#141A2E]">
                <input
                  type="checkbox"
                  checked={carryForwardDues}
                  onChange={(e) => setCarryForwardDues(e.target.checked)}
                />
                Carry forward unpaid source-session fee balances idempotently into target session
              </label>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submitting || !targetYearId || !sourceClassId}
                  className="px-5 py-2.5 text-sm font-semibold text-white bg-[#2158E0] rounded-xl hover:bg-blue-700 disabled:opacity-50"
                >
                  Preview & Review Eligible Students
                </button>
              </div>
            </form>
          )}

          {activeTab === "review" && (
            <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[#141A2E]">Student Eligibility Review ({rows.length})</h2>
                  <p className="text-xs text-[#5B6478]">
                    Review exam-based recommendations, adjust target class/section/decision, and confirm promotion.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={submitting || rows.length === 0}
                  onClick={handleExecutePromotion}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#1FAE7A] rounded-xl hover:bg-emerald-700 disabled:opacity-50"
                >
                  Confirm & Execute Promotion ({rows.length})
                </button>
              </div>

              {rows.length === 0 ? (
                <p className="text-sm text-[#5B6478] py-8 text-center">
                  Run Promotion Setup first to preview eligible students.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[780px]">
                    <thead>
                      <tr className="border-b border-[#E6EAF3] text-xs uppercase text-[#5B6478]">
                        <th className="py-2.5 px-3">Student</th>
                        <th className="py-2.5 px-3">Exam Outcome</th>
                        <th className="py-2.5 px-3">Unpaid Dues</th>
                        <th className="py-2.5 px-3">Decision</th>
                        <th className="py-2.5 px-3">Target Class</th>
                        <th className="py-2.5 px-3">Target Section</th>
                        <th className="py-2.5 px-3">Roll No</th>
                        <th className="py-2.5 px-3">Override Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6EAF3] text-sm">
                      {rows.map((r, idx) => {
                        const secs = targetSectionsForClass.get(r.target_class_id) || [];
                        return (
                          <tr key={r.student_id}>
                            <td className="py-2.5 px-3 font-semibold text-[#141A2E]">
                              {r.full_name}
                              <span className="block text-[11px] font-normal text-[#5B6478]">
                                Adm: {r.admission_no} · {r.current_class_name}{" "}
                                {r.current_section_name ? `- ${r.current_section_name}` : ""}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-xs">
                              {r.exam_result_status ? (
                                <span className="capitalize font-semibold">
                                  {r.exam_result_status} ({r.exam_percentage}%)
                                </span>
                              ) : (
                                "N/A"
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-xs">
                              {r.outstanding_dues_paise > 0
                                ? `₹${(r.outstanding_dues_paise / 100).toFixed(0)}`
                                : "Clear"}
                            </td>
                            <td className="py-2.5 px-3">
                              <select
                                value={r.decision}
                                onChange={(e) =>
                                  setRows((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, decision: e.target.value as any } : x))
                                  )
                                }
                                className="px-2.5 py-1.5 text-xs border border-[#E6EAF3] rounded-xl"
                              >
                                <option value="promote">Promote to next class</option>
                                <option value="retain">Retain in same class</option>
                                <option value="graduate">Graduate (Alumni)</option>
                                <option value="hold">Hold for review</option>
                              </select>
                            </td>
                            <td className="py-2.5 px-3">
                              {r.decision === "promote" || r.decision === "retain" ? (
                                <select
                                  value={r.target_class_id}
                                  onChange={(e) => {
                                    const newCls = e.target.value;
                                    const firstSec = (targetSectionsForClass.get(newCls) || [])[0]?.id || "";
                                    setRows((prev) =>
                                      prev.map((x, i) =>
                                        i === idx ? { ...x, target_class_id: newCls, target_section_id: firstSec } : x
                                      )
                                    );
                                  }}
                                  className="px-2.5 py-1.5 text-xs border border-[#E6EAF3] rounded-xl"
                                >
                                  {targetClasses.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.name}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span className="text-xs text-[#5B6478]">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              {r.decision === "promote" || r.decision === "retain" ? (
                                <select
                                  value={r.target_section_id}
                                  onChange={(e) =>
                                    setRows((prev) =>
                                      prev.map((x, i) => (i === idx ? { ...x, target_section_id: e.target.value } : x))
                                    )
                                  }
                                  className="px-2.5 py-1.5 text-xs border border-[#E6EAF3] rounded-xl"
                                >
                                  <option value="">Unassigned</option>
                                  {secs.map((s) => (
                                    <option key={s.id} value={s.id}>
                                      {s.name}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span className="text-xs text-[#5B6478]">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              {r.decision === "promote" || r.decision === "retain" ? (
                                <input
                                  type="text"
                                  value={r.target_roll_no}
                                  onChange={(e) =>
                                    setRows((prev) =>
                                      prev.map((x, i) => (i === idx ? { ...x, target_roll_no: e.target.value } : x))
                                    )
                                  }
                                  placeholder="Roll"
                                  className="w-20 px-2 py-1.5 text-xs border border-[#E6EAF3] rounded-xl"
                                />
                              ) : (
                                <span className="text-xs text-[#5B6478]">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              <input
                                type="text"
                                value={r.override_reason}
                                onChange={(e) =>
                                  setRows((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, override_reason: e.target.value } : x))
                                  )
                                }
                                placeholder={
                                  r.decision !== r.recommended_decision ? "Required override note..." : "Optional note"
                                }
                                className="w-36 px-2 py-1.5 text-xs border border-[#E6EAF3] rounded-xl"
                              />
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

          {activeTab === "history" && (
            <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm">
              <h2 className="text-base font-bold text-[#141A2E] mb-4">Promotion Batch History ({history.length})</h2>
              {history.length === 0 ? (
                <p className="text-sm text-[#5B6478] py-8 text-center">No promotion batches executed yet.</p>
              ) : (
                <div className="space-y-3">
                  {history.map((b: any) => (
                    <div key={b.id} className="p-4 rounded-xl border border-[#E6EAF3] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-bold text-[#141A2E]">
                          {b.from_year_label} → {b.to_year_label}
                        </p>
                        <p className="text-xs text-[#5B6478] mt-0.5">
                          Promoted: {b.summary?.promoted ?? 0} · Retained: {b.summary?.retained ?? 0} · Graduated:{" "}
                          {b.summary?.graduated ?? 0} · Held: {b.summary?.held ?? 0}
                        </p>
                      </div>
                      <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 capitalize">
                        {b.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
