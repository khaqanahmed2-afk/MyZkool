import React from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { MarketingPageShell } from "../../components/layout/MarketingPageShell";
import { Pricing } from "../../components/sections/Pricing";
import { FAQ } from "../../components/sections/FAQ";
import {
  PUBLIC_ROUTE_SEO_MAP,
  buildStructuredDataGraphForRoute,
} from "../../data/seoConfig";

const ROUTE_SEO = PUBLIC_ROUTE_SEO_MAP["/pricing"];

export default function PricingPage() {
  const structuredData = buildStructuredDataGraphForRoute("/pricing");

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
          <section className="pt-12 pb-6 bg-gradient-to-b from-[#EFF6FF] to-[#F8FAFC]">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center max-w-3xl space-y-4">
              <div className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-white border border-[#2563EB]/20 text-[#1D4ED8] text-xs font-bold uppercase tracking-wider">
                Affordable School ERP Pricing
              </div>
              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold font-heading text-[#0F172A] tracking-tight leading-tight">
                Affordable School Management ERP &amp; Website Plans for Indian Schools
              </h1>
              <p className="text-base sm:text-lg text-[#475569] leading-relaxed">
                Start with a 14-day free trial and zero setup charges. Every plan includes your
                official school website, student admissions, school fee management software, and
                guided Excel onboarding.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
                <Link
                  to="/features"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#2563EB] hover:underline"
                >
                  <span>Compare All ERP Modules</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
                <span className="text-slate-300" aria-hidden="true">&bull;</span>
                <Link
                  to="/contact"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0F172A] hover:text-[#2563EB]"
                >
                  <span>Need a Custom Multi-Branch Quote?</span>
                </Link>
              </div>
            </div>
          </section>

          <Pricing onOpenDemo={onOpenDemo} />
          <FAQ />
        </>
      )}
    </MarketingPageShell>
  );
}
