import React, { useEffect, useState } from "react";
import { Download, FileSpreadsheet, Loader2 } from "lucide-react";
import { hrDownloadBlob, hrRequest } from "../../../lib/hrApi";
import { HrPageHeader } from "../../../components/admin/hr/HrPageHeader";

const REPORT_CATALOG = [
  { key: "staff_master", group: "Staff", label: "Staff Master Register" },
  { key: "department_headcount", group: "Staff", label: "Department-Wise Headcount" },
  { key: "teaching_non_teaching", group: "Staff", label: "Teaching vs Non-Teaching Breakdown" },
  { key: "staff_qualifications", group: "Staff", label: "Staff Qualification & Certification Directory" },
  { key: "new_joinings_exits", group: "Staff", label: "New Joinings & Exits Register" },
  { key: "daily_attendance_summary", group: "Attendance", label: "Daily Attendance Summary" },
  { key: "monthly_attendance_sheet", group: "Attendance", label: "Monthly Attendance Register" },
  { key: "late_arrival_report", group: "Attendance", label: "Late Arrival & Shift Compliance" },
  { key: "lop_attendance_summary", group: "Attendance", label: "LOP Attendance Impact Report" },
  { key: "leave_balance_summary", group: "Leave", label: "Annual Leave Balance Sheet" },
  { key: "leave_utilization", group: "Leave", label: "Leave Utilization Analysis" },
  { key: "monthly_payroll_register", group: "Payroll", label: "Monthly Payroll Register" },
  { key: "bank_transfer_advice", group: "Payroll", label: "Salary Bank Transfer Advice" },
  { key: "pf_esic_tds_summary", group: "Payroll", label: "PF / ESIC / PT / TDS Statutory Summary" },
  { key: "document_expiry_compliance", group: "Compliance", label: "Document Expiry & Verification Audit" },
  { key: "erp_access_audit", group: "Compliance", label: "Staff ERP Access & Role Audit" },
];

export default function HrReportsPage() {
  const [selectedKey, setSelectedKey] = useState("staff_master");
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [year, setYear] = useState(new Date().getFullYear());
  const [report, setReport] = useState<{ title: string; columns: { key: string; label: string }[]; rows: any[] } | null>(null);
  const [loading, setLoading] = useState(true);

  async function loadReport() {
    setLoading(true);
    try {
      setReport(await hrRequest(`/reports/${selectedKey}?month=${month}&year=${year}`));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadReport();
  }, [selectedKey, month, year]);

  return (
    <div className="max-w-7xl mx-auto pb-12">
      <HrPageHeader
        title="HR & Payroll Reports"
        subtitle="16 real-time reports across Staff, Attendance, Leaves, Payroll, Statutory compliance, and ERP Access with Excel export."
        breadcrumb="Reports"
        actions={
          <button
            onClick={() => hrDownloadBlob(`/reports/${selectedKey}?month=${month}&year=${year}&format=xlsx`, `${selectedKey}-${year}-${month}.xlsx`)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2158E0] text-white text-xs font-semibold cursor-pointer"
          >
            <Download className="w-4 h-4" /> Export Excel (.xlsx)
          </button>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Report Selector */}
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-4 space-y-3 text-xs h-fit">
          <div className="flex gap-2">
            <select value={month} onChange={(e) => setMonth(Number(e.target.value))} className="flex-1 px-2.5 py-1.5 border border-slate-200 rounded-lg">
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i + 1} value={i + 1}>{new Date(2026, i, 1).toLocaleString("en-US", { month: "short" })}</option>
              ))}
            </select>
            <input type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} className="w-20 px-2.5 py-1.5 border border-slate-200 rounded-lg" />
          </div>

          <div className="space-y-1 max-h-[520px] overflow-y-auto">
            {REPORT_CATALOG.map((item) => (
              <button
                key={item.key}
                onClick={() => setSelectedKey(item.key)}
                className={`w-full text-left px-3 py-2 rounded-xl flex items-center gap-2 transition cursor-pointer ${
                  selectedKey === item.key ? "bg-[#2158E0] text-white font-semibold" : "text-slate-700 hover:bg-slate-50"
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Report Table */}
        <div className="lg:col-span-3 bg-white rounded-2xl border border-[#E6EAF3] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E6EAF3] flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#141A2E]">{report?.title || "Report"}</h2>
            <span className="text-xs text-slate-400">{report?.rows?.length || 0} row(s)</span>
          </div>

          {loading ? (
            <div className="p-12 text-center"><Loader2 className="w-6 h-6 animate-spin text-[#2158E0] mx-auto" /></div>
          ) : !report?.rows?.length ? (
            <div className="p-12 text-center text-xs text-slate-400">No records matched for the selected period.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-[#E6EAF3] text-[11px]">
                  <tr>
                    {report.columns.map((c) => <th key={c.key} className="px-4 py-3 font-semibold">{c.label}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.rows.map((row, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/70">
                      {report.columns.map((c) => <td key={c.key} className="px-4 py-3">{String(row[c.key] ?? "—")}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
