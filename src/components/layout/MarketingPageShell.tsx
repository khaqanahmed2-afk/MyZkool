import React, { lazy, Suspense } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Home } from "lucide-react";
import { Navbar } from "./Navbar";
import { Footer } from "./Footer";
import { useLandingModals } from "../../hooks/useLandingModals";
import { usePageMetadata } from "../../hooks/usePageMetadata";
import type { BreadcrumbItem } from "../../data/seoConfig";

const DemoModal = lazy(() =>
  import("../ui/DemoModal").then((m) => ({ default: m.DemoModal }))
);
const LoginModal = lazy(() =>
  import("../ui/LoginModal").then((m) => ({ default: m.LoginModal }))
);
const LegalModal = lazy(() =>
  import("../ui/LegalModal").then((m) => ({ default: m.LegalModal }))
);

export interface MarketingPageShellProps {
  title: string;
  description: string;
  canonical: string;
  keywords?: string;
  breadcrumbs: BreadcrumbItem[];
  structuredData?: Record<string, unknown>;
  children: (actions: { onOpenDemo: (plan?: string) => void; onOpenLogin: () => void }) => React.ReactNode;
}

export const MarketingPageShell: React.FC<MarketingPageShellProps> = ({
  title,
  description,
  canonical,
  keywords,
  breadcrumbs,
  structuredData,
  children,
}) => {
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
    title,
    description,
    canonical,
    keywords,
    structuredData,
  });

  return (
    <div className="min-h-screen bg-white text-[#0F172A] font-body flex flex-col selection:bg-[#EFF6FF] selection:text-[#2563EB]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-[#2563EB] focus:text-white focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        Skip to main content
      </a>

      <Navbar onOpenDemo={() => handleOpenDemo()} onOpenLogin={handleOpenLogin} />

      <div className="bg-[#F8FAFC] border-b border-[#E2E8F0]">
        <nav
          aria-label="Breadcrumb"
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 text-xs text-[#475569] flex items-center gap-1.5 flex-wrap"
        >
          {breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1;
            return (
              <React.Fragment key={crumb.path}>
                {idx > 0 && (
                  <ChevronRight className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" aria-hidden="true" />
                )}
                {isLast ? (
                  <span className="font-semibold text-[#0F172A]" aria-current="page">
                    {crumb.name}
                  </span>
                ) : (
                  <Link
                    to={crumb.path}
                    className="inline-flex items-center gap-1 hover:text-[#2563EB] transition-colors"
                  >
                    {idx === 0 && <Home className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                    <span>{crumb.name}</span>
                  </Link>
                )}
              </React.Fragment>
            );
          })}
        </nav>
      </div>

      <main id="main-content" className="flex-1">
        {children({ onOpenDemo: handleOpenDemo, onOpenLogin: handleOpenLogin })}
      </main>

      <Footer onOpenLegal={handleOpenLegal} />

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
    </div>
  );
};

export default MarketingPageShell;
