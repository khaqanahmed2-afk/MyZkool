import React, { useEffect, useState, lazy, Suspense } from "react";
import { Link } from "react-router-dom";
import {
  Calendar,
  ChevronDown,
  Mail,
  MapPin,
  Phone,
  Clock,
  Globe,
  ArrowLeft,
} from "lucide-react";
import { Navbar } from "../layout/Navbar";
import { Footer } from "../layout/Footer";
import { useLandingModals } from "../../hooks/useLandingModals";
import { usePageMetadata } from "../../hooks/usePageMetadata";
import {
  ALL_LEGAL_POLICIES,
  BUSINESS_LEGAL_INFO,
  type LegalPolicyDocument,
} from "../../data/legalPolicies";

const DemoModal = lazy(() =>
  import("../ui/DemoModal").then((m) => ({ default: m.DemoModal }))
);
const LoginModal = lazy(() =>
  import("../ui/LoginModal").then((m) => ({ default: m.LoginModal }))
);

interface LegalDocumentLayoutProps {
  policy: LegalPolicyDocument;
}

/**
 * Renders inline text with clickable email, phone, and website links.
 */
function renderRichText(text: string): React.ReactNode {
  const tokenRegex =
    /(myzkool\.official@gmail\.com|\+91\s?9555954854|https:\/\/myzkool\.in)/g;
  const parts = text.split(tokenRegex);

  return parts.map((part, idx) => {
    if (part === "myzkool.official@gmail.com") {
      return (
        <a
          key={idx}
          href={BUSINESS_LEGAL_INFO.emailHref}
          className="text-[#2158E0] font-medium hover:underline break-all"
        >
          {part}
        </a>
      );
    }
    if (/^\+91\s?9555954854$/.test(part)) {
      return (
        <a
          key={idx}
          href={BUSINESS_LEGAL_INFO.phoneHref}
          className="text-[#2158E0] font-medium hover:underline whitespace-nowrap"
        >
          {part}
        </a>
      );
    }
    if (part === "https://myzkool.in") {
      return (
        <a
          key={idx}
          href={BUSINESS_LEGAL_INFO.website}
          className="text-[#2158E0] font-medium hover:underline break-all"
        >
          {part}
        </a>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function OfficialContactCard() {
  return (
    <div className="mt-4 rounded-2xl border border-[#E6EAF3] bg-[#F8FAFF] p-5 sm:p-6 space-y-3 text-sm text-[#141A2E]">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
        <div>
          <span className="text-[#5B6478] block text-xs">Business Name</span>
          <span className="font-semibold">{BUSINESS_LEGAL_INFO.businessName}</span>
        </div>
        <div>
          <span className="text-[#5B6478] block text-xs">
            Proprietor &amp; Grievance Officer
          </span>
          <span className="font-semibold">
            {BUSINESS_LEGAL_INFO.legalProprietor} ({BUSINESS_LEGAL_INFO.businessStructure},{" "}
            {BUSINESS_LEGAL_INFO.registration})
          </span>
        </div>
      </div>

      <div className="pt-3 border-t border-[#E6EAF3] space-y-2.5 text-xs sm:text-sm text-[#475569]">
        <div className="flex items-start gap-2.5">
          <MapPin className="w-4 h-4 text-[#2158E0] shrink-0 mt-0.5" aria-hidden="true" />
          <span>{BUSINESS_LEGAL_INFO.address}</span>
        </div>
        <div className="flex items-center gap-2.5">
          <Globe className="w-4 h-4 text-[#2158E0] shrink-0" aria-hidden="true" />
          <a
            href={BUSINESS_LEGAL_INFO.website}
            className="text-[#2158E0] font-medium hover:underline"
          >
            {BUSINESS_LEGAL_INFO.website}
          </a>
        </div>
        <div className="flex items-center gap-2.5">
          <Mail className="w-4 h-4 text-[#2158E0] shrink-0" aria-hidden="true" />
          <a
            href={BUSINESS_LEGAL_INFO.emailHref}
            className="text-[#2158E0] font-medium hover:underline break-all"
          >
            {BUSINESS_LEGAL_INFO.email}
          </a>
        </div>
        <div className="flex items-center gap-2.5">
          <Phone className="w-4 h-4 text-[#2158E0] shrink-0" aria-hidden="true" />
          <a
            href={BUSINESS_LEGAL_INFO.phoneHref}
            className="text-[#2158E0] font-medium hover:underline"
          >
            {BUSINESS_LEGAL_INFO.phoneDisplay}
          </a>
        </div>
        <div className="flex items-start gap-2.5">
          <Clock className="w-4 h-4 text-[#2158E0] shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Working Days: {BUSINESS_LEGAL_INFO.workingDays} • Working Hours:{" "}
            {BUSINESS_LEGAL_INFO.workingHours} (Weekly Holiday:{" "}
            {BUSINESS_LEGAL_INFO.weeklyHoliday})
          </span>
        </div>
      </div>
    </div>
  );
}

export const LegalDocumentLayout: React.FC<LegalDocumentLayoutProps> = ({
  policy,
}) => {
  const {
    isDemoModalOpen,
    isLoginModalOpen,
    handleOpenDemo,
    handleCloseDemo,
    handleOpenLogin,
    handleCloseLogin,
  } = useLandingModals();

  const [activeSectionId, setActiveSectionId] = useState<string>(
    policy.sections[0]?.id || ""
  );

  const canonicalUrl = `https://myzkool.in${policy.route}`;

  usePageMetadata({
    title: policy.seoTitle,
    description: policy.seoDescription,
    canonical: canonicalUrl,
    ogImage: "https://myzkool.in/assets/landing/og-preview.jpg",
    structuredData: {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: policy.title,
      description: policy.seoDescription,
      url: canonicalUrl,
      publisher: {
        "@type": "Organization",
        name: BUSINESS_LEGAL_INFO.businessName,
        url: BUSINESS_LEGAL_INFO.website,
      },
      breadcrumb: {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Home",
            item: "https://myzkool.in/",
          },
          {
            "@type": "ListItem",
            position: 2,
            name: policy.title,
            item: canonicalUrl,
          },
        ],
      },
    },
  });

  useEffect(() => {
    window.scrollTo(0, 0);
    setActiveSectionId(policy.sections[0]?.id || "");
  }, [policy.slug, policy.sections]);

  return (
    <div className="min-h-screen bg-white text-[#141A2E] font-body selection:bg-blue-100 selection:text-[#2158E0] flex flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-[#2563EB] focus:text-white focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        Skip to main content
      </a>
      <Navbar
        onOpenDemo={() => handleOpenDemo()}
        onOpenLogin={handleOpenLogin}
      />

      <main id="main-content" className="flex-1">
        {/* Pastel-blue Hero Header */}
        <section className="bg-[#F8FAFF] border-b border-[#E6EAF3] py-10 sm:py-14">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="mb-5">
              <Link
                to="/"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5B6478] hover:text-[#2158E0] transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Back to Homepage</span>
              </Link>
            </div>

            <div className="max-w-3xl space-y-4">
              <div className="inline-flex items-center px-3 py-1 rounded-full bg-white border border-[#2158E0]/20 text-[#2158E0] text-xs font-bold tracking-wider uppercase">
                Legal &amp; Trust
              </div>

              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold font-heading text-[#0F172A] tracking-tight">
                {policy.title}
              </h1>

              <p className="text-sm sm:text-base text-[#475569] leading-relaxed">
                {policy.introNote}
              </p>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1 text-xs sm:text-sm text-[#5B6478]">
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-[#2158E0]" aria-hidden="true" />
                  <span>
                    <strong className="text-[#141A2E]">Effective Date:</strong>{" "}
                    {policy.effectiveDate}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-[#2158E0]" aria-hidden="true" />
                  <span>
                    <strong className="text-[#141A2E]">Last Updated:</strong>{" "}
                    {policy.lastUpdated}
                  </span>
                </span>
              </div>
            </div>

            {/* Cross-navigation between the four legal policies */}
            <nav
              aria-label="Legal policies"
              className="mt-8 flex flex-wrap gap-2"
            >
              {ALL_LEGAL_POLICIES.map((doc) => {
                const isActive = doc.slug === policy.slug;
                return (
                  <Link
                    key={doc.slug}
                    to={doc.route}
                    aria-current={isActive ? "page" : undefined}
                    className={`px-4 py-2 rounded-full text-xs sm:text-sm font-semibold border transition-colors ${
                      isActive
                        ? "bg-[#2158E0] text-white border-[#2158E0]"
                        : "bg-white text-[#475569] border-[#E6EAF3] hover:border-[#2158E0]/40 hover:text-[#2158E0]"
                    }`}
                  >
                    {doc.title}
                  </Link>
                );
              })}
            </nav>
          </div>
        </section>

        {/* Main Content + Desktop Table of Contents */}
        <section className="py-10 sm:py-14 bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
              {/* Mobile Table of Contents */}
              <div className="lg:hidden">
                <details className="rounded-2xl border border-[#E6EAF3] bg-[#F8FAFC] p-4">
                  <summary className="flex items-center justify-between text-sm font-bold text-[#141A2E] cursor-pointer list-none">
                    <span>Table of Contents</span>
                    <ChevronDown className="w-4 h-4 text-[#5B6478]" aria-hidden="true" />
                  </summary>
                  <nav aria-label="Mobile table of contents" className="mt-3 pt-3 border-t border-[#E6EAF3]">
                    <ul className="space-y-2 text-xs">
                      {policy.sections.map((section) => (
                        <li key={section.id}>
                          <a
                            href={`#${section.id}`}
                            onClick={() => setActiveSectionId(section.id)}
                            className="block py-1 text-[#475569] hover:text-[#2158E0] font-medium"
                          >
                            {section.heading}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </nav>
                </details>
              </div>

              {/* Desktop Sticky Table of Contents */}
              <aside className="hidden lg:block lg:col-span-4 xl:col-span-3 sticky top-24">
                <div className="rounded-2xl border border-[#E6EAF3] bg-[#F8FAFC] p-5">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[#5B6478] mb-3.5">
                    On This Page
                  </h2>
                  <nav aria-label="Table of contents">
                    <ul className="space-y-1.5 text-xs sm:text-[13px]">
                      {policy.sections.map((section) => {
                        const isActive = activeSectionId === section.id;
                        return (
                          <li key={section.id}>
                            <a
                              href={`#${section.id}`}
                              onClick={() => setActiveSectionId(section.id)}
                              className={`block px-2.5 py-1.5 rounded-lg transition-colors leading-snug ${
                                isActive
                                  ? "bg-white text-[#2158E0] font-semibold border border-[#E6EAF3] shadow-2xs"
                                  : "text-[#475569] hover:text-[#2158E0] hover:bg-white/70"
                              }`}
                            >
                              {section.heading}
                            </a>
                          </li>
                        );
                      })}
                    </ul>
                  </nav>
                </div>
              </aside>

              {/* Policy Sections */}
              <article className="lg:col-span-8 xl:col-span-9 max-w-none space-y-8">
                {policy.sections.map((section) => (
                  <section
                    key={section.id}
                    id={section.id}
                    className="scroll-mt-24 pb-8 border-b border-[#E6EAF3] last:border-b-0 last:pb-0"
                  >
                    <h2 className="text-xl sm:text-2xl font-bold font-heading text-[#0F172A] mb-3">
                      {section.heading}
                    </h2>

                    {section.paragraphs?.map((p, idx) => (
                      <p
                        key={idx}
                        className="text-sm sm:text-[15px] text-[#475569] leading-relaxed mb-3 last:mb-0"
                      >
                        {renderRichText(p)}
                      </p>
                    ))}

                    {section.bullets && section.bullets.length > 0 && (
                      <ul className="mt-3 space-y-2 list-disc pl-5 text-sm sm:text-[15px] text-[#475569] leading-relaxed">
                        {section.bullets.map((bullet, bIdx) => (
                          <li key={bIdx}>{renderRichText(bullet)}</li>
                        ))}
                      </ul>
                    )}

                    {section.subsections && (
                      <div className="mt-5 space-y-6">
                        {section.subsections.map((sub) => (
                          <div
                            key={sub.id}
                            id={sub.id}
                            className="scroll-mt-24 pl-4 border-l-2 border-[#D8E4F8]"
                          >
                            <h3 className="text-base sm:text-lg font-bold font-heading text-[#141A2E] mb-2">
                              {sub.heading}
                            </h3>
                            {sub.paragraphs?.map((p, pIdx) => (
                              <p
                                key={pIdx}
                                className="text-sm sm:text-[15px] text-[#475569] leading-relaxed mb-2.5 last:mb-0"
                              >
                                {renderRichText(p)}
                              </p>
                            ))}
                            {sub.bullets && sub.bullets.length > 0 && (
                              <ul className="mt-2 space-y-1.5 list-disc pl-5 text-sm sm:text-[15px] text-[#475569] leading-relaxed">
                                {sub.bullets.map((b, bIdx) => (
                                  <li key={bIdx}>{renderRichText(b)}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {section.contactCard && <OfficialContactCard />}
                  </section>
                ))}
              </article>
            </div>
          </div>
        </section>
      </main>

      <Footer />

      <Suspense fallback={null}>
        {isDemoModalOpen && (
          <DemoModal
            isOpen={isDemoModalOpen}
            onClose={handleCloseDemo}
          />
        )}
        {isLoginModalOpen && (
          <LoginModal
            isOpen={isLoginModalOpen}
            onClose={handleCloseLogin}
            onOpenDemo={() => handleOpenDemo()}
          />
        )}
      </Suspense>
    </div>
  );
};

export default LegalDocumentLayout;
