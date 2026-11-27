import React from "react";
import { Link } from "react-router-dom";
import {
  UserPlus,
  CalendarCheck,
  IndianRupee,
  Receipt,
  Bus,
  Send,
  ClipboardList,
  BarChart3,
  Zap,
} from "lucide-react";

const QUICK_ACTIONS = [
  {
    label: "Add Student",
    icon: UserPlus,
    href: "/admin/students/new",
    iconBg: "bg-blue-50 border border-blue-100",
    iconColor: "text-[#2158E0]",
  },
  {
    label: "Mark Attendance",
    icon: CalendarCheck,
    href: "/admin/attendance",
    iconBg: "bg-emerald-50 border border-emerald-100",
    iconColor: "text-[#059669]",
  },
  {
    label: "Collect Fee",
    icon: IndianRupee,
    href: "/admin/fees/collect",
    iconBg: "bg-amber-50 border border-amber-100",
    iconColor: "text-[#D97706]",
  },
  {
    label: "Generate Invoice",
    icon: Receipt,
    href: "/admin/fees/invoices",
    iconBg: "bg-purple-50 border border-purple-100",
    iconColor: "text-[#9333EA]",
  },
  {
    label: "Assign Transport",
    icon: Bus,
    href: "/admin/transport/assign",
    iconBg: "bg-teal-50 border border-teal-100",
    iconColor: "text-[#0D9488]",
  },
  {
    label: "Send Notification",
    icon: Send,
    href: "/admin/communication",
    iconBg: "bg-sky-50 border border-sky-100",
    iconColor: "text-[#0284C7]",
  },
  {
    label: "Create Examination",
    icon: ClipboardList,
    href: "/admin/exams",
    iconBg: "bg-rose-50 border border-rose-100",
    iconColor: "text-[#E11D48]",
  },
  {
    label: "View Reports",
    icon: BarChart3,
    href: "/admin/fees/reports",
    iconBg: "bg-indigo-50 border border-indigo-100",
    iconColor: "text-[#4F46E5]",
  },
];

export const QuickActionsWidget = React.memo(function QuickActionsWidget() {
  return (
    <div className="rounded-2xl border border-[#E6EAF3] bg-white p-5 sm:p-6 shadow-2xs">
      <div className="flex items-center gap-2.5 mb-5">
        <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#2158E0] flex items-center justify-center shrink-0 border border-blue-100/60">
          <Zap className="w-4 h-4" />
        </div>
        <div>
          <h2 className="text-base font-bold text-[#141A2E] font-heading">
            Quick Actions
          </h2>
          <p className="text-xs text-[#5B6478]">
            Frequently used tasks, just a single click away
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
        {QUICK_ACTIONS.map((action) => {
          const Icon = action.icon;
          return (
            <Link
              key={action.label}
              to={action.href}
              className="group flex items-center gap-3 sm:gap-3.5 p-3.5 sm:p-4 rounded-xl border border-[#E6EAF3] bg-white hover:border-blue-300 hover:bg-slate-50/50 transition-all duration-200 hover:shadow-xs cursor-pointer"
            >
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${action.iconBg} ${action.iconColor}`}
              >
                <Icon className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-xs sm:text-sm font-semibold text-[#141A2E] group-hover:text-[#2158E0] transition-colors leading-snug block truncate">
                  {action.label}
                </span>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
});
