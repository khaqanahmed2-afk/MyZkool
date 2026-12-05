import React from "react";
import { Link } from "react-router-dom";
import { Calendar, CheckCircle2, ArrowRight, ShieldCheck, Clock } from "lucide-react";
import { MarketingPageShell } from "../../components/layout/MarketingPageShell";
import { ContactSection } from "../../components/sections/ContactSection";
import { HowItWorks } from "../../components/sections/HowItWorks";
import { BUSINESS_LEGAL_INFO } from "../../data/businessInfo";
import {
  PUBLIC_ROUTE_SEO_MAP,
  buildStructuredDataGraphForRoute,
} from "../../data/seoConfig";

const ROUTE_SEO = PUBLIC_ROUTE_SEO_MAP["/demo"];

const DEMO_HIGHLIGHTS = [
  "Live walkthrough of Admissions, Student Directory, and QR ID Cards",
  "Demonstration of School Fee Management, Concessions, and Razorpay UPI Links",
  "Preview of Attendance Roll Call, Transport Routes, and WhatsApp Parent Notices",
  "Live tour of the School Website Builder CMS and custom subdomain setup",
];

export default function BookDemoPage() {
  const structuredData = buildStructuredDataGraphForRoute("/demo");

  return (
    <MarketingPageShell
      title={ROUTE_SEO.title}
      description={ROUTE_SEO.description}
      canonical={ROUTE_SEO.canonical}
      keywords={ROUTE_SEO.keywords}
      breadcrumbs={ROUTE_SEO.breadcrumbs}
      structuredData={structuredData}
    >
      {({ onOpenDemo }) => (
        <>
          <section className="py-12 md:py-16 bg-gradient-to-b from-[#EFF6FF] via-[#F8FAFF] to-white border-b border-[#E2E8F0]">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
              <div className="lg:col-span-7 space-y-5">
                <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-[#2563EB]/20 text-[#1D4ED8] text-xs font-bold uppercase tracking-wider">
                  <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>14-Day Free Trial &bull; Zero Setup Fee</span>
                </div>
                <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold font-heading text-[#0F172A] tracking-tight leading-tight">
                  Book a Free Demo of MyZkool ERP &amp; School Website Builder
                </h1>
                <p className="text-base sm:text-lg text-[#475569] leading-relaxed max-w-2xl">
                  See how K-12 schools across India — including institutions in Lucknow, Ayodhya,
                  and Uttar Pradesh — manage admissions, school fee collection, attendance,
                  transport, and official school websites from one cloud workspace.
                </p>

                <ul className="space-y-2.5 text-sm text-[#334155] pt-1">
                  {DEMO_HIGHLIGHTS.map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>

                <div className="flex flex-wrap items-center gap-4 pt-2">
                  <button
                    type="button"
                    onClick={() => onOpenDemo()}
                    className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold shadow-sm transition-colors cursor-pointer"
                  >
                    <span>Schedule Live Demo Now</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <Link
                    to="/pricing"
                    className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-white border border-[#E2E8F0] hover:border-[#2563EB] text-[#0F172A] text-sm font-semibold transition-colors"
                  >
                    <span>Compare Plans (From ₹999/mo)</span>
                  </Link>
                </div>
              </div>

              <div className="lg:col-span-5 bg-white rounded-2xl border border-[#E2E8F0] p-6 sm:p-7 shadow-sm space-y-4">
                <h2 className="font-heading font-bold text-lg text-[#0F172A]">
                  What Happens After You Request a Demo
                </h2>
                <div className="space-y-3 text-sm text-[#475569]">
                  <p>
                    1. Our onboarding specialist schedules a 20-minute screen-share tailored to your
                    school&apos;s student strength and fee structure.
                  </p>
                  <p>
                    2. We review Excel register import requirements and configure your{" "}
                    <span className="font-medium text-[#0F172A]">school subdomain</span> during
                    your 14-day trial.
                  </p>
                  <p className="flex items-center gap-2 text-xs text-[#64748B] pt-2 border-t border-[#F1F5F9]">
                    <Clock className="w-4 h-4 text-[#2563EB] shrink-0" aria-hidden="true" />
                    <span>Support hours: {BUSINESS_LEGAL_INFO.workingHoursShort}</span>
                  </p>
                  <p className="flex items-center gap-2 text-xs text-[#64748B]">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                    <span>Multi-tenant isolation &bull; No credit card needed for trial</span>
                  </p>
                </div>
              </div>
            </div>
          </section>

          <HowItWorks />
          <ContactSection />
        </>
      )}
    </MarketingPageShell>
  );
}
