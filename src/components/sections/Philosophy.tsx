import React from "react";
import { ShieldCheck, FileSpreadsheet } from "lucide-react";
import { ASSETS } from "../../assets";

export const Philosophy: React.FC = () => {
  return (
    <section
      className="py-16 md:py-24 bg-white border-b border-[#E6EAF3] scroll-mt-20"
      id="philosophy"
      aria-label="Why MyZkool"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
          {/* Left Column: Supporting Copy */}
          <div className="lg:col-span-5 space-y-6">
            <div className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-blue-50 border border-blue-100 text-[#2158E0] text-xs font-bold tracking-wider uppercase">
              Why MyZkool
            </div>

            <h2 className="text-3xl sm:text-4xl lg:text-[2.65rem] font-bold font-heading text-[#141A2E] leading-tight">
              Built for Schools Without an IT Team
            </h2>

            <p className="text-base sm:text-[17px] text-[#5B6478] leading-relaxed">
              Most school software assumes dedicated technical staff. MyZkool is
              designed for schools with a busy administrative office, helping
              principals, clerks, and teachers manage students, fees, and
              attendance from one straightforward workspace.
            </p>

            <div className="pt-1 space-y-4">
              <div className="flex items-start gap-3.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 shrink-0 mt-0.5">
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#141A2E]">
                    Guided Onboarding &amp; Role-Based Access
                  </h3>
                  <p className="text-xs sm:text-sm text-[#5B6478] mt-0.5 leading-relaxed">
                    Configure your school profile, academic year, classes, and
                    fee structures step by step with dedicated onboarding
                    support.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5">
                <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-[#2158E0] shrink-0 mt-0.5">
                  <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#141A2E]">
                    Bulk Student Import from Excel
                  </h3>
                  <p className="text-xs sm:text-sm text-[#5B6478] mt-0.5 leading-relaxed">
                    Bring existing student directories and opening fee balances
                    into MyZkool quickly using structured Excel import tools.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Authentic School Operations Screenshot */}
          <div className="lg:col-span-7">
            <div className="rounded-2xl sm:rounded-3xl border border-[#E6EAF3] bg-[#F8FAFC] p-3 sm:p-4 shadow-md shadow-[#141A2E]/5">
              <div className="rounded-xl sm:rounded-2xl overflow-hidden border border-[#E6EAF3] bg-white">
                <img
                  src={ASSETS.LANDING.SCHOOL_OPERATIONS}
                  srcSet={`${ASSETS.LANDING.SCHOOL_OPERATIONS_MOBILE} 640w, ${ASSETS.LANDING.SCHOOL_OPERATIONS} 1024w`}
                  sizes="(max-width: 640px) 100vw, (max-width: 1024px) 92vw, 680px"
                  alt="MyZkool unified school operations across Fee Management, Attendance Dashboard, and parent communication"
                  width={1024}
                  height={853}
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

export default Philosophy;
