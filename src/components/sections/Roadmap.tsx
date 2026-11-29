import React from "react";
import { ROADMAP_ITEMS } from "../../data/landingData";
import { Reveal } from "../common/Reveal";

export const Roadmap: React.FC = () => {
  return (
    <section
      className="py-16 md:py-20 bg-white border-b border-[#E2E8F0] scroll-mt-20"
      id="roadmap"
      aria-label="Planned Capabilities and Product Roadmap"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="max-w-3xl mx-auto text-center mb-12">
            <div className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-slate-100 border border-[#E2E8F0] text-[#475569] text-xs font-bold tracking-wider uppercase mb-3.5">
              Product Roadmap
            </div>
            <h2 className="text-3xl sm:text-4xl font-bold font-heading text-[#0F172A] tracking-tight">
              Upcoming Capabilities &amp; Staged Rollouts
            </h2>
            <p className="mt-3 text-base text-[#475569]">
              To maintain complete transparency, these modules are separated
              from capabilities already live in your MyZkool admin workspace.
            </p>
          </div>
        </Reveal>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {ROADMAP_ITEMS.map((item) => {
            const Icon = item.icon;
            const isRollout = item.stage === "In Staged Rollout";
            return (
              <div
                key={item.title}
                className="p-5 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div className="w-9 h-9 rounded-xl bg-white border border-[#E2E8F0] flex items-center justify-center text-[#2563EB]">
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                        isRollout
                          ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                          : "bg-white text-[#475569] border-[#E2E8F0]"
                      }`}
                    >
                      {item.stage}
                    </span>
                  </div>
                  <h3 className="text-base font-bold font-heading text-[#0F172A] mb-1">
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
      </div>
    </section>
  );
};

export default Roadmap;
