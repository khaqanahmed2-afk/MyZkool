import React from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Globe, CheckCircle2 } from "lucide-react";
import { MarketingPageShell } from "../../components/layout/MarketingPageShell";
import { WebsiteBuilderShowcase } from "../../components/sections/WebsiteBuilderShowcase";
import { SecuritySection } from "../../components/sections/SecuritySection";
import {
  PUBLIC_ROUTE_SEO_MAP,
  buildStructuredDataGraphForRoute,
} from "../../data/seoConfig";

const ROUTE_SEO = PUBLIC_ROUTE_SEO_MAP["/school-website-builder"];

const WEBSITE_CAPABILITIES = [
  {
    title: "Multi-Page CBSE & ICSE Structure",
    detail:
      "Manage Home, About Us, Principal Message, Academics, Mandatory Public Disclosure, Photo Gallery, Notices, and Contact pages.",
  },
  {
    title: "Direct Admission Enquiry Capture",
    detail:
      "Every online parent enquiry flows straight into your admissions inbox instead of getting lost in email threads.",
  },
  {
    title: "Subdomain & Custom Domain Hosting",
    detail:
      "Launch quickly on your school's .myzkool.in subdomain or connect your institution's own custom domain with SEO metadata controls.",
  },
  {
    title: "Mobile-Fast Performance & Media Library",
    detail:
      "Centralized image library with quota enforcement and clean mobile layouts designed for Indian parents on smartphones.",
  },
];

export default function WebsiteBuilderPage() {
  const structuredData = buildStructuredDataGraphForRoute("/school-website-builder");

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
                <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-[#2563EB]/20 text-[#1D4ED8] text-xs font-bold uppercase tracking-wider">
                  <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>School Website Builder India</span>
                </div>
                <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold font-heading text-[#0F172A] tracking-tight leading-tight">
                  Build &amp; Manage Your Official School Website Without Hiring an Agency
                </h1>
                <p className="text-base sm:text-lg text-[#475569] leading-relaxed">
                  Included inside MyZkool ERP, our School Website Builder empowers principals and
                  school administrators across India — including K-12 schools in Lucknow and
                  Ayodhya — to publish circulars, admission forms, galleries, and CBSE disclosure
                  pages in minutes.
                </p>
                <div className="flex flex-wrap items-center gap-4 pt-2">
                  <button
                    type="button"
                    onClick={() => onOpenDemo()}
                    className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold shadow-sm transition-colors cursor-pointer"
                  >
                    <span>Request Website Demo</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <Link
                    to="/pricing"
                    className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-white border border-[#E2E8F0] hover:border-[#2563EB] text-[#0F172A] text-sm font-semibold transition-colors"
                  >
                    <span>See Included Plans</span>
                  </Link>
                </div>
              </div>
            </div>
          </section>

          <WebsiteBuilderShowcase onOpenDemo={() => onOpenDemo()} />

          <section className="py-14 bg-[#F8FAFC] border-b border-[#E2E8F0]" aria-label="School CMS Highlights">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="max-w-2xl mb-10">
                <h2 className="text-2xl sm:text-3xl font-bold font-heading text-[#0F172A]">
                  Why Schools Choose an Integrated Website &amp; ERP Platform
                </h2>
                <p className="mt-2 text-sm sm:text-base text-[#475569]">
                  Avoid outdated static sites that need a developer for every circular or photo update.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {WEBSITE_CAPABILITIES.map((cap) => (
                  <div
                    key={cap.title}
                    className="bg-white rounded-2xl border border-[#E2E8F0] p-6 space-y-2 shadow-2xs"
                  >
                    <div className="flex items-center gap-2 text-[#0F172A] font-heading font-bold text-lg">
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" aria-hidden="true" />
                      <h3>{cap.title}</h3>
                    </div>
                    <p className="text-sm text-[#475569] leading-relaxed">{cap.detail}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <SecuritySection />
        </>
      )}
    </MarketingPageShell>
  );
}
