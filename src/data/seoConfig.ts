/**
 * Centralized Technical SEO Metadata, Canonicals, Sitemap Definitions,
 * and Schema.org JSON-LD Builders for MyZkool (https://myzkool.in).
 *
 * Strictly uses verified business data from businessInfo.ts and avoids
 * fabricated ratings, reviews, customer counts, or testimonials.
 */

import { BUSINESS_LEGAL_INFO } from "./businessInfo";

export const SITE_URL = "https://myzkool.in";
export const GOOGLE_SITE_VERIFICATION_TOKEN =
  "MBFhB-WQrNMnfJsvmntoCs_6-PXrpFGAG0rDaxaNTIM";
export const DEFAULT_OG_IMAGE = `${SITE_URL}/assets/landing/og-preview.jpg`;
export const SEO_LASTMOD = "2026-12-05";

export interface BreadcrumbItem {
  name: string;
  path: string;
}

export interface PublicRouteSeo {
  path: string;
  title: string;
  description: string;
  keywords: string;
  canonical: string;
  changefreq: "weekly" | "monthly";
  priority: string;
  ogType: "website" | "article";
  breadcrumbs: BreadcrumbItem[];
  pageType: "WebPage" | "AboutPage" | "ContactPage" | "CollectionPage";
  includeSoftwareApp?: boolean;
}

export function buildOrganizationSchema(): Record<string, unknown> {
  return {
    "@type": "Organization",
    "@id": `${SITE_URL}/#organization`,
    name: BUSINESS_LEGAL_INFO.businessName,
    url: SITE_URL,
    logo: {
      "@type": "ImageObject",
      url: `${SITE_URL}/logo.svg`,
    },
    description:
      "MyZkool is an Indian school management ERP and school website builder platform serving K-12 institutions across Lucknow, Ayodhya, Uttar Pradesh, and India.",
    founder: {
      "@type": "Person",
      name: BUSINESS_LEGAL_INFO.legalProprietor,
    },
    foundingLocation: {
      "@type": "Place",
      name: "Mawai, Ayodhya, Uttar Pradesh, India",
    },
    address: {
      "@type": "PostalAddress",
      streetAddress: "Mawai",
      addressLocality: "Ayodhya",
      addressRegion: "Uttar Pradesh",
      postalCode: "224117",
      addressCountry: "IN",
    },
    areaServed: [
      { "@type": "Country", name: "India" },
      { "@type": "City", name: "Lucknow" },
      { "@type": "City", name: "Ayodhya" },
      { "@type": "State", name: "Uttar Pradesh" },
    ],
    contactPoint: {
      "@type": "ContactPoint",
      telephone: "+91-9555954854",
      email: BUSINESS_LEGAL_INFO.email,
      contactType: "customer service",
      availableLanguage: ["English", "Hindi"],
      areaServed: "IN",
    },
    sameAs: [
      "https://www.instagram.com/myzkool",
      "https://www.linkedin.com/in/khaqan-ahmad-91299b40a",
    ],
  };
}

export function buildHomepageSiteNameSchema(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "MyZkool",
    alternateName: "MyZkool ERP",
    url: `${SITE_URL}/`,
  };
}

export function buildWebSiteSchema(): Record<string, unknown> {
  return {
    "@type": "WebSite",
    "@id": `${SITE_URL}/#website`,
    url: `${SITE_URL}/`,
    name: "MyZkool",
    alternateName: "MyZkool ERP",
    description:
      "Affordable school management software India and school website builder platform for K-12 schools.",
    inLanguage: "en-IN",
    publisher: {
      "@id": `${SITE_URL}/#organization`,
    },
  };
}

