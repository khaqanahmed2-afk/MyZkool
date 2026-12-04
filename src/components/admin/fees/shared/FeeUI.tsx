import React from "react";
import { RotateCcw, Search } from "lucide-react";

interface FeePageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}

export function FeePageHeader({ title, subtitle, actions }: FeePageHeaderProps) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-xl sm:text-2xl font-bold text-[#141A2E] font-display tracking-tight">
          {title}
        </h1>
        {subtitle && <p className="text-xs text-[#5B6478] mt-0.5">{subtitle}</p>}
      </div>
      {actions && (
        <div className="flex items-center gap-2 flex-wrap shrink-0">{actions}</div>
      )}
    </div>
  );
}

export type FeeCardTone = "blue" | "emerald" | "amber" | "rose" | "slate";

const TONE_MAP: Record<FeeCardTone, { iconBg: string; iconText: string; valueText: string }> = {
  blue: { iconBg: "bg-[#EFF6FF]", iconText: "text-[#2563EB]", valueText: "text-[#141A2E]" },
  emerald: { iconBg: "bg-emerald-50", iconText: "text-emerald-600", valueText: "text-emerald-700" },
  amber: { iconBg: "bg-amber-50", iconText: "text-amber-600", valueText: "text-[#141A2E]" },
  rose: { iconBg: "bg-rose-50", iconText: "text-rose-600", valueText: "text-rose-600" },
  slate: { iconBg: "bg-slate-100", iconText: "text-slate-600", valueText: "text-[#141A2E]" },
};

interface FeeSummaryCardProps {
  label: string;
  value: string | number;
  subtitle?: string;
  badge?: string;
  icon: React.ReactNode;
  tone?: FeeCardTone;
  loading?: boolean;
  onClick?: () => void;
}

export function FeeSummaryCard({
  label,
  value,
  subtitle,
  badge,
  icon,
  tone = "blue",
  loading = false,
  onClick,
}: FeeSummaryCardProps) {
  const styles = TONE_MAP[tone];
  return (
    <div
      onClick={onClick}
      className={`bg-white border border-[#E6EAF3] rounded-2xl p-4 shadow-2xs transition-all ${
        onClick ? "cursor-pointer hover:border-blue-300 hover:shadow-xs" : ""
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <div className={`w-9 h-9 rounded-xl ${styles.iconBg} ${styles.iconText} flex items-center justify-center shrink-0`}>
          {icon}
        </div>
        {badge && (
          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
            {badge}
          </span>
        )}
      </div>
      {loading ? (
        <div className="h-7 w-28 bg-slate-100 rounded-lg animate-pulse" />
      ) : (
        <div className={`text-xl font-bold font-display tabular-nums tracking-tight ${styles.valueText}`}>
          {value}
        </div>
      )}
      <p className="text-xs font-semibold text-[#141A2E] mt-1">{label}</p>
      {subtitle && <p className="text-[11px] text-[#5B6478] mt-0.5 truncate">{subtitle}</p>}
    </div>
  );
}

interface FeeFilterBarProps {
  searchValue: string;
  onSearchChange: (val: string) => void;
  searchPlaceholder: string;
  searchAriaLabel?: string;
  hasActiveFilters?: boolean;
  onReset?: () => void;
  children?: React.ReactNode;
}

export function FeeFilterBar({
  searchValue,
  onSearchChange,
  searchPlaceholder,
  searchAriaLabel = "Search",
  hasActiveFilters = false,
  onReset,
  children,
}: FeeFilterBarProps) {
  return (
    <div className="bg-white border border-[#E6EAF3] rounded-2xl p-3.5 shadow-2xs flex flex-wrap items-center gap-2.5">
      <div className="relative flex-1 min-w-[220px]">
        <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          aria-label={searchAriaLabel}
          placeholder={searchPlaceholder}
          value={searchValue}
          onChange={(e) => onSearchChange(e.target.value)}
          className="w-full pl-9 pr-3 py-1.5 bg-slate-50/70 border border-[#E6EAF3] rounded-xl text-xs text-[#141A2E] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#2563EB] transition-colors"
        />
      </div>

      {children}

      {hasActiveFilters && onReset && (
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[#E6EAF3] text-xs font-semibold text-[#5B6478] hover:text-[#141A2E] hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Reset</span>
        </button>
      )}
    </div>
  );
}

export type FeeBadgeVariant = "paid" | "partial" | "overdue" | "pending" | "upcoming" | "cancelled" | "info";

const BADGE_CLASSES: Record<FeeBadgeVariant, string> = {
  paid: "bg-emerald-50 text-emerald-700 border-emerald-200",
  partial: "bg-amber-50 text-amber-700 border-amber-200",
  overdue: "bg-rose-50 text-rose-700 border-rose-200",
  pending: "bg-slate-100 text-slate-700 border-slate-200",
  upcoming: "bg-[#EFF6FF] text-[#2563EB] border-blue-200",
  cancelled: "bg-slate-100 text-slate-500 border-slate-200",
  info: "bg-[#EFF6FF] text-[#2563EB] border-blue-200",
};

export function FeeStatusBadge({
  variant,
  label,
}: {
  variant: FeeBadgeVariant;
  label: string;
}) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${BADGE_CLASSES[variant]}`}
    >
      {label}
    </span>
  );
}
