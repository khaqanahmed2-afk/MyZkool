import React from "react";

interface SettingsSectionCardProps {
  id?: string;
  title: string;
  description?: string;
  icon: React.ElementType;
  badge?: React.ReactNode;
  children: React.ReactNode;
}

export function SettingsSectionCard({
  id,
  title,
  description,
  icon: Icon,
  badge,
  children,
}: SettingsSectionCardProps) {
  return (
    <section
      id={id}
      className="bg-white rounded-2xl border border-[#E6EAF3] shadow-2xs overflow-hidden"
    >
      <div className="px-5 py-4 sm:px-6 border-b border-[#E6EAF3] bg-slate-50/50 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-100 text-[#2158E0] flex items-center justify-center shrink-0">
            <Icon className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[#141A2E] tracking-tight truncate">
              {title}
            </h2>
            {description && (
              <p className="text-xs text-[#64748B] mt-0.5">{description}</p>
            )}
          </div>
        </div>
        {badge && <div className="shrink-0">{badge}</div>}
      </div>
      <div className="p-5 sm:p-6">{children}</div>
    </section>
  );
}