export function buildSoftwareApplicationSchema(): Record<string, unknown> {
  return {
    "@type": "SoftwareApplication",
    "@id": `${SITE_URL}/#software`,
    name: "MyZkool ERP",
    alternateName: "MyZkool School Management Software & Website Builder",
    operatingSystem: "Web",
    applicationCategory: "EducationalApplication, BusinessApplication",
    description:
      "Cloud school ERP and website builder in India featuring student management, 9-step admissions, school fee management software with Razorpay UPI links, attendance tracking, transport routes, and WhatsApp notices.",
    url: `${SITE_URL}/`,
    featureList: [
      "Student Management and Printable QR ID Cards",
      "Online Admissions 9-Step Wizard",
      "Daily Class and QR Attendance Tracking",
      "School Fee Management Software with Invoices and Razorpay UPI Links",
      "School Website Builder CMS with Subdomain & Custom Domain Hosting",
      "Transport Fleet, Routes, and Fee Zones",
      "WhatsApp Fee Reminders and School Notices",
      "Role-Based Staff Access Control",
    ],
    publisher: {
      "@id": `${SITE_URL}/#organization`,
    },
    offers: [
      {
        "@type": "Offer",
        name: "MyZkool Basic Plan (Up to 800 Students)",
        price: "999",
        priceCurrency: "INR",
        priceValidUntil: "2027-12-31",
        availability: "https://schema.org/InStock",
        url: `${SITE_URL}/pricing`,
      },
      {
        "@type": "Offer",
        name: "MyZkool Pro Plan (Up to 1,800 Students)",
        price: "1799",
        priceCurrency: "INR",
        priceValidUntil: "2027-12-31",
        availability: "https://schema.org/InStock",
        url: `${SITE_URL}/pricing`,
      },
    ],
  };
}

export function buildBreadcrumbSchema(items: BreadcrumbItem[]): Record<string, unknown> {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: item.path === "/" ? `${SITE_URL}/` : `${SITE_URL}${item.path}`,
    })),
  };
}

