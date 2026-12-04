import {
  SECTION_SCHEMA_VERSION,
  sanitizePlainText,
  sanitizeMultilineText,
  sanitizeSafeUrl,
  sanitizeSafeVideoUrl,
  sanitizeGoogleMapsEmbedUrl,
  type WebsiteSectionBlock,
  type WebsiteSectionType,
} from "./schemas/website";

export { SECTION_SCHEMA_VERSION };

export interface SectionCatalogItem {
  type: WebsiteSectionType;
  label: string;
  description: string;
  category: "layout" | "branding" | "academics" | "media" | "engagement";
  canDisable: boolean;
  singleton?: boolean;
}

export const WEBSITE_SECTION_CATALOG: SectionCatalogItem[] = [
  {
    type: "header_nav",
    label: "Header & Navigation",
    description: "School logo, brand title, top navigation links, and Parent Portal CTA",
    category: "layout",
    canDisable: false,
    singleton: true,
  },
  {
    type: "admission_announcement",
    label: "Admission Announcement",
    description: "Top announcement ribbon for active academic session admissions & scholarships",
    category: "engagement",
    canDisable: true,
  },
  {
    type: "hero",
    label: "Hero Banner",
    description: "Headline, mission introduction, primary CTA button, and campus hero photo",
    category: "branding",
    canDisable: false,
  },
  {
    type: "about",
    label: "About School",
    description: "Institutional vision, mission, history, board affiliation, and core values",
    category: "branding",
    canDisable: true,
  },
  {
    type: "vision_mission",
    label: "Vision & Mission",
    description: "Dedicated statement cards for institutional vision, mission, and core values",
    category: "branding",
    canDisable: true,
  },
  {
    type: "principal",
    label: "Principal's Message",
    description: "Welcome message and portrait from the Principal",
    category: "branding",
    canDisable: true,
  },
  {
    type: "chairman",
    label: "Chairman's Message",
    description: "Vision statement from the Chairman / Managing Trustee",
    category: "branding",
    canDisable: true,
  },
  {
    type: "stats",
    label: "School Statistics",
    description: "Key metrics such as student strength, faculty ratio, and board results",
    category: "branding",
    canDisable: true,
  },
  {
    type: "programmes",
    label: "Academic Programmes",
    description: "Pre-primary, primary, middle, and senior secondary curriculum wings",
    category: "academics",
    canDisable: true,
  },
  {
    type: "curriculum",
    label: "Curriculum & Syllabus",
    description: "Subject streams, pedagogical approach, assessment framework, and academic wings",
    category: "academics",
    canDisable: true,
  },
  {
    type: "facilities",
    label: "School Facilities",
    description: "Smart classrooms, science & computer labs, library, transport, and sports",
    category: "academics",
    canDisable: true,
  },
  {
    type: "fee_structure",
    label: "Fee Structure",
    description: "Public annual tuition & fee schedule integrated cleanly with MyZkool Finance",
    category: "academics",
    canDisable: true,
  },
  {
    type: "transport_info",
    label: "School Transport & Routes",
    description: "Safety standards, bus route coverage, and stoppages for families",
    category: "academics",
    canDisable: true,
  },
  {
    type: "student_life",
    label: "Student Life & Co-Curriculars",
    description: "Houses, clubs, sports, arts, NSS/NCC, and holistic campus engagement",
    category: "academics",
    canDisable: true,
  },
  {
    type: "faculty",
    label: "Faculty Members",
    description: "Department heads, subject educators, and teaching excellence showcase",
    category: "academics",
    canDisable: true,
  },
  {
    type: "achievements",
    label: "Achievements & Awards",
    description: "Board toppers, Olympiad medals, sports trophies, and school accreditations",
    category: "academics",
    canDisable: true,
  },
  {
    type: "gallery",
    label: "Photo Gallery",
    description: "Campus life, annual day, science exhibition, and sports photographs",
    category: "media",
    canDisable: true,
  },
  {
    type: "video_gallery",
    label: "Video Gallery",
    description: "Campus tours, annual day highlights, and official YouTube/Vimeo showcases",
    category: "media",
    canDisable: true,
  },
  {
    type: "news",
    label: "News & Notices",
    description: "Live circulars, official announcements, and downloadable notices",
    category: "media",
    canDisable: true,
  },
  {
    type: "events",
    label: "Upcoming Events",
    description: "Academic calendar highlights, PTM dates, and campus celebrations",
    category: "media",
    canDisable: true,
  },
  {
    type: "downloads",
    label: "Downloads & Prospectus",
    description: "Admission forms, prospectus, syllabus PDFs, and TC formats",
    category: "media",
    canDisable: true,
  },
  {
    type: "testimonials",
    label: "Testimonials",
    description: "Verified parent, student, and alumni stories",
    category: "engagement",
    canDisable: true,
  },
  {
    type: "faq",
    label: "Frequently Asked Questions",
    description: "Expandable Q&A accordion answering parent questions on admissions and campus",
    category: "engagement",
    canDisable: true,
  },
  {
    type: "mandatory_disclosure",
    label: "Mandatory Public Disclosure",
    description: "Affiliation documents, trust certificates, safety NOCs, and board compliance tables",
    category: "engagement",
    canDisable: true,
  },
  {
    type: "admission_enquiry",
    label: "Admission Enquiry Form",
    description: "Live lead-capture form connected directly to MyZkool Admission Enquiries",
    category: "engagement",
    canDisable: true,
  },
  {
    type: "contact",
    label: "Contact Information",
    description: "Campus address, official email, phone directory, and office hours",
    category: "layout",
    canDisable: true,
  },
  {
    type: "contact_form",
    label: "General Contact Form",
    description: "Parent & visitor enquiry form delivering messages directly to School Website CMS",
    category: "engagement",
    canDisable: true,
  },
  {
    type: "rich_content",
    label: "Custom Rich Content",
    description: "Flexible institutional write-up, history, policy statement, or custom points",
    category: "branding",
    canDisable: true,
  },
  {
    type: "quick_links",
    label: "Quick Links Grid",
    description: "Highlight cards linking parents directly to Admissions, Fees, Mandatory Disclosure, and Portal",
    category: "layout",
    canDisable: true,
  },
  {
    type: "school_history",
    label: "School History",
    description: "Founding journey, milestone timeline, and institutional heritage",
    category: "branding",
    canDisable: true,
  },
  {
    type: "management_committee",
    label: "Management Committee",
    description: "School Management Committee (SMC) members, designations, and governance body",
    category: "branding",
    canDisable: true,
  },
  {
    type: "board_affiliation",
    label: "Board Affiliation",
    description: "Official board recognition, affiliation number, school code, and curriculum status",
    category: "branding",
    canDisable: true,
  },
  {
    type: "academic_results",
    label: "Academic Results",
    description: "Class X & XII board examination pass percentages and year-wise comparison table",
    category: "academics",
    canDisable: true,
  },
  {
    type: "board_toppers",
    label: "Board Toppers",
    description: "Meritorious board examination achievers and subject toppers",
    category: "academics",
    canDisable: true,
  },
  {
    type: "academic_calendar",
    label: "Academic Calendar",
    description: "Session term dates, examination schedule, vacations, and key academic milestones",
    category: "academics",
    canDisable: true,
  },
  {
    type: "school_timings",
    label: "School Timings",
    description: "Summer and winter bell schedules, assembly hours, and office visiting hours",
    category: "academics",
    canDisable: true,
  },
  {
    type: "school_houses",
    label: "School Houses",
    description: "Student house system, house colours, mottos, and leadership spirit",
    category: "academics",
    canDisable: true,
  },
  {
    type: "clubs_activities",
    label: "Clubs & Activities",
    description: "Science, Robotics, Eco, Literary, Performing Arts, and Sports clubs",
    category: "academics",
    canDisable: true,
  },
  {
    type: "student_council",
    label: "Student Council",
    description: "Head Boy, Head Girl, Prefects, and House Captains directory",
    category: "academics",
    canDisable: true,
  },
  {
    type: "infrastructure_showcase",
    label: "Infrastructure Showcase",
    description: "Detailed overview of classrooms, laboratories, library, and sports campus",
    category: "academics",
    canDisable: true,
  },
  {
    type: "image_carousel",
    label: "Image Carousel",
    description: "Full-width campus photo slider for facilities, celebrations, and events",
    category: "media",
    canDisable: true,
  },
  {
    type: "image_with_text",
    label: "Image with Text",
    description: "Balanced split layout combining high-resolution campus photography with narrative copy",
    category: "branding",
    canDisable: true,
  },
  {
    type: "admission_cta_banner",
    label: "Admission CTA Banner",
    description: "Prominent call-to-action banner inviting parents to apply or book a campus visit",
    category: "engagement",
    canDisable: true,
  },
  {
    type: "admission_process",
    label: "Admission Process Timeline",
    description: "Clear step-by-step admissions journey from enquiry to seat confirmation",
    category: "engagement",
    canDisable: true,
  },
  {
    type: "eligibility_criteria",
    label: "Eligibility Criteria",
    description: "Age limit and academic readiness criteria per class wing",
    category: "engagement",
    canDisable: true,
  },
  {
    type: "required_documents",
    label: "Required Documents",
    description: "Checklist of documents required during admission verification",
    category: "engagement",
    canDisable: true,
  },
  {
    type: "online_admission_form",
    label: "Online Admission Application",
    description: "Structured admission application form generating an application reference number",
    category: "engagement",
    canDisable: true,
  },
  {
    type: "tc_search",
    label: "Transfer Certificate Search",
    description: "Privacy-conscious exact lookup for authorized public Transfer Certificates",
    category: "engagement",
    canDisable: true,
  },
  {
    type: "annual_reports",
    label: "Annual Reports",
    description: "Academic year-wise school annual report PDFs synced with Content Hub",
    category: "media",
    canDisable: true,
  },
  {
    type: "custom_cta",
    label: "Custom CTA",
    description: "Configurable announcement and action button block for any page",
    category: "engagement",
    canDisable: true,
  },
  {
    type: "divider_spacer",
    label: "Divider & Spacer",
    description: "Clean visual separator line or vertical spacing block between sections",
    category: "layout",
    canDisable: true,
  },
  {
    type: "maps",
    label: "Google Maps Embed",
    description: "Interactive campus location map for visiting parents",
    category: "layout",
    canDisable: true,
  },
  {
    type: "footer",
    label: "Footer",
    description: "Quick page links, social links, copyright, and MyZkool Parent Portal link",
    category: "layout",
    canDisable: false,
    singleton: true,
  },
];

