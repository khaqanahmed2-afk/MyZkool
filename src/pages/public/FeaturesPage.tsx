import React from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { MarketingPageShell } from "../../components/layout/MarketingPageShell";
import { Features } from "../../components/sections/Features";
import { ModuleDeepDives } from "../../components/sections/ModuleDeepDives";
import { HowItWorks } from "../../components/sections/HowItWorks";
import {
  PUBLIC_ROUTE_SEO_MAP,
  buildStructuredDataGraphForRoute,
} from "../../data/seoConfig";

const ROUTE_SEO = PUBLIC_ROUTE_SEO_MAP["/features"];

export default function FeaturesPage() {
  const structuredData = buildStructuredDataGraphForRoute("/features");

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
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="max-w-3xl space-y-5">
                <div className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-white border border-[#2563EB]/20 text-[#1D4ED8] text-xs font-bold uppercase tracking-wider">
                  MyZkool ERP Modules
                </div>
                <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold font-heading text-[#0F172A] tracking-tight leading-tight">
                  School Management Software in India Built for Daily Campus Operations
                </h1>
                <p className="text-base sm:text-lg text-[#475569] leading-relaxed">
                  Unify your student directory, 9-step online admissions, school fee management
                  software with Razorpay UPI links, attendance roll call, transport routes, and
                  your official website inside one cloud platform — trusted for schools in
                  Lucknow, Ayodhya, Uttar Pradesh, and across India.
                </p>
                <div className="flex flex-wrap items-center gap-4 pt-2">
                  <button
                    type="button"
                    onClick={() => onOpenDemo()}
                    className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold shadow-sm transition-colors cursor-pointer"
                  >
                    <span>Book a Free Demo</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <Link
                    to="/pricing"
                    className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-white border border-[#E2E8F0] hover:border-[#2563EB] text-[#0F172A] text-sm font-semibold transition-colors"
                  >
                    <span>View Transparent Pricing</span>
                  </Link>
                  <Link
                    to="/school-website-builder"
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#2563EB] hover:underline"
                  >
                    <span>Explore School Website Builder India</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </Link>
                </div>
                <div className="flex flex-wrap gap-x-6 gap-y-2 pt-2 text-xs sm:text-sm text-[#475569]">
                  {[
                    "Zero IT department required",
                    "Multi-tenant school isolation",
                    "WhatsApp parent reminders included",
                  ].map((item) => (
                    <span key={item} className="inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                      <span>{item}</span>
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </section>

          <Features />
          <ModuleDeepDives onOpenDemo={() => onOpenDemo()} />
          <HowItWorks />
        </>
      )}
    </MarketingPageShell>
  );
}