export const PUBLIC_ROUTE_SEO_MAP: Record<string, PublicRouteSeo> = {
  "/": {
    path: "/",
    title: "MyZkool – School Management ERP & Website Builder",
    description:
      "Simplify school management with MyZkool. Manage admissions, fees, attendance, transport and school websites in one affordable ERP. Book a free demo.",
    keywords:
      "MyZkool, MyZkool ERP, School management software India, Affordable school ERP, School website builder India, School fee management software, School ERP software in Lucknow and Ayodhya",
    canonical: `${SITE_URL}/`,
    changefreq: "weekly",
    priority: "1.0",
    ogType: "website",
    breadcrumbs: [{ name: "Home", path: "/" }],
    pageType: "WebPage",
    includeSoftwareApp: true,
  },
  "/features": {
    path: "/features",
    title: "MyZkool ERP Features | Fee Management, Attendance, Admissions & CMS India",
    description:
      "Explore MyZkool ERP modules: school fee management software with UPI links, smart attendance, 9-step admissions, QR student ID cards, transport tracking, and school website CMS.",
    keywords:
      "MyZkool ERP, School management software India, School fee management software, School attendance software, School ERP software in Lucknow and Ayodhya",
    canonical: `${SITE_URL}/features`,
    changefreq: "weekly",
    priority: "0.9",
    ogType: "website",
    breadcrumbs: [
      { name: "Home", path: "/" },
      { name: "Features", path: "/features" },
    ],
    pageType: "CollectionPage",
    includeSoftwareApp: true,
  },
  "/school-website-builder": {
    path: "/school-website-builder",
    title: "School Website Builder India | CBSE Ready CMS & Admissions - MyZkool",
    description:
      "Launch an official, mobile-responsive school website in minutes with MyZkool's School Website Builder India. Built-in CBSE disclosure structure, notices, photo gallery, SEO controls, and enquiry inbox.",
    keywords:
      "School website builder India, School CMS India, CBSE school website builder, School admission enquiry website, MyZkool website builder",
    canonical: `${SITE_URL}/school-website-builder`,
    changefreq: "weekly",
    priority: "0.9",
    ogType: "website",
    breadcrumbs: [
      { name: "Home", path: "/" },
      { name: "School Website Builder", path: "/school-website-builder" },
    ],
    pageType: "WebPage",
    includeSoftwareApp: true,
  },
  "/pricing": {
    path: "/pricing",
    title: "Affordable School ERP Pricing India (From Rs 999/mo) | MyZkool",
    description:
      "Transparent, affordable school ERP pricing for Indian K-12 schools. Basic plan at Rs 999/month (up to 800 students) and Pro plan at Rs 1,799/month with 14-day free trial and zero setup fee.",
    keywords:
      "Affordable school ERP, School management software pricing India, School fee management software pricing, MyZkool pricing",
    canonical: `${SITE_URL}/pricing`,
    changefreq: "weekly",
    priority: "0.9",
    ogType: "website",
    breadcrumbs: [
      { name: "Home", path: "/" },
      { name: "Pricing", path: "/pricing" },
    ],
    pageType: "WebPage",
    includeSoftwareApp: true,
  },
  "/about": {
    path: "/about",
    title: "About MyZkool | Indian School ERP & Education Technology Company",
    description:
      "Discover MyZkool, an Ayodhya-based Indian education technology platform empowering K-12 schools in Lucknow, Ayodhya, Uttar Pradesh, and across India with accessible school ERP and websites.",
    keywords:
      "About MyZkool, MyZkool ERP, School ERP software in Lucknow and Ayodhya, School management software India",
    canonical: `${SITE_URL}/about`,
    changefreq: "monthly",
    priority: "0.8",
    ogType: "website",
    breadcrumbs: [
      { name: "Home", path: "/" },
      { name: "About MyZkool", path: "/about" },
    ],
    pageType: "AboutPage",
  },
  "/contact": {
    path: "/contact",
    title: "Contact MyZkool | Book School ERP Demo & Support in Lucknow & Ayodhya",
    description:
      "Get in touch with MyZkool for a free live demo, data migration assistance, or onboarding support for school ERP software in Lucknow, Ayodhya, and across India.",
    keywords:
      "Contact MyZkool, Book school ERP demo India, School ERP software in Lucknow and Ayodhya, MyZkool support",
    canonical: `${SITE_URL}/contact`,
    changefreq: "monthly",
    priority: "0.8",
    ogType: "website",
    breadcrumbs: [
      { name: "Home", path: "/" },
      { name: "Contact Us", path: "/contact" },
    ],
    pageType: "ContactPage",
  },
  "/demo": {
    path: "/demo",
    title: "Book a Free Demo | MyZkool School Management ERP & Website Builder",
    description:
      "Schedule a free live demo of MyZkool School ERP and Website Builder. See student admissions, Razorpay fee links, QR attendance, and WhatsApp alerts in action.",
    keywords:
      "Book MyZkool demo, School ERP demo India, Free school software demo, MyZkool onboarding",
    canonical: `${SITE_URL}/demo`,
    changefreq: "weekly",
    priority: "0.8",
    ogType: "website",
    breadcrumbs: [
      { name: "Home", path: "/" },
      { name: "Book a Free Demo", path: "/demo" },
    ],
    pageType: "WebPage",
    includeSoftwareApp: true,
  },
  "/faq": {
    path: "/faq",
    title: "Frequently Asked Questions | MyZkool School Management ERP",
    description:
      "Answers to common questions about MyZkool pricing plans, 14-day trial, Razorpay fee collections, Excel data migration, WhatsApp parent notices, and security.",
    keywords:
      "MyZkool FAQ, School ERP questions India, Affordable school ERP pricing FAQ, MyZkool support",
    canonical: `${SITE_URL}/faq`,
    changefreq: "monthly",
    priority: "0.7",
    ogType: "website",
    breadcrumbs: [
      { name: "Home", path: "/" },
      { name: "FAQ", path: "/faq" },
    ],
    pageType: "WebPage",
  },
  "/privacy-policy": {
    path: "/privacy-policy",
    title: "Privacy Policy | MyZkool School Management ERP & Website Platform",
    description:
      "Read MyZkool's Privacy Policy covering student data isolation, minimal Aadhaar storage (last 4 digits only), encryption, daily backups, and institutional data ownership.",
    keywords: "MyZkool privacy policy, School ERP data protection India",
    canonical: `${SITE_URL}/privacy-policy`,
    changefreq: "monthly",
    priority: "0.4",
    ogType: "article",
    breadcrumbs: [
      { name: "Home", path: "/" },
      { name: "Privacy Policy", path: "/privacy-policy" },
    ],
    pageType: "WebPage",
  },
  "/terms-of-service": {
    path: "/terms-of-service",
    title: "Terms of Service | MyZkool School Management Platform",
    description:
      "Review MyZkool's Terms of Service detailing platform subscriptions, institutional account responsibilities, Razorpay payment terms, and data governance.",
    keywords: "MyZkool terms of service, School software SaaS terms India",
    canonical: `${SITE_URL}/terms-of-service`,
    changefreq: "monthly",
    priority: "0.4",
    ogType: "article",
    breadcrumbs: [
      { name: "Home", path: "/" },
      { name: "Terms of Service", path: "/terms-of-service" },
    ],
    pageType: "WebPage",
  },
  "/refund-policy": {
    path: "/refund-policy",
    title: "Refund & Cancellation Policy | MyZkool",
    description:
      "Read MyZkool's 7-day refund eligibility, 14-day free trial terms, billing cycles, and cancellation procedure for Indian schools.",
    keywords: "MyZkool refund policy, School ERP cancellation policy",
    canonical: `${SITE_URL}/refund-policy`,
    changefreq: "monthly",
    priority: "0.4",
    ogType: "article",
    breadcrumbs: [
      { name: "Home", path: "/" },
      { name: "Refund & Cancellation Policy", path: "/refund-policy" },
    ],
    pageType: "WebPage",
  },
  "/grievance-officer": {
    path: "/grievance-officer",
    title: "Grievance Redressal & Officer Contact | MyZkool",
    description:
      "Contact MyZkool's Grievance Officer Zuber Ahmad for support, data privacy requests, or compliance inquiries (Sat-Thu, 10 AM - 6 PM IST).",
    keywords: "MyZkool grievance officer, MyZkool compliance contact",
    canonical: `${SITE_URL}/grievance-officer`,
    changefreq: "monthly",
    priority: "0.4",
    ogType: "article",
    breadcrumbs: [
      { name: "Home", path: "/" },
      { name: "Grievance Redressal", path: "/grievance-officer" },
    ],
    pageType: "WebPage",
  },
};

