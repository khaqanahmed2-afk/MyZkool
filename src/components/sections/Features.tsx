import React from "react";
import { ArrowUpRight } from "lucide-react";
import { BENTO_MODULES, type BentoModule } from "../../data/landingData";
import { Reveal } from "../common/Reveal";

const STATUS_BADGE_STYLES: Record<BentoModule["status"], string> = {
  "Available Now": "bg-emerald-50 text-emerald-700 border-emerald-200",
  "Pro Plan": "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]",
  "In Rollout": "bg-indigo-50 text-indigo-700 border-indigo-200",
  Planned: "bg-slate-100 text-[#475569] border-[#E2E8F0]",
};

export const Features: React.FC = () => {
  const scrollToModule = (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
    const id = href.replace(/^#/, "");
    const el = document.getElementById(id);
    if (el) {
      e.preventDefault();
      el.scrollIntoView({ behavior: "smooth" });
      window.history.pushState(null, "", href);
    }
  };

  return (
    <section
      className="py-16 md:py-24 bg-[#F8FAFC] border-b border-[#E2E8F0] scroll-mt-20"
      id="features"
      aria-label="Complete ERP Module Overview"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="max-w-3xl mx-auto text-center mb-12 sm:mb-14">
            <div className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-white border border-[#BFDBFE] text-[#1D4ED8] text-xs font-bold tracking-wider uppercase mb-3.5">
              Complete ERP Overview
            </div>
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold font-heading text-[#0F172A] tracking-tight leading-tight">
              Every School Module Connected to One Ledger
            </h2>
            <p className="mt-3.5 text-base sm:text-lg text-[#475569] leading-relaxed max-w-2xl mx-auto">
              All core administrative workflows share a single student profile
              and permission model, with clear separation between live modules
              and upcoming roadmap releases.
            </p>
          </div>
        </Reveal>

        {/* Bento Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
          {BENTO_MODULES.map((mod) => {
            const Icon = mod.icon;
            const isWide = mod.span === "wide";
            return (
              <a
                key={mod.id}
                href={mod.href}
                onClick={(e) => scrollToModule(e, mod.href)}
                className={`group bg-white rounded-2xl border border-[#E2E8F0] p-6 shadow-2xs hover:shadow-md hover:border-[#2563EB]/40 transition-all flex flex-col justify-between ${
                  isWide ? "md:col-span-2" : "col-span-1"
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-4">
                    <div
                      className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${mod.iconBg}`}
                    >
                      <Icon
                        className={`w-5 h-5 ${mod.iconColor}`}
                        aria-hidden="true"
                      />
                    </div>
                    <span
                      className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                        STATUS_BADGE_STYLES[mod.status]
                      }`}
                    >
                      {mod.status}
                    </span>
                  </div>

                  <h3 className="text-base sm:text-lg font-bold font-heading text-[#0F172A] group-hover:text-[#2563EB] transition-colors">
                    {mod.title}
                  </h3>
                  <p className="text-xs font-semibold text-[#2563EB] mt-0.5 mb-2.5">
                    {mod.subtitle}
                  </p>
                  <p className="text-xs sm:text-sm text-[#475569] leading-relaxed">
                    {mod.description}
                  </p>
                </div>

                <div className="mt-5 pt-3 border-t border-[#F1F5F9] flex items-center justify-between text-xs font-semibold text-[#2563EB]">
                  <span>View module details</span>
                  <ArrowUpRight
                    className="w-4 h-4 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform"
                    aria-hidden="true"
                  />
                </div>
              </a>
            );
          })}
        </div>
      </div>
    </section>
  );
};

export default Features;
