import React from "react";
import { Link } from "react-router-dom";
import { ArrowRight, MapPin } from "lucide-react";
import { MarketingPageShell } from "../../components/layout/MarketingPageShell";
import { ContactSection } from "../../components/sections/ContactSection";
import { BUSINESS_LEGAL_INFO } from "../../data/businessInfo";
import {
  PUBLIC_ROUTE_SEO_MAP,
  buildStructuredDataGraphForRoute,
} from "../../data/seoConfig";

const ROUTE_SEO = PUBLIC_ROUTE_SEO_MAP["/contact"];

export default function ContactPage() {
  const structuredData = buildStructuredDataGraphForRoute("/contact");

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
          <section className="py-12 md:py-16 bg-gradient-to-b from-[#EFF6FF] to-white border-b border-[#E2E8F0]">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="max-w-3xl space-y-4">
                <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-[#2563EB]/20 text-[#1D4ED8] text-xs font-bold uppercase tracking-wider">
                  <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Ayodhya &bull; Lucknow &bull; Pan-India Onboarding</span>
                </div>
                <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold font-heading text-[#0F172A] tracking-tight leading-tight">
                  Contact MyZkool for School ERP Demos &amp; Onboarding
                </h1>
                <p className="text-base sm:text-lg text-[#475569] leading-relaxed">
                  Headquartered in {BUSINESS_LEGAL_INFO.address}, we work closely with K-12
                  schools seeking reliable school ERP software in Lucknow, Ayodhya, Uttar Pradesh,
                  and across India. Reach our team on WhatsApp, phone, or email for a guided demo
                  and Excel register migration.
                </p>
                <div className="flex flex-wrap items-center gap-4 pt-2">
                  <button
                    type="button"
                    onClick={() => onOpenDemo()}
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold shadow-sm transition-colors cursor-pointer"
                  >
                    <span>Schedule Live Demo</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <Link
                    to="/pricing"
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#2563EB] hover:underline"
                  >
                    <span>Review Plan Pricing</span>
                  </Link>
                </div>
              </div>
            </div>
          </section>

          <ContactSection />
        </>
      )}
    </MarketingPageShell>
  );
}
