import React, { useState, useEffect, useCallback } from "react";
import {
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  Loader2,
  X,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import {
  previewCarryForward,
  executeCarryForward,
  type DetailedCarryForwardPreview,
  type CarryForwardExecuteResult,
} from "../../../services/yearCloseService";
import { formatPaise } from "../../../lib/amountInWords";

interface AcademicYearOption {
  id: string;
  label: string;
  is_current?: boolean;
  start_year?: number;
}

interface CarryForwardModalProps {
  isOpen: boolean;
  onClose: () => void;
  schoolId: string;
  academicYears: AcademicYearOption[];
  defaultSourceYearId?: string;
  defaultTargetYearId?: string;
  actorId?: string;
  onSuccess?: (result: CarryForwardExecuteResult) => void;
}

export const CarryForwardModal: React.FC<CarryForwardModalProps> = ({
  isOpen,
  onClose,
  schoolId,
  academicYears,
  defaultSourceYearId,
  defaultTargetYearId,
  actorId,
  onSuccess,
}) => {
  const [sourceYearId, setSourceYearId] = useState<string>("");
  const [targetYearId, setTargetYearId] = useState<string>("");
  const [preview, setPreview] = useState<DetailedCarryForwardPreview | null>(null);
  const [selectedStudentIds, setSelectedStudentIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [confirmStep, setConfirmStep] = useState(false);
  const [result, setResult] = useState<CarryForwardExecuteResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setResult(null);
    setConfirmStep(false);
    setError(null);

    const sorted = [...academicYears].sort(
      (a, b) => (b.start_year || 0) - (a.start_year || 0)
    );
    const cur = sorted.find((y) => y.is_current) || sorted[0];
    const prev = sorted.find((y) => y.id !== cur?.id);

    setSourceYearId(defaultSourceYearId || prev?.id || "");
    setTargetYearId(defaultTargetYearId || cur?.id || "");
  }, [isOpen, academicYears, defaultSourceYearId, defaultTargetYearId]);

  const loadPreview = useCallback(async () => {
    if (!schoolId || !sourceYearId || !targetYearId) return;
    setLoading(true);
    setError(null);
    setConfirmStep(false);
    try {
      const p = await previewCarryForward(schoolId, sourceYearId, targetYearId);
      setPreview(p);
      const eligibleIds = new Set(
        p.students.filter((s) => s.new_carry_paise > 0).map((s) => s.student_id)
      );
      setSelectedStudentIds(eligibleIds);
    } catch (err: any) {
      setError(err?.message || "Failed to generate carry-forward preview.");
    } finally {
      setLoading(false);
    }
  }, [schoolId, sourceYearId, targetYearId]);

  useEffect(() => {
    if (isOpen && sourceYearId && targetYearId) {
      loadPreview();
    }
  }, [isOpen, sourceYearId, targetYearId, loadPreview]);

  if (!isOpen) return null;

  const eligibleStudents = (preview?.students || []).filter((s) => s.new_carry_paise > 0);
  const selectedStudentsTotalPaise = eligibleStudents
    .filter((s) => selectedStudentIds.has(s.student_id))
    .reduce((sum, s) => sum + s.new_carry_paise, 0);

  const toggleStudent = (sid: string) => {
    const next = new Set(selectedStudentIds);
    if (next.has(sid)) next.delete(sid);
    else next.add(sid);
    setSelectedStudentIds(next);
  };

  const handleExecute = async () => {
    if (!schoolId || !sourceYearId || !targetYearId || selectedStudentIds.size === 0) return;
    setExecuting(true);
    setError(null);
    try {
      const res = await executeCarryForward(schoolId, sourceYearId, targetYearId, {
        studentIds: Array.from(selectedStudentIds),
        actorId,
      });
      setResult(res);
      setConfirmStep(false);
      await loadPreview();
      if (onSuccess) onSuccess(res);
    } catch (err: any) {
      setError(err?.message || "Carry forward execution failed.");
    } finally {
      setExecuting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-[#E6EAF3] shadow-xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E6EAF3] flex items-center justify-between bg-[#F8FAFC] shrink-0">
          <div>
            <h3 className="text-base font-bold text-[#141A2E]">
              Carry Forward Outstanding Balances
            </h3>
            <p className="text-xs text-[#5B6478] mt-0.5">
              Transfer verified unpaid fees and historical arrears cleanly to the next academic session without duplicating receivables.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto flex-1">
          {/* Year Pair Selectors */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-slate-50 border border-[#E6EAF3] p-4 rounded-xl">
            <div>
              <label className="block text-xs font-semibold text-[#141A2E] mb-1">
                Source Academic Year
              </label>
              <select
                value={sourceYearId}
                onChange={(e) => setSourceYearId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white"
              >
                <option value="">Select source year...</option>
                {academicYears.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.label} {y.is_current ? "(Active)" : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#141A2E] mb-1">
                Destination Academic Year
              </label>
              <select
                value={targetYearId}
                onChange={(e) => setTargetYearId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white"
              >
                <option value="">Select destination year...</option>
                {academicYears.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.label} {y.is_current ? "(Active)" : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {result && (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-[#1FAE7A] shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Carry Forward Completed Successfully</p>
                <p className="mt-0.5 text-emerald-800">
                  Processed {result.students_carried_forward} student(s), carried forward{" "}
                  <strong>{formatPaise(result.total_paise_carried_forward)}</strong> across{" "}
                  {result.dues_created_count} linked receivable(s)
                  {result.skipped_duplicates ? ` (${result.skipped_duplicates} duplicate link(s) skipped)` : ""}.
                </p>
              </div>
            </div>
          )}

          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#5B6478]">
              <Loader2 className="w-5 h-5 animate-spin text-[#2158E0]" />
              <span>Calculating verified receivables and idempotency checks...</span>
            </div>
          ) : preview ? (
            <div className="space-y-4">
              {preview.validation_errors.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  {preview.validation_errors.map((ve) => (
                    <p key={ve}>{ve}</p>
                  ))}
                </div>
              )}

              {/* Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl border border-[#E6EAF3] bg-white">
                  <p className="text-[11px] font-medium text-[#5B6478]">Eligible Students</p>
                  <p className="text-lg font-bold text-[#141A2E] mt-0.5">
                    {preview.total_students_with_balance}
                  </p>
                </div>
                <div className="p-3 rounded-xl border border-[#E6EAF3] bg-white">
                  <p className="text-[11px] font-medium text-[#5B6478]">Total Outstanding</p>
                  <p className="text-lg font-bold text-[#141A2E] mt-0.5">
                    {formatPaise(preview.total_outstanding_paise)}
                  </p>
                </div>
                <div className="p-3 rounded-xl border border-[#E6EAF3] bg-slate-50">
                  <p className="text-[11px] font-medium text-[#5B6478]">Previously Carried</p>
                  <p className="text-lg font-bold text-slate-700 mt-0.5">
                    {formatPaise(preview.previously_carried_forward_paise)}
                  </p>
                </div>
                <div className="p-3 rounded-xl border border-blue-200 bg-[#EBF2FE]">
                  <p className="text-[11px] font-semibold text-[#2158E0]">New Carry Forward</p>
                  <p className="text-lg font-black text-[#2158E0] mt-0.5">
                    {formatPaise(selectedStudentsTotalPaise)}
                  </p>
                </div>
              </div>

              {/* Excluded records summary */}
              {preview.excluded_records.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#5B6478]">
                  <span className="font-semibold text-[#141A2E]">Excluded from carry forward:</span>
                  {preview.excluded_records.map((ex) => (
                    <span
                      key={ex.reason}
                      className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200"
                    >
                      {ex.reason}: {ex.count} ({formatPaise(ex.amount_paise)})
                    </span>
                  ))}
                </div>
              )}

              {/* Eligible Student Preview Table */}
              <div className="border border-[#E6EAF3] rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-[#E6EAF3] flex items-center justify-between text-xs">
                  <span className="font-bold text-[#141A2E]">
                    Student Receivables ({preview.students.length})
                  </span>
                  {eligibleStudents.length > 0 && (
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedStudentIds(new Set(eligibleStudents.map((s) => s.student_id)))
                        }
                        className="text-[#2158E0] font-semibold hover:underline cursor-pointer"
                      >
                        Select All Eligible
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedStudentIds(new Set())}
                        className="text-slate-500 font-semibold hover:underline cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  )}
                </div>

                <div className="max-h-64 overflow-y-auto overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-[#E6EAF3] sticky top-0">
                      <tr>
                        <th className="py-2.5 px-3 w-10 text-center">Pick</th>
                        <th className="py-2.5 px-3">Adm No</th>
                        <th className="py-2.5 px-3">Student</th>
                        <th className="py-2.5 px-3">Class</th>
                        <th className="py-2.5 px-3 text-right">Current Year Dues</th>
                        <th className="py-2.5 px-3 text-right">Prior Arrears</th>
                        <th className="py-2.5 px-3 text-right">New Carry Forward</th>
                        <th className="py-2.5 px-3 text-right">Already Carried</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {preview.students.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-8 text-center text-slate-400">
                            No unpaid receivables found for carry forward between these sessions.
                          </td>
                        </tr>
                      ) : (
                        preview.students.map((st) => {
                          const canCarry = st.new_carry_paise > 0;
                          const checked = selectedStudentIds.has(st.student_id);
                          return (
                            <tr key={st.student_id} className="hover:bg-slate-50/60">
                              <td className="py-2.5 px-3 text-center">
                                <input
                                  type="checkbox"
                                  disabled={!canCarry}
                                  checked={checked}
                                  onChange={() => toggleStudent(st.student_id)}
                                  className="w-4 h-4 accent-[#2158E0] cursor-pointer disabled:opacity-30"
                                />
                              </td>
                              <td className="py-2.5 px-3 font-mono text-slate-700">
                                {st.admission_no}
                              </td>
                              <td className="py-2.5 px-3 font-semibold text-[#141A2E]">
                                {st.student_name}
                              </td>
                              <td className="py-2.5 px-3 text-slate-600">{st.class_name}</td>
                              <td className="py-2.5 px-3 text-right">
                                {formatPaise(st.current_year_unpaid_paise)}
                              </td>
                              <td className="py-2.5 px-3 text-right text-amber-700">
                                {formatPaise(st.historical_unpaid_paise)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-bold text-[#2158E0]">
                                {formatPaise(st.new_carry_paise)}
                              </td>
                              <td className="py-2.5 px-3 text-right text-slate-500">
                                {formatPaise(st.already_carried_paise)}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : null}

          {confirmStep && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">Confirm Academic Year Balance Carry Forward</p>
                <p>
                  You are about to carry forward{" "}
                  <strong>{formatPaise(selectedStudentsTotalPaise)}</strong> for{" "}
                  <strong>{selectedStudentIds.size}</strong> student(s) from{" "}
                  <strong>{preview?.source_academic_year_label}</strong> to{" "}
                  <strong>{preview?.target_academic_year_label}</strong>. Source receivables will be
                  marked <code>carried_forward</code> (never deleted), preserving historical audit
                  trails.
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-[#E6EAF3] bg-[#F8FAFC] flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={loadPreview}
            disabled={loading || executing}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh Preview</span>
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Close
            </button>
            {!confirmStep ? (
              <button
                type="button"
                disabled={loading || executing || selectedStudentIds.size === 0 || selectedStudentsTotalPaise <= 0}
                onClick={() => setConfirmStep(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2158E0] hover:bg-[#1a4ec4] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <span>Review & Carry Forward ({selectedStudentIds.size})</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                disabled={executing}
                onClick={handleExecute}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#1FAE7A] hover:bg-emerald-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {executing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Carrying Forward...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Confirm & Execute Carry Forward</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
