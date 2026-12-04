/**
 * Modular Section Components for the Unified School Website Renderer.
 * Covers Hero Image Slider, Vision & Mission, Video Gallery, FAQ Accordion,
 * Downloads & Mandatory Disclosure, Safe ERP Fee Schedules & Transport Routes,
 * Curriculum / Student Life / Rich Content, and General Contact Form.
 */

import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Download,
  FileCheck2,
  FileText,
  Play,
  Bus,
  MapPin,
  CreditCard,
  Compass,
  Target,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  BookOpen,
  X,
} from "lucide-react";
import type { WebsiteSectionBlock } from "../../../packages/shared/src/schemas/website";
import { sanitizeSafeUrl, sanitizeSafeVideoUrl } from "../../../packages/shared/src/schemas/website";

export interface PublicErpContextPayload {
  academicCalendar?: Array<{
    id: string;
    label: string;
    isCurrent?: boolean;
    startDate?: string | null;
    endDate?: string | null;
  }>;
  feeSchedules?: Array<{
    id: string;
    name: string;
    className: string;
    amount: number;
  }>;
  transportRoutes?: Array<{
    id: string;
    name: string;
    origin?: string;
    destination?: string;
    stops?: string[];
  }>;
}

export interface ContactSubmissionPayload {
  sender_name: string;
  email: string;
  phone: string;
  subject: string;
  message: string;
  privacy_consent: boolean;
  website_url_honeypot: string;
}

interface SharedSectionProps {
  sec: WebsiteSectionBlock;
  primary: string;
  secondary: string;
  accent: string;
  siteTitle: string;
  affiliationBoard?: string | null;
  isPreviewMode: boolean;
  padClass: string;
  customStyle: React.CSSProperties;
}

export const HeroBannerSlider: React.FC<
  SharedSectionProps & {
    onCtaClick: (e: React.MouseEvent, url?: string, fallbackSlug?: string) => void;
  }