export interface SchoolSeedContext {
  name?: string;
  city?: string;
  state?: string;
  affiliation_board?: string | null;
  principal_name?: string | null;
  address?: string | null;
  contact_phone?: string | null;
  official_email?: string | null;
}

export interface WebsiteSeedContext {
  site_name?: string;
  tagline?: string | null;
  about_text?: string | null;
  google_maps_embed_url?: string | null;
  office_hours?: string | null;
}

export function createSectionBlock(
  type: WebsiteSectionType,
  order: number,
  school?: SchoolSeedContext,
  website?: WebsiteSeedContext
): WebsiteSectionBlock {
  const schoolName = school?.name || website?.site_name || "Our School";
  const city = school?.city ? ` in ${school.city}` : "";
  const board = school?.affiliation_board || "K-12";
  const catalogMeta = WEBSITE_SECTION_CATALOG.find((c) => c.type === type);
  const id = `${type}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  const base: WebsiteSectionBlock = {
    id,
    type,
    label: catalogMeta?.label || type,
    description: catalogMeta?.description,
    isEnabled: true,
    canDisable: catalogMeta?.canDisable ?? true,
    order,
    settings: {
      spacing: "normal",
    },
  };

  switch (type) {
    case "header_nav":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: website?.site_name || schoolName,
          ctaText: "Admissions",
          ctaUrl: "#enquiry",
          secondaryCtaText: "Parent Portal",
        },
      };
    case "admission_announcement":
      return {
        ...base,
        settings: {
          ...base.settings,
          badgeText: "Admissions Open",
          heading: `Admissions Open for the Upcoming Academic Session at ${schoolName}`,
          ctaText: "Enquire Now",
          ctaUrl: "#enquiry",
        },
      };
    case "hero":
      return {
        ...base,
        settings: {
          ...base.settings,
          badgeText: board ? `${board} Curriculum` : "Academic Excellence",
          heading: `Welcome to ${schoolName}`,
          subheading:
            website?.tagline ||
            `Empowering learners${city} with strong academics, character, and future-ready skills.`,
          ctaText: "Apply for Admission",
          ctaUrl: "#enquiry",
          secondaryCtaText: "Explore Programmes",
          secondaryCtaUrl: "#programmes",
        },
      };
    case "about":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: `About ${schoolName}`,
          subheading: "Our Mission, Vision & Educational Ethos",
          description:
            website?.about_text ||
            `${schoolName} delivers holistic ${board} education focused on conceptual clarity, discipline, creativity, and compassionate mentorship.`,
        },
      };
    case "principal":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "From the Principal's Desk",
          personName: school?.principal_name || "The Principal",
          personTitle: "Principal & Academic Head",
          description: `At ${schoolName}, every student is guided to cultivate curiosity, integrity, and confidence across academics, sports, and community values.`,
        },
      };
    case "chairman":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Chairman's Message",
          personName: "Office of the Chairman",
          personTitle: "Chairman / Managing Trustee",
          description: `Our commitment at ${schoolName} is to provide safe infrastructure, dedicated teachers, and transparent partnership with parents.`,
        },
      };
    case "stats":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "School at a Glance",
          subheading: "Key milestones and institutional indicators",
          items: [
            { id: "st-1", value: "100%", label: "Academic Focus" },
            { id: "st-2", value: "25:1", label: "Student-Teacher Ratio" },
            { id: "st-3", value: board || "K-12", label: "Curriculum Stream" },
            { id: "st-4", value: "Digital", label: "Smart Campus" },
          ],
        },
      };
    case "programmes":
    case "academics":
      return {
        ...base,
        type: "programmes",
        settings: {
          ...base.settings,
          heading: "Academic Programmes",
          subheading: `Structured ${board} learning pathways across every stage`,
          items: [
            {
              id: "prog-1",
              title: "Foundational Wing (Nursery – Class II)",
              description: "Play-based literacy, numeracy, art, and joyful discovery.",
            },
            {
              id: "prog-2",
              title: "Preparatory & Middle (Classes III – VIII)",
              description: "Strong STEM foundations, languages, robotics, and project learning.",
            },
            {
              id: "prog-3",
              title: "Secondary & Senior Secondary (Classes IX – XII)",
              description: "Board readiness, laboratory practicals, and career guidance.",
            },
          ],
        },
      };
    case "facilities":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Campus Facilities",
          subheading: "Designed for safe, active, and modern student development",
          items: [
            {
              id: "fac-1",
              title: "Smart Classrooms & Digital Boards",
              description: "Interactive visual lessons with bright, ventilated seating.",
            },
            {
              id: "fac-2",
              title: "Science, Computer & Robotics Labs",
              description: "Hands-on experimentation facilities tailored to each grade.",
            },
            {
              id: "fac-3",
              title: "Library, Sports Ground & Safe Transport",
              description: "Comprehensive books, indoor/outdoor games, and GPS-tracked buses.",
            },
          ],
        },
      };
    case "faculty":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Our Faculty Members",
          subheading: "Experienced educators committed to individual student mentorship",
          items: [],
        },
      };
    case "achievements":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Achievements & Honours",
          subheading: "Celebrated milestones in board exams, sports, and co-curriculars",
          items: [],
        },
      };
    case "gallery":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Campus Photo Gallery",
          subheading: "Moments from classrooms, laboratories, annual celebrations, and sports",
          items: [],
        },
      };
    case "news":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "News, Notices & Circulars",
          subheading: "Published official announcements and downloadable circulars",
        },
      };
    case "events":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Upcoming Events",
          subheading: "Scheduled campus activities and important dates",
        },
      };
    case "testimonials":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Parent & Community Voices",
          subheading: "Reflections shared by families in our school community",
          items: [],
        },
      };
    case "admission_enquiry":
    case "admission_cta":
      return {
        ...base,
        type: "admission_enquiry",
        settings: {
          ...base.settings,
          heading: "Admissions Enquiry",
          subheading: "Submit your details below and our admissions desk will reach out.",
          ctaText: "Submit Admission Enquiry",
        },
      };
    case "contact":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Contact Information",
          subheading: website?.office_hours || "Mon – Sat, 8:00 AM to 2:30 PM",
        },
      };
    case "maps":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Campus Location Map",
          mapEmbedUrl: website?.google_maps_embed_url || "",
        },
      };
    case "vision_mission":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Our Vision & Mission",
          subheading: `Guiding principles of ${schoolName}`,
          visionText: `To nurture curious minds, ethical values, and lifelong learners equipped for a rapidly evolving world.`,
          missionText: `To provide inclusive, joyful, and concept-driven ${board} education supported by safe facilities and caring mentors.`,
          items: [],
        },
      };
    case "curriculum":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Curriculum & Assessment",
          subheading: `Aligned with ${board} academic standards and experiential learning`,
          description: `Our academic framework blends foundational literacy and numeracy, inquiry-led science, languages, technology, and continuous formative evaluation.`,
          items: [],
        },
      };
    case "fee_structure":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Fee Structure & Schedules",
          subheading: "Transparent published fee schedule for the current academic session",
          description: "Fee schedules published here reflect active MyZkool Fee Structures configured by the school office.",
          items: [],
        },
      };
    case "transport_info":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Safe Campus Transport",
          subheading: "GPS-enabled bus routes with trained attendants across nearby neighbourhoods",
          description: "School buses operate on fixed morning and afternoon schedules covering major stops.",
          items: [],
        },
      };
    case "student_life":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Student Life & Beyond the Classroom",
          subheading: "Clubs, houses, athletics, performing arts, and leadership programmes",
          items: [],
        },
      };
    case "video_gallery":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Campus Video Showcase",
          subheading: "Annual functions, virtual campus tours, and student highlights",
          items: [],
        },
      };
    case "faq":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Frequently Asked Questions",
          subheading: "Quick answers for prospective families and parents",
          items: [
            {
              id: "faq-1",
              question: "How can parents apply for admission?",
              answer: "Parents can submit an online Admission Enquiry form directly through this website or visit the school admissions office during working hours.",
            },
            {
              id: "faq-2",
              question: "Is school bus transport available?",
              answer: "Yes, covered transport routes operate across designated stops. Please contact the school transport desk for route availability.",
            },
          ],
        },
      };
    case "downloads":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Official Downloads & Prospectus",
          subheading: "Download admission forms, academic calendars, and circulars",
          items: [],
        },
      };
    case "mandatory_disclosure":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Mandatory Public Disclosure",
          subheading: "Official compliance certificates, affiliation details, and statutory records",
          items: [],
        },
      };
    case "contact_form":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Send Us a Message",
          subheading: "Have a general question for the school office? Write to us below.",
          ctaText: "Send Message",
        },
      };
    case "rich_content":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Institutional Information",
          subheading: schoolName,
          description: "",
          items: [],
        },
      };
    case "quick_links":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Quick Access",
          subheading: "Direct links to essential parent and visitor resources",
          items: [
            { id: "ql-1", title: "Admissions", description: "Apply online & enquiry desk", linkUrl: "/admissions", badge: "Open" },
            { id: "ql-2", title: "Fee Structure", description: "Session-wise fee schedules", linkUrl: "/admissions/fee-structure" },
            { id: "ql-3", title: "Mandatory Disclosure", description: "Board & safety documents", linkUrl: "/mandatory-disclosure" },
            { id: "ql-4", title: "Downloads", description: "Prospectus, forms & circulars", linkUrl: "/downloads" },
          ],
        },
      };
    case "school_history":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: `Our History & Heritage`,
          subheading: `The journey of ${schoolName}`,
          description: `Founded with a mission to deliver holistic ${board} education grounded in character and inquiry.`,
          items: [],
        },
      };
    case "management_committee":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "School Management Committee",
          subheading: "Members overseeing governance, compliance, and academic excellence",
          items: [],
        },
      };
    case "board_affiliation":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Affiliation & Recognition",
          subheading: `Recognized institutional credentials for ${schoolName}`,
          description: `${schoolName} follows the ${board} curriculum and maintains statutory compliance records under Mandatory Public Disclosure.`,
          items: [],
        },
      };
    case "academic_results":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Board Examination Results",
          subheading: "Verified academic performance trends",
          items: [],
        },
      };
    case "board_toppers":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Board Examination Achievers",
          subheading: "Students recognized for academic distinction",
          items: [],
        },
      };
    case "academic_calendar":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Academic Calendar",
          subheading: "Session dates, terms, and examination windows",
          items: [],
        },
      };
    case "school_timings":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "School & Office Timings",
          subheading: website?.office_hours || "Mon – Sat Campus Schedule",
          items: [],
        },
      };
    case "school_houses":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "School House System",
          subheading: "Fostering teamwork, sportsmanship, and healthy competition",
          items: [],
        },
      };
    case "clubs_activities":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Clubs & Co-Curricular Societies",
          subheading: "Student-led clubs nurturing creativity, STEM, and leadership",
          items: [],
        },
      };
    case "student_council":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Student Council & Prefectorial Board",
          subheading: "Student leaders representing houses and school values",
          items: [],
        },
      };
    case "infrastructure_showcase":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Campus Infrastructure",
          subheading: "Classrooms, science & computer labs, library, and sports facilities",
          items: [],
        },
      };
    case "image_carousel":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Campus Highlights Carousel",
          subheading: "A visual walkthrough of our classrooms and student activities",
          items: [],
        },
      };
    case "image_with_text":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: `Experience Learning at ${schoolName}`,
          subheading: "Concept clarity, caring faculty, and safe campus spaces",
          description: `Discover how our balanced curriculum blends academics, laboratories, arts, and athletics.`,
          imageUrl: "",
        },
      };
    case "admission_cta_banner":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: `Admissions Open at ${schoolName}`,
          subheading: "Schedule a campus visit or submit an online admission application today.",
          ctaText: "Apply Online",
          ctaUrl: "/admissions/apply",
          secondaryCtaText: "Enquire Now",
          secondaryCtaUrl: "#enquiry",
        },
      };
    case "admission_process":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Admission Process Step-by-Step",
          subheading: "Simple, transparent enrolment journey",
          items: [],
        },
      };
    case "eligibility_criteria":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Age & Eligibility Criteria",
          subheading: "Aligned with National Education Policy (NEP) guidelines",
          items: [],
        },
      };
    case "required_documents":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Documents Required for Admission",
          subheading: "Please keep original and self-attested copies ready during verification",
          items: [],
        },
      };
    case "online_admission_form":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Online Admission Application",
          subheading: "Complete the application form below to receive an instant Application Reference Number.",
          ctaText: "Submit Application",
        },
      };
    case "tc_search":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Transfer Certificate Verification",
          subheading: "Verify an authorized public Transfer Certificate using TC Number & Admission Number",
          ctaText: "Verify Certificate",
        },
      };
    case "annual_reports":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Annual School Reports",
          subheading: "Published academic year reports summarizing activities and outcomes",
          items: [],
        },
      };
    case "custom_cta":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Need Assistance?",
          subheading: "Reach out to the school office for personalized guidance.",
          ctaText: "Contact Us",
          ctaUrl: "/contact",
        },
      };
    case "divider_spacer":
      return {
        ...base,
        settings: {
          ...base.settings,
          heading: "Section Divider",
          spacing: "compact",
        },
      };
    case "footer":
    case "contact_footer":
      return {
        ...base,
        type: "footer",
        settings: {
          ...base.settings,
          heading: website?.site_name || schoolName,
          description: `© ${new Date().getFullYear()} ${website?.site_name || schoolName}. All rights reserved.`,
        },
      };
    default:
      return base;
  }
}

export function sanitizeSectionBlock(block: WebsiteSectionBlock): WebsiteSectionBlock {
  const s = block.settings || {};
  return {
    ...block,
    id: sanitizePlainText(block.id, 80) || `sec-${Date.now().toString(36)}`,
    label: sanitizePlainText(block.label, 120),
    description: block.description ? sanitizePlainText(block.description, 300) : undefined,
    settings: {
      ...s,
      heading: s.heading !== undefined ? sanitizePlainText(s.heading, 240) : undefined,
      subheading: s.subheading !== undefined ? sanitizePlainText(s.subheading, 400) : undefined,
      description: s.description !== undefined ? sanitizeMultilineText(s.description, 6000) : undefined,
      badgeText: s.badgeText !== undefined ? sanitizePlainText(s.badgeText, 100) : undefined,
      ctaText: s.ctaText !== undefined ? sanitizePlainText(s.ctaText, 100) : undefined,
      ctaUrl: s.ctaUrl !== undefined ? sanitizeSafeUrl(s.ctaUrl) || (s.ctaUrl.startsWith("#") ? s.ctaUrl : "") : undefined,
      secondaryCtaText:
        s.secondaryCtaText !== undefined ? sanitizePlainText(s.secondaryCtaText, 100) : undefined,
      secondaryCtaUrl:
        s.secondaryCtaUrl !== undefined
          ? sanitizeSafeUrl(s.secondaryCtaUrl) || (s.secondaryCtaUrl.startsWith("#") ? s.secondaryCtaUrl : "")
          : undefined,
      imageUrl: s.imageUrl !== undefined ? sanitizeSafeUrl(s.imageUrl) : undefined,
      personName: s.personName !== undefined ? sanitizePlainText(s.personName, 150) : undefined,
      personTitle: s.personTitle !== undefined ? sanitizePlainText(s.personTitle, 150) : undefined,
      backgroundColor: s.backgroundColor ? sanitizePlainText(s.backgroundColor, 40) : undefined,
      textColor: s.textColor ? sanitizePlainText(s.textColor, 40) : undefined,
      visionText: s.visionText !== undefined ? sanitizeMultilineText(s.visionText, 3000) : undefined,
      missionText: s.missionText !== undefined ? sanitizeMultilineText(s.missionText, 3000) : undefined,
      mapEmbedUrl: s.mapEmbedUrl !== undefined ? sanitizeGoogleMapsEmbedUrl(s.mapEmbedUrl) : undefined,
      slides: Array.isArray(s.slides)
        ? s.slides.map((slide) => ({
            ...slide,
            id: sanitizePlainText(slide.id, 80) || `slide-${Math.random().toString(36).slice(2, 8)}`,
            imageUrl: slide.imageUrl !== undefined ? sanitizeSafeUrl(slide.imageUrl) : undefined,
            title: slide.title !== undefined ? sanitizePlainText(slide.title, 240) : undefined,
            subtitle: slide.subtitle !== undefined ? sanitizePlainText(slide.subtitle, 400) : undefined,
            badgeText: slide.badgeText !== undefined ? sanitizePlainText(slide.badgeText, 100) : undefined,
            ctaText: slide.ctaText !== undefined ? sanitizePlainText(slide.ctaText, 100) : undefined,
            ctaUrl:
              slide.ctaUrl !== undefined
                ? sanitizeSafeUrl(slide.ctaUrl) || (slide.ctaUrl.startsWith("#") || slide.ctaUrl.startsWith("/") ? slide.ctaUrl : "")
                : undefined,
          }))
        : s.slides,
      items: Array.isArray(s.items)
        ? s.items.map((item) => {
            const videoInfo = item.videoUrl ? sanitizeSafeVideoUrl(item.videoUrl) : null;
            return {
              ...item,
              id: sanitizePlainText(item.id, 80) || `item-${Math.random().toString(36).slice(2, 8)}`,
              title: item.title !== undefined ? sanitizePlainText(item.title, 200) : undefined,
              subtitle: item.subtitle !== undefined ? sanitizePlainText(item.subtitle, 200) : undefined,
              description:
                item.description !== undefined ? sanitizeMultilineText(item.description, 3000) : undefined,
              value: item.value !== undefined ? sanitizePlainText(item.value, 200) : undefined,
              label: item.label !== undefined ? sanitizePlainText(item.label, 150) : undefined,
              role: item.role !== undefined ? sanitizePlainText(item.role, 150) : undefined,
              author: item.author !== undefined ? sanitizePlainText(item.author, 150) : undefined,
              quote: item.quote !== undefined ? sanitizeMultilineText(item.quote, 1500) : undefined,
              question: item.question !== undefined ? sanitizePlainText(item.question, 300) : undefined,
              answer: item.answer !== undefined ? sanitizeMultilineText(item.answer, 2500) : undefined,
              category: item.category !== undefined ? sanitizePlainText(item.category, 80) : undefined,
              badge: item.badge !== undefined ? sanitizePlainText(item.badge, 80) : undefined,
              dateLabel: item.dateLabel !== undefined ? sanitizePlainText(item.dateLabel, 100) : undefined,
              amountLabel: item.amountLabel !== undefined ? sanitizePlainText(item.amountLabel, 120) : undefined,
              imageUrl: item.imageUrl !== undefined ? sanitizeSafeUrl(item.imageUrl) : undefined,
              videoUrl: item.videoUrl !== undefined ? (videoInfo?.embedUrl || "") : undefined,
              fileUrl: item.fileUrl !== undefined ? sanitizeSafeUrl(item.fileUrl) : undefined,
              linkUrl: item.linkUrl !== undefined ? sanitizeSafeUrl(item.linkUrl) : undefined,
              consentConfirmed: item.consentConfirmed === true ? true : undefined,
            };
          })
        : s.items,
    },
  };
}

export function sanitizeSectionList(sections: WebsiteSectionBlock[]): WebsiteSectionBlock[] {
  return sections.map((sec, idx) => ({
    ...sanitizeSectionBlock(sec),
    order: idx,
  }));
}

function normalizeLegacyKey(key: string): WebsiteSectionType {
  if (key === "academics") return "programmes";
  if (key === "admission_cta") return "admission_enquiry";
  if (key === "contact_footer") return "footer";
  return (key as WebsiteSectionType) || "about";
}

/**
 * Converts HomePageContent (legacy JSONB) into ordered version-1 WebsiteSectionBlock[].
 */
export function homeContentToSections(
  homeContent: Record<string, any> | null | undefined,
  school?: SchoolSeedContext,
  website?: WebsiteSeedContext
): WebsiteSectionBlock[] {
  const hc = homeContent || {};
  const legacyToggles: Array<{ key: string; label?: string; isEnabled?: boolean; canDisable?: boolean }> =
    Array.isArray(hc.sections) && hc.sections.length > 0
      ? hc.sections
      : [
          { key: "header_nav", isEnabled: true, canDisable: false },
          { key: "admission_announcement", isEnabled: true, canDisable: true },
          { key: "hero", isEnabled: true, canDisable: false },
          { key: "about", isEnabled: true, canDisable: true },
          { key: "principal", isEnabled: true, canDisable: true },
          { key: "programmes", isEnabled: true, canDisable: true },
          { key: "facilities", isEnabled: true, canDisable: true },
          { key: "gallery", isEnabled: true, canDisable: true },
          { key: "stats", isEnabled: true, canDisable: true },
          { key: "news", isEnabled: true, canDisable: true },
          { key: "events", isEnabled: true, canDisable: true },
          { key: "faculty", isEnabled: false, canDisable: true },
          { key: "testimonials", isEnabled: false, canDisable: true },
          { key: "admission_enquiry", isEnabled: true, canDisable: true },
          { key: "contact", isEnabled: true, canDisable: true },
          { key: "maps", isEnabled: Boolean(website?.google_maps_embed_url), canDisable: true },
          { key: "footer", isEnabled: true, canDisable: false },
        ];

  const blocks: WebsiteSectionBlock[] = [];
  const seen = new Set<string>();

  const ensureSection = (type: WebsiteSectionType, isEnabled: boolean, idx: number) => {
    const block = createSectionBlock(type, idx, school, website);
    block.isEnabled = isEnabled;

    if (type === "hero" && hc.hero) {
      block.settings = {
        ...block.settings,
        heading: hc.hero.headline || block.settings.heading,
        subheading: hc.hero.description || block.settings.subheading,
        ctaText: hc.hero.ctaText || block.settings.ctaText,
        imageUrl: hc.hero.backgroundImageUrl || block.settings.imageUrl,
      };
    } else if (type === "principal" && hc.principal) {
      block.settings = {
        ...block.settings,
        personName: hc.principal.name || block.settings.personName,
        personTitle: hc.principal.title || block.settings.personTitle,
        description: hc.principal.message || block.settings.description,
        imageUrl: hc.principal.photoUrl || block.settings.imageUrl,
      };
    } else if (type === "facilities" && Array.isArray(hc.facilities)) {
      block.settings = {
        ...block.settings,
        items: hc.facilities.map((f: any) => ({
          id: f.id || `fac-${Math.random().toString(36).slice(2, 7)}`,
          title: f.title,
          description: f.description,
          imageUrl: f.imageUrl,
        })),
      };
    } else if (type === "gallery" && Array.isArray(hc.gallery)) {
      block.settings = {
        ...block.settings,
        items: hc.gallery.map((g: any) => ({
          id: g.id || `gal-${Math.random().toString(36).slice(2, 7)}`,
          title: g.title || "",
          category: g.category || "campus",
          imageUrl: g.imageUrl,
        })),
      };
    } else if (type === "stats" && Array.isArray(hc.stats)) {
      block.settings = {
        ...block.settings,
        items: hc.stats.map((s: any) => ({
          id: s.id || `stat-${Math.random().toString(36).slice(2, 7)}`,
          value: s.value,
          label: s.label,
        })),
      };
    } else if (type === "testimonials" && Array.isArray(hc.testimonials)) {
      block.settings = {
        ...block.settings,
        items: hc.testimonials.map((t: any) => ({
          id: t.id || `test-${Math.random().toString(36).slice(2, 7)}`,
          quote: t.quote,
          author: t.author,
          role: t.role,
        })),
      };
    }

    blocks.push(block);
    seen.add(type);
  };

  if (!legacyToggles.some((t) => t.key === "header_nav")) {
    ensureSection("header_nav", true, 0);
  }

  legacyToggles.forEach((toggle) => {
    const mappedType = normalizeLegacyKey(toggle.key);
    if (mappedType === "footer" && !seen.has("contact")) {
      ensureSection("contact", true, blocks.length);
    }
    ensureSection(mappedType, toggle.isEnabled !== false, blocks.length);
  });

  if (!seen.has("footer")) {
    ensureSection("footer", true, blocks.length);
  }

  return sanitizeSectionList(blocks);
}

/**
 * Projects structured WebsiteSectionBlock[] back into HomePageContent so legacy callers stay synchronized.
 */
export function sectionsToHomeContent(
  sections: WebsiteSectionBlock[],
  existing?: Record<string, any> | null
): Record<string, any> {
  const prev = existing || {};
  const heroSec = sections.find((s) => s.type === "hero");
  const principalSec = sections.find((s) => s.type === "principal");
  const facilitiesSec = sections.find((s) => s.type === "facilities");
  const gallerySec = sections.find((s) => s.type === "gallery");
  const statsSec = sections.find((s) => s.type === "stats");
  const testimonialsSec = sections.find((s) => s.type === "testimonials");

  return {
    ...prev,
    schemaVersion: SECTION_SCHEMA_VERSION,
    hero: {
      headline: heroSec?.settings?.heading ?? prev.hero?.headline ?? "",
      description: heroSec?.settings?.subheading ?? prev.hero?.description ?? "",
      ctaText: heroSec?.settings?.ctaText ?? prev.hero?.ctaText ?? "Apply for Admission",
      backgroundImageUrl: heroSec?.settings?.imageUrl ?? prev.hero?.backgroundImageUrl ?? "",
    },
    principal: {
      name: principalSec?.settings?.personName ?? prev.principal?.name ?? "",
      title: principalSec?.settings?.personTitle ?? prev.principal?.title ?? "Principal",
      message: principalSec?.settings?.description ?? prev.principal?.message ?? "",
      photoUrl: principalSec?.settings?.imageUrl ?? prev.principal?.photoUrl ?? "",
    },
    facilities: (facilitiesSec?.settings?.items ?? prev.facilities ?? []).map((item: any) => ({
      id: item.id,
      title: item.title || "",
      description: item.description || "",
      imageUrl: item.imageUrl,
    })),
    gallery: (gallerySec?.settings?.items ?? prev.gallery ?? []).map((item: any) => ({
      id: item.id,
      imageUrl: item.imageUrl || "",
      title: item.title || "",
      category: item.category || "campus",
    })),
    stats: (statsSec?.settings?.items ?? prev.stats ?? []).map((item: any) => ({
      id: item.id,
      value: item.value || "",
      label: item.label || "",
    })),
    testimonials: (testimonialsSec?.settings?.items ?? prev.testimonials ?? []).map((item: any) => ({
      id: item.id,
      quote: item.quote || "",
      author: item.author || "",
      role: item.role || "",
    })),
    announcements: prev.announcements || [],
    socialLinks: prev.socialLinks || {},
    sections: sections.map((s) => ({
      key: s.type === "programmes" ? "academics" : s.type === "admission_enquiry" ? "admission_cta" : s.type === "footer" ? "contact_footer" : s.type,
      label: s.label,
      description: s.description || "",
      isEnabled: s.isEnabled,
      canDisable: s.canDisable,
    })),
  };
}
