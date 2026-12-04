import React, { useState, useEffect, useCallback } from "react";
import { Sliders, ShieldCheck, Percent, Plus, Trash2, CheckCircle2, AlertCircle, X } from "lucide-react";
import { academicsRequest } from "../../../lib/academicsApi";
import { examinationsRequest } from "../../../lib/examinationsApi";
import { ExaminationsNavHeader } from "../../../components/admin/examinations/ExaminationsNavHeader";
import type { AcademicSessionRecord, AcademicClassRecord } from "../../../types/academics";
import type { GradingSchemeRecord, ExamRecord, ExamPassingRuleRecord } from "../../../types/examinations";

type GradingTab = "schemes" | "passing" | "weightage";

export default function GradingSystemPage() {
  const [activeTab, setActiveTab] = useState<GradingTab>("schemes");
  const [sessions, setSessions] = useState<AcademicSessionRecord[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [classes, setClasses] = useState<AcademicClassRecord[]>([]);
  const [exams, setExams] = useState<ExamRecord[]>([]);
  const [schemes, setSchemes] = useState<GradingSchemeRecord[]>([]);
  const [passingRules, setPassingRules] = useState<ExamPassingRuleRecord[]>([]);
  const [weightageRules, setWeightageRules] = useState<any[]>([]);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Scheme builder
  const [schName, setSchName] = useState("");
  const [schType, setSchType] = useState<"percentage" | "gpa" | "marks_band">("percentage");
  const [schDefault, setSchDefault] = useState(true);
  const [boundaries, setBoundaries] = useState([
    { grade_label: "A1", min_percentage: 91, max_percentage: 100, grade_point: 10, remarks: "Outstanding" },
    { grade_label: "A2", min_percentage: 81, max_percentage: 90, grade_point: 9, remarks: "Excellent" },
    { grade_label: "B1", min_percentage: 71, max_percentage: 80, grade_point: 8, remarks: "Very Good" },
    { grade_label: "B2", min_percentage: 61, max_percentage: 70, grade_point: 7, remarks: "Good" },
    { grade_label: "C", min_percentage: 41, max_percentage: 60, grade_point: 5, remarks: "Satisfactory" },
    { grade_label: "D", min_percentage: 33, max_percentage: 40, grade_point: 4, remarks: "Pass" },
    { grade_label: "E", min_percentage: 0, max_percentage: 32, grade_point: 0, remarks: "Needs Improvement" },
  ]);

  // Passing rule
  const [prExamId, setPrExamId] = useState("");
  const [prClassId, setPrClassId] = useState("");
  const [prSchemeId, setPrSchemeId] = useState("");
  const [prMinPct, setPrMinPct] = useState(33);
  const [prSubPass, setPrSubPass] = useState(true);
  const [prCompPass, setPrCompPass] = useState(true);
  const [prMaxComp, setPrMaxComp] = useState(2);
  const [prGrace, setPrGrace] = useState(0);

  // Weightage
  const [wgName, setWgName] = useState("Annual Combined Weightage");
  const [wgItems, setWgItems] = useState<Array<{ exam_id: string; weightage_pct: number }>>([]);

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

  const loadWorkspace = useCallback(async (ayId: string) => {
    if (!ayId) return;
    setLoading(true);
    setError(null);
    try {
      const [clsList, exList, scList, wgList] = await Promise.all([
        academicsRequest<AcademicClassRecord[]>(`/classes?academicYearId=${encodeURIComponent(ayId)}`),
        examinationsRequest<ExamRecord[]>(`/exams?academicYearId=${encodeURIComponent(ayId)}`),
        examinationsRequest<GradingSchemeRecord[]>("/grading-schemes"),
        examinationsRequest<any[]>(`/weightage-rules?academicYearId=${encodeURIComponent(ayId)}`),
      ]);
      setClasses(clsList);
      setExams(exList);
      setSchemes(scList);
      setWeightageRules(wgList);

      if (exList[0] && !prExamId) {
        setPrExamId(exList[0].id);
        const pr = await examinationsRequest<ExamPassingRuleRecord[]>(
          `/passing-rules?examId=${encodeURIComponent(exList[0].id)}`
        );
        setPassingRules(pr);
      }
      if (clsList[0] && !prClassId) setPrClassId(clsList[0].id);
      if (scList[0] && !prSchemeId) setPrSchemeId(scList[0].id);
      if (exList.length > 0 && wgItems.length === 0) {
        setWgItems([{ exam_id: exList[0].id, weightage_pct: 100 }]);
      }
    } catch (err: any) {
      setError(err.message || "Failed to load grading configuration.");
    } finally {
      setLoading(false);
    }
  }, [prExamId, prClassId, prSchemeId, wgItems.length]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (selectedSessionId) loadWorkspace(selectedSessionId);
  }, [selectedSessionId]);

  const handleCreateScheme = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schName.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await examinationsRequest("/grading-schemes", {
        method: "POST",
        body: {
          name: schName.trim(),
          scheme_type: schType,
          is_default: schDefault,
          boundaries,
        },
      });
      setSchName("");
      showToastMsg("Grading scheme saved.");
      await loadWorkspace(selectedSessionId);
    } catch (err: any) {
      setError(err.message || "Invalid grade boundaries or duplicate scheme name.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSavePassingRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prExamId || !prClassId) return;
    setSubmitting(true);
    setError(null);
    try {
      await examinationsRequest("/passing-rules", {
        method: "PUT",
        body: {
          exam_id: prExamId,
          class_id: prClassId,
          grading_scheme_id: prSchemeId || null,
          min_overall_percentage: prMinPct,
          require_subject_pass: prSubPass,
          require_component_pass: prCompPass,
          max_compartment_subjects: prMaxComp,
          grace_marks_limit: prGrace,
        },
      });
      showToastMsg("Passing rule saved.");
      const pr = await examinationsRequest<ExamPassingRuleRecord[]>(
        `/passing-rules?examId=${encodeURIComponent(prExamId)}`
      );
      setPassingRules(pr);
    } catch (err: any) {
      setError(err.message || "Failed to save passing rule.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveWeightage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSessionId || !wgName.trim() || wgItems.length === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      await examinationsRequest("/weightage-rules", {
        method: "PUT",
        body: {
          academic_year_id: selectedSessionId,
          rule_group_name: wgName.trim(),
          items: wgItems,
        },
      });
      showToastMsg("Weightage rules saved.");
      await loadWorkspace(selectedSessionId);
    } catch (err: any) {
      setError(err.message || "Weightage percentages must sum to 100%.");
    } finally {
      setSubmitting(false);
    }
  };

  const tabs = [
    { id: "schemes", label: "Grade Scales", icon: Sliders, badge: schemes.length },
    { id: "passing", label: "Passing & Grace Rules", icon: ShieldCheck },
    { id: "weightage", label: "Exam Weightage", icon: Percent },
  ];

  return (
    <div className="space-y-6 pb-12">
      <ExaminationsNavHeader
        title="Grading System & Passing Rules"
        subtitle="Configure school-specific grade boundaries (no hardcoded board lock-in), passing criteria, grace limits, and weightages."
        sessions={sessions}
        selectedSessionId={selectedSessionId}
        onSessionChange={(id) => setSelectedSessionId(id)}
        tabs={tabs}
        activeTab={activeTab}
        onTabChange={(t) => setActiveTab(t as GradingTab)}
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
          Loading grading schemes...
        </div>
      ) : (
        <>
          {activeTab === "schemes" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form
                onSubmit={handleCreateScheme}
                className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-4"
              >
                <h2 className="text-base font-bold text-[#141A2E]">Create Custom Grading Scheme</h2>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">Scheme Name</label>
                    <input
                      type="text"
                      required
                      value={schName}
                      onChange={(e) => setSchName(e.target.value)}
                      placeholder="e.g. Senior Secondary 8-Point Scale"
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">Type</label>
                    <select
                      value={schType}
                      onChange={(e) => setSchType(e.target.value as any)}
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    >
                      <option value="percentage">Percentage Bands</option>
                      <option value="gpa">GPA / CGPA</option>
                      <option value="marks_band">Marks Band</option>
                    </select>
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs font-medium text-[#141A2E]">
                  <input
                    type="checkbox"
                    checked={schDefault}
                    onChange={(e) => setSchDefault(e.target.checked)}
                  />
                  Set as school default grading scheme
                </label>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#141A2E]">Grade Boundaries (Must cover 0–100% cleanly)</span>
                    <button
                      type="button"
                      onClick={() =>
                        setBoundaries((b) => [
                          ...b,
                          { grade_label: "", min_percentage: 0, max_percentage: 0, grade_point: 0, remarks: "" },
                        ])
                      }
                      className="text-xs font-semibold text-[#2158E0] hover:underline"
                    >
                      + Add Row
                    </button>
                  </div>

                  {boundaries.map((b, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                      <input
                        type="text"
                        value={b.grade_label}
                        onChange={(e) =>
                          setBoundaries((prev) => prev.map((x, i) => (i === idx ? { ...x, grade_label: e.target.value } : x)))
                        }
                        placeholder="A1"
                        className="col-span-2 px-2 py-1.5 text-xs border border-[#E6EAF3] rounded-lg"
                      />
                      <input
                        type="number"
                        value={b.min_percentage}
                        onChange={(e) =>
                          setBoundaries((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, min_percentage: Number(e.target.value) } : x))
                          )
                        }
                        placeholder="Min%"
                        className="col-span-2 px-2 py-1.5 text-xs border border-[#E6EAF3] rounded-lg"
                      />
                      <input
                        type="number"
                        value={b.max_percentage}
                        onChange={(e) =>
                          setBoundaries((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, max_percentage: Number(e.target.value) } : x))
                          )
                        }
                        placeholder="Max%"
                        className="col-span-2 px-2 py-1.5 text-xs border border-[#E6EAF3] rounded-lg"
                      />
                      <input
                        type="number"
                        step="0.5"
                        value={b.grade_point ?? ""}
                        onChange={(e) =>
                          setBoundaries((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, grade_point: Number(e.target.value) } : x))
                          )
                        }
                        placeholder="GP"
                        className="col-span-2 px-2 py-1.5 text-xs border border-[#E6EAF3] rounded-lg"
                      />
                      <input
                        type="text"
                        value={b.remarks || ""}
                        onChange={(e) =>
                          setBoundaries((prev) => prev.map((x, i) => (i === idx ? { ...x, remarks: e.target.value } : x)))
                        }
                        placeholder="Remarks"
                        className="col-span-3 px-2 py-1.5 text-xs border border-[#E6EAF3] rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() => setBoundaries((prev) => prev.filter((_, i) => i !== idx))}
                        className="col-span-1 text-red-500 p-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 text-sm font-semibold text-white bg-[#2158E0] rounded-xl"
                >
                  Save Grading Scheme
                </button>
              </form>

              <div className="space-y-4">
                {schemes.length === 0 ? (
                  <div className="bg-white rounded-2xl border border-[#E6EAF3] p-8 text-center text-sm text-[#5B6478]">
                    No grading schemes defined yet. Save the editable template on the left to begin.
                  </div>
                ) : (
                  schemes.map((s) => (
                    <div key={s.id} className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <h3 className="text-sm font-bold text-[#141A2E]">{s.name}</h3>
                          <p className="text-xs text-[#5B6478] capitalize">{s.scheme_type} scale</p>
                        </div>
                        {s.is_default && (
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700">
                            Default
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {s.boundaries.map((b) => (
                          <span
                            key={b.id}
                            className="px-2.5 py-1 rounded-lg bg-[#F8FAFC] border border-[#E6EAF3] text-xs font-medium"
                          >
                            <strong>{b.grade_label}</strong>: {b.min_percentage}–{b.max_percentage}%
                          </span>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {activeTab === "passing" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form
                onSubmit={handleSavePassingRule}
                className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-4"
              >
                <h2 className="text-base font-bold text-[#141A2E]">Exam & Class Passing Rules</h2>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">Examination</label>
                    <select
                      value={prExamId}
                      onChange={async (e) => {
                        setPrExamId(e.target.value);
                        const pr = await examinationsRequest<ExamPassingRuleRecord[]>(
                          `/passing-rules?examId=${encodeURIComponent(e.target.value)}`
                        );
                        setPassingRules(pr);
                      }}
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    >
                      {exams.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">Class</label>
                    <select
                      value={prClassId}
                      onChange={(e) => setPrClassId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    >
                      {classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1">Grading Scheme</label>
                  <select
                    value={prSchemeId}
                    onChange={(e) => setPrSchemeId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  >
                    <option value="">School Default</option>
                    {schemes.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">Min Overall %</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={prMinPct}
                      onChange={(e) => setPrMinPct(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">Max Compartments</label>
                    <input
                      type="number"
                      min={0}
                      value={prMaxComp}
                      onChange={(e) => setPrMaxComp(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#5B6478] mb-1">Grace Marks Pool</label>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={prGrace}
                      onChange={(e) => setPrGrace(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-4">
                  <label className="flex items-center gap-2 text-xs font-medium">
                    <input type="checkbox" checked={prSubPass} onChange={(e) => setPrSubPass(e.target.checked)} />
                    Must pass every required subject
                  </label>
                  <label className="flex items-center gap-2 text-xs font-medium">
                    <input type="checkbox" checked={prCompPass} onChange={(e) => setPrCompPass(e.target.checked)} />
                    Must pass theory & practical individually
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={submitting || !prExamId || !prClassId}
                  className="w-full py-2.5 text-sm font-semibold text-white bg-[#2158E0] rounded-xl"
                >
                  Save Passing Rule
                </button>
              </form>

              <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-3">
                <h2 className="text-base font-bold text-[#141A2E]">Saved Passing Rules</h2>
                {passingRules.length === 0 ? (
                  <p className="text-sm text-[#5B6478] py-8 text-center">
                    No custom passing rules for this exam yet (defaults to 33%, subject pass required).
                  </p>
                ) : (
                  passingRules.map((pr) => (
                    <div key={pr.id} className="p-3.5 rounded-xl border border-[#E6EAF3] bg-[#F8FAFC] text-xs space-y-1">
                      <p className="font-bold text-sm text-[#141A2E]">
                        Class: {classes.find((c) => c.id === pr.class_id)?.name || pr.class_id}
                      </p>
                      <p className="text-[#5B6478]">
                        Min Overall: {pr.min_overall_percentage}% · Max Compartments: {pr.max_compartment_subjects} ·
                        Grace Pool: {pr.grace_marks_limit} marks
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {activeTab === "weightage" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form
                onSubmit={handleSaveWeightage}
                className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm space-y-4"
              >
                <h2 className="text-base font-bold text-[#141A2E]">Combined Result Weightage</h2>
                <div>
                  <label className="block text-xs font-semibold text-[#5B6478] mb-1">Rule Group Name</label>
                  <input
                    type="text"
                    required
                    value={wgName}
                    onChange={(e) => setWgName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#5B6478]">Exam Contributions (Must sum to 100%)</span>
                    <button
                      type="button"
                      onClick={() =>
                        exams[0] && setWgItems((prev) => [...prev, { exam_id: exams[0].id, weightage_pct: 0 }])
                      }
                      className="text-xs font-semibold text-[#2158E0]"
                    >
                      <Plus className="w-3 h-3 inline" /> Add Exam
                    </button>
                  </div>
                  {wgItems.map((item, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <select
                        value={item.exam_id}
                        onChange={(e) =>
                          setWgItems((prev) => prev.map((x, i) => (i === idx ? { ...x, exam_id: e.target.value } : x)))
                        }
                        className="col-span-8 px-3 py-2 text-xs border border-[#E6EAF3] rounded-xl"
                      >
                        {exams.map((ex) => (
                          <option key={ex.id} value={ex.id}>
                            {ex.name}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={item.weightage_pct}
                        onChange={(e) =>
                          setWgItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, weightage_pct: Number(e.target.value) } : x))
                          )
                        }
                        className="col-span-3 px-2 py-2 text-xs border border-[#E6EAF3] rounded-xl"
                      />
                      <button
                        type="button"
                        onClick={() => setWgItems((prev) => prev.filter((_, i) => i !== idx))}
                        className="col-span-1 text-red-500"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>

                <button
                  type="submit"
                  disabled={submitting || wgItems.length === 0}
                  className="w-full py-2.5 text-sm font-semibold text-white bg-[#2158E0] rounded-xl"
                >
                  Save Weightage Group
                </button>
              </form>

              <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm">
                <h2 className="text-base font-bold text-[#141A2E] mb-4">Active Weightage Rules</h2>
                {weightageRules.length === 0 ? (
                  <p className="text-sm text-[#5B6478] py-8 text-center">No weightage combinations configured.</p>
                ) : (
                  <div className="space-y-2">
                    {weightageRules.map((w: any) => (
                      <div key={w.id} className="p-3 rounded-xl border border-[#E6EAF3] bg-[#F8FAFC] flex justify-between text-xs">
                        <span className="font-semibold text-[#141A2E]">
                          {w.rule_group_name} · {w.exams?.name || w.exam_id}
                        </span>
                        <span className="font-bold text-[#2158E0]">{w.weightage_pct}%</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
