import { createSectionBlock, sanitizeSectionList } from "./websiteSections";
import type { WebsiteSectionBlock } from "./schemas/website";

export interface WebsitePageTemplate {
  slug: string;
  title: string;
  pageType: string;
  navGroup: "home" | "about" | "academics" | "admissions" | "campus" | "updates" | "compliance";
  recommendedParentSlug?: string;
  description: string;
  seoTitleSuffix: string;
  seoDescriptionTemplate: (schoolName: string, city?: string) => string;
  showInNavDefault: boolean;
  showInFooterDefault: boolean;
  isCbseRecommended?: boolean;
  legacyAliases?: string[];
  sortOrder: number;
  buildSections: (school?: any, website?: any) => WebsiteSectionBlock[];
}

function wrapWithLayout(
  blocks: WebsiteSectionBlock[],
  school?: any,
  website?: any
): WebsiteSectionBlock[] {
  const header = createSectionBlock("header_nav", 0, school, website);
  const footer = createSectionBlock("footer", blocks.length + 1, school, website);
  return sanitizeSectionList([
    header,
    ...blocks.map((block, idx) => ({ ...block, order: idx + 1 })),
    footer,
  ]);
}

function makeRichIntro(
  school: any,
  website: any,
  heading: string,
  subheading: string,
  description: string,
  items: NonNullable<WebsiteSectionBlock["settings"]["items"]> = []
): WebsiteSectionBlock {
  const base = createSectionBlock("rich_content", 1, school, website);
  return {
    ...base,
    label: heading,
    settings: {
      ...base.settings,
      heading,
      subheading,
      description,
      items,
    },
  };
}