> = ({ sec, primary, secondary, siteTitle, affiliationBoard, padClass, customStyle, onCtaClick }) => {
  const s = sec.settings || {};
  const rawSlides = Array.isArray(s.slides)
    ? s.slides
        .map((sl: any, idx: number) => ({
          id: sl?.id || `slide-${idx}`,
          imageUrl: sanitizeSafeUrl(sl?.imageUrl),
          title: sl?.title || s.heading || `Welcome to ${siteTitle}`,
          subtitle: sl?.subtitle || s.subheading || "",
          badgeText: sl?.badgeText ?? s.badgeText ?? "",
          ctaText: sl?.ctaText ?? s.ctaText ?? "Admissions",
          ctaUrl: sl?.ctaUrl ?? s.ctaUrl ?? "#admissions",
        }))
        .filter((sl: any) => sl.imageUrl || sl.title)
    : [];

  const singleHeroImg = sanitizeSafeUrl(s.imageUrl);
  const slides =
    rawSlides.length > 0
      ? rawSlides
      : [
          {
            id: "hero-primary",
            imageUrl: singleHeroImg,
            title: s.heading || `Welcome to ${siteTitle}`,
            subtitle: s.subheading || "",
            badgeText: s.badgeText || (affiliationBoard ? `${affiliationBoard} Affiliated` : ""),
            ctaText: s.ctaText || "Apply for Admission",
            ctaUrl: s.ctaUrl || "#admissions",
          },
        ];

  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    setActiveIndex((prev) => (prev >= slides.length ? 0 : prev));
  }, [slides.length]);

  useEffect(() => {
    if (slides.length <= 1 || paused) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % slides.length);
    }, 5500);
    return () => window.clearInterval(timer);
  }, [slides.length, paused]);

  const current = slides[activeIndex] || slides[0];
  const heroBg =
    current?.imageUrl && !s.backgroundColor
      ? undefined
      : { backgroundColor: s.backgroundColor || secondary };

  return (
    <section
      aria-label="Hero showcase"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={`relative overflow-hidden text-white ${padClass}`}
      style={{ ...heroBg, ...customStyle }}
    >
      {current?.imageUrl ? (
        <div className="absolute inset-0 z-0">
          <img
            src={current.imageUrl}
            alt={current.title || `${siteTitle} Campus`}
            loading="eager"
            // @ts-expect-error fetchpriority is standard HTML attribute
            fetchpriority={activeIndex === 0 ? "high" : "auto"}
            className="w-full h-full object-cover transition-opacity duration-500"
          />
          <div
            className="absolute inset-0"
            style={{
              background: `linear-gradient(105deg, ${secondary}E8 0%, ${secondary}B8 55%, ${primary}88 100%)`,
            }}
          />
        </div>
      ) : (
        <div
          className="absolute inset-0 z-0"
          style={{
            background: `linear-gradient(135deg, ${secondary} 0%, ${primary} 100%)`,
          }}
        />
      )}

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10">
        <div className="max-w-3xl space-y-5">
          {current?.badgeText && (
            <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white/15 backdrop-blur border border-white/25 text-white">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              {current.badgeText}
            </span>
          )}
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight leading-[1.12] text-white">
            {current?.title}
          </h1>
          {current?.subtitle && (
            <p className="text-base sm:text-lg text-white/90 leading-relaxed max-w-2xl">
              {current.subtitle}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3 pt-2">
            {current?.ctaText && (
              <a
                href={current.ctaUrl || "#admissions"}
                onClick={(e) => onCtaClick(e, current.ctaUrl, "admissions")}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl font-semibold text-sm bg-white text-slate-900 shadow-lg hover:bg-slate-100 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
              >
                {current.ctaText}
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </a>
            )}
            {s.secondaryCtaText && (
              <a
                href={s.secondaryCtaUrl || "#programmes"}
                onClick={(e) => onCtaClick(e, s.secondaryCtaUrl, "academics")}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl font-semibold text-sm border border-white/40 text-white hover:bg-white/10 transition-colors"
              >
                {s.secondaryCtaText}
              </a>
            )}
          </div>
        </div>

        {slides.length > 1 && (
          <div className="mt-8 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2" role="tablist" aria-label="Hero slides">
              {slides.map((sl: any, idx: number) => (
                <button
                  key={sl.id}
                  type="button"
                  role="tab"
                  aria-selected={idx === activeIndex}
                  aria-label={`View slide ${idx + 1}`}
                  onClick={() => setActiveIndex(idx)}
                  className={`h-2 rounded-full transition-all ${
                    idx === activeIndex ? "w-8 bg-white" : "w-2.5 bg-white/45 hover:bg-white/75"
                  }`}
                />
              ))}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Previous hero slide"
                onClick={() => setActiveIndex((prev) => (prev - 1 + slides.length) % slides.length)}
                className="p-2 rounded-full bg-white/15 hover:bg-white/25 text-white border border-white/20"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Next hero slide"
                onClick={() => setActiveIndex((prev) => (prev + 1) % slides.length)}
                className="p-2 rounded-full bg-white/15 hover:bg-white/25 text-white border border-white/20"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};

export const VisionMissionSection: React.FC<SharedSectionProps> = ({
  sec,
  primary,
  accent,
  isPreviewMode,
  padClass,
  customStyle,
}) => {
  const s = sec.settings || {};
  const vision = (s.visionText || "").trim();
  const mission = (s.missionText || "").trim();
  const values = Array.isArray(s.items) ? s.items : [];

  if (!isPreviewMode && !vision && !mission && values.length === 0) return null;

  return (
    <section className={`${padClass} px-4 sm:px-6 lg:px-8 bg-slate-50/70`} style={customStyle}>
      <div className="max-w-7xl mx-auto space-y-8">
        {(s.heading || s.subheading) && (
          <div className="text-center max-w-2xl mx-auto space-y-2">
            {s.heading && <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">{s.heading}</h2>}
            {s.subheading && <p className="text-slate-600 text-sm sm:text-base">{s.subheading}</p>}
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {(vision || isPreviewMode) && (
            <article className="bg-white rounded-2xl border border-slate-200 p-7 shadow-sm">
              <div
                className="w-11 h-11 rounded-xl flex items-center justify-center text-white mb-4"
                style={{ backgroundColor: primary }}
              >
                <Compass className="w-5 h-5" aria-hidden="true" />
              </div>
              <h3 className="text-lg font-bold text-slate-900 mb-2">Our Vision</h3>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed whitespace-pre-line">
                {vision || "Add your school's vision statement in the editor."}
              </p>
            </article>
          )}
          {(mission || isPreviewMode) && (
            <article className="bg-white rounded-2xl border border-slate-200 p-7 shadow-sm">
              <div
                className="w-11 h-11 rounded-xl flex items-center justify-center text-white mb-4"
                style={{ backgroundColor: accent }}
              >
                <Target className="w-5 h-5" aria-hidden="true" />
              </div>
              <h3 className="text-lg font-bold text-slate-900 mb-2">Our Mission</h3>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed whitespace-pre-line">
                {mission || "Add your school's mission statement in the editor."}
              </p>
            </article>
          )}
        </div>
      </div>
    </section>
  );
};

export const VideoGallerySection: React.FC<SharedSectionProps> = ({
  sec,
  primary,
  isPreviewMode,
  padClass,
  customStyle,
}) => {
  const [activeVideo, setActiveVideo] = useState<{ title: string; embedUrl: string } | null>(null);
  const s = sec.settings || {};
  const videos = (s.items || [])
    .map((item: any) => {
      const parsed = sanitizeSafeVideoUrl(item.videoUrl || item.linkUrl);
      if (!parsed) return null;
      return {
        id: item.id,
        title: item.title || "Campus Video",
        description: item.description || "",
        category: item.category || "",
        embedUrl: parsed.embedUrl,
        thumbnailUrl: sanitizeSafeUrl(item.imageUrl) || parsed.thumbnailUrl || "",
      };
    })
    .filter(Boolean) as Array<{
    id: string;
    title: string;
    description: string;
    category: string;
    embedUrl: string;
    thumbnailUrl: string;
  }>;

  if (!isPreviewMode && videos.length === 0) return null;

  return (
    <section className={`${padClass} px-4 sm:px-6 lg:px-8`} style={customStyle}>
      <div className="max-w-7xl mx-auto space-y-8">
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
            {s.heading || "Video Gallery"}
          </h2>
          {s.subheading && <p className="text-slate-600 text-sm sm:text-base">{s.subheading}</p>}
        </div>

        {videos.length === 0 ? (
          <div className="text-center py-8 px-4 border-2 border-dashed border-slate-200 rounded-2xl text-sm text-slate-500">
            Add official YouTube or Vimeo campus videos in the Content Hub or Section Inspector.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {videos.map((v) => (
              <article
                key={v.id}
                className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm hover:shadow-md transition-shadow"
              >
                <button
                  type="button"
                  onClick={() => setActiveVideo({ title: v.title, embedUrl: v.embedUrl })}
                  className="group relative w-full aspect-video bg-slate-900 block overflow-hidden text-left"
                  aria-label={`Play video: ${v.title}`}
                >
                  {v.thumbnailUrl && (
                    <img
                      src={v.thumbnailUrl}
                      alt={v.title}
                      loading="lazy"
                      className="w-full h-full object-cover opacity-85 group-hover:scale-105 transition-transform duration-300"
                    />
                  )}
                  <div className="absolute inset-0 flex items-center justify-center bg-black/25 group-hover:bg-black/40 transition-colors">
                    <span
                      className="w-12 h-12 rounded-full flex items-center justify-center text-white shadow-lg"
                      style={{ backgroundColor: primary }}
                    >
                      <Play className="w-5 h-5 fill-current ml-0.5" aria-hidden="true" />
                    </span>
                  </div>
                </button>
                <div className="p-4 space-y-1">
                  {v.category && (
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      {v.category}
                    </span>
                  )}
                  <h3 className="font-semibold text-slate-900">{v.title}</h3>
                  {v.description && <p className="text-xs text-slate-600 line-clamp-2">{v.description}</p>}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {activeVideo && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={activeVideo.title}
          onClick={() => setActiveVideo(null)}
        >
          <div className="relative w-full max-w-4xl bg-black rounded-2xl overflow-hidden shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 bg-slate-900 text-white">
              <span className="font-semibold text-sm truncate">{activeVideo.title}</span>
              <button
                type="button"
                onClick={() => setActiveVideo(null)}
                aria-label="Close video player"
                className="p-1.5 rounded-lg hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="aspect-video w-full">
              <iframe
                src={activeVideo.embedUrl}
                title={activeVideo.title}
                className="w-full h-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

export const FaqAccordionSection: React.FC<SharedSectionProps> = ({
  sec,
  isPreviewMode,
  padClass,
  customStyle,
}) => {
  const s = sec.settings || {};
  const faqs = (s.items || []).filter((item: any) => item.question || item.title);
  const [openId, setOpenId] = useState<string | null>(faqs[0]?.id || null);

  if (!isPreviewMode && faqs.length === 0) return null;

  return (
    <section className={`${padClass} px-4 sm:px-6 lg:px-8 bg-slate-50/70`} style={customStyle}>
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="text-center space-y-2">
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
            {s.heading || "Frequently Asked Questions"}
          </h2>
          {s.subheading && <p className="text-slate-600 text-sm sm:text-base">{s.subheading}</p>}
        </div>

        {faqs.length === 0 ? (
          <div className="text-center py-8 px-4 border-2 border-dashed border-slate-200 rounded-2xl text-sm text-slate-500">
            Add frequently asked questions in the Content Hub or Section Inspector.
          </div>
        ) : (
          <div className="space-y-3">
            {faqs.map((item: any) => {
              const isOpen = openId === item.id;
              return (
                <div key={item.id} className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenId(isOpen ? null : item.id)}
                    className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left font-semibold text-slate-900 hover:bg-slate-50"
                  >
                    <span className="text-sm sm:text-base">{item.question || item.title}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${
                        isOpen ? "rotate-180" : ""
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-4 pt-1 text-sm text-slate-600 leading-relaxed border-t border-slate-100 whitespace-pre-line">
                      {item.answer || item.description}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};

export const DocumentsLibrarySection: React.FC<
  SharedSectionProps & { documents?: any[]; mandatoryOnly?: boolean }
> = ({ sec, primary, isPreviewMode, padClass, customStyle, documents = [], mandatoryOnly = false }) => {
  const s = sec.settings || {};
  const dbDocs = documents
    .filter((d) => (mandatoryOnly ? d.is_mandatory_disclosure : !d.is_mandatory_disclosure))
    .filter((d) => d.is_published !== false)
    .map((d) => ({
      id: d.id,
      title: d.title,
      category: d.category || "Document",
      description: d.description || "",
      fileUrl: sanitizeSafeUrl(d.file_url),
      year: d.academic_year || "",
    }))
    .filter((d) => d.fileUrl);

  const sectionItems = (s.items || [])
    .map((item: any) => ({
      id: item.id,
      title: item.title || "Official Document",
      category: item.category || (mandatoryOnly ? "Compliance" : "Download"),
      description: item.description || "",
      fileUrl: sanitizeSafeUrl(item.fileUrl || item.linkUrl),
      year: item.dateLabel || "",
    }))
    .filter((d: any) => d.title);

  const allDocs = [...dbDocs, ...sectionItems];
  if (!isPreviewMode && allDocs.length === 0) return null;

  return (
    <section className={`${padClass} px-4 sm:px-6 lg:px-8`} style={customStyle}>
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
            {s.heading || (mandatoryOnly ? "Mandatory Public Disclosure" : "Downloads & Forms")}
          </h2>
          {s.subheading && <p className="text-slate-600 text-sm sm:text-base">{s.subheading}</p>}
        </div>

        {allDocs.length === 0 ? (
          <div className="text-center py-8 px-4 border-2 border-dashed border-slate-200 rounded-2xl text-sm text-slate-500">
            Upload official PDFs and certificates in Content Hub → Documents & Disclosure.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {allDocs.map((doc) => (
              <div
                key={doc.id}
                className="flex items-center justify-between gap-4 p-4 rounded-xl bg-white border border-slate-200 shadow-sm"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
                    style={{ backgroundColor: `${primary}15`, color: primary }}
                  >
                    {mandatoryOnly ? (
                      <FileCheck2 className="w-5 h-5" aria-hidden="true" />
                    ) : (
                      <FileText className="w-5 h-5" aria-hidden="true" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        {doc.category}
                      </span>
                      {doc.year && <span className="text-[11px] text-slate-400">• {doc.year}</span>}
                    </div>
                    <h3 className="font-semibold text-sm text-slate-900 truncate">{doc.title}</h3>
                    {doc.description && (
                      <p className="text-xs text-slate-600 line-clamp-2 mt-0.5">{doc.description}</p>
                    )}
                  </div>
                </div>
                {doc.fileUrl && (
                  <a
                    href={doc.fileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white shrink-0"
                    style={{ backgroundColor: primary }}
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    PDF
                  </a>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};

export const FeeScheduleSection: React.FC<
  SharedSectionProps & { feeSchedules?: PublicErpContextPayload["feeSchedules"] }
> = ({ sec, primary, isPreviewMode, padClass, customStyle, feeSchedules = [] }) => {
  const s = sec.settings || {};
  const manualItems = s.items || [];
  if (!isPreviewMode && feeSchedules.length === 0 && manualItems.length === 0) return null;

  return (
    <section className={`${padClass} px-4 sm:px-6 lg:px-8`} style={customStyle}>
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
            {s.heading || "Fee Structure"}
          </h2>
          {s.subheading && <p className="text-slate-600 text-sm sm:text-base">{s.subheading}</p>}
        </div>

        {feeSchedules.length > 0 ? (
          <div className="overflow-x-auto bg-white rounded-2xl border border-slate-200 shadow-sm">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">Fee Plan</th>
                  <th className="px-5 py-3.5 font-semibold">Class / Wing</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Annual Schedule (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {feeSchedules.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5 font-medium text-slate-900 flex items-center gap-2">
                      <CreditCard className="w-4 h-4 shrink-0" style={{ color: primary }} aria-hidden="true" />
                      {row.name}
                    </td>
                    <td className="px-5 py-3.5 text-slate-600">{row.className}</td>
                    <td className="px-5 py-3.5 text-right font-semibold text-slate-900">
                      {row.amount > 0 ? `₹${row.amount.toLocaleString("en-IN")}` : "Contact Office"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : manualItems.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {manualItems.map((item: any) => (
              <div key={item.id} className="p-5 bg-white rounded-xl border border-slate-200 shadow-sm flex items-center justify-between gap-4">
                <div>
                  <h3 className="font-semibold text-slate-900">{item.title}</h3>
                  {item.description && <p className="text-xs text-slate-600 mt-1">{item.description}</p>}
                </div>
                {item.amountLabel && (
                  <span className="font-bold text-sm shrink-0" style={{ color: primary }}>
                    {item.amountLabel}
                  </span>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center py-8 px-4 border-2 border-dashed border-slate-200 rounded-2xl text-sm text-slate-500">
            Active Fee Structures from MyZkool Finance appear here automatically once published.
          </div>
        )}
      </div>
    </section>
  );
};

export const TransportRoutesSection: React.FC<
  SharedSectionProps & { transportRoutes?: PublicErpContextPayload["transportRoutes"] }
> = ({ sec, primary, isPreviewMode, padClass, customStyle, transportRoutes = [] }) => {
  const s = sec.settings || {};
  const manualItems = s.items || [];
  if (!isPreviewMode && transportRoutes.length === 0 && manualItems.length === 0) return null;

  return (
    <section className={`${padClass} px-4 sm:px-6 lg:px-8`} style={customStyle}>
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
            {s.heading || "School Transport & Routes"}
          </h2>
          {s.subheading && <p className="text-slate-600 text-sm sm:text-base">{s.subheading}</p>}
        </div>

        {transportRoutes.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {transportRoutes.map((route) => (
              <article key={route.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-2.5">
                <div className="flex items-center gap-2.5">
                  <span
                    className="w-9 h-9 rounded-lg flex items-center justify-center text-white shrink-0"
                    style={{ backgroundColor: primary }}
                  >
                    <Bus className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <h3 className="font-bold text-slate-900 text-sm">{route.name}</h3>
                </div>
                {(route.origin || route.destination) && (
                  <p className="text-xs text-slate-600 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                    {[route.origin, route.destination].filter(Boolean).join(" → ")}
                  </p>
                )}
                {Array.isArray(route.stops) && route.stops.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {route.stops.map((st, idx) => (
                      <span key={idx} className="px-2 py-0.5 text-[11px] rounded bg-slate-100 text-slate-700">
                        {st}
                      </span>
                    ))}
                  </div>
                )}
              </article>
            ))}
          </div>
        ) : manualItems.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {manualItems.map((item: any) => (
              <article key={item.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                <h3 className="font-semibold text-slate-900 mb-1">{item.title}</h3>
                {item.description && <p className="text-sm text-slate-600">{item.description}</p>}
              </article>
            ))}
          </div>
        ) : (
          <div className="text-center py-8 px-4 border-2 border-dashed border-slate-200 rounded-2xl text-sm text-slate-500">
            Active school bus routes from MyZkool Transport appear here automatically.
          </div>
        )}
      </div>
    </section>
  );
};

export const RichOrCurriculumSection: React.FC<SharedSectionProps> = ({
  sec,
  primary,
  isPreviewMode,
  padClass,
  customStyle,
}) => {
  const s = sec.settings || {};
  const items = s.items || [];
  const hasContent = Boolean(s.description || items.length > 0);
  if (!isPreviewMode && !hasContent) return null;

  return (
    <section className={`${padClass} px-4 sm:px-6 lg:px-8`} style={customStyle}>
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="max-w-3xl space-y-2">
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
            {s.heading || sec.label}
          </h2>
          {s.subheading && <p className="text-slate-600 text-sm sm:text-base">{s.subheading}</p>}
          {s.description && (
            <p className="text-slate-700 text-sm sm:text-base leading-relaxed whitespace-pre-line pt-2">
              {s.description}
            </p>
          )}
        </div>

        {items.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 pt-2">
            {items.map((item: any) => (
              <article key={item.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center mb-3"
                  style={{ backgroundColor: `${primary}15`, color: primary }}
                >
                  <BookOpen className="w-4 h-4" aria-hidden="true" />
                </div>
                {item.title && <h3 className="font-bold text-slate-900 mb-1">{item.title}</h3>}
                {item.subtitle && <p className="text-xs font-medium text-slate-500 mb-1">{item.subtitle}</p>}
                {item.description && (
                  <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-line">
                    {item.description}
                  </p>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};

export const ContactMessageFormSection: React.FC<
  SharedSectionProps & {
    onSubmitContact?: (payload: ContactSubmissionPayload) => Promise<{ success: boolean; error?: string }>;
  }
> = ({ sec, primary, padClass, customStyle, onSubmitContact }) => {
  const s = sec.settings || {};
  const [senderName, setSenderName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [consent, setConsent] = useState(true);
  const [honeypot, setHoneypot] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSubmitContact) {
      setStatus({ type: "success", text: "Preview mode: contact messages will be saved on live pages." });
      return;
    }
    setSubmitting(true);
    setStatus(null);
    try {
      const res = await onSubmitContact({
        sender_name: senderName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        subject: subject.trim(),
        message: message.trim(),
        privacy_consent: consent,
        website_url_honeypot: honeypot,
      });
      if (res.success) {
        setStatus({ type: "success", text: "Thank you! Your message has been sent to the school office." });
        setSenderName("");
        setEmail("");
        setPhone("");
        setSubject("");
        setMessage("");
      } else {
        setStatus({ type: "error", text: res.error || "Failed to send message." });
      }
    } catch (err: any) {
      setStatus({ type: "error", text: err?.message || "Failed to send message." });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className={`${padClass} px-4 sm:px-6 lg:px-8 bg-slate-50/70`} style={customStyle}>
      <div className="max-w-3xl mx-auto bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm">
        <div className="space-y-1.5 mb-6">
          <h2 className="text-2xl font-bold text-slate-900">{s.heading || "Send Us a Message"}</h2>
          {s.subheading && <p className="text-sm text-slate-600">{s.subheading}</p>}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <input
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={honeypot}
            onChange={(e) => setHoneypot(e.target.value)}
            className="hidden"
            aria-hidden="true"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor={`${sec.id}-name`} className="block text-xs font-semibold text-slate-700 mb-1">
                Your Name *
              </label>
              <input
                id={`${sec.id}-name`}
                required
                value={senderName}
                onChange={(e) => setSenderName(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label htmlFor={`${sec.id}-email`} className="block text-xs font-semibold text-slate-700 mb-1">
                Email Address *
              </label>
              <input
                id={`${sec.id}-email`}
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor={`${sec.id}-phone`} className="block text-xs font-semibold text-slate-700 mb-1">
                Phone Number (Optional)
              </label>
              <input
                id={`${sec.id}-phone`}
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label htmlFor={`${sec.id}-subject`} className="block text-xs font-semibold text-slate-700 mb-1">
                Subject *
              </label>
              <input
                id={`${sec.id}-subject`}
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          <div>
            <label htmlFor={`${sec.id}-message`} className="block text-xs font-semibold text-slate-700 mb-1">
              Message *
            </label>
            <textarea
              id={`${sec.id}-message`}
              required
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              className="mt-0.5 rounded border-slate-300"
              required
            />
            <span>I consent to the school office contacting me regarding this enquiry.</span>
          </label>

          {status && (
            <div
              className={`flex items-center gap-2 p-3 rounded-lg text-sm ${
                status.type === "success"
                  ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                  : "bg-red-50 text-red-800 border border-red-200"
              }`}
            >
              {status.type === "success" ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{status.text}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold text-white shadow-sm disabled:opacity-60"
            style={{ backgroundColor: primary }}
          >
            {submitting ? "Sending..." : s.ctaText || "Send Message"}
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </form>
      </div>
    </section>
  );
};
