import React from "react";
import { useLocation, Link } from "react-router-dom";
import { ArrowLeft, LayoutGrid } from "lucide-react";

export default function ModulePlaceholder() {
  const location = useLocation();
  const pathParts = location.pathname.split("/").filter(Boolean);
  const moduleName = pathParts.length > 1 ? pathParts[1] : "Module";
  const formattedName =
    moduleName.charAt(0).toUpperCase() + moduleName.slice(1);

  return (
    <div className="max-w-3xl mx-auto mt-8">
      <div className="bg-white rounded-2xl border border-[#E6EAF3] shadow-2xs p-8 sm:p-10 text-center flex flex-col items-center justify-center">
        <div className="w-12 h-12 rounded-xl bg-blue-50 flex items-center justify-center mb-4 border border-blue-100">
          <LayoutGrid className="w-6 h-6 text-[#2158E0]" />
        </div>

        <h1 className="text-xl font-bold text-[#141A2E] font-heading mb-2">
          {formattedName} Management
        </h1>

        <p className="text-xs sm:text-sm text-[#5B6478] max-w-md mx-auto mb-6">
          No records configured yet for this module.
        </p>

        <Link
          to="/admin"
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#F8FAFC] border border-[#E6EAF3] text-[#141A2E] hover:bg-slate-100 font-semibold rounded-xl text-xs transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Dashboard</span>
        </Link>
      </div>
    </div>
  );
}
