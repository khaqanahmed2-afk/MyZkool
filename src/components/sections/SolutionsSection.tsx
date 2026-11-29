import React, { useState } from "react";
import { CheckCircle2, AlertTriangle, ArrowRight } from "lucide-react";
import { ASSETS } from "../../assets";
import {
  PROBLEM_SOLUTION_PAIRS,
  ROLE_SOLUTIONS,
  type RoleSolutionItem,
} from "../../data/landingData";
import { BrowserFrame } from "../common/BrowserFrame";
import { Reveal } from "../common/Reveal";

export interface SolutionsSectionProps {
  onOpenDemo?: () => void;
}

export const SolutionsSection: React.FC<SolutionsSectionProps> = ({
  onOpenDemo,
}) => {
  const [activeRole, setActiveRole] =
    useState<RoleSolutionItem["id"]>("principals");
  const currentRole =
    ROLE_SOLUTIONS.find((r) => r.id === activeRole) || ROLE_SOLUTIONS[0];

  return (
    <section
      className="py-16 md:py-24 bg-white border-b border-[#E2E8F0] scroll-mt-20"
      id="solutions"
      aria-label="School Challenges and MyZkool Solutions"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
        {/* Part 1: School Management Challenges -> MyZkool Solutions */}
        <div>
          <Reveal>
            <div className="max-w-3xl mx-auto text-center mb-10 sm:mb-12">
              <div className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-[#1D4ED8] text-xs font-bold tracking-wider uppercase mb-3.5">
                Problems Solved
              </div>
              <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold font-heading text-[#0F172A] tracking-tight leading-tight">
                Replace Paper Registers and Disconnected Tools
              </h2>
              <p className="mt-3.5 text-base sm:text-lg text-[#475569] leading-relaxed max-w-2xl mx-auto">
                Designed for schools without an internal IT department, MyZkool
                brings fragmented administrative work into one structured system.
              </p>
            </div>
          </Reveal>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
            {PROBLEM_SOLUTION_PAIRS.map((item) => (
              <div
                key={item.area}
                className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-5 sm:p-6 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB]">
                    {item.area}
                  </div>
                  <div className="flex items-start gap-2.5 text-xs sm:text-sm text-[#64748B]">
                    <AlertTriangle
                      className="w-4 h-4 text-amber-600 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div>
                      <span className="font-semibold text-[#0F172A]">
                        Without MyZkool:{" "}
                      </span>
                      {item.problem}
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5 text-xs sm:text-sm text-[#0F172A] bg-white border border-[#E2E8F0] rounded-xl p-3.5">
                    <CheckCircle2
                      className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div>
                      <span className="font-semibold text-[#2563EB]">
                        With MyZkool:{" "}
                      </span>
                      {item.solution}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Part 2: Role-Based Solutions + Operations Composite Screenshot */}
        <div
          id="philosophy"
          className="pt-8 border-t border-[#E2E8F0] grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center"
        >
          <div className="lg:col-span-5 space-y-5">
            <div className="inline-flex items-center px-3 py-1 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-[#1D4ED8] text-xs font-bold uppercase tracking-wider">
              Built for Every Role
            </div>

            <h3 className="text-2xl sm:text-3xl font-bold font-heading text-[#0F172A] leading-tight">
              Tailored Workflows for Owners, Principals &amp; Office Staff
            </h3>

            {/* Interactive Role Switcher */}
            <div
              role="tablist"
              aria-label="School stakeholder roles"
              className="flex flex-wrap gap-2"
            >
              {ROLE_SOLUTIONS.map((role) => {
                const selected = role.id === activeRole;
                return (
                  <button
                    key={role.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setActiveRole(role.id)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                      selected
                        ? "bg-[#2563EB] border-[#2563EB] text-white shadow-xs"
                        : "bg-[#F8FAFC] border-[#E2E8F0] text-[#475569] hover:text-[#0F172A] hover:border-[#CBD5E1]"
                    }`}
                  >
                    {role.role}
                  </button>
                );
              })}
            </div>

            {/* Active Role Benefit Card */}
            <div className="rounded-2xl border border-[#DBEAFE] bg-[#EFF6FF]/60 p-5 space-y-3">
              <div className="text-sm sm:text-base font-bold font-heading text-[#0F172A]">
                {currentRole.headline}
              </div>
              <ul className="space-y-2.5 text-xs sm:text-sm text-[#334155]">
                {currentRole.points.map((pt) => (
                  <li key={pt} className="flex items-start gap-2.5">
                    <CheckCircle2
                      className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </div>

            {onOpenDemo && (
              <button
                type="button"
                onClick={onOpenDemo}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors cursor-pointer"
              >
                <span>See Role-Based Access in a Demo</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="lg:col-span-7">
            <BrowserFrame
              src={ASSETS.LANDING.SCHOOL_OPERATIONS}
              mobileSrc={ASSETS.LANDING.SCHOOL_OPERATIONS_MOBILE}
              alt="MyZkool connected operations across Fee Management, Attendance Dashboard, and Communication workflows"
              width={1024}
              height={853}
              url="app.myzkool.in/workspace"
              badge="Connected Modules"
            />
          </div>
        </div>
      </div>
    </section>
  );
};

export default SolutionsSection;
