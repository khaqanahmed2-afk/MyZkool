import React from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronRight } from "lucide-react";

interface HrPageHeaderProps {
  title: string;
  subtitle?: string;
  breadcrumb?: string;
  actions?: React.ReactNode;
}

const HR_QUICK_TABS = [
  { label: "Overview", to: "/admin/hr" },
  { label: "Staff Directory", to: "/admin/hr/staff" },
  { label: "Organization", to: "/admin/hr/organization" },
  { label: "Attendance", to: "/admin/hr/attendance" },
  { label: "Leaves", to: "/admin/hr/leaves" },
  { label: "Payroll", to: "/admin/hr/payroll" },
  { label: "Documents", to: "/admin/hr/documents" },
  { label: "ID Cards", to: "/admin/hr/id-cards" },
  { label: "Access", to: "/admin/hr/access" },
  { label: "Reports", to: "/admin/hr/reports" },
  { label: "Settings", to: "/admin/hr/settings" },
];

export const HrPageHeader: React.FC<HrPageHeaderProps> = ({
  title,
  subtitle,
  breadcrumb,
  actions,
}) => {
  const { pathname } = useLocation();

  return (
    <div className="mb-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5 text-xs text-[#5B6478] mb-1">
            <Link to="/admin" className="hover:text-[#141A2E]">Admin</Link>
            <ChevronRight className="w-3.5 h-3.5" />
            <Link to="/admin/hr" className="hover:text-[#141A2E]">Staff & HR</Link>
            {breadcrumb && (
              <>
                <ChevronRight className="w-3.5 h-3.5" />
                <span className="text-[#141A2E] font-medium">{breadcrumb}</span>
              </>
            )}
          </div>
          <h1 className="text-2xl font-bold text-[#141A2E] tracking-tight">{title}</h1>
          {subtitle && <p className="text-sm text-[#5B6478] mt-0.5">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>

      {/* Horizontal sub-navigation bar */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-[#E6EAF3]">
        {HR_QUICK_TABS.map((tab) => {
          const active =
            tab.to === "/admin/hr"
              ? pathname === "/admin/hr"
              : pathname.startsWith(tab.to);
          return (
            <Link
              key={tab.to}
              to={tab.to}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                active
                  ? "bg-[#2158E0] text-white shadow-xs"
                  : "text-[#5B6478] hover:bg-slate-100 hover:text-[#141A2E]"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </div>
    </div>
  );
};

export function formatINR(paise?: number | null): string {
  const num = Number(paise || 0) / 100;
  return `₹${num.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
