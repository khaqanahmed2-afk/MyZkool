/**
 * Unified School Website Renderer
 * Shared rendering engine used by BOTH WebsiteEditorPage (live preview) and PublicSchoolWebsite (live visitors),
 * guaranteeing zero visual discrepancy between draft preview and published site.
 */

import React, { useState } from "react";
import {
  Building2,
  Phone,
  Mail,
  MapPin,
  Clock,
  ArrowRight,
  Sparkles,
  BookOpen,
  Calendar,
  Award,
  Users,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Facebook,
  Twitter,
  Instagram,
  Youtube,
  Linkedin,
  X,
  Menu,
  FileText,
  Pin,
  Download,
  GraduationCap,
  ChevronDown,
} from "lucide-react";
import type { WebsiteSectionBlock } from "../../../packages/shared/src/schemas/website";
import {
  sanitizeSafeUrl,
  sanitizeGoogleMapsEmbedUrl,
} from "../../../packages/shared/src/schemas/website";
import type { SchoolWebsite, WebsitePost } from "../../types/website";
import {
  HeroBannerSlider,
  VisionMissionSection,
  VideoGallerySection,
  FaqAccordionSection,
  DocumentsLibrarySection,
  FeeScheduleSection,
  TransportRoutesSection,
  RichOrCurriculumSection,
  ContactMessageFormSection,
  type PublicErpContextPayload,
  type ContactSubmissionPayload,
} from "./SchoolWebsiteExtraSections";
import {
  QuickLinksGridSection,
  MandatoryCbseDisclosureSection,
  TransferCertificateLookupSection,
  AnnualReportsArchiveSection,
  OnlineAdmissionApplicationSection,
  GenericPhase4Section,
  type AdmissionApplicationPayload,
  type TcLookupResult,
} from "./SchoolWebsiteCbseSections";

export interface NavPageItem {
  id: string;
  slug: string;
  title: string;
  parent_page_id?: string | null;
  show_in_navigation?: boolean;
  show_in_footer?: boolean;
  is_enabled?: boolean;
  status?: string;
}

export interface EnquirySubmissionPayload {
  student_name: string;
  parent_name: string;
  phone: string;
  email: string;
  class_grade: string;
  message: string;
  privacy_consent: boolean;
  website_url_honeypot: string;
}

export type { ContactSubmissionPayload, PublicErpContextPayload, AdmissionApplicationPayload, TcLookupResult };

export interface SchoolWebsiteRendererProps {
  website: Partial<SchoolWebsite> & {
    social_links?: Record<string, string>;
    office_hours?: string | null;
    google_maps_embed_url?: string | null;
  };
  schoolName: string;
  schoolSubdomain?: string;
  affiliationBoard?: string | null;
  sections: WebsiteSectionBlock[];
  pages?: NavPageItem[];
  activeSlug?: string;
  posts?: WebsitePost[];
  documents?: any[];
  publicErp?: PublicErpContextPayload;
  cbseDisclosure?: any;
  annualReports?: any[];
  navigationItems?: any[];
  isPreviewMode?: boolean;
  selectedSectionId?: string | null;
  onSelectSection?: (sectionId: string) => void;
  onNavigateSlug?: (slug: string) => void;
  onSubmitEnquiry?: (
    payload: EnquirySubmissionPayload
  ) => Promise<{ success: boolean; error?: string }>;
  onSubmitContact?: (
    payload: ContactSubmissionPayload
  ) => Promise<{ success: boolean; error?: string }>;
  onSubmitAdmissionApplication?: (
    payload: AdmissionApplicationPayload
  ) => Promise<{ success: boolean; referenceNo?: string; error?: string }>;
  onLookupTc?: (tcNumber: string, admissionNumber: string) => Promise<TcLookupResult>;
}

const SPACING_CLASSES: Record<string, string> = {
  compact: "py-8 sm:py-10",
  normal: "py-12 sm:py-16",
  spacious: "py-16 sm:py-24",
};

