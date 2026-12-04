import React from "react";
import { useParams, useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import StudentLedgerTab from "../../../components/admin/fees/StudentLedgerTab";

export default function StudentLedgerPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  if (!id) return null;

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-4">
      <button
        type="button"
        onClick={() => navigate(-1)}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E6EAF3] bg-white hover:bg-slate-50 transition-colors text-xs font-medium text-slate-600 cursor-pointer"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>Back</span>
      </button>

      <StudentLedgerTab studentId={id} mode="page" showHeader={true} />
    </div>
  );
}
