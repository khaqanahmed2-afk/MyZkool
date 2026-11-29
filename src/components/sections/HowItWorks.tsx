import React from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import {
  HOW_IT_WORKS_STEPS,
  ONBOARDING_SUPPORT_PILLARS,
} from "../../data/landingData";
import { Reveal } from "../common/Reveal";

export const HowItWorks: React.FC = () => {
  return (
    <section
      className="py-16 md:py-24 bg-[#F8FAFC] border-b border-[#E2E8F0] scroll-mt-20"
      id="how-it-works"
      aria-label="Onboarding, Migration and Support"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <Reveal>
          <div className="max-w-3xl mx-auto text-center">
            <div className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-white border border-[#BFDBFE] text-[#1D4ED8] text-xs font-bold tracking-wider uppercase mb-3.5">
              4-Step Guided Onboarding
            </div>
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold font-heading text-[#0F172A] tracking-tight">
              From Registration to Live School Workspace
            </h2>
            <p className="mt-3.5 text-base sm:text-lg text-[#475569]">
              Set up your school profile, classes, subscription trial, and public
              website in one continuous guided workflow.
            </p>
          </div>
        </Reveal>

        {/* 4-Step Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          {HOW_IT_WORKS_STEPS.map((step) => {
            const Icon = step.icon;
            return (
              <div
                key={step.number}
                className="bg-white rounded-2xl border border-[#E2E8F0] p-6 shadow-2xs hover:border-[#2563EB]/40 transition-colors flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-5">
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]">
                      {step.tag}
                    </span>
                    <span className="text-2xl font-extrabold font-heading text-[#64748B]">
                      {step.number}
                    </span>
                  </div>

                  <div className="w-11 h-11 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center text-[#2563EB] mb-4">
                    <Icon className="w-5 h-5" aria-hidden="true" />
                  </div>

                  <h3 className="text-base sm:text-lg font-bold font-heading text-[#0F172A] mb-2 leading-snug">
                    {step.title}
                  </h3>

                  <p className="text-sm text-[#475569] leading-relaxed">
                    {step.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Data Migration, Training & Support Strip */}
        <div
          id="onboarding-support"
          className="rounded-3xl bg-white border border-[#E2E8F0] p-6 sm:p-8 shadow-2xs scroll-mt-20"
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 mb-6 border-b border-[#E2E8F0]">
            <div>
              <h3 className="text-xl sm:text-2xl font-bold font-heading text-[#0F172A]">
                Data Migration, Staff Training &amp; Support
              </h3>
              <p className="text-xs sm:text-sm text-[#475569] mt-1">
                Hands-on onboarding help so your school office transitions cleanly
                from existing spreadsheets and manual registers.
              </p>
            </div>
            <Link
              to="/register"
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-xl shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] transition-colors shrink-0 self-start md:self-center"
            >
              <span>Start School Registration</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {ONBOARDING_SUPPORT_PILLARS.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] flex items-center justify-center text-[#2563EB] shrink-0 mt-0.5">
                    <Icon className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-[#0F172A]">
                      {item.title}
                    </h4>
                    <p className="text-xs text-[#475569] mt-1 leading-relaxed">
                      {item.desc}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};

export default HowItWorks;
