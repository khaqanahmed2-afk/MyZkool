import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Users,
  CalendarCheck,
  Clock,
  IndianRupee,
  FileWarning,
  ShieldCheck,
  UserPlus,
  Play,
  Loader2,
  Check,
  X,
} from "lucide-react";
import { hrRequest } from "../../../lib/hrApi";
import type { HrOverviewData } from "../../../types/hr";
import { HrPageHeader, formatINR } from "../../../components/admin/hr/HrPageHeader";

export default function HrOverviewPage() {
  const [data, setData] = useState<HrOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadOverview() {
    setLoading(true);
    try {
      setData(await hrRequest<HrOverviewData>("/overview"));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadOverview();
  }, []);

  async function handleQuickLeaveDecision(id: string, decision: "approved" | "rejected") {
    try {
      await hrRequest(`/leaves/requests/${id}/review`, { method: "PUT", body: { decision } });
      loadOverview();
    } catch (e: any) {
      setError(e.message);
    }
  }

  if (loading) {
    return <div className="p-12 text-center"><Loader2 className="w-6 h-6 animate-spin text-[#2158E0] mx-auto" /></div>;
  }

  const k = data?.kpis;

  return (
    <div className="max-w-7xl mx-auto pb-12">
      <HrPageHeader
        title="Staff & HR Overview"
        subtitle="Real-time workforce attendance, pending leave approvals, monthly payroll readiness, and document compliance."
        breadcrumb="Overview"
        actions={
          <>
            <Link to="/admin/hr/attendance" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold">
              <CalendarCheck className="w-3.5 h-3.5" /> Mark Attendance
            </Link>
            <Link to="/admin/hr/payroll" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold">
              <Play className="w-3.5 h-3.5" /> Run Payroll
            </Link>
            <Link to="/admin/hr/staff/new" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2158E0] text-white text-xs font-semibold">
              <UserPlus className="w-3.5 h-3.5" /> Add Staff
            </Link>
          </>
        }
      />

      {error && <div className="mb-4 p-3 rounded-xl bg-rose-50 text-rose-700 text-xs font-medium">{error}</div>}

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5">
          <div className="flex items-center justify-between text-xs text-[#5B6478]">
            <span>Active Staff Strength</span>
            <Users className="w-4 h-4 text-[#2158E0]" />
          </div>
          <div className="text-2xl font-extrabold text-[#141A2E] mt-2">{k?.totalActiveStaff || 0}</div>
          <div className="text-[11px] text-slate-400 mt-1">{k?.teachingCount || 0} Teaching • {k?.nonTeachingCount || 0} Non-Teaching & Support</div>
        </div>

        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5">
          <div className="flex items-center justify-between text-xs text-[#5B6478]">
            <span>Present Today ({data?.todayDate})</span>
            <CalendarCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-extrabold text-emerald-700 mt-2">{k?.presentTodayCount || 0}</div>
          <div className="text-[11px] text-slate-400 mt-1">{k?.lateTodayCount || 0} Late • {k?.onLeaveTodayCount || 0} On Leave • {k?.absentTodayCount || 0} Absent</div>
        </div>

        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5">
          <div className="flex items-center justify-between text-xs text-[#5B6478]">
            <span>Est. Monthly Net Payroll</span>
            <IndianRupee className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-extrabold text-[#141A2E] mt-2">{formatINR(k?.monthlyPayrollEstimatePaise)}</div>
          <div className="text-[11px] text-slate-400 mt-1">
            {k?.missingSalarySetupCount ? `${k.missingSalarySetupCount} active staff missing salary package` : "All active staff configured"}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5">
          <div className="flex items-center justify-between text-xs text-[#5B6478]">
            <span>Pending Requests & Alerts</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-extrabold text-amber-700 mt-2">{(k?.pendingLeaveRequests || 0) + (k?.pendingCorrections || 0)}</div>
          <div className="text-[11px] text-slate-400 mt-1">{k?.pendingLeaveRequests || 0} Leave • {k?.pendingCorrections || 0} Attendance Corrections</div>
        </div>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Pending Leaves Inbox */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-[#E6EAF3] p-5 text-xs">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-bold text-[#141A2E]">Pending Leave Approvals</h2>
            <Link to="/admin/hr/leaves" className="text-[#2158E0] font-semibold hover:underline">View All →</Link>
          </div>
          {!data?.pendingLeaves?.length ? (
            <p className="text-slate-400 py-8 text-center">No pending leave requests right now.</p>
          ) : (
            <div className="space-y-2.5">
              {data.pendingLeaves.map((l) => (
                <div key={l.id} className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-[#141A2E]">{l.staff_name} <span className="text-slate-400 font-normal">({l.leave_type_code})</span></div>
                    <div className="text-slate-500 mt-0.5">{l.start_date} → {l.end_date} ({l.total_days}d) • {l.reason}</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button onClick={() => handleQuickLeaveDecision(l.id, "approved")} className="p-1.5 rounded-lg bg-emerald-600 text-white cursor-pointer" title="Approve"><Check className="w-3.5 h-3.5" /></button>
                    <button onClick={() => handleQuickLeaveDecision(l.id, "rejected")} className="p-1.5 rounded-lg bg-rose-600 text-white cursor-pointer" title="Reject"><X className="w-3.5 h-3.5" /></button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Department Breakdown & Compliance */}
        <div className="space-y-6 text-xs">
          <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5">
            <h2 className="text-sm font-bold text-[#141A2E] mb-3">Department Headcount</h2>
            {!data?.departmentBreakdown?.length ? (
              <p className="text-slate-400">No active staff assigned yet.</p>
            ) : (
              <div className="space-y-2">
                {data.departmentBreakdown.map((d, idx) => (
                  <div key={idx} className="flex items-center justify-between p-2 rounded-lg bg-slate-50">
                    <span className="font-semibold text-slate-700">{d.department}</span>
                    <span className="font-bold text-[#2158E0]">{d.count}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-bold text-[#141A2E] flex items-center gap-1.5"><FileWarning className="w-4 h-4 text-amber-600" /> Expiring Docs (30d)</h2>
              <Link to="/admin/hr/documents" className="text-[#2158E0] font-semibold">Manage</Link>
            </div>
            {!data?.expiringDocuments?.length ? (
              <p className="text-slate-400">No documents expiring within 30 days.</p>
            ) : (
              <div className="space-y-2">
                {data.expiringDocuments.map((d) => (
                  <div key={d.id} className="p-2 rounded-lg bg-amber-50 border border-amber-100">
                    <div className="font-bold text-amber-900">{d.staff_name} — {d.doc_type}</div>
                    <div className="text-[11px] text-amber-700">Expires: {d.expiry_date}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 flex items-center justify-between">
            <div>
              <div className="font-bold text-[#141A2E] flex items-center gap-1.5"><ShieldCheck className="w-4 h-4 text-indigo-600" /> Portal Enabled Staff</div>
              <p className="text-slate-400 mt-0.5">{k?.portalEnabledCount || 0} of {k?.totalActiveStaff || 0} active staff</p>
            </div>
            <Link to="/admin/hr/access" className="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-semibold">Manage</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