export const SchoolWebsiteRenderer: React.FC<SchoolWebsiteRendererProps> = ({
  website,
  schoolName,
  schoolSubdomain = "",
  affiliationBoard,
  sections,
  pages = [],
  activeSlug = "home",
  posts = [],
  documents = [],
  publicErp,
  cbseDisclosure,
  annualReports = [],
  navigationItems = [],
  isPreviewMode = false,
  selectedSectionId = null,
  onSelectSection,
  onNavigateSlug,
  onSubmitEnquiry,
  onSubmitContact,
  onSubmitAdmissionApplication,
  onLookupTc,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openDropdownId, setOpenDropdownId] = useState<string | null>(null);
  const [galleryCategory, setGalleryCategory] = useState("all");
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  // Live Admission Enquiry form state
  const [studentName, setStudentName] = useState("");
  const [parentName, setParentName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [classGrade, setClassGrade] = useState("Nursery");
  const [message, setMessage] = useState("");
  const [privacyConsent, setPrivacyConsent] = useState(true);
  const [honeypot, setHoneypot] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [enquiryStatus, setEnquiryStatus] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const primary = website.primary_color || "#2158E0";
  const secondary = website.secondary_color || "#141A2E";
  const accent = website.accent_color || "#10B981";
  const fontFamily = website.font_family || "Inter, sans-serif";
  const headerStyle = (website.header_style as string) || "standard";
  const footerStyle = (website.footer_style as string) || "rich";
  const siteTitle = website.site_name || schoolName || "School Portal";
  const socialLinks = website.social_links || {};

  const navPages = pages.filter(
    (p) => p.is_enabled !== false && p.show_in_navigation !== false && (isPreviewMode || (p.status || "published") === "published")
  );
  const footerPages = pages.filter(
    (p) => p.is_enabled !== false && p.show_in_footer !== false && (isPreviewMode || (p.status || "published") === "published")
  );
  const activeNavRecords = (navigationItems || []).filter((n) => n.is_enabled !== false);
  const customHeaderItems = activeNavRecords.filter((n) => n.location === "header" || n.location === "both");
  const customFooterItems = activeNavRecords.filter((n) => n.location === "footer" || n.location === "both");

  const syntheticHeaderPages: NavPageItem[] =
    customHeaderItems.length > 0
      ? customHeaderItems.map((n) => ({
          id: n.id,
          slug: String(n.url || "").replace(/^\/+/, "") || "home",
          title: n.label,
          parent_page_id: n.parent_id || null,
          externalUrl: n.target_type === "external" ? n.url : undefined,
          openInNewTab: Boolean(n.open_in_new_tab),
        } as NavPageItem & { externalUrl?: string; openInNewTab?: boolean }))
      : navPages;

  const syntheticNavIds = new Set(syntheticHeaderPages.map((p) => p.id));
  const topLevelNavPages = syntheticHeaderPages.filter((p) => !p.parent_page_id || !syntheticNavIds.has(p.parent_page_id));
  const childNavByParent = new Map<string, NavPageItem[]>();
  for (const p of syntheticHeaderPages) {
    if (p.parent_page_id && syntheticNavIds.has(p.parent_page_id)) {
      const list = childNavByParent.get(p.parent_page_id) || [];
      list.push(p);
      childNavByParent.set(p.parent_page_id, list);
    }
  }
  const effectiveFooterPages: NavPageItem[] =
    customFooterItems.length > 0
      ? customFooterItems.map((n) => ({
          id: n.id,
          slug: String(n.url || "").replace(/^\/+/, "") || "home",
          title: n.label,
        }))
      : footerPages;

  const getPageHref = (slug: string) =>
    schoolSubdomain ? (slug === "home" ? `/s/${schoolSubdomain}` : `/s/${schoolSubdomain}/${slug}`) : `#${slug}`;

  const nowIso = new Date().toISOString();
  const visiblePosts = posts.filter((p) => {
    if (isPreviewMode) return p.status !== "archived";
    if (!p.is_published || p.status !== "published") return false;
    if (p.publication_date && p.publication_date > nowIso) return false;
    if ((p as any).expiry_date && (p as any).expiry_date <= nowIso) return false;
    return true;
  });

  const handleNavClick = (e: React.MouseEvent, slug: string) => {
    if (onNavigateSlug) {
      e.preventDefault();
      onNavigateSlug(slug);
      setMobileMenuOpen(false);
      setOpenDropdownId(null);
    }
  };

  const handleCtaClick = (e: React.MouseEvent, url?: string, fallbackSlug?: string) => {
    if (!url) return;
    if (url.startsWith("#")) {
      const targetId = url.slice(1);
      const target = document.getElementById(targetId);
      if (target) {
        e.preventDefault();
        target.scrollIntoView({ behavior: "smooth" });
        return;
      }
      const slugMatch = pages.find(
        (p) => p.is_enabled !== false && (p.slug === targetId || p.slug === fallbackSlug)
      );
      if (slugMatch && onNavigateSlug) {
        e.preventDefault();
        onNavigateSlug(slugMatch.slug);
      }
      return;
    }
    if (url.startsWith("/") && !url.startsWith("/parent-login") && onNavigateSlug) {
      const cleanSlug = url.replace(/^\/+/, "");
      const matched = pages.find((p) => p.is_enabled !== false && p.slug === cleanSlug);
      if (matched) {
        e.preventDefault();
        onNavigateSlug(matched.slug);
      }
    }
  };

  const handleEnquiryFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPreviewMode) {
      setEnquiryStatus({
        type: "success",
        text: "Preview check passed! Live visitors submitting here will create real Admission Enquiries.",
      });
      return;
    }
    if (!onSubmitEnquiry) return;
    setSubmitting(true);
    setEnquiryStatus(null);
    try {
      const res = await onSubmitEnquiry({
        student_name: studentName.trim(),
        parent_name: parentName.trim(),
        phone: phone.trim(),
        email: email.trim(),
        class_grade: classGrade,
        message: message.trim(),
        privacy_consent: privacyConsent,
        website_url_honeypot: honeypot,
      });
      if (res.success) {
        setEnquiryStatus({
          type: "success",
          text: `Thank you, ${parentName.trim()}! Your admission enquiry has been received.`,
        });
        setStudentName("");
        setParentName("");
        setPhone("");
        setEmail("");
        setMessage("");
      } else {
        setEnquiryStatus({
          type: "error",
          text: res.error || "Unable to submit enquiry. Please verify all fields.",
        });
      }
    } catch (err: any) {
      setEnquiryStatus({
        type: "error",
        text: err?.message || "Submission failed. Please try again.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const wrapSection = (sec: WebsiteSectionBlock, contentNode: React.ReactNode) => {
    if (!sec.isEnabled) return null;
    const isSelected = Boolean(onSelectSection && selectedSectionId === sec.id);
    return (
      <div
        key={sec.id}
        onClick={
          onSelectSection
            ? (e) => {
                e.stopPropagation();
                onSelectSection(sec.id);
              }
            : undefined
        }
        className={`relative transition-all ${
          onSelectSection ? "cursor-pointer group" : ""
        } ${isSelected ? "ring-2 ring-blue-500 ring-inset" : ""}`}
      >
        {onSelectSection && (
          <div
            className={`absolute top-2 right-2 z-20 px-2 py-0.5 text-[10px] font-semibold rounded bg-slate-900/80 text-white pointer-events-none transition-opacity ${
              isSelected ? "opacity-100" : "opacity-0 group-hover:opacity-100"
            }`}
          >
            {sec.label}
          </div>
        )}
        {contentNode}
      </div>
    );
  };

  const orderedSections = [...sections].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  const renderSection = (sec: WebsiteSectionBlock) => {
    const s = sec.settings || {};
    const padClass = SPACING_CLASSES[s.spacing || "normal"] || SPACING_CLASSES.normal;
    const customStyle: React.CSSProperties = {
      ...(s.backgroundColor ? { backgroundColor: s.backgroundColor } : {}),
      ...(s.textColor ? { color: s.textColor } : {}),
    };

    switch (sec.type) {
      case "header_nav": {
        const logoUrl = sanitizeSafeUrl(website.logo_url);
        return (
          <header
            className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 shadow-2xs"
            style={customStyle}
          >
            {(website.contact_phone || website.contact_email || website.office_hours) && (
              <div
                className="hidden sm:block text-[11px] text-white/90 py-1.5 px-4 sm:px-6 lg:px-8"
                style={{ backgroundColor: secondary }}
              >
                <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
                  <div className="flex items-center gap-4 truncate">
                    {website.contact_phone && (
                      <a href={`tel:${website.contact_phone}`} className="inline-flex items-center gap-1 hover:text-white">
                        <Phone className="w-3 h-3" aria-hidden="true" />
                        <span>{website.contact_phone}</span>
                      </a>
                    )}
                    {website.contact_email && (
                      <a href={`mailto:${website.contact_email}`} className="inline-flex items-center gap-1 hover:text-white">
                        <Mail className="w-3 h-3" aria-hidden="true" />
                        <span>{website.contact_email}</span>
                      </a>
                    )}
                  </div>
                  {website.office_hours && (
                    <div className="hidden md:flex items-center gap-1 text-white/75 truncate">
                      <Clock className="w-3 h-3" aria-hidden="true" />
                      <span>{website.office_hours}</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            <div
              className={`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center ${
                headerStyle === "centered" ? "justify-between" : "justify-between"
              } gap-4`}
            >
              <a
                href={getPageHref("home")}
                onClick={(e) => handleNavClick(e, "home")}
                className="flex items-center gap-3 min-w-0"
              >
                {logoUrl ? (
                  <img
                    src={logoUrl}
                    alt={`${siteTitle} Logo`}
                    className="w-10 h-10 rounded-lg object-contain border border-slate-200 bg-white p-0.5 shrink-0"
                  />
                ) : (
                  <div
                    className="w-10 h-10 rounded-lg flex items-center justify-center text-white font-bold shrink-0"
                    style={{ backgroundColor: primary }}
                  >
                    <GraduationCap className="w-5 h-5" aria-hidden="true" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-sm sm:text-base font-bold text-slate-900 truncate">
                    {s.heading || siteTitle}
                  </div>
                  {website.tagline && (
                    <div className="text-[11px] text-slate-500 truncate hidden sm:block">
                      {website.tagline}
                    </div>
                  )}
                </div>
              </a>

              <nav aria-label="Main navigation" className="hidden lg:flex items-center gap-1 text-sm font-medium text-slate-700">
                {topLevelNavPages.slice(0, 8).map((p) => {
                  const children = childNavByParent.get(p.id) || [];
                  const isActive = activeSlug === p.slug || children.some((c) => c.slug === activeSlug);
                  const isOpen = openDropdownId === p.id;
                  if (children.length === 0) {
                    return (
                      <a
                        key={p.id}
                        href={getPageHref(p.slug)}
                        onClick={(e) => handleNavClick(e, p.slug)}
                        className={`px-3 py-2 rounded-lg hover:bg-slate-100/80 transition-colors ${
                          isActive ? "font-semibold bg-slate-50" : ""
                        }`}
                        style={isActive ? { color: primary } : undefined}
                      >
                        {p.title}
                      </a>
                    );
                  }
                  return (
                    <div
                      key={p.id}
                      className="relative"
                      onMouseEnter={() => setOpenDropdownId(p.id)}
                      onMouseLeave={() => setOpenDropdownId((cur) => (cur === p.id ? null : cur))}
                    >
                      <button
                        type="button"
                        aria-haspopup="true"
                        aria-expanded={isOpen}
                        onClick={() => setOpenDropdownId(isOpen ? null : p.id)}
                        className={`inline-flex items-center gap-1 px-3 py-2 rounded-lg hover:bg-slate-100/80 transition-colors ${
                          isActive ? "font-semibold bg-slate-50" : ""
                        }`}
                        style={isActive ? { color: primary } : undefined}
                      >
                        <span>{p.title}</span>
                        <ChevronDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                      </button>
                      {isOpen && (
                        <div className="absolute left-0 top-full pt-1 w-56 z-40">
                          <div className="bg-white rounded-xl border border-slate-200 shadow-lg py-1.5">
                            <a
                              href={getPageHref(p.slug)}
                              onClick={(e) => handleNavClick(e, p.slug)}
                              className="block px-4 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 border-b border-slate-100"
                            >
                              {p.title} Overview
                            </a>
                            {children.map((child) => (
                              <a
                                key={child.id}
                                href={getPageHref(child.slug)}
                                onClick={(e) => handleNavClick(e, child.slug)}
                                className={`block px-4 py-2 text-xs hover:bg-slate-50 ${
                                  activeSlug === child.slug ? "font-semibold" : "text-slate-700"
                                }`}
                                style={activeSlug === child.slug ? { color: primary } : undefined}
                              >
                                {child.title}
                              </a>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </nav>

              <div className="hidden md:flex items-center gap-2.5 shrink-0">
                <a
                  href="/login"
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50"
                >
                  Staff Portal
                </a>
                {website.admission_enabled !== false && (
                  <a
                    href={s.ctaUrl || "#enquiry"}
                    onClick={(e) => handleCtaClick(e, s.ctaUrl || "#enquiry", "admissions")}
                    className="px-4 py-2 text-xs font-semibold rounded-lg text-white shadow-sm"
                    style={{ backgroundColor: primary }}
                  >
                    {s.ctaText || "Admissions"}
                  </a>
                )}
              </div>

              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="lg:hidden p-2 rounded-lg text-slate-700 hover:bg-slate-100"
                aria-label="Toggle navigation menu"
                aria-expanded={mobileMenuOpen}
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>

            {mobileMenuOpen && (
              <nav aria-label="Mobile navigation" className="lg:hidden border-t border-slate-200 bg-white px-4 py-3 space-y-1.5 max-h-[75vh] overflow-y-auto">
                {topLevelNavPages.map((p) => {
                  const children = childNavByParent.get(p.id) || [];
                  return (
                    <div key={p.id} className="space-y-1">
                      <a
                        href={getPageHref(p.slug)}
                        onClick={(e) => handleNavClick(e, p.slug)}
                        className="block py-1.5 text-sm font-semibold text-slate-800"
                      >
                        {p.title}
                      </a>
                      {children.length > 0 && (
                        <div className="pl-4 border-l border-slate-200 space-y-1">
                          {children.map((child) => (
                            <a
                              key={child.id}
                              href={getPageHref(child.slug)}
                              onClick={(e) => handleNavClick(e, child.slug)}
                              className="block py-1 text-xs font-medium text-slate-600"
                            >
                              {child.title}
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
                <a href="/login" className="block py-1.5 text-sm font-semibold text-blue-600">
                  Staff Portal Login
                </a>
              </nav>
            )}

            {activeSlug !== "home" && (
              <div className="bg-slate-50 border-t border-slate-200/80 px-4 sm:px-6 lg:px-8 py-2">
                <nav aria-label="Breadcrumb" className="max-w-7xl mx-auto flex items-center gap-1.5 text-xs text-slate-500 flex-wrap">
                  <a href={getPageHref("home")} onClick={(e) => handleNavClick(e, "home")} className="hover:text-slate-900 font-medium">
                    Home
                  </a>
                  {activeSlug.split("/").map((seg, idx, arr) => {
                    const partial = arr.slice(0, idx + 1).join("/");
                    const matched = pages.find((p) => p.slug === partial);
                    const isLast = idx === arr.length - 1;
                    const label = matched?.title || seg.replace(/-/g, " ");
                    return (
                      <React.Fragment key={partial}>
                        <span aria-hidden="true">/</span>
                        {isLast || !matched ? (
                          <span className="font-semibold text-slate-800 capitalize">{label}</span>
                        ) : (
                          <a href={getPageHref(matched.slug)} onClick={(e) => handleNavClick(e, matched.slug)} className="hover:text-slate-900 capitalize">
                            {label}
                          </a>
                        )}
                      </React.Fragment>
                    );
                  })}
                </nav>
              </div>
            )}
          </header>
        );
      }

      case "admission_announcement":
        return (
          <div
            className="text-white px-4 py-2.5 text-center text-xs sm:text-sm font-medium flex flex-wrap items-center justify-center gap-2"
            style={{ backgroundColor: s.backgroundColor || accent }}
          >
            {s.badgeText && (
              <span className="px-2 py-0.5 rounded-full bg-white/20 text-[11px] font-bold uppercase tracking-wide">
                {s.badgeText}
              </span>
            )}
            <span>{s.heading}</span>
            {s.ctaText && (
              <a
                href={s.ctaUrl || "#enquiry"}
                onClick={(e) => handleCtaClick(e, s.ctaUrl || "#enquiry")}
                className="underline font-bold inline-flex items-center gap-1"
              >
                {s.ctaText}
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        );

      case "hero":
        return (
          <HeroBannerSlider
            sec={sec}
            primary={primary}
            secondary={secondary}
            accent={accent}
            siteTitle={siteTitle}
            affiliationBoard={affiliationBoard}
            isPreviewMode={isPreviewMode}
            padClass={padClass}
            customStyle={customStyle}
            onCtaClick={handleCtaClick}
          />
        );

      case "about":
        return (
          <section id="about" className={`${padClass} px-4 sm:px-6 lg:px-8 bg-white`} style={customStyle}>
            <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className={s.imageUrl ? "lg:col-span-7 space-y-4" : "lg:col-span-12 space-y-4"}>
                <span
                  className="text-xs font-bold uppercase tracking-wider"
                  style={{ color: primary }}
                >
                  {s.subheading || "About Our School"}
                </span>
                <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
                  {s.heading || `About ${siteTitle}`}
                </h2>
                <p className="text-slate-600 leading-relaxed whitespace-pre-line">
                  {s.description || website.about_text}
                </p>
                <div className="flex flex-wrap gap-3 pt-2 text-xs font-medium text-slate-600">
                  {affiliationBoard && (
                    <span className="px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200">
                      Board: {affiliationBoard}
                    </span>
                  )}
                  {website.city && (
                    <span className="px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200">
                      Campus: {website.city}{website.state ? `, ${website.state}` : ""}
                    </span>
                  )}
                </div>
              </div>
              {sanitizeSafeUrl(s.imageUrl) && (
                <div className="lg:col-span-5">
                  <img
                    src={sanitizeSafeUrl(s.imageUrl)}
                    alt={s.heading || siteTitle}
                    className="w-full h-72 object-cover rounded-2xl shadow-md border border-slate-200"
                  />
                </div>
              )}
            </div>
          </section>
        );

      case "principal":
      case "chairman": {
        const photoUrl = sanitizeSafeUrl(s.imageUrl);
        return (
          <section
            id={sec.type}
            className={`${padClass} px-4 sm:px-6 lg:px-8 bg-slate-50`}
            style={customStyle}
          >
            <div className="max-w-5xl mx-auto bg-white border border-slate-200 rounded-2xl p-6 sm:p-10 shadow-sm grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
              <div className="md:col-span-4 flex flex-col items-center text-center">
                {photoUrl ? (
                  <img
                    src={photoUrl}
                    alt={s.personName || "Leadership"}
                    className="w-40 h-40 rounded-2xl object-cover border-4 border-slate-100 shadow"
                  />
                ) : (
                  <div
                    className="w-36 h-36 rounded-2xl flex items-center justify-center text-white text-3xl font-bold"
                    style={{ backgroundColor: primary }}
                  >
                    {(s.personName || "P").charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="mt-4">
                  <div className="font-bold text-slate-900">{s.personName}</div>
                  <div className="text-xs font-medium text-slate-500">{s.personTitle}</div>
                </div>
              </div>
              <div className="md:col-span-8 space-y-3">
                <h2 className="text-2xl font-bold text-slate-900">{s.heading}</h2>
                <p className="text-slate-600 leading-relaxed whitespace-pre-line">
                  {s.description}
                </p>
              </div>
            </div>
          </section>
        );
      }

      case "stats": {
        const statsItems = s.items || [];
        if (!isPreviewMode && statsItems.length === 0) return null;
        return (
          <section
            id="stats"
            className={`${padClass} px-4 sm:px-6 lg:px-8 text-white`}
            style={{ backgroundColor: s.backgroundColor || secondary }}
          >
            <div className="max-w-6xl mx-auto space-y-8">
              {s.heading && (
                <div className="text-center space-y-1">
                  <h2 className="text-2xl sm:text-3xl font-bold">{s.heading}</h2>
                  {s.subheading && <p className="text-sm text-slate-300">{s.subheading}</p>}
                </div>
              )}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
                {statsItems.map((st) => (
                  <div
                    key={st.id}
                    className="rounded-2xl bg-white/10 border border-white/15 p-5 text-center"
                  >
                    <div className="text-2xl sm:text-3xl font-extrabold">{st.value}</div>
                    <div className="mt-1 text-xs sm:text-sm text-slate-200">{st.label}</div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        );
      }

      case "programmes":
      case "academics":
      case "facilities":
      case "achievements":
      case "faculty": {
        const items = s.items || [];
        if (!isPreviewMode && items.length === 0) return null;
        return (
          <section
            id={sec.type === "academics" ? "programmes" : sec.type}
            className={`${padClass} px-4 sm:px-6 lg:px-8 bg-white`}
            style={customStyle}
          >
            <div className="max-w-6xl mx-auto space-y-8">
              <div className="text-center max-w-2xl mx-auto space-y-2">
                <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">{s.heading}</h2>
                {s.subheading && <p className="text-sm text-slate-500">{s.subheading}</p>}
              </div>

              {items.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
                  No items added to {sec.label} yet. Use the right settings panel to add entries.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {items.map((item) => {
                    const img = sanitizeSafeUrl(item.imageUrl);
                    return (
                      <div
                        key={item.id}
                        className="rounded-2xl border border-slate-200 bg-slate-50/50 overflow-hidden hover:shadow-md transition-shadow flex flex-col"
                      >
                        {img && (
                          <img
                            src={img}
                            alt={item.title || sec.label}
                            loading="lazy"
                            className="w-full h-44 object-cover"
                          />
                        )}
                        <div className="p-5 space-y-2 flex-1">
                          <div className="flex items-center gap-2">
                            {sec.type === "achievements" ? (
                              <Award className="w-4 h-4 shrink-0" style={{ color: primary }} />
                            ) : sec.type === "faculty" ? (
                              <Users className="w-4 h-4 shrink-0" style={{ color: primary }} />
                            ) : (
                              <BookOpen className="w-4 h-4 shrink-0" style={{ color: primary }} />
                            )}
                            <h3 className="font-bold text-slate-900 text-base">{item.title}</h3>
                          </div>
                          {(item.role || item.subtitle) && (
                            <p className="text-xs font-semibold" style={{ color: primary }}>
                              {item.role || item.subtitle}
                            </p>
                          )}
                          {item.description && (
                            <p className="text-sm text-slate-600 leading-relaxed">
                              {item.description}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        );
      }

      case "gallery": {
        const items = (s.items || []).filter((i) => sanitizeSafeUrl(i.imageUrl));
        if (!isPreviewMode && items.length === 0) return null;
        const categories = Array.from(
          new Set(["all", ...items.map((i) => i.category || "campus")])
        );
        const filtered =
          galleryCategory === "all"
            ? items
            : items.filter((i) => (i.category || "campus") === galleryCategory);

        return (
          <section id="gallery" className={`${padClass} px-4 sm:px-6 lg:px-8 bg-slate-50`} style={customStyle}>
            <div className="max-w-6xl mx-auto space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">{s.heading}</h2>
                  {s.subheading && <p className="text-sm text-slate-500 mt-1">{s.subheading}</p>}
                </div>
                {categories.length > 2 && (
                  <div className="flex flex-wrap gap-1.5">
                    {categories.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setGalleryCategory(cat)}
                        className={`px-3 py-1 rounded-full text-xs font-semibold capitalize transition-colors ${
                          galleryCategory === cat
                            ? "text-white"
                            : "bg-white text-slate-600 border border-slate-200"
                        }`}
                        style={galleryCategory === cat ? { backgroundColor: primary } : undefined}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {filtered.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                  No gallery photos added yet.
                </div>
              ) : (
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                  {filtered.map((img) => {
                    const url = sanitizeSafeUrl(img.imageUrl);
                    return (
                      <button
                        key={img.id}
                        type="button"
                        onClick={() => setLightboxUrl(url)}
                        className="group relative rounded-xl overflow-hidden aspect-[4/3] bg-slate-200 text-left"
                      >
                        <img
                          src={url}
                          alt={img.title || "School campus"}
                          loading="lazy"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                        {img.title && (
                          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent p-3 text-xs font-medium text-white">
                            {img.title}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        );
      }

      case "news":
      case "events": {
        const isEventsOnly = sec.type === "events";
        const matched = visiblePosts.filter((p) =>
          isEventsOnly ? p.category === "event" : p.category !== "event"
        );
        const calendarItems = isEventsOnly ? publicErp?.academicCalendar || [] : [];
        if (!isPreviewMode && matched.length === 0 && calendarItems.length === 0) return null;
        return (
          <section
            id={sec.type}
            className={`${padClass} px-4 sm:px-6 lg:px-8 bg-white`}
            style={customStyle}
          >
            <div className="max-w-6xl mx-auto space-y-6">
              <div>
                <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">{s.heading}</h2>
                {s.subheading && <p className="text-sm text-slate-500 mt-1">{s.subheading}</p>}
              </div>

              {calendarItems.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {calendarItems.map((yr) => (
                    <div key={yr.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex items-center justify-between">
                      <div>
                        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          {yr.isCurrent ? "Current Academic Session" : "Academic Session"}
                        </div>
                        <div className="font-bold text-slate-900">{yr.label}</div>
                      </div>
                      {(yr.startDate || yr.endDate) && (
                        <div className="text-xs text-slate-600 text-right">
                          {yr.startDate ? new Date(yr.startDate).toLocaleDateString("en-IN", { month: "short", year: "numeric" }) : ""}
                          {yr.startDate && yr.endDate ? " – " : ""}
                          {yr.endDate ? new Date(yr.endDate).toLocaleDateString("en-IN", { month: "short", year: "numeric" }) : ""}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {matched.length === 0 ? (
                calendarItems.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-sm text-slate-500">
                    No active {isEventsOnly ? "upcoming events" : "notices or announcements"} at this time.
                  </div>
                ) : null
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {matched.slice(0, 6).map((post: any) => {
                    const attUrl = sanitizeSafeUrl(post.attachment_url);
                    return (
                      <article
                        key={post.id}
                        className="rounded-2xl border border-slate-200 p-5 bg-white shadow-xs flex flex-col justify-between gap-4"
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span
                              className="px-2.5 py-0.5 rounded-full font-semibold capitalize"
                              style={{ backgroundColor: `${primary}18`, color: primary }}
                            >
                              {post.category}
                            </span>
                            <span className="text-slate-400 flex items-center gap-1">
                              {post.is_pinned && <Pin className="w-3 h-3 text-amber-600" />}
                              <Calendar className="w-3 h-3" />
                              {new Date(post.event_date || post.publication_date).toLocaleDateString("en-IN", {
                                day: "numeric",
                                month: "short",
                                year: "numeric",
                              })}
                            </span>
                          </div>
                          <h3 className="font-bold text-slate-900 text-base leading-snug">
                            {post.title}
                          </h3>
                          <p className="text-sm text-slate-600 line-clamp-3 whitespace-pre-line">
                            {post.description}
                          </p>
                        </div>
                        {attUrl && (
                          <a
                            href={attUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs font-semibold hover:underline"
                            style={{ color: primary }}
                          >
                            <Download className="w-3.5 h-3.5" />
                            {post.attachment_name || "Download Circular"}
                          </a>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        );
      }

      case "testimonials": {
        const items = s.items || [];
        if (!isPreviewMode && items.length === 0) return null;
        return (
          <section id="testimonials" className={`${padClass} px-4 sm:px-6 lg:px-8 bg-slate-50`} style={customStyle}>
            <div className="max-w-6xl mx-auto space-y-6">
              <div className="text-center">
                <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">{s.heading}</h2>
                {s.subheading && <p className="text-sm text-slate-500 mt-1">{s.subheading}</p>}
              </div>
              {items.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
                  Add parent or alumni testimonials from the editor settings panel.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {items.map((t) => (
                    <div key={t.id} className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3 shadow-xs">
                      <p className="text-sm text-slate-700 italic leading-relaxed">
                        &ldquo;{t.quote || t.description}&rdquo;
                      </p>
                      <div className="pt-2 border-t border-slate-100">
                        <div className="font-semibold text-sm text-slate-900">{t.author || t.title}</div>
                        <div className="text-xs text-slate-500">{t.role || t.subtitle}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        );
      }

      case "admission_enquiry":
      case "admission_cta":
        if (website.admission_enabled === false) return null;
        return (
          <section id="enquiry" className={`${padClass} px-4 sm:px-6 lg:px-8 bg-white`} style={customStyle}>
            <div className="max-w-4xl mx-auto rounded-3xl border border-slate-200 bg-slate-50 p-6 sm:p-10 shadow-sm">
              <div className="text-center max-w-xl mx-auto space-y-2 mb-8">
                <span
                  className="inline-block px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wide text-white"
                  style={{ backgroundColor: accent }}
                >
                  Admissions Open
                </span>
                <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
                  {s.heading || "Admission Enquiry"}
                </h2>
                {s.subheading && <p className="text-sm text-slate-600">{s.subheading}</p>}
              </div>

              {enquiryStatus && (
                <div
                  className={`mb-6 p-4 rounded-xl border flex items-center gap-2 text-sm font-medium ${
                    enquiryStatus.type === "success"
                      ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                      : "bg-rose-50 border-rose-200 text-rose-800"
                  }`}
                >
                  {enquiryStatus.type === "success" ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  )}
                  <span>{enquiryStatus.text}</span>
                </div>
              )}

              <form onSubmit={handleEnquiryFormSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <input
                  type="text"
                  name="website_url_honeypot"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                  className="hidden"
                  tabIndex={-1}
                  autoComplete="off"
                  aria-hidden="true"
                />
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Student Name
                  </label>
                  <input
                    type="text"
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    placeholder="Child's full name"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Parent / Guardian Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={parentName}
                    onChange={(e) => setParentName(e.target.value)}
                    placeholder="Full name"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Phone Number <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Seeking Class <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={classGrade}
                    onChange={(e) => setClassGrade(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm"
                  >
                    {[
                      "Nursery",
                      "LKG",
                      "UKG",
                      "Class 1",
                      "Class 2",
                      "Class 3",
                      "Class 4",
                      "Class 5",
                      "Class 6",
                      "Class 7",
                      "Class 8",
                      "Class 9",
                      "Class 10",
                      "Class 11",
                      "Class 12",
                    ].map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Email Address (Optional)
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="parent@example.com"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Message / Query (Optional)
                  </label>
                  <textarea
                    rows={3}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Any specific question regarding transport, fees, or campus visit..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm"
                  />
                </div>
                <div className="sm:col-span-2 flex items-center gap-2 text-xs text-slate-600">
                  <input
                    id="enquiry-consent"
                    type="checkbox"
                    checked={privacyConsent}
                    onChange={(e) => setPrivacyConsent(e.target.checked)}
                    required
                    className="rounded border-slate-300"
                  />
                  <label htmlFor="enquiry-consent">
                    I agree to allow {siteTitle} to contact me regarding admissions.
                  </label>
                </div>
                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3 rounded-xl text-white font-semibold text-sm shadow-sm disabled:opacity-60 cursor-pointer"
                    style={{ backgroundColor: primary }}
                  >
                    {submitting ? "Submitting Enquiry..." : s.ctaText || "Submit Admission Enquiry"}
                  </button>
                </div>
              </form>
            </div>
          </section>
        );

      case "contact":
        return (
          <section id="contact" className={`${padClass} px-4 sm:px-6 lg:px-8 bg-slate-50`} style={customStyle}>
            <div className="max-w-6xl mx-auto space-y-6">
              <div>
                <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
                  {s.heading || "Contact Information"}
                </h2>
                {s.subheading && <p className="text-sm text-slate-500 mt-1">{s.subheading}</p>}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2">
                  <MapPin className="w-5 h-5" style={{ color: primary }} />
                  <h3 className="font-bold text-slate-900 text-sm">Campus Address</h3>
                  <p className="text-sm text-slate-600">
                    {[website.address, website.city, website.state, website.postal_code]
                      .filter(Boolean)
                      .join(", ") || "Address details configured in Website Settings."}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2">
                  <Phone className="w-5 h-5" style={{ color: primary }} />
                  <h3 className="font-bold text-slate-900 text-sm">Phone & Office Hours</h3>
                  <p className="text-sm text-slate-600">{website.contact_phone || "—"}</p>
                  {website.office_hours && (
                    <p className="text-xs text-slate-500 flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      {website.office_hours}
                    </p>
                  )}
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2">
                  <Mail className="w-5 h-5" style={{ color: primary }} />
                  <h3 className="font-bold text-slate-900 text-sm">Official Email</h3>
                  <p className="text-sm text-slate-600 break-all">{website.contact_email || "—"}</p>
                </div>
              </div>
            </div>
          </section>
        );

      case "maps": {
        const embedUrl = sanitizeGoogleMapsEmbedUrl(
          s.mapEmbedUrl || website.google_maps_embed_url
        );
        if (!isPreviewMode && !embedUrl) return null;
        return (
          <section id="maps" className={`${padClass} px-4 sm:px-6 lg:px-8 bg-white`} style={customStyle}>
            <div className="max-w-6xl mx-auto space-y-4">
              <h2 className="text-2xl font-bold text-slate-900">
                {s.heading || "Find Us on Google Maps"}
              </h2>
              {embedUrl ? (
                <div className="rounded-2xl overflow-hidden border border-slate-200 shadow-xs aspect-[16/7] min-h-[280px]">
                  <iframe
                    src={embedUrl}
                    title={`${siteTitle} Location Map`}
                    className="w-full h-full border-0"
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                  />
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
                  Paste your Google Maps embed URL in Website Settings or this section&rsquo;s settings to display an interactive campus map.
                </div>
              )}
            </div>
          </section>
        );
      }

      case "footer":
      case "contact_footer":
        return (
          <footer
            className="text-slate-300 py-12 px-4 sm:px-6 lg:px-8 border-t border-white/10"
            style={{ backgroundColor: s.backgroundColor || secondary }}
          >
            <div className="max-w-6xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-8">
              <div className="space-y-3">
                <div className="text-lg font-bold text-white">{s.heading || siteTitle}</div>
                {website.tagline && <p className="text-xs text-slate-400">{website.tagline}</p>}
                <div className="flex items-center gap-3 pt-1">
                  {socialLinks.facebook && (
                    <a href={sanitizeSafeUrl(socialLinks.facebook)} target="_blank" rel="noopener noreferrer" aria-label="Facebook" className="hover:text-white">
                      <Facebook className="w-4 h-4" />
                    </a>
                  )}
                  {socialLinks.instagram && (
                    <a href={sanitizeSafeUrl(socialLinks.instagram)} target="_blank" rel="noopener noreferrer" aria-label="Instagram" className="hover:text-white">
                      <Instagram className="w-4 h-4" />
                    </a>
                  )}
                  {socialLinks.youtube && (
                    <a href={sanitizeSafeUrl(socialLinks.youtube)} target="_blank" rel="noopener noreferrer" aria-label="YouTube" className="hover:text-white">
                      <Youtube className="w-4 h-4" />
                    </a>
                  )}
                  {socialLinks.twitter && (
                    <a href={sanitizeSafeUrl(socialLinks.twitter)} target="_blank" rel="noopener noreferrer" aria-label="Twitter" className="hover:text-white">
                      <Twitter className="w-4 h-4" />
                    </a>
                  )}
                  {socialLinks.linkedin && (
                    <a href={sanitizeSafeUrl(socialLinks.linkedin)} target="_blank" rel="noopener noreferrer" aria-label="LinkedIn" className="hover:text-white">
                      <Linkedin className="w-4 h-4" />
                    </a>
                  )}
                </div>
              </div>

              {footerStyle !== "compact" && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-white">
                    Explore School
                  </div>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
                    {effectiveFooterPages.slice(0, 14).map((p) => (
                      <li key={p.id}>
                        <a
                          href={getPageHref(p.slug)}
                          onClick={(e) => handleNavClick(e, p.slug)}
                          className="hover:text-white transition-colors"
                        >
                          {p.title}
                        </a>
                      </li>
                    ))}
                    <li>
                      <a href="/login" className="hover:text-white transition-colors">
                        Staff Portal
                      </a>
                    </li>
                  </ul>
                </div>
              )}

              <div className="space-y-2 text-sm">
                <div className="text-xs font-semibold uppercase tracking-wider text-white">
                  Campus Desk
                </div>
                {website.contact_phone && <div>Tel: {website.contact_phone}</div>}
                {website.contact_email && <div>Email: {website.contact_email}</div>}
                {website.city && (
                  <div className="text-xs text-slate-400">
                    {[website.address, website.city, website.state].filter(Boolean).join(", ")}
                  </div>
                )}
              </div>
            </div>

            <div className="max-w-6xl mx-auto mt-10 pt-6 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-400">
              <span>{s.description || `© ${new Date().getFullYear()} ${siteTitle}. All rights reserved.`}</span>
              <span>Powered by MyZkool School Platform</span>
            </div>
          </footer>
        );

      case "vision_mission":
        return (
          <VisionMissionSection
            sec={sec}
            primary={primary}
            secondary={secondary}
            accent={accent}
            siteTitle={siteTitle}
            affiliationBoard={affiliationBoard}
            isPreviewMode={isPreviewMode}
            padClass={padClass}
            customStyle={customStyle}
          />
        );

      case "video_gallery":
        return (
          <VideoGallerySection
            sec={sec}
            primary={primary}
            secondary={secondary}
            accent={accent}
            siteTitle={siteTitle}
            isPreviewMode={isPreviewMode}
            padClass={padClass}
            customStyle={customStyle}
          />
        );

      case "faq":
        return (
          <FaqAccordionSection
            sec={sec}
            primary={primary}
            secondary={secondary}
            accent={accent}
            siteTitle={siteTitle}
            isPreviewMode={isPreviewMode}
            padClass={padClass}
            customStyle={customStyle}
          />
        );

      case "downloads":
        return (
          <DocumentsLibrarySection
            sec={sec}
            primary={primary}
            secondary={secondary}
            accent={accent}
            siteTitle={siteTitle}
            isPreviewMode={isPreviewMode}
            padClass={padClass}
            customStyle={customStyle}
            documents={documents}
            mandatoryOnly={false}
          />
        );

      case "mandatory_disclosure":
        return (
          <MandatoryCbseDisclosureSection
            sec={sec}
            primary={primary}
            secondary={secondary}
            accent={accent}
            siteTitle={siteTitle}
            isPreviewMode={isPreviewMode}
            padClass={padClass}
            customStyle={customStyle}
            onCtaClick={handleCtaClick}
            cbseDisclosure={cbseDisclosure}
            documents={documents}
            publicErp={publicErp}
          />
        );

      case "quick_links":
        return (
          <QuickLinksGridSection
            sec={sec}
            primary={primary}
            secondary={secondary}
            accent={accent}
            siteTitle={siteTitle}
            isPreviewMode={isPreviewMode}
            padClass={padClass}
            customStyle={customStyle}
            onCtaClick={handleCtaClick}
          />
        );

      case "tc_search":
        return (
          <TransferCertificateLookupSection
            sec={sec}
            primary={primary}
            secondary={secondary}
            accent={accent}
            siteTitle={siteTitle}
            isPreviewMode={isPreviewMode}
            padClass={padClass}
            customStyle={customStyle}
            onCtaClick={handleCtaClick}
            onLookupTc={onLookupTc}
          />
        );

      case "annual_reports":
        return (
          <AnnualReportsArchiveSection
            sec={sec}
            primary={primary}
            secondary={secondary}
            accent={accent}
            siteTitle={siteTitle}
            isPreviewMode={isPreviewMode}
            padClass={padClass}
            customStyle={customStyle}
            onCtaClick={handleCtaClick}
            annualReports={annualReports}
          />
        );

      case "online_admission_form":
        return (
          <OnlineAdmissionApplicationSection
            sec={sec}
            primary={primary}
            secondary={secondary}
            accent={accent}
            siteTitle={siteTitle}
            isPreviewMode={isPreviewMode}
            padClass={padClass}
            customStyle={customStyle}
            onCtaClick={handleCtaClick}
            publicErp={publicErp}
            onSubmitAdmissionApplication={onSubmitAdmissionApplication}
          />
        );

      case "school_history":
      case "management_committee":
      case "board_affiliation":
      case "academic_results":
      case "board_toppers":
      case "academic_calendar":
      case "school_timings":
      case "school_houses":
      case "clubs_activities":
      case "student_council":
      case "infrastructure_showcase":
      case "image_carousel":
      case "image_with_text":
      case "admission_cta_banner":
      case "admission_process":
      case "eligibility_criteria":
      case "required_documents":
      case "custom_cta":
      case "divider_spacer":
        return (
          <GenericPhase4Section
            sec={sec}
            primary={primary}
            secondary={secondary}
            accent={accent}
            siteTitle={siteTitle}
            isPreviewMode={isPreviewMode}
            padClass={padClass}
            customStyle={customStyle}
            onCtaClick={handleCtaClick}
            cbseDisclosure={cbseDisclosure}
          />
        );

      case "fee_structure":
        return (
          <FeeScheduleSection
            sec={sec}
            primary={primary}
            secondary={secondary}
            accent={accent}
            siteTitle={siteTitle}
            isPreviewMode={isPreviewMode}
            padClass={padClass}
            customStyle={customStyle}
            feeSchedules={publicErp?.feeSchedules}
          />
        );

      case "transport_info":
        return (
          <TransportRoutesSection
            sec={sec}
            primary={primary}
            secondary={secondary}
            accent={accent}
            siteTitle={siteTitle}
            isPreviewMode={isPreviewMode}
            padClass={padClass}
            customStyle={customStyle}
            transportRoutes={publicErp?.transportRoutes}
          />
        );

      case "curriculum":
      case "student_life":
      case "rich_content":
        return (
          <RichOrCurriculumSection
            sec={sec}
            primary={primary}
            secondary={secondary}
            accent={accent}
            siteTitle={siteTitle}
            isPreviewMode={isPreviewMode}
            padClass={padClass}
            customStyle={customStyle}
          />
        );

      case "contact_form":
        return (
          <ContactMessageFormSection
            sec={sec}
            primary={primary}
            secondary={secondary}
            accent={accent}
            siteTitle={siteTitle}
            isPreviewMode={isPreviewMode}
            padClass={padClass}
            customStyle={customStyle}
            onSubmitContact={onSubmitContact}
          />
        );

      default:
        return null;
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900" style={{ fontFamily }}>
      {orderedSections.map((sec) => wrapSection(sec, renderSection(sec)))}

      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/15 text-white hover:bg-white/25"
            aria-label="Close lightbox"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxUrl}
            alt="Campus enlarged view"
            className="max-w-4xl max-h-[85vh] rounded-xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};
