import React, { useState, useEffect, lazy, Suspense } from "react";
import { Navbar } from "../components/layout/Navbar";
import { Hero } from "../components/sections/Hero";
import { TrustStrip } from "../components/sections/TrustStrip";
import { useLandingModals } from "../hooks/useLandingModals";
import { usePageMetadata } from "../hooks/usePageMetadata";
import { FAQS } from "../data/landingData";
import {
  PUBLIC_ROUTE_SEO_MAP,
  SITE_URL,
  buildStructuredDataGraphForRoute,
} from "../data/seoConfig";

// Lazy-load below-the-fold sections, modals, and AI advisor so Hero LCP & hydration stay fast
const LandingBelowFold = lazy(() =>
  import("../components/sections/LandingBelowFold").then((m) => ({
    default: m.LandingBelowFold,
  }))
);
const Footer = lazy(() =>
  import("../components/layout/Footer").then((m) => ({
    default: m.Footer,
  }))
);
const DemoModal = lazy(() =>
  import("../components/ui/DemoModal").then((m) => ({ default: m.DemoModal }))
);
const LoginModal = lazy(() =>
  import("../components/ui/LoginModal").then((m) => ({ default: m.LoginModal }))
);
const LegalModal = lazy(() =>
  import("../components/ui/LegalModal").then((m) => ({ default: m.LegalModal }))
);
const AiSchoolAdvisor = lazy(() =>
  import("../components/sections/AiSchoolAdvisor").then((m) => ({
    default: m.AiSchoolAdvisor,
  }))
);

export interface LandingPageProps {
  prerenderBelowFold?: React.ReactNode;
  prerenderFooter?: React.ReactNode;
}

const HOME_SEO = PUBLIC_ROUTE_SEO_MAP["/"];

export default function LandingPage({
  prerenderBelowFold,
  prerenderFooter,
}: LandingPageProps = {}) {
  const {
    isDemoModalOpen,
    isLoginModalOpen,
    isLegalModalOpen,
    activeLegalDoc,
    selectedPlanForDemo,
    handleOpenDemo,
    handleCloseDemo,
    handleOpenLegal,
    handleCloseLegal,
    handleOpenLogin,
    handleCloseLogin,
  } = useLandingModals();

  usePageMetadata({
    title: HOME_SEO.title,
    description: HOME_SEO.description,
    canonical: HOME_SEO.canonical,
    keywords: HOME_SEO.keywords,
    ogImage: `${SITE_URL}/assets/landing/og-preview.jpg`,
    structuredData: buildStructuredDataGraphForRoute("/", [
      {
        "@type": "FAQPage",
        "@id": `${SITE_URL}/#faq`,
        mainEntity: FAQS.map((faq) => ({
          "@type": "Question",
          name: faq.question,
          acceptedAnswer: {
            "@type": "Answer",
            text: faq.answer,
          },
        })),
      },
    ]),
  });

  // Delay mounting AI advisor until browser is idle after initial paint
  const [showAdvisor, setShowAdvisor] = useState(false);

  useEffect(() => {
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const id = win.requestIdleCallback
      ? win.requestIdleCallback(() => setShowAdvisor(true), { timeout: 3000 })
      : window.setTimeout(() => setShowAdvisor(true), 2000);
    return () => {
      if (win.requestIdleCallback && win.cancelIdleCallback) {
        win.cancelIdleCallback(id);
      } else {
        clearTimeout(id);
      }
    };
  }, []);

  return (
    <div className="min-h-screen bg-white text-[#0F172A] font-body selection:bg-[#EFF6FF] selection:text-[#2563EB]">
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

      <main id="main-content">
        <Hero onOpenDemo={() => handleOpenDemo()} />

        <TrustStrip />

        {prerenderBelowFold ? (
          prerenderBelowFold
        ) : (
          <Suspense fallback={null}>
            <LandingBelowFold onOpenDemo={handleOpenDemo} />
          </Suspense>
        )}
      </main>

      {prerenderFooter ? (
        <div className="below-fold-section">{prerenderFooter}</div>
      ) : (
        <Suspense fallback={null}>
          <div className="below-fold-section">
            <Footer onOpenLegal={handleOpenLegal} />
          </div>
        </Suspense>
      )}

      <Suspense fallback={null}>
        {isDemoModalOpen && (
          <DemoModal
            isOpen={isDemoModalOpen}
            onClose={handleCloseDemo}
            defaultPlan={selectedPlanForDemo}
            onOpenPrivacy={() => handleOpenLegal("privacy")}
          />
        )}

        {isLoginModalOpen && (
          <LoginModal
            isOpen={isLoginModalOpen}
            onClose={handleCloseLogin}
            onOpenDemo={() => handleOpenDemo()}
          />
        )}

        {isLegalModalOpen && (
          <LegalModal
            isOpen={isLegalModalOpen}
            initialDoc={activeLegalDoc}
            onClose={handleCloseLegal}
          />
        )}
      </Suspense>

      {showAdvisor && (
        <Suspense fallback={null}>
          <AiSchoolAdvisor />
        </Suspense>
      )}
    </div>
  );
}
