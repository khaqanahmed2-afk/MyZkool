import React from "react";
import {
  GraduationCap,
  ClipboardCheck,
  Award,
  FileCheck2,
  ArrowRight,
} from "lucide-react";
import { ASSETS } from "../../assets";

export interface AcademicsShowcaseProps {
  onOpenDemo?: () => void;
}

const EXAM_CAPABILITIES = [
  {
    title: "Structured Examination Management",
    desc: "Organize Unit Tests, Half-Yearly, and Annual Examinations across classes with clear draft and published status tracking.",
    icon: GraduationCap,
    iconBg: "bg-blue-50 border-blue-100 text-[#2158E0]",
  },
  {
    title: "Subject-Wise Marks Entry",
    desc: "Enter student marks by class, section, and subject in a clean tabular register built for quick review and saving.",
    icon: ClipboardCheck,
    iconBg: "bg-emerald-50 border-emerald-100 text-emerald-700",
  },
  {
    title: "Grading & Result Compilation",
    desc: "Compile subject-wise totals and results cleanly across your configured school grading structure without manual spreadsheet errors.",
    icon: Award,
    iconBg: "bg-indigo-50 border-indigo-100 text-indigo-600",
  },
  {
    title: "Printable Report Cards",
    desc: "View and download student report cards per examination and section once results are published.",
    icon: FileCheck2,
    iconBg: "bg-amber-50 border-amber-100 text-amber-700",
  },
];

export const AcademicsShowcase: React.FC<AcademicsShowcaseProps> = ({
  onOpenDemo,
}) => {
  return (
    <section
      className="py-16 md:py-24 bg-[#F8FAFC] border-b border-[#E6EAF3] scroll-mt-20"
      id="academics"
      aria-label="Examinations and Results"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="max-w-3xl mx-auto text-center mb-12 sm:mb-14">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-[#2158E0]/20 text-[#2158E0] text-xs font-bold tracking-wider uppercase mb-3.5">
            <GraduationCap className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Examinations &amp; Results</span>
          </div>
          <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold font-heading text-[#0F172A] tracking-tight leading-tight">
            Examinations, Marks Entry, and Report Cards
          </h2>
          <p className="mt-3.5 text-base sm:text-lg text-[#5B6478] leading-relaxed max-w-2xl mx-auto">
            Manage term examinations, record subject-wise marks, and prepare
            clean student report cards in one structured workflow.
          </p>
        </div>

        {/* 2-Column Split: Capabilities Left + Authentic Examinations Screenshot Right */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          <div className="lg:col-span-5 space-y-6">
            <div className="space-y-4">
              {EXAM_CAPABILITIES.map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.title} className="flex items-start gap-3.5">
                    <div
                      className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${item.iconBg}`}
                    >
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-[#0F172A]">
                        {item.title}
                      </h3>
                      <p className="text-xs sm:text-sm text-[#5B6478] mt-1 leading-relaxed">
                        {item.desc}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            {onOpenDemo && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={onOpenDemo}
                  className="inline-flex items-center gap-2 px-6 py-3 text-xs sm:text-sm font-semibold text-[#2158E0] bg-white border border-[#2158E0]/30 hover:bg-blue-50 rounded-xl shadow-2xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2158E0] transition-colors cursor-pointer"
                >
                  <span>Book a Demo of Academic Workflows</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          <div className="lg:col-span-7">
            <div className="rounded-2xl sm:rounded-3xl border border-[#E6EAF3] bg-white p-3 sm:p-4 shadow-md shadow-[#141A2E]/5">
              <div className="rounded-xl sm:rounded-2xl overflow-hidden border border-[#E6EAF3] bg-[#F8FAFC]">
                <img
                  src={ASSETS.LANDING.EXAMINATIONS_RESULTS}
                  srcSet={`${ASSETS.LANDING.EXAMINATIONS_RESULTS_MOBILE} 640w, ${ASSETS.LANDING.EXAMINATIONS_RESULTS} 1024w`}
                  sizes="(max-width: 640px) 100vw, (max-width: 1024px) 92vw, 680px"
                  alt="MyZkool Examinations interface showing examination list, examination details, subject-wise marks entry, and report card downloads"
                  width={1024}
                  height={768}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-auto block object-cover"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default AcademicsShowcase;
