/**
 * Central asset registry for MyZkool.
 * Canonical paths for static public images, branding logos and illustrations.
 */

export const ASSETS = {
  BRAND: {
    LOGO: '/logo.svg',
    FAVICON: '/favicon.svg',
  },
  LANDING: {
    HERO: '/assets/landing/myzkool-hero.webp',
    HERO_AVIF: '/assets/landing/myzkool-hero.avif',
    HERO_MOBILE_720: '/assets/landing/myzkool-hero-720w.webp',
    HERO_MOBILE_720_AVIF: '/assets/landing/myzkool-hero-720w.avif',
    HERO_MOBILE_480: '/assets/landing/myzkool-hero-480w.webp',
    HERO_MOBILE_480_AVIF: '/assets/landing/myzkool-hero-480w.avif',
    HERO_MOBILE: '/assets/landing/myzkool-hero-640w.webp',
    PRINCIPAL_OVERVIEW: '/assets/landing/principal-overview.webp',
    PRINCIPAL_OVERVIEW_MOBILE: '/assets/landing/principal-overview-640w.webp',
    FEE_COUNTER: '/assets/landing/fee-counter.webp',
    FEE_COUNTER_MOBILE: '/assets/landing/fee-counter-640w.webp',
    SMART_ROLL_CALL: '/assets/landing/smart-roll-call.webp',
    SMART_ROLL_CALL_MOBILE: '/assets/landing/smart-roll-call-640w.webp',
    SCHOOL_WEBSITE_CMS: '/assets/landing/school-website-cms.webp',
    SCHOOL_WEBSITE_CMS_MOBILE: '/assets/landing/school-website-cms-640w.webp',
    SCHOOL_OPERATIONS: '/assets/landing/school-operations.webp',
    SCHOOL_OPERATIONS_MOBILE: '/assets/landing/school-operations-640w.webp',
    STUDENT_MANAGEMENT: '/assets/landing/student-management.webp',
    STUDENT_MANAGEMENT_MOBILE: '/assets/landing/student-management-640w.webp',
    EXAMINATIONS_RESULTS: '/assets/landing/examinations-results.webp',
    EXAMINATIONS_RESULTS_MOBILE: '/assets/landing/examinations-results-640w.webp',
    OG_PREVIEW: '/assets/landing/og-preview.jpg',
  },
  LOGIN: {
    LAPTOP_SCREEN: '/assets/landing/login-laptop-screen.webp',
    LAPTOP_SCREEN_AVIF: '/assets/landing/login-laptop-screen.avif',
    MOBILE_SCREEN: '/assets/landing/login-mobile-screen.webp',
  },
  MOCKUPS: {
    HERO_LAPTOP: '/hero-laptop.webp',
    PARENT_MOBILE: '/myzkoolp.webp',
  },
  FOUNDERS: {
    KHAQAN: '/Khaqan%20Ahmad.webp',
    ZIKRA: '/founder-neutral-avatar.svg',
    AQSA: '/Aqsa%20Ibrahim.webp',
  },
} as const;

export default ASSETS;
