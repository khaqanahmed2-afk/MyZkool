import React from "react";
import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router-dom";
import LandingPage from "./pages/LandingPage";
import { LandingBelowFold } from "./components/sections/LandingBelowFold";
import { Footer } from "./components/layout/Footer";
import FeaturesPage from "./pages/public/FeaturesPage";
import WebsiteBuilderPage from "./pages/public/WebsiteBuilderPage";
import PricingPage from "./pages/public/PricingPage";
import AboutPage from "./pages/AboutPage";
import ContactPage from "./pages/public/ContactPage";
import BookDemoPage from "./pages/public/BookDemoPage";
import FaqPage from "./pages/public/FaqPage";
import PrivacyPolicyPage from "./pages/legal/PrivacyPolicyPage";
import TermsOfServicePage from "./pages/legal/TermsOfServicePage";
import RefundPolicyPage from "./pages/legal/RefundPolicyPage";
import GrievanceRedressalPage from "./pages/legal/GrievanceRedressalPage";
import NotFoundPage from "./pages/NotFoundPage";
import {
  PUBLIC_INDEXABLE_ROUTES,
  buildHomepageSiteNameSchema,
  buildStructuredDataGraphForRoute,
} from "./data/seoConfig";
import { FAQS } from "./data/landingData";

export { PUBLIC_INDEXABLE_ROUTES, buildHomepageSiteNameSchema };

export function getStructuredDataForPrerender(routePath: string): Record<string, unknown> | null {
  if (routePath === "/404") return null;
  if (routePath === "/") {
    return buildStructuredDataGraphForRoute("/", [
      {
        "@type": "FAQPage",
        "@id": "https://myzkool.in/#faq",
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
  }
  return buildStructuredDataGraphForRoute(routePath);
}

export function renderPublicRouteHtml(routePath: string): string {
  const noop = () => {};
  let element: React.ReactElement;

  switch (routePath) {
    case "/":
      element = (
        <LandingPage
          prerenderBelowFold={<LandingBelowFold onOpenDemo={noop} />}
          prerenderFooter={<Footer />}
        />
      );
      break;
    case "/features":
      element = <FeaturesPage />;
      break;
    case "/school-website-builder":
      element = <WebsiteBuilderPage />;
      break;
    case "/pricing":
      element = <PricingPage />;
      break;
    case "/about":
      element = <AboutPage />;
      break;
    case "/contact":
      element = <ContactPage />;
      break;
    case "/demo":
      element = <BookDemoPage />;
      break;
    case "/faq":
      element = <FaqPage />;
      break;
    case "/privacy-policy":
      element = <PrivacyPolicyPage />;
      break;
    case "/terms-of-service":
      element = <TermsOfServicePage />;
      break;
    case "/refund-policy":
      element = <RefundPolicyPage />;
      break;
    case "/grievance-officer":
      element = <GrievanceRedressalPage />;
      break;
    default:
      element = <NotFoundPage />;
      break;
  }

  return renderToString(<StaticRouter location={routePath}>{element}</StaticRouter>);
}
