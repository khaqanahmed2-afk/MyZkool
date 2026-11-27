import React, { useEffect, useState, useMemo } from "react";
import {
  X,
  Phone,
  MessageSquare,
  ExternalLink,
  Users,
  CreditCard,
  Trash2,
  AlertCircle,
  CheckCircle2,
  Clock,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import type { StudentListItem, StudentProfile, StudentSibling } from "../../../types/students";
import type { StudentLedgerDetails } from "../../../types/studentFeeLedger";
import { getStudentProfile } from "../../../services/studentService";
import { getStudentLedgerDetails } from "../../../services/studentFeeLedgerService";
import { formatPaise } from "../../../lib/amountInWords";

interface StudentQuickViewDrawerProps {
  student: StudentListItem | null;
  schoolId: string;
  onClose: () => void;
  onDelete?: (student: StudentListItem) => void;
}

export function StudentQuickViewDrawer({
  student,
  schoolId,
  onClose,
  onDelete,
}: StudentQuickViewDrawerProps) {
  const navigate = useNavigate();
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [feeLedger, setFeeLedger] = useState<StudentLedgerDetails | null>(null);
  const [feeLoading, setFeeLoading] = useState(false);
  const [feeError, setFeeError] = useState(false);

  useEffect(() => {
    if (!student || !schoolId) {
      setProfile(null);
      setFeeLedger(null);
      setFeeError(false);
      return;
    }

    let isMounted = true;
    setFeeLoading(true);
    setFeeError(false);

    Promise.allSettled([
      getStudentProfile(schoolId, student.id),
      getStudentLedgerDetails(schoolId, student.id),
    ]).then(([profileRes, ledgerRes]) => {
      if (!isMounted) return;

      if (profileRes.status === "fulfilled" && profileRes.value?.profile) {
        setProfile(profileRes.value.profile);
      }

      if (ledgerRes.status === "fulfilled" && ledgerRes.value) {
        setFeeLedger(ledgerRes.value);
      } else {
        setFeeLedger(null);
        setFeeError(true);
      }
      setFeeLoading(false);
    });

    return () => {
      isMounted = false;
    };
  }, [student, schoolId]);

  // Handle ESC key to close
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  // Deduplicate siblings by unique sibling_id
  const uniqueSiblings = useMemo(() => {
    if (!profile?.siblings || !student) return [];
    const seen = new Set<string>();
    const result: StudentSibling[] = [];
    for (const sib of profile.siblings) {
      if (sib.sibling_id && sib.sibling_id !== student.id && !seen.has(sib.sibling_id)) {
        seen.add(sib.sibling_id);
        result.push(sib);
      }
    }
    return result;
  }, [profile?.siblings, student]);

  if (!student) return null;

  const primaryParent =
    profile?.parents.find((p) => p.is_primary_contact) ||
    profile?.parents[0] ||
    (student.primary_parent_name
      ? {
          full_name: student.primary_parent_name,
          phone: student.primary_parent_phone || "",
          relation: "father" as const,
        }
      : null);

  const cleanPhone = primaryParent?.phone ? primaryParent.phone.replace(/\D/g, "") : "";
  const initials = `${student.first_name[0] || ""}${student.last_name[0] || ""}`.toUpperCase();

  // Compute authoritative fee metrics from database ledger
  const paidPaise = feeLedger
    ? feeLedger.metrics.total_payments_paise ?? feeLedger.student.total_paid_paise ?? 0
    : 0;
  const outstandingPaise = feeLedger
    ? feeLedger.metrics.closing_balance_paise ?? feeLedger.student.total_pending_paise ?? 0
    : 0;
  const overduePaise = feeLedger
    ? feeLedger.metrics.overdue_balance_paise ?? feeLedger.student.total_overdue_paise ?? 0
    : 0;

  const getFeeStatusBadge = () => {
    if (overduePaise > 0) {
      return {
        label: "Overdue",
        className: "bg-red-50 text-red-700 border-red-200",
        Icon: AlertCircle,
      };
    }
    if (outstandingPaise > 0 && paidPaise > 0) {
      return {
        label: "Partially Paid",
        className: "bg-amber-50 text-amber-700 border-amber-200",
        Icon: Clock,
      };
    }
    if (outstandingPaise > 0) {
      return {
        label: "Pending",
        className: "bg-amber-50 text-amber-700 border-amber-200",
        Icon: Clock,
      };
    }
    return {
      label: "Paid Up",
      className: "bg-emerald-50 text-emerald-700 border-emerald-200",
      Icon: CheckCircle2,
    };
  };

  const feeStatusBadge = getFeeStatusBadge();
  const StatusIcon = feeStatusBadge.Icon;

  return (
    <>
      {/* Backdrop */}
      <div
        aria-hidden="true"
        className="fixed inset-0 bg-black/40 z-50 transition-opacity backdrop-blur-2xs"
        onClick={onClose}
      />

      {/* Drawer Panel */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Student Quick View"
        className="fixed inset-y-0 right-0 max-w-md w-full bg-white shadow-2xl z-50 flex flex-col border-l border-[#E6EAF3] animate-in slide-in-from-right duration-200"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#E6EAF3] flex items-center justify-between bg-slate-50/60 shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">
              Quick View
            </span>
            <span className="text-xs px-2 py-0.5 rounded-md bg-blue-50 text-[#2158E0] font-mono font-semibold border border-blue-200/80">
              {student.admission_no}
            </span>
          </div>
          <button
            aria-label="Close"
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* 1. Identity Header */}
          <div className="flex items-center gap-3.5">
            <div className="w-14 h-14 rounded-full bg-blue-50 text-[#2158E0] flex items-center justify-center font-bold text-lg border border-[#E6EAF3] shrink-0 overflow-hidden">
              {student.photo_path ? (
                <img
                  src={student.photo_path}
                  alt={`${student.first_name} ${student.last_name}`}
                  className="w-full h-full object-cover"
                />
              ) : (
                initials
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-base font-bold text-slate-900 font-display truncate">
                {student.first_name} {student.middle_name ? `${student.middle_name} ` : ""}
                {student.last_name}
              </h3>
              <div className="text-xs font-medium text-slate-600 mt-0.5">
                {student.class_name ? `Class ${student.class_name}` : "Unassigned"}
                {student.section_name ? ` - ${student.section_name}` : ""}
              </div>
              <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 capitalize">
                  {student.status.replace("_", " ")}
                </span>
                {profile?.is_rte && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                    RTE Quota
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* 2. Primary Contact (Accessible at top) */}
          <div className="bg-white border border-[#E6EAF3] rounded-xl p-4">
            <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-slate-400" />
              <span>Primary Contact</span>
            </div>
            {primaryParent ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">
                      {primaryParent.full_name}
                    </div>
                    <div className="text-xs text-slate-500 capitalize">
                      {primaryParent.relation}
                    </div>
                  </div>
                  {primaryParent.phone && (
                    <span className="text-xs font-mono font-medium text-slate-700 shrink-0">
                      {primaryParent.phone}
                    </span>
                  )}
                </div>
                {cleanPhone ? (
                  <div className="grid grid-cols-2 gap-2 pt-2.5 border-t border-slate-100">
                    <a
                      href={`tel:${primaryParent.phone}`}
                      className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-[#E6EAF3] bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                    >
                      <Phone className="w-3.5 h-3.5 text-[#2158E0]" />
                      <span>Call</span>
                    </a>
                    <a
                      href={`https://wa.me/91${cleanPhone}`}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 transition-colors"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-emerald-600" />
                      <span>WhatsApp</span>
                    </a>
                  </div>
                ) : (
                  <div className="text-xs text-slate-400 pt-1">No phone number on file</div>
                )}
              </div>
            ) : (
              <div className="text-xs text-slate-500">No parent linked yet</div>
            )}
          </div>

          {/* 3. Fee Status (Real Database Integration) */}
          <div className="bg-white border border-[#E6EAF3] rounded-xl p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5 text-slate-400" />
                <span>Fee Status</span>
              </div>
              {!feeLoading && !feeError && feeLedger && (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${feeStatusBadge.className}`}
                >
                  <StatusIcon className="w-3 h-3" />
                  <span>{feeStatusBadge.label}</span>
                </span>
              )}
            </div>

            {feeLoading ? (
              <div className="space-y-2 animate-pulse py-1">
                <div className="grid grid-cols-2 gap-3">
                  <div className="h-9 bg-slate-100 rounded-lg" />
                  <div className="h-9 bg-slate-100 rounded-lg" />
                </div>
                <div className="h-8 bg-slate-100 rounded-lg" />
              </div>
            ) : feeError || !feeLedger ? (
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-slate-500">
                  Unable to load fee balance.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate(`/admin/fees/collect?student=${student.id}`);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#2158E0] text-white hover:bg-[#1A46B8] transition-colors cursor-pointer shrink-0"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>Collect Fee</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-slate-50/80 border border-slate-100 rounded-lg p-2.5">
                    <span className="text-[11px] text-slate-500 block">Outstanding</span>
                    <span
                      className={`text-sm font-bold tabular-nums ${
                        overduePaise > 0
                          ? "text-red-600"
                          : outstandingPaise > 0
                          ? "text-amber-600"
                          : "text-emerald-600"
                      }`}
                    >
                      {formatPaise(outstandingPaise)}
                    </span>
                  </div>
                  <div className="bg-slate-50/80 border border-slate-100 rounded-lg p-2.5">
                    <span className="text-[11px] text-slate-500 block">Paid Amount</span>
                    <span className="text-sm font-bold text-emerald-700 tabular-nums">
                      {formatPaise(paidPaise)}
                    </span>
                  </div>
                </div>

                {overduePaise > 0 && (
                  <div className="flex items-center gap-1.5 text-xs text-red-600 font-medium bg-red-50/70 border border-red-100 rounded-lg px-2.5 py-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{formatPaise(overduePaise)} overdue</span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate(`/admin/fees/collect?student=${student.id}`);
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[#2158E0] text-white hover:bg-[#1A46B8] transition-colors cursor-pointer"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>Collect Fee</span>
                </button>
              </div>
            )}
          </div>

          {/* 4. Key Facts */}
          <div className="bg-slate-50/70 border border-[#E6EAF3] rounded-xl p-4">
            <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-2.5">
              Key Facts
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-slate-500 block">Date of Birth</span>
                <span className="font-semibold text-slate-800">{student.dob || "—"}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Gender</span>
                <span className="font-semibold text-slate-800 capitalize">
                  {student.gender || "—"}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Category</span>
                <span className="font-semibold text-slate-800 uppercase">
                  {profile?.category || "General"}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Blood Group</span>
                <span className="font-semibold text-slate-800">
                  {profile?.blood_group || "—"}
                </span>
              </div>
            </div>
          </div>

          {/* 5. Siblings (Deduplicated; hidden when no valid sibling exists) */}
          {uniqueSiblings.length > 0 && (
            <div className="bg-white border border-[#E6EAF3] rounded-xl p-4">
              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-2.5">
                Siblings ({uniqueSiblings.length})
              </div>
              <div className="space-y-2">
                {uniqueSiblings.map((sib) => (
                  <div
                    role="button"
                    tabIndex={0}
                    key={sib.sibling_id}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onClose();
                        navigate(`/admin/students/${sib.sibling_id}`);
                      }
                    }}
                    onClick={() => {
                      onClose();
                      navigate(`/admin/students/${sib.sibling_id}`);
                    }}
                    className="flex items-center justify-between p-2.5 rounded-lg border border-slate-100 hover:border-blue-200 hover:bg-blue-50/40 cursor-pointer transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">
                        {sib.sibling_first_name} {sib.sibling_last_name}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {sib.sibling_admission_no}
                        {sib.sibling_class_name ? ` • Class ${sib.sibling_class_name}` : ""}
                        {sib.sibling_section_name ? ` - ${sib.sibling_section_name}` : ""}
                      </div>
                    </div>
                    <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0 ml-2" />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer with Open Profile and Delete CTA */}
        <div className="p-4 border-t border-[#E6EAF3] bg-white flex items-center gap-2 shrink-0">
          {onDelete && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onDelete(student);
              }}
              className="px-3 py-2.5 rounded-xl border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 font-semibold text-xs transition-colors cursor-pointer flex items-center gap-1.5 shrink-0"
              title="Delete student and data"
            >
              <Trash2 className="w-3.5 h-3.5 text-red-600" />
              <span>Delete</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onClose();
              navigate(`/admin/students/${student.id}`);
            }}
            className="flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#2158E0] hover:bg-[#1A46B8] text-white font-semibold text-sm transition-colors cursor-pointer"
          >
            <span>Open Full Profile</span>
            <ExternalLink className="w-4 h-4" />
          </button>
        </div>
      </div>
    </>
  );
}
