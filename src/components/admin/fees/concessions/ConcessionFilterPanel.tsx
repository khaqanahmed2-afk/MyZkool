import React from "react";
import { Search, ChevronDown, RotateCcw } from "lucide-react";
import type { ConcessionFilters } from "../../../../types/fees";

interface ConcessionFilterPanelProps {
  filters: ConcessionFilters;
  onChange: (filters: ConcessionFilters) => void;
  academicYears: { id: string; label: string; is_current?: boolean }[];
  classes: { id: string; name: string }[];
  defaultAcademicYearId?: string;
}

export function ConcessionFilterPanel({
  filters,
  onChange,
  academicYears,
  classes,
  defaultAcademicYearId,
}: ConcessionFilterPanelProps) {
  const hasActiveFilters =
    Boolean(filters.search?.trim()) ||
    (filters.classId && filters.classId !== "all") ||
    (filters.concessionType && filters.concessionType !== "all") ||
    (filters.status && filters.status !== "all") ||
    (defaultAcademicYearId ? filters.academicYearId !== defaultAcademicYearId : filters.academicYearId !== "all");

  const handleClearFilters = () => {
    onChange({
      search: "",
      academicYearId: defaultAcademicYearId || "all",
      classId: "all",
      concessionType: "all",
      status: "all",
      chipFilter: "all",
    });
  };

  return (
    <div className="bg-white rounded-2xl border border-[#E6EAF3] p-4 shadow-2xs">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[220px]">
          <label htmlFor="concessionfilterpanel-search" className="block text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
            Search
          </label>
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              id="concessionfilterpanel-search"
              aria-label="Search Concessions"
              type="text"
              value={filters.search || ""}
              onChange={(e) => onChange({ ...filters, search: e.target.value })}
              placeholder="Search student name, admission no., type or reason..."
              className="w-full pl-9 pr-3 py-1.5 bg-slate-50/70 border border-[#E6EAF3] rounded-xl text-xs placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#2158E0] transition-colors text-[#141A2E]"
            />
          </div>
        </div>

        <div className="min-w-[155px]">
          <label htmlFor="concessionfilterpanel-academic-year" className="block text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
            Academic Year
          </label>
          <div className="relative">
            <select
              id="concessionfilterpanel-academic-year"
              aria-label="Academic Year"
              value={filters.academicYearId || "all"}
              onChange={(e) => onChange({ ...filters, academicYearId: e.target.value })}
              className="w-full appearance-none pl-3 pr-7 py-1.5 bg-white border border-[#E6EAF3] rounded-xl text-xs font-medium text-[#141A2E] focus:outline-none focus:border-[#2158E0] cursor-pointer"
            >
              <option value="all">All Academic Years</option>
              {academicYears.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.label} {y.is_current ? "(Active)" : ""}
                </option>
              ))}
            </select>
            <ChevronDown className="w-3.5 h-3.5 absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          </div>
        </div>

        <div className="min-w-[130px]">
          <label htmlFor="concessionfilterpanel-class" className="block text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
            Class
          </label>
          <div className="relative">
            <select
              id="concessionfilterpanel-class"
              aria-label="Class"
              value={filters.classId || "all"}
              onChange={(e) => onChange({ ...filters, classId: e.target.value })}
              className="w-full appearance-none pl-3 pr-7 py-1.5 bg-white border border-[#E6EAF3] rounded-xl text-xs font-medium text-[#141A2E] focus:outline-none focus:border-[#2158E0] cursor-pointer"
            >
              <option value="all">All Classes</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <ChevronDown className="w-3.5 h-3.5 absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          </div>
        </div>

        <div className="min-w-[140px]">
          <label htmlFor="concessionfilterpanel-concession-type" className="block text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
            Type
          </label>
          <div className="relative">
            <select
              id="concessionfilterpanel-concession-type"
              aria-label="Concession Type"
              value={filters.concessionType || "all"}
              onChange={(e) => onChange({ ...filters, concessionType: e.target.value })}
              className="w-full appearance-none pl-3 pr-7 py-1.5 bg-white border border-[#E6EAF3] rounded-xl text-xs font-medium text-[#141A2E] focus:outline-none focus:border-[#2158E0] cursor-pointer"
            >
              <option value="all">All Types</option>
              <option value="sibling">Sibling Discount</option>
              <option value="merit">Merit Scholarship</option>
              <option value="financial_aid">Financial Aid</option>
              <option value="staff_ward">Staff Ward</option>
              <option value="management">Management</option>
              <option value="other">Other</option>
            </select>
            <ChevronDown className="w-3.5 h-3.5 absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          </div>
        </div>

        <div className="min-w-[130px]">
          <label htmlFor="concessionfilterpanel-status" className="block text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
            Status
          </label>
          <div className="relative">
            <select
              id="concessionfilterpanel-status"
              aria-label="Status"
              value={filters.status || "all"}
              onChange={(e) => onChange({ ...filters, status: e.target.value })}
              className="w-full appearance-none pl-3 pr-7 py-1.5 bg-white border border-[#E6EAF3] rounded-xl text-xs font-medium text-[#141A2E] focus:outline-none focus:border-[#2158E0] cursor-pointer"
            >
              <option value="all">All Status</option>
              <option value="active">Active</option>
              <option value="pending">Pending</option>
              <option value="scheduled">Scheduled</option>
              <option value="expired">Expired</option>
              <option value="revoked">Revoked</option>
            </select>
            <ChevronDown className="w-3.5 h-3.5 absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          </div>
        </div>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={handleClearFilters}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-[#141A2E] bg-slate-50 hover:bg-slate-100 rounded-xl border border-[#E6EAF3] transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3 h-3 text-slate-500" />
            <span>Reset</span>
          </button>
        )}
      </div>
    </div>
  );
}
