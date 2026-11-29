import React from "react";
import { Link } from "react-router-dom";
import {
  Globe,
  LayoutTemplate,
  Newspaper,
  Search,
  Inbox,
  ArrowRight,
} from "lucide-react";
import { ASSETS } from "../../assets";

export interface WebsiteBuilderShowcaseProps {
  onOpenDemo?: () => void;
}

const CAPABILITIES = [
  {
    title: "Visual Content Editor with Live Preview",
    desc: "Edit homepage hero sections, school branding, about content, and gallery items in draft mode and publish with one click.",
    icon: LayoutTemplate,
    iconBg: "bg-blue-50 border-blue-100 text-[#2158E0]",
  },
  {
    title: "Pages, Themes & News Publishing",
    desc: "Choose from built-in themes, manage custom pages and media uploads, and publish school circulars and notices.",
    icon: Newspaper,
    iconBg: "bg-emerald-50 border-emerald-100 text-emerald-700",
  },
  {
    title: "Direct Admission Enquiry Capture",
    desc: "Every parent enquiry submitted on your public school website flows directly into your school's admission enquiries workspace.",
    icon: Inbox,
    iconBg: "bg-indigo-50 border-indigo-100 text-indigo-600",
  },
  {
    title: "SEO Settings & Subdomain Hosting",
    desc: "Configure page titles, descriptions, and social sharing metadata, hosted on your school's myzkool.in subdomain or custom domain.",
    icon: Search,
    iconBg: "bg-sky-50 border-sky-100 text-sky-700",
  },
];

export const WebsiteBuilderShowcase: React.FC<WebsiteBuilderShowcaseProps> = ({
  onOpenDemo,
}) => {
  return (
    <section
      className="py-16 md:py-24 bg-white border-b border-[#E6EAF3] scroll-mt-20"
      id="website-builder"
      aria-label="School Website Builder"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="max-w-3xl mx-auto text-center mb-12 sm:mb-14">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-50 border border-[#2158E0]/20 text-[#2158E0] text-xs font-bold tracking-wider uppercase mb-3.5">
            <Globe className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Built-in School Website Builder</span>
          </div>
          <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold font-heading text-[#0F172A] tracking-tight leading-tight">
            A Modern Website for Your School, Built In
          </h2>
          <p className="mt-3.5 text-base sm:text-lg text-[#5B6478] leading-relaxed max-w-2xl mx-auto">
            Launch and maintain a mobile-friendly school website with built-in
            admission enquiries, notices, and gallery management directly from
            your MyZkool workspace.
          </p>
        </div>

        {/* 2-Column Split: Actual Website CMS Screenshot + Verified Capabilities */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          <div className="lg:col-span-7">
            <div className="rounded-2xl sm:rounded-3xl border border-[#E6EAF3] bg-[#F8FAFC] p-3 sm:p-4 shadow-md shadow-[#141A2E]/5">
              <div className="rounded-xl sm:rounded-2xl overflow-hidden border border-[#E6EAF3] bg-white">
                <img
                  src={ASSETS.LANDING.SCHOOL_WEBSITE_CMS}
                  srcSet={`${ASSETS.LANDING.SCHOOL_WEBSITE_CMS_MOBILE} 640w, ${ASSETS.LANDING.SCHOOL_WEBSITE_CMS} 1024w`}
                  sizes="(max-width: 640px) 100vw, (max-width: 1024px) 92vw, 680px"
                  alt="MyZkool Website Content Editor showing section editing alongside a published school website"
                  width={1024}
                  height={576}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-auto block object-cover"
                />
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-6">
            <div className="space-y-4">
              {CAPABILITIES.map((cap) => {
                const Icon = cap.icon;
                return (
                  <div key={cap.title} className="flex items-start gap-3.5">
                    <div
                      className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${cap.iconBg}`}
                    >
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-[#0F172A]">
                        {cap.title}
                      </h3>
                      <p className="text-xs sm:text-sm text-[#5B6478] mt-1 leading-relaxed">
                        {cap.desc}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pt-2 flex flex-wrap items-center gap-3">
              <Link
                to="/register"
                className="inline-flex items-center gap-2 px-6 py-3 text-xs sm:text-sm font-semibold text-white bg-[#2158E0] hover:bg-[#1A47B8] rounded-xl shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2158E0] transition-colors"
              >
                <span>Create Your School Website</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>

              {onOpenDemo && (
                <button
                  type="button"
                  onClick={onOpenDemo}
                  className="inline-flex items-center gap-2 px-5 py-3 text-xs sm:text-sm font-semibold text-[#2158E0] bg-blue-50 hover:bg-blue-100/80 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2158E0] transition-colors cursor-pointer"
                >
                  <span>Request a Walkthrough</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default WebsiteBuilderShowcase;
