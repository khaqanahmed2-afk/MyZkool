import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

const rootEl = document.getElementById("root")!;

async function preloadCurrentPublicChunk() {
  if (typeof window === "undefined" || !rootEl.hasAttribute("data-prerendered")) {
    return;
  }

  const p = window.location.pathname.toLowerCase();
  const loaders: Record<string, () => Promise<unknown>> = {
    "/": async () => {
      await Promise.all([
        import("./components/sections/LandingBelowFold"),
        import("./components/layout/Footer"),
      ]);
    },
    "/features": () => import("./pages/public/FeaturesPage"),
    "/school-website-builder": () => import("./pages/public/WebsiteBuilderPage"),
    "/pricing": () => import("./pages/public/PricingPage"),
    "/about": () => import("./pages/AboutPage"),
    "/contact": () => import("./pages/public/ContactPage"),
    "/demo": () => import("./pages/public/BookDemoPage"),
    "/faq": () => import("./pages/public/FaqPage"),
    "/privacy-policy": () => import("./pages/legal/PrivacyPolicyPage"),
    "/terms-of-service": () => import("./pages/legal/TermsOfServicePage"),
    "/refund-policy": () => import("./pages/legal/RefundPolicyPage"),
    "/grievance-officer": () => import("./pages/legal/GrievanceRedressalPage"),
  };

  const loader = loaders[p];
  if (loader) {
    try {
      await loader();
    } catch {
      // Fallback gracefully to standard lazy loading inside Suspense
    }
  }
}

preloadCurrentPublicChunk().finally(() => {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
});
