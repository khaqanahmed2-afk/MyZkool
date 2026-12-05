import React from "react";
import { Link } from "react-router-dom";
import { ArrowRight, HelpCircle } from "lucide-react";
import { MarketingPageShell } from "../../components/layout/MarketingPageShell";
import { FAQ } from "../../components/sections/FAQ";
import { FAQS } from "../../data/landingData";
import {
  PUBLIC_ROUTE_SEO_MAP,
  SITE_URL,
  buildStructuredDataGraphForRoute,
} from "../../data/seoConfig";

const ROUTE_SEO = PUBLIC_ROUTE_SEO_MAP["/faq"];

export default function FaqPage() {
  const structuredData = buildStructuredDataGraphForRoute("/faq", [
    {
      "@type": "FAQPage",
      "@id": `${SITE_URL}/faq#faq`,
      mainEntity: FAQS.map((faq) => ({
        "@type": "Question",
        name: faq.question,
        acceptedAnswer: {
          "@type": "Answer",
          text: faq.answer,
        },
      })),
    },
  ]);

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
          <section className="pt-12 pb-6 bg-gradient-to-b from-[#EFF6FF] to-white border-b border-[#E2E8F0]">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center max-w-3xl space-y-4">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-[#2563EB]/20 text-[#1D4ED8] text-xs font-bold uppercase tracking-wider">
                <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>MyZkool Help &amp; Answers</span>
              </div>
              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold font-heading text-[#0F172A] tracking-tight leading-tight">
                Frequently Asked Questions About MyZkool School ERP
              </h1>
              <p className="text-base sm:text-lg text-[#475569] leading-relaxed">
                Everything school principals, trustees, and office administrators ask about pricing,
                14-day trials, Razorpay fee settlements, Excel migration, WhatsApp alerts, and student
                data protection.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
                <Link
                  to="/demo"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold transition-colors"
                >
                  <span>Book a Free Demo</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
                <Link
                  to="/pricing"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0F172A] hover:text-[#2563EB]"
                >
                  <span>View Pricing Plans</span>
                </Link>
                <button
                  type="button"
                  onClick={() => onOpenDemo()}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#2563EB] hover:underline cursor-pointer"
                >
                  <span>Request Instant Callback</span>
                </button>
              </div>
            </div>
          </section>

          <FAQ />
        </>
      )}
    </MarketingPageShell>
  );
}