export const PUBLIC_INDEXABLE_ROUTES: PublicRouteSeo[] = Object.values(
  PUBLIC_ROUTE_SEO_MAP
);

export function buildStructuredDataGraphForRoute(
  routePath: string,
  extraEntities: Array<Record<string, unknown>> = []
): Record<string, unknown> {
  const meta = PUBLIC_ROUTE_SEO_MAP[routePath] || PUBLIC_ROUTE_SEO_MAP["/"];
  const graph: Array<Record<string, unknown>> = [
    buildOrganizationSchema(),
    ...(routePath === "/" ? [] : [buildWebSiteSchema()]),
    {
      "@type": meta.pageType,
      "@id": `${meta.canonical}#webpage`,
      url: meta.canonical,
      name: meta.title,
      description: meta.description,
      ...(routePath === "/"
        ? { isPartOf: { "@type": "WebSite", name: "MyZkool", url: `${SITE_URL}/` } }
        : { isPartOf: { "@id": `${SITE_URL}/#website` } }),
      about: { "@id": `${SITE_URL}/#organization` },
      inLanguage: "en-IN",
    },
    buildBreadcrumbSchema(meta.breadcrumbs),
  ];

  if (meta.includeSoftwareApp) {
    graph.push(buildSoftwareApplicationSchema());
  }

  for (const entity of extraEntities) {
    graph.push(entity);
  }

  return {
    "@context": "https://schema.org",
    "@graph": graph,
  };
}