export const WEBSITE_PAGE_TEMPLATES: WebsitePageTemplate[] = [
  {
    slug: "home",
    title: "Home",
    pageType: "home",
    navGroup: "home",
    description: "22-section institutional school homepage with hero slider, quick links, academics, disclosures, and enquiries",
    seoTitleSuffix: "Home",
    seoDescriptionTemplate: (schoolName, city) =>
      `Official website of ${schoolName}${city ? `, ${city}` : ""}. Admissions, academics, notices, mandatory disclosure, campus facilities, and portal links.`,
    showInNavDefault: true,
    showInFooterDefault: true,
    isCbseRecommended: true,
    sortOrder: 0,
    buildSections: (school, website) =>
      sanitizeSectionList([
        createSectionBlock("header_nav", 0, school, website),
        createSectionBlock("admission_announcement", 1, school, website),
        createSectionBlock("hero", 2, school, website),
        createSectionBlock("quick_links", 3, school, website),
        createSectionBlock("about", 4, school, website),
        createSectionBlock("stats", 5, school, website),
        createSectionBlock("principal", 6, school, website),
        createSectionBlock("chairman", 7, school, website),
        createSectionBlock("programmes", 8, school, website),
        createSectionBlock("facilities", 9, school, website),
        createSectionBlock("faculty", 10, school, website),
        createSectionBlock("achievements", 11, school, website),
        createSectionBlock("news", 12, school, website),
        createSectionBlock("events", 13, school, website),
        createSectionBlock("student_life", 14, school, website),
        createSectionBlock("gallery", 15, school, website),
        createSectionBlock("testimonials", 16, school, website),
        createSectionBlock("admission_cta_banner", 17, school, website),
        createSectionBlock("admission_enquiry", 18, school, website),
        createSectionBlock("contact", 19, school, website),
        createSectionBlock("maps", 20, school, website),
        createSectionBlock("footer", 21, school, website),
      ]),
  },
  // 2. About Us & Subpages
  {
    slug: "about",
    title: "About Us",
    pageType: "about",
    navGroup: "about",
    description: "Institutional overview, ethos, leadership messages, and core values",
    seoTitleSuffix: "About Us",
    seoDescriptionTemplate: (schoolName) =>
      `Learn about ${schoolName}, our educational philosophy, leadership, and learning environment.`,
    showInNavDefault: true,
    showInFooterDefault: true,
    isCbseRecommended: true,
    sortOrder: 1,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("about", 1, school, website),
          createSectionBlock("vision_mission", 2, school, website),
          createSectionBlock("principal", 3, school, website),
          createSectionBlock("stats", 4, school, website),
        ],
        school,
        website
      ),
  },
  {
    slug: "about/history",
    title: "School History",
    pageType: "school-history",
    navGroup: "about",
    recommendedParentSlug: "about",
    legacyAliases: ["school-history"],
    description: "Founding story, institutional milestones, and heritage timeline",
    seoTitleSuffix: "School History",
    seoDescriptionTemplate: (schoolName) => `Discover the founding journey and heritage of ${schoolName}.`,
    showInNavDefault: true,
    showInFooterDefault: false,
    isCbseRecommended: true,
    sortOrder: 2,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("school_history", 1, school, website),
          createSectionBlock("stats", 2, school, website),
          createSectionBlock("achievements", 3, school, website),
        ],
        school,
        website
      ),
  },
  {
    slug: "about/vision-mission",
    title: "Vision & Mission",
    pageType: "vision-mission",
    navGroup: "about",
    recommendedParentSlug: "about",
    legacyAliases: ["vision-mission"],
    description: "Dedicated statement of school vision, mission, and core values",
    seoTitleSuffix: "Vision & Mission",
    seoDescriptionTemplate: (schoolName) => `Vision, mission, and core values guiding teaching at ${schoolName}.`,
    showInNavDefault: true,
    showInFooterDefault: false,
    isCbseRecommended: true,
    sortOrder: 3,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("vision_mission", 1, school, website),
          createSectionBlock("about", 2, school, website),
        ],
        school,
        website
      ),
  },
  {
    slug: "about/principal-message",
    title: "Principal's Message",
    pageType: "principal-message",
    navGroup: "about",
    recommendedParentSlug: "about",
    legacyAliases: ["principal-message"],
    description: "Welcome address and academic outlook from the Principal",
    seoTitleSuffix: "Principal's Message",
    seoDescriptionTemplate: (schoolName) => `Read the Principal's welcome message at ${schoolName}.`,
    showInNavDefault: true,
    showInFooterDefault: false,
    isCbseRecommended: true,
    sortOrder: 4,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("principal", 1, school, website),
          createSectionBlock("vision_mission", 2, school, website),
        ],
        school,
        website
      ),
  },
  {
    slug: "about/chairman-message",
    title: "Chairman's Message",
    pageType: "chairman-message",
    navGroup: "about",
    recommendedParentSlug: "about",
    description: "Institutional vision and leadership message from the Chairman",
    seoTitleSuffix: "Chairman's Message",
    seoDescriptionTemplate: (schoolName) => `Chairman's desk and guiding philosophy at ${schoolName}.`,
    showInNavDefault: true,
    showInFooterDefault: false,
    isCbseRecommended: false,
    sortOrder: 5,
    buildSections: (school, website) =>
      wrapWithLayout([createSectionBlock("chairman", 1, school, website)], school, website),
  },
  {
    slug: "about/management",
    title: "Management Committee",
    pageType: "school-management",
    navGroup: "about",
    recommendedParentSlug: "about",
    legacyAliases: ["school-management"],
    description: "Chairman's message and School Management Committee (SMC) governance details",
    seoTitleSuffix: "Management Committee",
    seoDescriptionTemplate: (schoolName) => `Leadership and School Management Committee of ${schoolName}.`,
    showInNavDefault: true,
    showInFooterDefault: false,
    isCbseRecommended: true,
    sortOrder: 6,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("chairman", 1, school, website),
          createSectionBlock("management_committee", 2, school, website),
        ],
        school,
        website
      ),
  },
  {
    slug: "about/affiliation",
    title: "Affiliation & Recognition",
    pageType: "affiliation",
    navGroup: "about",
    recommendedParentSlug: "about",
    description: "Board affiliation details, school code, recognition status, and institutional credentials",
    seoTitleSuffix: "Affiliation & Recognition",
    seoDescriptionTemplate: (schoolName) => `Official board affiliation and recognition status of ${schoolName}.`,
    showInNavDefault: true,
    showInFooterDefault: false,
    isCbseRecommended: true,
    sortOrder: 7,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("board_affiliation", 1, school, website),
          createSectionBlock("mandatory_disclosure", 2, school, website),
        ],
        school,
        website
      ),
  },
  // 3. Academics & Subpages
  {
    slug: "academics",
    title: "Academics",
    pageType: "academics",
    navGroup: "academics",
    description: "Academic programmes across foundational, preparatory, middle, and senior stages",
    seoTitleSuffix: "Academics",
    seoDescriptionTemplate: (schoolName) => `Academic programmes, curriculum, and pedagogy at ${schoolName}.`,
    showInNavDefault: true,
    showInFooterDefault: true,
    isCbseRecommended: true,
    sortOrder: 8,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("programmes", 1, school, website),
          createSectionBlock("curriculum", 2, school, website),
          createSectionBlock("school_timings", 3, school, website),
        ],
        school,
        website
      ),
  },
  {
    slug: "academics/curriculum",
    title: "Curriculum",
    pageType: "curriculum",
    navGroup: "academics",
    recommendedParentSlug: "academics",
    legacyAliases: ["curriculum"],
    description: "Board curriculum framework, subjects, pedagogy, and assessment structure",
    seoTitleSuffix: "Curriculum",
    seoDescriptionTemplate: (schoolName) => `Curriculum framework and subject pathways at ${schoolName}.`,
    showInNavDefault: true,
    showInFooterDefault: false,
    isCbseRecommended: true,
    sortOrder: 9,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("curriculum", 1, school, website),
          createSectionBlock("programmes", 2, school, website),
        ],
        school,
        website
      ),
  },
  {
    slug: "academics/programmes",
    title: "Academic Programmes",
    pageType: "programmes",
    navGroup: "academics",
    recommendedParentSlug: "academics",
    description: "Stage-wise academic programmes from foundational years through senior secondary",
    seoTitleSuffix: "Academic Programmes",
    seoDescriptionTemplate: (schoolName) => `Grade-wise academic programmes at ${schoolName}.`,
    showInNavDefault: false,
    showInFooterDefault: false,
    sortOrder: 10,
    buildSections: (school, website) =>
      wrapWithLayout([createSectionBlock("programmes", 1, school, website)], school, website),
  },
  {
    slug: "academics/faculty",
    title: "Faculty Members",
    pageType: "faculty",
    navGroup: "academics",
    recommendedParentSlug: "academics",
    legacyAliases: ["faculty"],
    description: "Educators directory, department heads, and qualified teaching staff",
    seoTitleSuffix: "Faculty",
    seoDescriptionTemplate: (schoolName) => `Meet the teaching faculty and academic mentors at ${schoolName}.`,
    showInNavDefault: true,
    showInFooterDefault: true,
    isCbseRecommended: true,
    sortOrder: 11,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("faculty", 1, school, website),
          createSectionBlock("principal", 2, school, website),
        ],
        school,
        website
      ),
  },
  {
    slug: "academics/calendar",
    title: "Academic Calendar",
    pageType: "academic-calendar",
    navGroup: "academics",
    recommendedParentSlug: "academics",
    legacyAliases: ["academic-calendar"],
    description: "Session calendar, holiday schedule, and exam windows",
    seoTitleSuffix: "Academic Calendar",
    seoDescriptionTemplate: (schoolName) => `Academic session calendar and events at ${schoolName}.`,
    showInNavDefault: true,
    showInFooterDefault: false,
    isCbseRecommended: true,
    sortOrder: 12,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("academic_calendar", 1, school, website),
          createSectionBlock("events", 2, school, website),
        ],
        school,
        website
      ),
  },
  {
    slug: "academics/subjects",
    title: "Subjects",
    pageType: "subjects",
    navGroup: "academics",
    recommendedParentSlug: "academics",
    description: "Subject offerings, language options, and senior secondary academic streams",
    seoTitleSuffix: "Subjects",
    seoDescriptionTemplate: (schoolName) => `Subjects and academic streams offered at ${schoolName}.`,
    showInNavDefault: false,
    showInFooterDefault: false,
    sortOrder: 13,
    buildSections: (school, website) =>
      wrapWithLayout([createSectionBlock("curriculum", 1, school, website)], school, website),
  },
  {
    slug: "academics/examination-policy",
    title: "Examination Policy",
    pageType: "examination-policy",
    navGroup: "academics",
    recommendedParentSlug: "academics",
    description: "Continuous assessment guidelines, promotion rules, and board evaluation policy",
    seoTitleSuffix: "Examination Policy",
    seoDescriptionTemplate: (schoolName) => `Assessment and examination guidelines for students at ${schoolName}.`,
    showInNavDefault: false,
    showInFooterDefault: false,
    sortOrder: 14,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          makeRichIntro(
            school,
            website,
            "Examination & Assessment Policy",
            "Fair, transparent formative and summative evaluation",
            "Student progress is evaluated through regular periodic assessments, project work, practical examinations, and term evaluations aligned with board norms."
          ),
          createSectionBlock("downloads", 2, school, website),
        ],
        school,
        website
      ),
  },
  {
    slug: "academics/results",
    title: "Academic Results",
    pageType: "academic-results",
    navGroup: "academics",
    recommendedParentSlug: "academics",
    description: "Verified Class X & Class XII board examination results and top achievers",
    seoTitleSuffix: "Academic Results",
    seoDescriptionTemplate: (schoolName) => `Board examination results and meritorious toppers at ${schoolName}.`,
    showInNavDefault: true,
    showInFooterDefault: false,
    isCbseRecommended: true,
    sortOrder: 15,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("academic_results", 1, school, website),
          createSectionBlock("board_toppers", 2, school, website),
        ],
        school,
        website
      ),
  },
  {
    slug: "academics/book-list",
    title: "Book List & Timings",
    pageType: "book-list",
    navGroup: "academics",
    recommendedParentSlug: "academics",
    description: "Prescribed textbook lists, stationery guidelines, and campus bell timings",
    seoTitleSuffix: "Book List",
    seoDescriptionTemplate: (schoolName) => `Prescribed NCERT/board book lists and school timings for ${schoolName}.`,
    showInNavDefault: false,
    showInFooterDefault: false,
    sortOrder: 16,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("school_timings", 1, school, website),
          createSectionBlock("downloads", 2, school, website),
        ],
        school,
        website
      ),
  },
  // 4. Admissions & Subpages
  {
    slug: "admissions",
    title: "Admissions",
    pageType: "admissions",
    navGroup: "admissions",
    description: "Admissions overview, active notices, FAQs, fee structure, and online enquiry",
    seoTitleSuffix: "Admissions",
    seoDescriptionTemplate: (schoolName) => `Admissions open details, process, fees, and enquiry for ${schoolName}.`,
    showInNavDefault: true,
    showInFooterDefault: true,
    isCbseRecommended: true,
    sortOrder: 17,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("admission_announcement", 1, school, website),
          createSectionBlock("admission_process", 2, school, website),
          createSectionBlock("admission_enquiry", 3, school, website),
          createSectionBlock("fee_structure", 4, school, website),
          createSectionBlock("faq", 5, school, website),
        ],
        school,
        website
      ),
  },
  {
    slug: "admissions/process",
    title: "Admission Process",
    pageType: "admission-process",
    navGroup: "admissions",
    recommendedParentSlug: "admissions",
    legacyAliases: ["admission-process"],
    description: "Step-by-step admissions timeline, campus interaction, and verification",
    seoTitleSuffix: "Admission Process",
    seoDescriptionTemplate: (schoolName) => `Admission procedure and steps at ${schoolName}.`,
    showInNavDefault: true,
    showInFooterDefault: false,
    isCbseRecommended: true,
    sortOrder: 18,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("admission_process", 1, school, website),
          createSectionBlock("required_documents", 2, school, website),
          createSectionBlock("admission_enquiry", 3, school, website),
        ],
        school,
        website
      ),
  },
  {
    slug: "admissions/eligibility",
    title: "Eligibility Criteria",
    pageType: "eligibility",
    navGroup: "admissions",
    recommendedParentSlug: "admissions",
    description: "NEP age criteria and class-wise admission eligibility requirements",
    seoTitleSuffix: "Eligibility Criteria",
    seoDescriptionTemplate: (schoolName) => `Age limits and eligibility criteria for admission to ${schoolName}.`,
    showInNavDefault: true,
    showInFooterDefault: false,
    sortOrder: 19,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("eligibility_criteria", 1, school, website),
          createSectionBlock("online_admission_form", 2, school, website),
        ],
        school,
        website
      ),
  },
  {
    slug: "admissions/fee-structure",
    title: "Fee Structure",
    pageType: "fee-structure",
    navGroup: "admissions",
    recommendedParentSlug: "admissions",
    legacyAliases: ["fee-structure"],
    description: "Published class-wise fee schedules synced safely from MyZkool Finance",
    seoTitleSuffix: "Fee Structure",
    seoDescriptionTemplate: (schoolName) => `Fee structure and payment schedule for ${schoolName}.`,
    showInNavDefault: true,
    showInFooterDefault: true,
    isCbseRecommended: true,
    sortOrder: 20,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("fee_structure", 1, school, website),
          createSectionBlock("faq", 2, school, website),
        ],
        school,
        website
      ),
  },
  {
    slug: "admissions/documents",
    title: "Required Documents",
    pageType: "required-documents",
    navGroup: "admissions",
    recommendedParentSlug: "admissions",
    description: "Checklist of birth certificate, TC, and identity verification documents",
    seoTitleSuffix: "Required Documents",
    seoDescriptionTemplate: (schoolName) => `Documents required during admission verification at ${schoolName}.`,
    showInNavDefault: false,
    showInFooterDefault: false,
    sortOrder: 21,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("required_documents", 1, school, website),
          createSectionBlock("downloads", 2, school, website),
        ],
        school,
        website
      ),
  },
  {
    slug: "admissions/apply",
    title: "Online Admission Application",
    pageType: "online-admission",
    navGroup: "admissions",
    recommendedParentSlug: "admissions",
    legacyAliases: ["online-admission"],
    description: "Direct online admission application connected to MyZkool Admissions",
    seoTitleSuffix: "Apply Online",
    seoDescriptionTemplate: (schoolName) => `Submit an online admission application to ${schoolName}.`,
    showInNavDefault: true,
    showInFooterDefault: false,
    isCbseRecommended: true,
    sortOrder: 22,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("admission_announcement", 1, school, website),
          createSectionBlock("online_admission_form", 2, school, website),
        ],
        school,
        website
      ),
  },
  {
    slug: "admissions/prospectus",
    title: "School Prospectus",
    pageType: "prospectus",
    navGroup: "admissions",
    recommendedParentSlug: "admissions",
    description: "Downloadable school information brochure, admission highlights, and campus guide",
    seoTitleSuffix: "Prospectus",
    seoDescriptionTemplate: (schoolName) => `Download the official school prospectus for ${schoolName}.`,
    showInNavDefault: false,
    showInFooterDefault: false,
    sortOrder: 23,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("downloads", 1, school, website),
          createSectionBlock("admission_cta_banner", 2, school, website),
        ],
        school,
        website
      ),
  },
  {
    slug: "admissions/faq",
    title: "Admission FAQs",
    pageType: "faq",
    navGroup: "admissions",
    recommendedParentSlug: "admissions",
    description: "Frequently asked questions covering admissions, transport, timings, and safety",
    seoTitleSuffix: "FAQs",
    seoDescriptionTemplate: (schoolName) => `Frequently asked parent questions at ${schoolName}.`,
    showInNavDefault: false,
    showInFooterDefault: false,
    sortOrder: 24,
    buildSections: (school, website) =>
      wrapWithLayout([createSectionBlock("faq", 1, school, website)], school, website),
  },
  // 5. Infrastructure, Facilities & Student Life
  {
    slug: "infrastructure",
    title: "Infrastructure",
    pageType: "infrastructure",
    navGroup: "campus",
    description: "Campus area, smart classrooms, physics/chemistry/biology/computer labs, library, and sports grounds",
    seoTitleSuffix: "Infrastructure",
    seoDescriptionTemplate: (schoolName) => `Explore classrooms, STEM labs, library, and sports campus at ${schoolName}.`,
    showInNavDefault: true,
    showInFooterDefault: false,
    isCbseRecommended: true,
    sortOrder: 25,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("infrastructure_showcase", 1, school, website),
          createSectionBlock("gallery", 2, school, website),
        ],
        school,
        website
      ),
  },
  {
    slug: "facilities",
    title: "Facilities",
    pageType: "campus-facilities",
    navGroup: "campus",
    legacyAliases: ["campus-facilities", "transport"],
    description: "Smart classrooms, bus transport routes, medical bay, CCTV safety, and co-curricular amenities",
    seoTitleSuffix: "Facilities & Transport",
    seoDescriptionTemplate: (schoolName) => `Campus facilities, school transport, and student safety at ${schoolName}.`,
    showInNavDefault: true,
    showInFooterDefault: true,
    isCbseRecommended: true,
    sortOrder: 26,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("facilities", 1, school, website),
          createSectionBlock("transport_info", 2, school, website),
        ],
        school,
        website
      ),
  },
  {
    slug: "student-life",
    title: "Student Life",
    pageType: "student-life",
    navGroup: "campus",
    description: "School houses, student council, clubs, sports, and leadership activities",
    seoTitleSuffix: "Student Life",
    seoDescriptionTemplate: (schoolName) => `Houses, clubs, council, and student activities at ${schoolName}.`,
    showInNavDefault: true,
    showInFooterDefault: false,
    isCbseRecommended: true,
    sortOrder: 27,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("student_life", 1, school, website),
          createSectionBlock("school_houses", 2, school, website),
          createSectionBlock("clubs_activities", 3, school, website),
          createSectionBlock("student_council", 4, school, website),
        ],
        school,
        website
      ),
  },
  // 6. Gallery, News, Events, Achievements
  {
    slug: "gallery",
    title: "Gallery",
    pageType: "photo-gallery",
    navGroup: "updates",
    legacyAliases: ["photo-gallery"],
    description: "Photo and video showcases from campus celebrations and daily learning",
    seoTitleSuffix: "Gallery",
    seoDescriptionTemplate: (schoolName) => `Photo and video gallery of campus life at ${schoolName}.`,
    showInNavDefault: true,
    showInFooterDefault: true,
    isCbseRecommended: true,
    sortOrder: 28,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("gallery", 1, school, website),
          createSectionBlock("video_gallery", 2, school, website),
        ],
        school,
        website
      ),
  },
  {
    slug: "gallery/photos",
    title: "Photo Gallery",
    pageType: "photo-gallery",
    navGroup: "updates",
    recommendedParentSlug: "gallery",
    description: "Categorized campus photo albums with lightbox viewer",
    seoTitleSuffix: "Photo Gallery",
    seoDescriptionTemplate: (schoolName) => `Browse high-resolution event photos from ${schoolName}.`,
    showInNavDefault: true,
    showInFooterDefault: false,
    sortOrder: 29,
    buildSections: (school, website) =>
      wrapWithLayout([createSectionBlock("gallery", 1, school, website)], school, website),
  },
  {
    slug: "gallery/videos",
    title: "Video Gallery",
    pageType: "video-gallery",
    navGroup: "updates",
    recommendedParentSlug: "gallery",
    legacyAliases: ["video-gallery"],
    description: "Official campus tours, inspection videos, and annual day recordings",
    seoTitleSuffix: "Video Gallery",
    seoDescriptionTemplate: (schoolName) => `Watch campus videos and student showcases at ${schoolName}.`,
    showInNavDefault: true,
    showInFooterDefault: false,
    sortOrder: 30,
    buildSections: (school, website) =>
      wrapWithLayout([createSectionBlock("video_gallery", 1, school, website)], school, website),
  },
  {
    slug: "news",
    title: "News & Notices",
    pageType: "news-notices",
    navGroup: "updates",
    legacyAliases: ["news-notices"],
    description: "Official school announcements, circulars, and latest campus updates",
    seoTitleSuffix: "News & Notices",
    seoDescriptionTemplate: (schoolName) => `Latest circulars, announcements, and notices from ${schoolName}.`,
    showInNavDefault: true,
    showInFooterDefault: true,
    isCbseRecommended: true,
    sortOrder: 31,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("news", 1, school, website),
          createSectionBlock("events", 2, school, website),
        ],
        school,
        website
      ),
  },
  {
    slug: "notices",
    title: "Circulars & Notices",
    pageType: "notices",
    navGroup: "updates",
    recommendedParentSlug: "news",
    description: "Published circulars and parent bulletins with PDF downloads",
    seoTitleSuffix: "Circulars",
    seoDescriptionTemplate: (schoolName) => `Official school circulars and notices from ${schoolName}.`,
    showInNavDefault: false,
    showInFooterDefault: false,
    sortOrder: 32,
    buildSections: (school, website) =>
      wrapWithLayout([createSectionBlock("news", 1, school, website)], school, website),
  },
  {
    slug: "events",
    title: "Events",
    pageType: "events",
    navGroup: "updates",
    recommendedParentSlug: "news",
    description: "Upcoming school programmes, parent-teacher meetings, and celebrations",
    seoTitleSuffix: "Events",
    seoDescriptionTemplate: (schoolName) => `Upcoming school events and celebrations at ${schoolName}.`,
    showInNavDefault: true,
    showInFooterDefault: false,
    sortOrder: 33,
    buildSections: (school, website) =>
      wrapWithLayout([createSectionBlock("events", 1, school, website)], school, website),
  },
  {
    slug: "achievements",
    title: "Achievements",
    pageType: "achievements",
    navGroup: "campus",
    recommendedParentSlug: "student-life",
    description: "Academic results, toppers, Olympiad medals, sports honours, and institutional awards",
    seoTitleSuffix: "Achievements",
    seoDescriptionTemplate: (schoolName) => `Student honours and board results at ${schoolName}.`,
    showInNavDefault: false,
    showInFooterDefault: false,
    sortOrder: 34,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("achievements", 1, school, website),
          createSectionBlock("academic_results", 2, school, website),
        ],
        school,
        website
      ),
  },
  // 7. CBSE Mandatory Public Disclosure, TC, Annual Reports, Downloads, Contact & Legal
  {
    slug: "mandatory-disclosure",
    title: "Mandatory Disclosure",
    pageType: "mandatory-disclosure",
    navGroup: "compliance",
    description: "Official CBSE Appendix IX Mandatory Public Disclosure tables and safety certificates",
    seoTitleSuffix: "Mandatory Public Disclosure",
    seoDescriptionTemplate: (schoolName) => `Mandatory Public Disclosure (Appendix IX) records and safety certificates of ${schoolName}.`,
    showInNavDefault: true,
    showInFooterDefault: true,
    isCbseRecommended: true,
    sortOrder: 35,
    buildSections: (school, website) =>
      wrapWithLayout([createSectionBlock("mandatory_disclosure", 1, school, website)], school, website),
  },
  {
    slug: "transfer-certificates",
    title: "Transfer Certificates",
    pageType: "transfer-certificates",
    navGroup: "compliance",
    description: "Privacy-conscious Transfer Certificate lookup for authorized public TCs",
    seoTitleSuffix: "Transfer Certificates",
    seoDescriptionTemplate: (schoolName) => `Verify authorized school Transfer Certificates issued by ${schoolName}.`,
    showInNavDefault: false,
    showInFooterDefault: true,
    isCbseRecommended: true,
    sortOrder: 36,
    buildSections: (school, website) =>
      wrapWithLayout([createSectionBlock("tc_search", 1, school, website)], school, website),
  },
  {
    slug: "annual-reports",
    title: "Annual Reports",
    pageType: "annual-reports",
    navGroup: "compliance",
    description: "Academic year-wise school annual report PDFs and highlights",
    seoTitleSuffix: "Annual Reports",
    seoDescriptionTemplate: (schoolName) => `Download official annual school reports for ${schoolName}.`,
    showInNavDefault: false,
    showInFooterDefault: true,
    isCbseRecommended: true,
    sortOrder: 37,
    buildSections: (school, website) =>
      wrapWithLayout([createSectionBlock("annual_reports", 1, school, website)], school, website),
  },
  {
    slug: "downloads",
    title: "Downloads",
    pageType: "downloads",
    navGroup: "compliance",
    description: "Downloadable admission forms, syllabus, calendars, and public resources",
    seoTitleSuffix: "Downloads",
    seoDescriptionTemplate: (schoolName) => `Download forms, prospectus, and public resources from ${schoolName}.`,
    showInNavDefault: false,
    showInFooterDefault: true,
    isCbseRecommended: true,
    sortOrder: 38,
    buildSections: (school, website) =>
      wrapWithLayout([createSectionBlock("downloads", 1, school, website)], school, website),
  },
  {
    slug: "contact",
    title: "Contact Us",
    pageType: "contact",
    navGroup: "compliance",
    description: "Campus address, contact directory, working hours, enquiry form, and location map",
    seoTitleSuffix: "Contact Us",
    seoDescriptionTemplate: (schoolName, city) => `Contact ${schoolName}${city ? ` in ${city}` : ""} — address, phone, email, and map.`,
    showInNavDefault: true,
    showInFooterDefault: true,
    isCbseRecommended: true,
    sortOrder: 39,
    buildSections: (school, website) =>
      wrapWithLayout(
        [
          createSectionBlock("contact", 1, school, website),
          createSectionBlock("contact_form", 2, school, website),
          createSectionBlock("maps", 3, school, website),
        ],
        school,
        website
      ),
  },
  {
    slug: "privacy-policy",
    title: "Privacy Policy",
    pageType: "privacy-policy",
    navGroup: "compliance",
    description: "Student & visitor data protection statement, enquiry handling, and photo consent policy",
    seoTitleSuffix: "Privacy Policy",
    seoDescriptionTemplate: (schoolName) => `Privacy policy and visitor data protection statement for ${schoolName}.`,
    showInNavDefault: false,
    showInFooterDefault: true,
    isCbseRecommended: true,
    sortOrder: 40,
    buildSections: (school, website) => {
      const name = school?.name || "the school";
      return wrapWithLayout(
        [
          makeRichIntro(
            school,
            website,
            "Website Privacy & Student Media Consent Policy",
            `How ${name} safeguards visitor enquiries and student privacy`,
            `${name} respects the privacy of prospective families, students, parents, and visitors. Admission enquiries and contact messages are used strictly by authorized school staff for admission assistance and official communication. Photographs depicting identifiable students are published only after confirming appropriate parental consent.`
          ),
        ],
        school,
        website
      );
    },
  },
  {
    slug: "terms",
    title: "Terms of Use",
    pageType: "terms",
    navGroup: "compliance",
    description: "Terms of use governing access to the public school website",
    seoTitleSuffix: "Terms of Use",
    seoDescriptionTemplate: (schoolName) => `Website terms of use for ${schoolName}.`,
    showInNavDefault: false,
    showInFooterDefault: true,
    sortOrder: 41,
    buildSections: (school, website) => {
      const name = school?.name || "the school";
      return wrapWithLayout(
        [
          makeRichIntro(
            school,
            website,
            "Website Terms of Use",
            `Public portal terms for ${name}`,
            `Content, circulars, and documents published on this website are maintained for official school communication with parents, students, and the community. Unauthorized reproduction or scraping is prohibited.`
          ),
        ],
        school,
        website
      );
    },
  },
  {
    slug: "accessibility",
    title: "Accessibility Statement",
    pageType: "accessibility",
    navGroup: "compliance",
    description: "Commitment to inclusive, keyboard-accessible school web design",
    seoTitleSuffix: "Accessibility Statement",
    seoDescriptionTemplate: (schoolName) => `Web accessibility commitment for ${schoolName}.`,
    showInNavDefault: false,
    showInFooterDefault: true,
    sortOrder: 42,
    buildSections: (school, website) => {
      const name = school?.name || "the school";
      return wrapWithLayout(
        [
          makeRichIntro(
            school,
            website,
            "Accessibility Statement",
            `Inclusive access on ${name}'s website`,
            `${name} strives to follow WCAG 2.2 AA accessibility standards across navigation, forms, headings, and downloadable notices so every family can access school updates comfortably.`
          ),
        ],
        school,
        website
      );
    },
  },
];

export const CBSE_RECOMMENDED_PAGE_SLUGS: string[] = WEBSITE_PAGE_TEMPLATES.filter(
  (t) => t.isCbseRecommended
).map((t) => t.slug);

export function getWebsitePageTemplate(slugOrType: string): WebsitePageTemplate | undefined {
  const key = String(slugOrType || "").trim().toLowerCase().replace(/^\/+|\/+$/g, "");
  return WEBSITE_PAGE_TEMPLATES.find(
    (tpl) =>
      tpl.slug === key ||
      tpl.pageType === key ||
      Boolean(tpl.legacyAliases?.includes(key))
  );
}
