import React from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Plus } from "lucide-react";

interface FeeNavHeaderProps {
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  backHref?: string;
  backLabel?: string;
  showCollectButton?: boolean;
}

/**
 * Unified compact page header for Fee setup & accounting utility pages.
 * Eliminates redundant second horizontal tab bars and breadcrumb clutter.
 */
export function FeeNavHeader({
  title,
  subtitle,
  action,
  backHref = "/admin/fees",
  backLabel = "Fee Overview",
  showCollectButton = true,
}: FeeNavHeaderProps) {
  return (
    <div className="bg-white border-b border-[#E6EAF3] -mx-4 sm:-mx-6 -mt-4 sm:-mt-6 mb-6 px-4 sm:px-6 py-4 shadow-2xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <Link
            to={backHref}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5B6478] hover:text-[#2563EB] transition-colors mb-1"
          >
            <ArrowLeft className="w-3 h-3" />
            <span>{backLabel}</span>
          </Link>
          <h1 className="text-xl sm:text-2xl font-bold text-[#141A2E] font-display tracking-tight truncate">
            {title || "Fees"}
          </h1>
          {subtitle && (
            <p className="text-xs text-[#5B6478] mt-0.5 truncate">{subtitle}</p>
          )}
        </div>

        <div className="flex items-center gap-2.5 flex-wrap shrink-0">
          {action}
          {showCollectButton && (
            <Link
              to="/admin/fees/collect"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] transition-colors shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Collect Fee</span>
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
