import React from "react";
import { Award, Calendar } from "lucide-react";
import type { AcademicSessionRecord } from "../../../types/academics";

export interface ExamTabItem {
  id: string;
  label: string;
  icon?: React.ElementType;
  badge?: number | string;
}

interface ExaminationsNavHeaderProps {
  title: string;
  subtitle?: string;
  sessions?: AcademicSessionRecord[];
  selectedSessionId?: string;
  onSessionChange?: (sessionId: string) => void;
  tabs?: ExamTabItem[];
  activeTab?: string;
  onTabChange?: (tabId: string) => void;
  actions?: React.ReactNode;
}

export function ExaminationsNavHeader({
  title,
  subtitle,
  sessions,
  selectedSessionId,
  onSessionChange,
  tabs,
  activeTab,
  onTabChange,
  actions,
}: ExaminationsNavHeaderProps) {
  return (
    <div className="bg-white border-b border-[#E6EAF3] -mx-4 sm:-mx-6 lg:-mx-8 px-4 sm:px-6 lg:px-8 pt-4 sm:pt-6 mb-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-[#1FAE7A] flex items-center justify-center shrink-0">
              <Award className="w-4 h-4" />
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-[#141A2E] font-heading tracking-tight truncate">
              {title}
            </h1>
          </div>
          {subtitle && <p className="text-xs sm:text-sm text-[#5B6478] mt-1 ml-10.5">{subtitle}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {sessions && sessions.length > 0 && onSessionChange && (
            <div className="flex items-center gap-2 bg-[#F8FAFC] border border-[#E6EAF3] rounded-xl px-3 py-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#5B6478] shrink-0" />
              <label htmlFor="exams-session-select" className="sr-only">
                Academic Session
              </label>
              <select
                id="exams-session-select"
                value={selectedSessionId || ""}
                onChange={(e) => onSessionChange(e.target.value)}
                className="text-xs sm:text-sm font-semibold text-[#141A2E] bg-transparent border-0 focus:outline-none focus:ring-0 pr-2 cursor-pointer"
              >
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label} {s.is_current || s.status === "active" ? "(Active)" : `(${s.status})`}
                  </option>
                ))}
              </select>
            </div>
          )}
          {actions}
        </div>
      </div>

      {tabs && tabs.length > 0 && onTabChange && (
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar -mb-px">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold border-b-2 whitespace-nowrap transition-colors ${
                  isActive
                    ? "border-[#2158E0] text-[#2158E0]"
                    : "border-transparent text-[#5B6478] hover:text-[#141A2E] hover:border-[#D6DCE8]"
                }`}
              >
                {Icon && <Icon className="w-4 h-4 shrink-0" />}
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <span
                    className={`px-1.5 py-0.5 text-[10px] rounded-full font-bold ${
                      isActive ? "bg-blue-50 text-[#2158E0]" : "bg-[#F2F4F8] text-[#5B6478]"
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
