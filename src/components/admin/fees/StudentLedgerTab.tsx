import React from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../../context/AuthContext";
import { StudentFeeLedgerView } from "./studentLedger/StudentFeeLedgerView";

interface Props {
  studentId: string;
  studentName?: string;
  academicYearId?: string;
  mode?: "embedded" | "page";
  showHeader?: boolean;
  onExportData?: () => void;
}

/**
 * Embeddable Student Fee Management Tab & Page Wrapper
 */
export default function StudentLedgerTab({
  studentId,
  academicYearId,
  mode = "embedded",
  showHeader = true,
  onExportData,
}: Props) {
  const { schoolId, school } = useAuth();
  const navigate = useNavigate();

  const schoolName = school?.name || "School Office";

  if (!schoolId || !studentId) {
    return (
      <div className="p-8 text-center text-slate-500 text-xs">
        Loading student fee records...
      </div>
    );
  }

  return (
    <div className="bg-white border border-[#E6EAF3] rounded-2xl overflow-hidden shadow-2xs">
      <StudentFeeLedgerView
        studentId={studentId}
        schoolId={schoolId}
        schoolName={schoolName}
        academicYearId={academicYearId}
        onCollectPayment={(stdId, ayId) => {
          const ayQuery = ayId ? `&academicYearId=${encodeURIComponent(ayId)}` : "";
          navigate(`/admin/fees/collect?student=${encodeURIComponent(stdId)}${ayQuery}`);
        }}
        onExportData={onExportData}
        mode={mode}
        showHeader={showHeader}
      />
    </div>
  );
}
