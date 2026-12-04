import React, { useState, useEffect, useRef, useMemo } from "react";
import { CheckCircle2, AlertCircle, History } from "lucide-react";
import { Link } from "react-router-dom";
import { AdmissionWizardPayload } from "../../../../types/students";
import { getFeeStructures } from "../../../../services/feeSetupService";
import { getAcademicYearsForSchool } from "../../../../services/academicService";
import {
  buildHistoricalYearOptions,
  normalizeAcademicYearLabel,
  sanitizeDecimalRupeesInput,
} from "../../../../services/previousFeeBalanceService";
import type { FeeStructure } from "../../../../types/fees";

interface Step8Props {
  schoolId?: string;
  academicYearId?: string;
  fee?: AdmissionWizardPayload["step8_fee"];
  isRte?: boolean;
  isEditMode?: boolean;
  className?: string;
  errors?: Record<string, string>;
  onChange: (fields: Partial<NonNullable<AdmissionWizardPayload["step8_fee"]>>) => void;
  onFeeStructuresLoaded?: (structures: FeeStructure[]) => void;
}

export const StudentWizardStep8Fee: React.FC<Step8Props> = ({
  schoolId,
  academicYearId,
  fee = { fee_structure_id: "", discount_concession: "none" },
  isRte,
  isEditMode,
  className,
  errors,
  onChange,
  onFeeStructuresLoaded,
}) => {
  const [structures, setStructures] = useState<FeeStructure[]>([]);
  const [loading, setLoading] = useState(false);
  const [configuredYears, setConfiguredYears] = useState<
    Array<{ id: string; label: string; start_year?: number; is_current?: boolean }>
  >([]);

  const [balanceDisplay, setBalanceDisplay] = useState<string>(() =>
    fee.previous_year_balance_rupees !== undefined ? String(fee.previous_year_balance_rupees) : "0"
  );
  const [useCustomYear, setUseCustomYear] = useState(false);

  const prevExternalBalance = useRef(fee.previous_year_balance_rupees);
  useEffect(() => {
    const ext = fee.previous_year_balance_rupees ?? 0;
    if (ext !== prevExternalBalance.current) {
      prevExternalBalance.current = ext;
      setBalanceDisplay(String(ext));
    }
  }, [fee.previous_year_balance_rupees]);

  const feeStructureIdRef = useRef(fee.fee_structure_id);
  const onChangeRef = useRef(onChange);
  const onLoadedRef = useRef(onFeeStructuresLoaded);

  useEffect(() => {
    feeStructureIdRef.current = fee.fee_structure_id;
    onChangeRef.current = onChange;
    onLoadedRef.current = onFeeStructuresLoaded;
  });

  useEffect(() => {
    if (!schoolId) return;
    let mounted = true;
    setLoading(true);
    Promise.all([
      getFeeStructures(schoolId, academicYearId || undefined),
      getAcademicYearsForSchool(schoolId).catch(() => []),
    ])
      .then(([res, ayList]) => {
        if (!mounted) return;
        const list = res.structures || [];
        setStructures(list);
        if (onLoadedRef.current) onLoadedRef.current(list);
        if (list.length > 0 && !feeStructureIdRef.current) {
          onChangeRef.current({ fee_structure_id: list[0].id });
        }
        const years = Array.isArray(ayList) ? ayList : (ayList as any)?.academicYears || [];
        setConfiguredYears(years);
      })
      .catch((err) => {
        console.warn("Failed to load fee structures:", err);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [schoolId, academicYearId]);

  const historicalYearOptions = useMemo(
    () => buildHistoricalYearOptions(configuredYears, academicYearId),
    [configuredYears, academicYearId]
  );

  useEffect(() => {
    const label = fee.previous_academic_year_label || "";
    if (!label) return;
    const matchesKnown = historicalYearOptions.some(
      (opt) => normalizeAcademicYearLabel(opt.label) === normalizeAcademicYearLabel(label)
    );
    if (!matchesKnown && label.trim().length > 0) {
      setUseCustomYear(true);
    }
  }, [fee.previous_academic_year_label, historicalYearOptions]);

  const selectedStructure = structures.find((s) => s.id === fee.fee_structure_id) || structures[0];
  const amountGtZero = (fee.previous_year_balance_rupees || 0) > 0;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-display font-bold text-slate-900">Step 8: Fee Structure Assignment</h2>
        <p className="text-sm text-slate-500 mt-1">
          Assign annual fee structure, concessions, and any opening previous academic year balance for{" "}
          {className ? `Class ${className}` : "the student"}.
        </p>
      </div>

      {isRte && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-950 flex items-start gap-3">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 mt-0.5 shrink-0" />
          <div>
            <span className="font-bold">RTE 12(1)(c) Quota Student:</span> Mandatory tuition fees are 100% waived under the Right to Education Act. Annual tuition dues will be zeroed out in the student fee ledger automatically upon admission.
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-5 shadow-sm">
        {loading ? (
          <div className="p-4 text-center text-xs text-slate-500 font-medium">
            Loading fee structures...
          </div>
        ) : structures.length === 0 ? (
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-amber-900 text-xs flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">No fee structures configured yet</p>
              <p className="mt-0.5 text-slate-700">
                No active fee structures found for this academic year. You can{" "}
                <Link
                  to="/admin/fees/structures"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 underline font-semibold"
                >
                  configure fee structures in Fee Setup
                </Link>{" "}
                or assign fees later from the Student Profile / Fee Collection page.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="fee-structure-select" className="block text-xs font-semibold text-slate-700 mb-1">
                  Fee Structure Plan
                </label>
                <select
                  id="fee-structure-select"
                  value={fee.fee_structure_id || structures[0]?.id || ""}
                  onChange={(e) => onChange({ fee_structure_id: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#2158E0]"
                >
                  {structures.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                {selectedStructure && (
                  <p className="text-[11px] text-slate-500 mt-1">
                    Selected: <strong className="text-slate-800">{selectedStructure.name}</strong>
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="fee-concession-select" className="block text-xs font-semibold text-slate-700 mb-1">
                  Discount / Concession Category
                </label>
                <select
                  id="fee-concession-select"
                  value={fee.discount_concession || "none"}
                  onChange={(e) => onChange({ discount_concession: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#2158E0]"
                >
                  <option value="none">No concession (Standard 100% tuition)</option>
                  <option value="sibling_10">Sibling Concession (10% on Tuition)</option>
                  <option value="staff_25">Staff Child Concession (25% on Tuition)</option>
                  <option value="merit_scholarship">Merit Scholarship</option>
                </select>
                <p className="text-[11px] text-slate-500 mt-1">
                  Concessions will be applied automatically when term invoices are generated.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Previous Year Balance Section */}
        <div className="pt-4 border-t border-slate-100 space-y-4">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#2158E0]" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
              Previous Year Balance (Optional Opening Arrear)
            </h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Amount Field */}
            <div>
              <label htmlFor="previous-year-balance" className="block text-xs font-semibold text-slate-700 mb-1">
                Previous Year Balance (₹)
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-500 text-sm font-semibold">
                  ₹
                </div>
                <input
                  id="previous-year-balance"
                  type="text"
                  inputMode="decimal"
                  value={balanceDisplay}
                  onChange={(e) => {
                    const { display, rupees, valid } = sanitizeDecimalRupeesInput(e.target.value);
                    if (display === "") {
                      setBalanceDisplay("");
                      onChange({ previous_year_balance_rupees: 0 });
                      return;
                    }
                    if (!valid) return;
                    setBalanceDisplay(display);
                    prevExternalBalance.current = rupees;
                    onChange({ previous_year_balance_rupees: rupees });
                  }}
                  onBlur={() => {
                    if (balanceDisplay === "" || balanceDisplay === ".") {
                      setBalanceDisplay("0");
                      prevExternalBalance.current = 0;
                      onChange({ previous_year_balance_rupees: 0 });
                    } else {
                      const num = Number(balanceDisplay);
                      if (Number.isFinite(num) && num >= 0) {
                        const normalized = num === 0 ? "0" : String(Math.round(num * 100) / 100);
                        setBalanceDisplay(normalized);
                        prevExternalBalance.current = Number(normalized);
                        onChange({ previous_year_balance_rupees: Number(normalized) });
                      }
                    }
                  }}
                  placeholder="0"
                  className={`w-full pl-8 pr-3 py-2 text-sm font-mono rounded-lg border bg-white focus:outline-none focus:ring-2 focus:ring-[#2158E0] ${
                    errors?.previous_year_balance ? "border-rose-400" : "border-slate-300"
                  }`}
                />
              </div>
              {errors?.previous_year_balance ? (
                <p className="text-[11px] text-rose-600 font-medium mt-1">
                  {errors.previous_year_balance}
                </p>
              ) : (
                <p className="text-[11px] text-slate-500 mt-1">
                  Enter outstanding fee arrear from a prior academic session (up to 2 decimal places; defaults to ₹0).
                </p>
              )}
            </div>

            {/* Source Previous Academic Year Selector */}
            <div>
              <label htmlFor="previous-academic-year" className="block text-xs font-semibold text-slate-700 mb-1">
                Previous Academic Year {amountGtZero && <span className="text-rose-500">*</span>}
              </label>
              {!useCustomYear ? (
                <select
                  id="previous-academic-year"
                  value={fee.previous_academic_year_label || ""}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === "__custom__") {
                      setUseCustomYear(true);
                      onChange({
                        previous_academic_year_id: null,
                        previous_academic_year_label: "",
                      });
                      return;
                    }
                    const matched = historicalYearOptions.find((o) => o.label === val);
                    onChange({
                      previous_academic_year_id: matched?.id ?? null,
                      previous_academic_year_label: val,
                    });
                  }}
                  className={`w-full px-3 py-2 text-sm rounded-lg border bg-white focus:outline-none focus:ring-2 focus:ring-[#2158E0] ${
                    errors?.previous_academic_year ? "border-rose-400" : "border-slate-300"
                  }`}
                >
                  <option value="">Select previous academic year...</option>
                  {historicalYearOptions.map((opt) => (
                    <option key={opt.label} value={opt.label}>
                      {opt.label} {opt.isConfigured ? "(Configured Session)" : "(Historical)"}
                    </option>
                  ))}
                  <option value="__custom__">+ Enter custom historical year...</option>
                </select>
              ) : (
                <div className="flex gap-2">
                  <input
                    id="previous-academic-year-custom"
                    type="text"
                    value={fee.previous_academic_year_label || ""}
                    onChange={(e) =>
                      onChange({
                        previous_academic_year_id: null,
                        previous_academic_year_label: e.target.value,
                      })
                    }
                    placeholder="e.g. 2019-2020"
                    className={`flex-1 px-3 py-2 text-sm rounded-lg border bg-white focus:outline-none focus:ring-2 focus:ring-[#2158E0] ${
                      errors?.previous_academic_year ? "border-rose-400" : "border-slate-300"
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setUseCustomYear(false);
                      onChange({
                        previous_academic_year_id: null,
                        previous_academic_year_label: "",
                      });
                    }}
                    className="px-2.5 py-2 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                  >
                    List
                  </button>
                </div>
              )}
              {errors?.previous_academic_year ? (
                <p className="text-[11px] text-rose-600 font-medium mt-1">
                  {errors.previous_academic_year}
                </p>
              ) : (
                <p className="text-[11px] text-slate-500 mt-1">
                  {amountGtZero
                    ? "Required when Previous Year Balance > ₹0. Supports years before MyZkool."
                    : "Select the session this outstanding balance originated from."}
                </p>
              )}
            </div>
          </div>

          {/* Optional Remarks */}
          <div>
            <label htmlFor="previous-year-balance-remarks" className="block text-xs font-semibold text-slate-700 mb-1">
              Remarks (Optional)
            </label>
            <input
              id="previous-year-balance-remarks"
              type="text"
              maxLength={300}
              value={fee.previous_year_balance_remarks || ""}
              onChange={(e) => onChange({ previous_year_balance_remarks: e.target.value })}
              placeholder="e.g. Unpaid Term 3 tuition & transport arrear from previous register"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#2158E0]"
            />
          </div>

          {isEditMode && amountGtZero && (
            <div className="p-3 rounded-lg bg-blue-50/70 border border-blue-200 text-[11px] text-blue-900">
              <strong>Note:</strong> Existing historical balances are audited ledger records and are never duplicated on profile save. For authorized adjustments after admission, use{" "}
              <Link to="/admin/fees/setup/previous-balance" className="underline font-semibold text-[#2158E0]">
                Fees → Previous Year Balance
              </Link>.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
