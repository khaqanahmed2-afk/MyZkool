import React from "react";
import { Link } from "react-router-dom";
import {
  Users,
  CreditCard,
  CalendarCheck,
  Globe,
  Bus,
  MessageSquare,
  GraduationCap,
  Briefcase,
  CheckCircle2,
  ArrowRight,
  Clock,
} from "lucide-react";
import { ASSETS } from "../../assets";
import { BrowserFrame } from "../common/BrowserFrame";
import { Reveal } from "../common/Reveal";

export interface ModuleDeepDivesProps {
  onOpenDemo: () => void;
}

export const ModuleDeepDives: React.FC<ModuleDeepDivesProps> = ({
  onOpenDemo,
}) => {
  return (
    <div className="bg-white border-b border-[#E2E8F0]">
      {/* 1. Student & Admission Management */}
      <section
        id="students-admissions"
        className="py-16 md:py-20 border-b border-[#E2E8F0] scroll-mt-20"
        aria-label="Student and Admission Management"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-5 space-y-5">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold uppercase tracking-wider">
                <Users className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Students &amp; Admissions &bull; Live</span>
              </div>

              <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold font-heading text-[#0F172A] leading-tight">
                Structured Admissions &amp; Complete Student Lifecycle
              </h2>

              <p className="text-sm sm:text-base text-[#475569] leading-relaxed">
                Manage enquiries, 9-step admissions, class promotions, Transfer
                Certificates, and QR-verified Student ID cards from one master
                record.
              </p>

              <ul className="space-y-2.5 text-xs sm:text-sm text-[#334155]">
                {[
                  "9-step guided admission wizard with guardian, documents & fee assignment",
                  "Bulk Excel student import to migrate existing class lists in minutes",
                  "Annual Promotion Pipeline, Transfer Certificate (TC) Register & ID Card Studio",
                  "Public QR verification on printed student ID cards for instant authenticity checks",
                ].map((pt) => (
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

            <div className="lg:col-span-7">
              <Reveal>
                <BrowserFrame
                  src={ASSETS.LANDING.STUDENT_MANAGEMENT}
                  mobileSrc={ASSETS.LANDING.STUDENT_MANAGEMENT_MOBILE}
                  alt="MyZkool Student Directory and 9-step New Student Admission wizard"
                  width={1024}
                  height={768}
                  url="app.myzkool.in/students"
                  badge="Student Lifecycle"
                />
              </Reveal>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Fee Management & Financial Reporting */}
      <section
        id="fee-management"
        className="py-16 md:py-20 bg-[#F8FAFC] border-b border-[#E2E8F0] scroll-mt-20"
        aria-label="Fee Management and Financial Reporting"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-7 order-2 lg:order-1">
              <Reveal>
                <BrowserFrame
                  src={ASSETS.LANDING.FEE_COUNTER}
                  mobileSrc={ASSETS.LANDING.FEE_COUNTER_MOBILE}
                  alt="MyZkool Fee Management dashboard with collection overview, overdue aging, and recent receipts"
                  width={1024}
                  height={576}
                  url="app.myzkool.in/control-panel/fees"
                  badge="INR & UPI Ready"
                />
              </Reveal>
            </div>

            <div className="lg:col-span-5 space-y-5 order-1 lg:order-2">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold uppercase tracking-wider">
                <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Fee Management &bull; Live</span>
              </div>

              <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold font-heading text-[#0F172A] leading-tight">
                Transparent Fee Collection, Counter Receipts &amp; Ledgers
              </h2>

              <p className="text-sm sm:text-base text-[#475569] leading-relaxed">
                Handle term structures, concessions, late fees, counter receipts,
                Day Close totals, and Razorpay UPI payment links with clean
                accounting reconciliation.
              </p>

              <ul className="space-y-2.5 text-xs sm:text-sm text-[#334155]">
                {[
                  "Custom Fee Heads, Terms, Structures, Concession Rules & Late Fee Rules",
                  "Bulk invoice generation, previous balance import & printable A4 receipts",
                  "Creator-checker Approvals for concessions/refunds, Cheque Register & Day Close",
                  "One-click online payment links supporting UPI, Debit/Credit Cards & NetBanking",
                ].map((pt) => (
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
          </div>
        </div>
      </section>

      {/* 3. Smart Attendance Management */}
      <section
        id="attendance-management"
        className="py-16 md:py-20 border-b border-[#E2E8F0] scroll-mt-20"
        aria-label="Smart Attendance Management"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-5 space-y-5">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold uppercase tracking-wider">
                <CalendarCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Smart Attendance &bull; Live</span>
              </div>

              <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold font-heading text-[#0F172A] leading-tight">
                Fast Daily Roll Call &amp; QR ID Card Attendance
              </h2>

              <p className="text-sm sm:text-base text-[#475569] leading-relaxed">
                Track Present, Absent, Late, and On Leave across every class and
                section with instant principal oversight and historical logs.
              </p>

              <ul className="space-y-2.5 text-xs sm:text-sm text-[#334155]">
                {[
                  "Class-wise attendance overview across Nursery through Class XII",
                  "Built-in QR ID Card Attendance mode using standard device cameras",
                  "Audited attendance history, correction permissions & exportable class reports",
                ].map((pt) => (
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

            <div className="lg:col-span-7">
              <Reveal>
                <BrowserFrame
                  src={ASSETS.LANDING.SMART_ROLL_CALL}
                  mobileSrc={ASSETS.LANDING.SMART_ROLL_CALL_MOBILE}
                  alt="MyZkool Attendance Dashboard showing class-wise attendance tracking and QR scanner launcher"
                  width={1024}
                  height={576}
                  url="app.myzkool.in/control-panel/attendance"
                  badge="Daily & QR Mode"
                />
              </Reveal>
            </div>
          </div>
        </div>
      </section>

      {/* 4. School Website Builder */}
      <section
        id="website-builder"
        className="py-16 md:py-20 bg-[#F8FAFC] border-b border-[#E2E8F0] scroll-mt-20"
        aria-label="School Website Builder"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-7 order-2 lg:order-1">
              <Reveal>
                <BrowserFrame
                  src={ASSETS.LANDING.SCHOOL_WEBSITE_CMS}
                  mobileSrc={ASSETS.LANDING.SCHOOL_WEBSITE_CMS_MOBILE}
                  alt="MyZkool School Website Content Editor with draft preview and published school site"
                  width={1024}
                  height={576}
                  url="app.myzkool.in/website-builder"
                  badge="Website CMS"
                />
              </Reveal>
            </div>

            <div className="lg:col-span-5 space-y-5 order-1 lg:order-2">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold uppercase tracking-wider">
                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                <span>School Website Builder &bull; Live</span>
              </div>

              <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold font-heading text-[#0F172A] leading-tight">
                Your Public School Website, Managed Without Web Agencies
              </h2>

              <p className="text-sm sm:text-base text-[#475569] leading-relaxed">
                Launch a clean school website on a dedicated{" "}
                <span className="font-semibold text-[#0F172A]">
                  yourschool.myzkool.in
                </span>{" "}
                subdomain or custom domain, synced directly with your school&apos;s
                admission enquiry desk.
              </p>

              <ul className="space-y-2.5 text-xs sm:text-sm text-[#334155]">
                {[
                  "Draft-mode Website Content Editor with instant live preview",
                  "Pages management, design themes, media library & school notices",
                  "Admission enquiries submitted by parents sync straight into your ERP",
                  "Built-in SEO metadata controls and website visitor analytics",
                ].map((pt) => (
                  <li key={pt} className="flex items-start gap-2.5">
                    <CheckCircle2
                      className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>

              <div className="pt-1 flex flex-wrap items-center gap-3">
                <Link
                  to="/register"
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-xl transition-colors"
                >
                  <span>Claim Your School Subdomain</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Transport (Pro) + Parent Communication & Planned Parent App */}
      <section
        id="transport-management"
        className="py-16 md:py-20 border-b border-[#E2E8F0] scroll-mt-20"
        aria-label="Transport Management and Parent Communication"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 sm:gap-8 items-stretch">
            {/* Transport Card */}
            <div className="rounded-3xl border border-[#E2E8F0] bg-[#F8FAFC] p-6 sm:p-8 flex flex-col justify-between">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold uppercase tracking-wider">
                    <Bus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Transport Management</span>
                  </span>
                  <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]">
                    Live in Pro Plan
                  </span>
                </div>

                <h3 className="text-xl sm:text-2xl font-bold font-heading text-[#0F172A]">
                  Vehicles, Routes, Bus Staff &amp; Transport Fee Zones
                </h3>

                <p className="text-sm text-[#475569] leading-relaxed">
                  Organize school buses, route stops, drivers and attendants,
                  distance-based transport fee slabs, bulk student transport
                  assignments, and yearly renewals linked directly to fee ledgers.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                  {[
                    { title: "Fleet & Vehicle Register", sub: "Bus capacities & vehicle records" },
                    { title: "Drivers & Attendants", sub: "Dedicated Transport Staff profiles" },
                    { title: "Route & Stop Builder", sub: "Pickup points & distance zones" },
                    { title: "Bulk Assign & Renewal", sub: "Direct fee invoice integration" },
                  ].map((box) => (
                    <div
                      key={box.title}
                      className="bg-white border border-[#E2E8F0] rounded-xl p-3.5"
                    >
                      <div className="text-xs font-bold text-[#0F172A]">
                        {box.title}
                      </div>
                      <div className="text-[11px] text-[#64748B] mt-0.5">
                        {box.sub}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-6 pt-4 border-t border-[#E2E8F0] flex items-center justify-between text-xs text-[#64748B]">
                <span>Included in Pro (up to 1,800 students)</span>
                <button
                  type="button"
                  onClick={onOpenDemo}
                  className="font-semibold text-[#2563EB] hover:underline cursor-pointer"
                >
                  Request Transport Demo &rarr;
                </button>
              </div>
            </div>

            {/* Parent Communication (Live) & Parent Portal (Planned) */}
            <div
              id="communication"
              className="rounded-3xl border border-[#E2E8F0] bg-[#EFF6FF]/60 p-6 sm:p-8 flex flex-col justify-between scroll-mt-20"
            >
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-6 items-center">
                <div className="sm:col-span-7 space-y-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold">
                      <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>WhatsApp Links &bull; Live</span>
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-[#E2E8F0] text-[#475569] text-[11px] font-semibold">
                      <Clock className="w-3 h-3" aria-hidden="true" />
                      <span>Parent App Planned</span>
                    </span>
                  </div>

                  <h3 className="text-xl sm:text-2xl font-bold font-heading text-[#0F172A]">
                    Parent Communication Today &amp; Upcoming Portal
                  </h3>

                  <p className="text-xs sm:text-sm text-[#475569] leading-relaxed">
                    <strong>Available now:</strong> Share dues reminders, OTP-verified
                    online payment links, digital receipts via WhatsApp,
                    and public notices on your school website without forcing app
                    downloads.
                  </p>

                  <p className="text-xs text-[#64748B] leading-relaxed">
                    <strong>On the roadmap:</strong> A dedicated logged-in Parent
                    &amp; Student Portal previewed alongside.
                  </p>
                </div>

                {/* Compact Mobile Preview Frame */}
                <div className="sm:col-span-5 flex flex-col items-center">
                  <div className="w-[175px] rounded-[28px] border-[5px] border-[#0F172A] bg-[#0F172A] shadow-lg overflow-hidden">
                    <img
                      src={ASSETS.LOGIN.MOBILE_SCREEN}
                      alt="Preview of upcoming MyZkool parent and student mobile portal interface"
                      width={449}
                      height={932}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-auto block object-cover"
                    />
                  </div>
                  <span className="mt-2 text-[10px] font-semibold text-[#64748B] text-center">
                    Roadmap Concept: Parent Mobile App
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 6. Examinations, Marks Entry & Report Cards (Staged Rollout) + Planned Staff HR */}
      <section
        id="academics"
        className="py-16 md:py-20 bg-[#F8FAFC] scroll-mt-20"
        aria-label="Examinations and Planned Academic Modules"
      >
        <div id="examinations" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 scroll-mt-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-5 space-y-5">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-bold uppercase tracking-wider">
                <GraduationCap className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Examinations &bull; In Staged Rollout</span>
              </div>

              <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold font-heading text-[#0F172A] leading-tight">
                Examinations, Marks Entry &amp; Report Cards Rollout
              </h2>

              <p className="text-sm sm:text-base text-[#475569] leading-relaxed">
                Alongside our live student, fee, attendance, website, and
                transport modules, MyZkool is rolling out structured term
                examinations, tabular marks entry, and printable report cards.
              </p>

              <div className="rounded-2xl bg-white border border-[#E2E8F0] p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[#0F172A]">
                  <Briefcase className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
                  <span>Note on Staff &amp; HR Management</span>
                </div>
                <p className="text-xs text-[#64748B] leading-relaxed">
                  Transport drivers and attendants are already live inside
                  Transport Management. Full faculty profiles, attendance, and
                  monthly payroll HR are planned on the upcoming roadmap.
                </p>
              </div>

              <button
                type="button"
                onClick={onOpenDemo}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-[#2563EB] bg-white border border-[#BFDBFE] hover:bg-[#EFF6FF] rounded-xl shadow-2xs transition-colors cursor-pointer"
              >
                <span>Ask About Rollout Schedule</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="lg:col-span-7">
              <Reveal>
                <BrowserFrame
                  src={ASSETS.LANDING.EXAMINATIONS_RESULTS}
                  mobileSrc={ASSETS.LANDING.EXAMINATIONS_RESULTS_MOBILE}
                  alt="Preview of MyZkool Examinations workspace showing unit tests, subject-wise marks entry, and report card downloads"
                  width={1024}
                  height={768}
                  url="app.myzkool.in/exams"
                  badge="Staged Rollout Preview"
                />
              </Reveal>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

export default ModuleDeepDives;
