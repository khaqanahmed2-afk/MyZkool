import React from "react";
import { Link } from "react-router-dom";
import { ShieldCheck, ArrowRight, Scale } from "lucide-react";
import { SECURITY_PILLARS } from "../../data/landingData";
import { Reveal } from "../common/Reveal";

export const SecuritySection: React.FC = () => {
  return (
    <section
      id="security-privacy"
      className="py-16 md:py-24 bg-white border-b border-[#E2E8F0] scroll-mt-20"
      aria-label="Security, Privacy and Data Protection"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="max-w-3xl mx-auto text-center mb-12">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-[#1D4ED8] text-xs font-bold tracking-wider uppercase mb-3.5">
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Security &amp; Data Protection</span>
            </div>
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold font-heading text-[#0F172A] tracking-tight leading-tight">
              Responsible Student Data Governance Built In
            </h2>
            <p className="mt-3.5 text-base sm:text-lg text-[#475569] leading-relaxed">
              Every security guarantee listed here reflects MyZkool&apos;s actual
              cloud architecture and published privacy policies for Indian schools.
            </p>
          </div>
        </Reveal>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          {SECURITY_PILLARS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-6 flex flex-col justify-between hover:border-[#2563EB]/35 transition-colors"
              >
                <div>
                  <div className="w-10 h-10 rounded-xl bg-white border border-[#E2E8F0] flex items-center justify-center text-[#2563EB] mb-4 shadow-2xs">
                    <Icon className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <h3 className="text-base font-bold font-heading text-[#0F172A] mb-2">
                    {item.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-[#475569] leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Policy Transparency Footer Strip */}
        <div className="mt-8 rounded-2xl border border-[#DBEAFE] bg-[#EFF6FF]/70 p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white border border-[#BFDBFE] flex items-center justify-center text-[#2563EB] shrink-0">
              <Scale className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <div className="text-sm font-bold text-[#0F172A]">
                Published Privacy, Refund &amp; Grievance Policies
              </div>
              <p className="text-xs text-[#475569] mt-0.5">
                Effective 29 November 2026 &bull; Grievance Officer: Zuber Ahmad (48-hour acknowledgement target)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs font-semibold">
            <Link
              to="/privacy-policy"
              className="px-3.5 py-2 rounded-lg bg-white border border-[#E2E8F0] text-[#0F172A] hover:border-[#2563EB] hover:text-[#2563EB] transition-colors"
            >
              Privacy Policy
            </Link>
            <Link
              to="/terms-of-service"
              className="px-3.5 py-2 rounded-lg bg-white border border-[#E2E8F0] text-[#0F172A] hover:border-[#2563EB] hover:text-[#2563EB] transition-colors"
            >
              Terms
            </Link>
            <Link
              to="/grievance-officer"
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] transition-colors"
            >
              <span>Grievance Officer</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
};

export default SecuritySection;
