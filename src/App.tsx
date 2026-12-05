/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";

// Minimal loading state for code-split route transitions
function PageLoading() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC]">
      <div className="flex flex-col items-center gap-3">
        <div className="w-8 h-8 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
        <span className="text-sm font-medium text-slate-500">Loading...</span>
      </div>
    </div>
  );
}

// ─── PUBLIC PAGES (no auth, no Supabase on critical path) ─────────────────────

// Landing Page — loaded eagerly for instant above-the-fold Hero LCP (no spinner roundtrip)
import LandingPage from "./pages/LandingPage";

// Dedicated Public Marketing Pages
const AboutPage = lazy(() => import("./pages/AboutPage"));
const FeaturesPage = lazy(() => import("./pages/public/FeaturesPage"));
const PricingPage = lazy(() => import("./pages/public/PricingPage"));
const WebsiteBuilderPage = lazy(() => import("./pages/public/WebsiteBuilderPage"));
const ContactPage = lazy(() => import("./pages/public/ContactPage"));
const BookDemoPage = lazy(() => import("./pages/public/BookDemoPage"));
const FaqPage = lazy(() => import("./pages/public/FaqPage"));

// Public Legal & Trust Pages
const PrivacyPolicyPage = lazy(() => import("./pages/legal/PrivacyPolicyPage"));
const TermsOfServicePage = lazy(() => import("./pages/legal/TermsOfServicePage"));
const RefundPolicyPage = lazy(() => import("./pages/legal/RefundPolicyPage"));
const GrievanceRedressalPage = lazy(() => import("./pages/legal/GrievanceRedressalPage"));

// Public auth pages — code-split, AuthProvider loaded lazily with them
const ParentPayPage = lazy(() => import("./pages/public/ParentPayPage"));

// Public School Website — dynamic school portal matching Oakridge reference
const PublicSchoolWebsite = lazy(() => import("./pages/public/PublicSchoolWebsite"));

// Helper for subdomain routing (dependency-free so Supabase stays off critical path)
import { getSubdomainFromHost } from "./utils/subdomain";
import { ErrorBoundary } from "./components/common/ErrorBoundary";

function isSchoolTenantHost(): boolean {
  if (typeof window === "undefined") return false;
  const host = window.location.hostname.toLowerCase();
  if (getSubdomainFromHost(host)) return true;
  return (
    Boolean(host) &&
    !host.includes("localhost") &&
    !host.includes("127.0.0.1") &&
    !host.includes("myzkool") &&
    !host.endsWith(".vercel.app")
  );
}

function RootPage() {
  if (isSchoolTenantHost()) {
    return (
      <ErrorBoundary fallbackTitle="School Website Error">
        <PublicSchoolWebsite />
      </ErrorBoundary>
    );
  }

  // Check if a remembered session or active session exists on this client
  const hasRememberedMasterAdmin =
    typeof window !== "undefined" &&
    localStorage.getItem("myzkool_master_remember_me") === "true";

  const hasRememberedSchoolUser =
    typeof window !== "undefined" &&
    (localStorage.getItem("myzkool_remember_me") === "true" ||
     sessionStorage.getItem("myzkool_session_active") === "true");

  if (hasRememberedMasterAdmin) {
    return <Navigate to="/master-admin/login" replace />;
  }

  if (hasRememberedSchoolUser) {
    return <Navigate to="/login" replace />;
  }

  return <LandingPage />;
}

// ─── AUTH + APP PAGES (loaded lazily — AuthProvider only mounts for these) ───
// We import a combined "AppRoutes" component that includes AuthProvider so that
// Supabase is never initialized on the landing page critical path.
const AppRoutes = lazy(() => import("./routes/AppRoutes"));

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<PageLoading />}>
        <Routes>
          {/* Public landing page or custom tenant subdomain on root */}
          <Route path="/" element={<RootPage />} />

          {/* Dedicated Public Marketing Routes (defer to tenant site if accessed on school domain/subdomain) */}
          <Route
            path="/about"
            element={
              isSchoolTenantHost() ? (
                <ErrorBoundary fallbackTitle="School Website Error">
                  <PublicSchoolWebsite />
                </ErrorBoundary>
              ) : (
                <AboutPage />
              )
            }
          />
          <Route
            path="/features"
            element={
              isSchoolTenantHost() ? (
                <ErrorBoundary fallbackTitle="School Website Error">
                  <PublicSchoolWebsite />
                </ErrorBoundary>
              ) : (
                <FeaturesPage />
              )
            }
          />
          <Route
            path="/pricing"
            element={
              isSchoolTenantHost() ? (
                <ErrorBoundary fallbackTitle="School Website Error">
                  <PublicSchoolWebsite />
                </ErrorBoundary>
              ) : (
                <PricingPage />
              )
            }
          />
          <Route
            path="/school-website-builder"
            element={
              isSchoolTenantHost() ? (
                <ErrorBoundary fallbackTitle="School Website Error">
                  <PublicSchoolWebsite />
                </ErrorBoundary>
              ) : (
                <WebsiteBuilderPage />
              )
            }
          />
          <Route
            path="/contact"
            element={
              isSchoolTenantHost() ? (
                <ErrorBoundary fallbackTitle="School Website Error">
                  <PublicSchoolWebsite />
                </ErrorBoundary>
              ) : (
                <ContactPage />
              )
            }
          />
          <Route
            path="/demo"
            element={
              isSchoolTenantHost() ? (
                <ErrorBoundary fallbackTitle="School Website Error">
                  <PublicSchoolWebsite />
                </ErrorBoundary>
              ) : (
                <BookDemoPage />
              )
            }
          />
          <Route
            path="/faq"
            element={
              isSchoolTenantHost() ? (
                <ErrorBoundary fallbackTitle="School Website Error">
                  <PublicSchoolWebsite />
                </ErrorBoundary>
              ) : (
                <FaqPage />
              )
            }
          />

          {/* Public Legal & Trust pages (defer to tenant site if accessed on a school domain/subdomain) */}
          <Route
            path="/privacy-policy"
            element={
              isSchoolTenantHost() ? (
                <ErrorBoundary fallbackTitle="School Website Error">
                  <PublicSchoolWebsite />
                </ErrorBoundary>
              ) : (
                <PrivacyPolicyPage />
              )
            }
          />
          <Route path="/terms-of-service" element={<TermsOfServicePage />} />
          <Route path="/refund-policy" element={<RefundPolicyPage />} />
          <Route path="/grievance-officer" element={<GrievanceRedressalPage />} />

          {/* Public School Website direct path routes (supporting nested subpages) */}
          <Route
            path="/s/:subdomain/*"
            element={
              <ErrorBoundary fallbackTitle="School Website Error">
                <PublicSchoolWebsite />
              </ErrorBoundary>
            }
          />
          <Route
            path="/school/:subdomain/*"
            element={
              <ErrorBoundary fallbackTitle="School Website Error">
                <PublicSchoolWebsite />
              </ErrorBoundary>
            }
          />

          {/* Public payment link — no auth required */}
          <Route path="/pay/:token" element={<ParentPayPage />} />

          {/* All auth/onboarding/admin routes — AuthProvider loads lazily here */}
          <Route path="/*" element={<AppRoutes />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
