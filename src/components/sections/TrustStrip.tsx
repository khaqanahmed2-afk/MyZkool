import React from "react";
import { ShieldCheck, Globe } from "lucide-react";
import { TRUST_CLAIMS } from "../../data/landingData";

export const TrustStrip: React.FC = () => {
  return (
    <section
      className="py-10 bg-white border-b border-[#E2E8F0] scroll-mt-20"
      id="indian-schools"
      aria-label="Platform Readiness for Indian Schools"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
          {TRUST_CLAIMS.map((claim) => {
            const Icon = claim.icon;
            return (
              <div
                key={claim.title}
                className="flex items-center gap-3.5 p-4 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] hover:border-[#2563EB]/30 transition-colors"
              >
                <div className="w-10 h-10 rounded-xl bg-white border border-[#E2E8F0] flex items-center justify-center text-[#2563EB] shrink-0 shadow-2xs">
                  <Icon className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#0F172A] leading-snug">
                    {claim.title}
                  </div>
                  <div className="text-xs text-[#64748B] mt-0.5">
                    {claim.detail}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Verified Indian School & Technical Stack Readiness Strip */}
        <div className="mt-6 pt-5 border-t border-[#F1F5F9] flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs text-[#475569]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[#0F172A] shrink-0 inline-flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-[#2563EB]" aria-hidden="true" />
              <span>Supported Indian Boards:</span>
            </span>
            {[
              "CBSE",
              "ICSE / ISC",
              "State Boards (UP, MP, MH, RJ, BR & more)",
            ].map((board) => (
              <span
                key={board}
                className="inline-flex items-center px-2.5 py-1 rounded-md bg-[#F8FAFC] border border-[#E2E8F0] text-[#0F172A] font-medium text-xs"
              >
                {board}
              </span>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 text-[#0F172A] font-medium">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
              <span>India Cloud Region &bull; Daily Backups &bull; 18% GST Compliant</span>
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};

export default TrustStrip;
