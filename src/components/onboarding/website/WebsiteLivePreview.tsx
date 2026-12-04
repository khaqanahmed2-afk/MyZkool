import React, { useState, useMemo } from "react";
import {
  Monitor,
  Smartphone,
  ExternalLink,
  RefreshCw,
  Copy,
  Check,
} from "lucide-react";
import type { HomePageContent } from "../../../types/website";
import type { School } from "../../../types/school";
import { homeContentToSections } from "../../../../packages/shared/src/websiteSections";
import { SchoolWebsiteRenderer } from "../../website/SchoolWebsiteRenderer";

interface WebsiteLivePreviewProps {
  school: School;
  siteName: string;
  tagline: string;
  logoUrl?: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  aboutText: string;
  homeContent: HomePageContent;
  published: boolean;
}

export const WebsiteLivePreview: React.FC<WebsiteLivePreviewProps> = ({
  school,
  siteName,
  tagline,
  logoUrl,
  primaryColor,
  secondaryColor,
  accentColor,
  aboutText,
  homeContent,
  published,
}) => {
  const [viewMode, setViewMode] = useState<"desktop" | "mobile">("desktop");
  const [copied, setCopied] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const websiteUrl = `https://${school.subdomain}.myzkool.in`;

  const handleCopyLink = () => {
    navigator.clipboard.writeText(websiteUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleRefresh = () => {
    setIsRefreshing(true);
    setTimeout(() => setIsRefreshing(false), 300);
  };

  const sections = useMemo(
    () =>
      homeContentToSections(homeContent as unknown as Record<string, any>, school, {
        site_name: siteName,
        tagline,
        about_text: aboutText,
      }),
    [homeContent, school, siteName, tagline, aboutText]
  );

  return (
    <div className="w-full xl:w-[480px] 2xl:w-[540px] shrink-0 space-y-3 sticky top-20">
      <div className="bg-white rounded-2xl border border-[#E6EAF3] p-3 shadow-xs flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setViewMode("desktop")}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              viewMode === "desktop"
                ? "bg-white text-[#141A2E] shadow-xs"
                : "text-[#5B6478] hover:text-[#141A2E]"
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Desktop</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode("mobile")}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              viewMode === "mobile"
                ? "bg-white text-[#141A2E] shadow-xs"
                : "text-[#5B6478] hover:text-[#141A2E]"
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Mobile</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleRefresh}
            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
            title="Refresh preview"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
          </button>
          <button
            type="button"
            onClick={handleCopyLink}
            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
            title="Copy website URL"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
          <a
            href={`/s/${school.subdomain}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-blue-600 bg-blue-50 hover:bg-blue-100"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Open
          </a>
        </div>
      </div>

      <div className="bg-slate-100 rounded-2xl border border-[#E6EAF3] p-3 flex justify-center">
        <div
          className={`bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden transition-all ${
            viewMode === "mobile" ? "w-[360px]" : "w-full"
          }`}
          style={{ maxHeight: "72vh", overflowY: "auto" }}
        >
          <div className="bg-slate-50 border-b border-slate-200 px-3 py-1.5 flex items-center justify-between text-[11px] text-slate-500">
            <span className="truncate font-mono">{school.subdomain}.myzkool.in</span>
            <span className={`font-semibold ${published ? "text-emerald-600" : "text-amber-600"}`}>
              {published ? "Published" : "Draft"}
            </span>
          </div>
          <SchoolWebsiteRenderer
            website={{
              site_name: siteName,
              tagline,
              logo_url: logoUrl,
              primary_color: primaryColor,
              secondary_color: secondaryColor,
              accent_color: accentColor,
              about_text: aboutText,
              contact_email: school.official_email,
              contact_phone: school.contact_phone,
              address: school.address,
              city: school.city,
              state: school.state,
              postal_code: school.pin_code,
              social_links: (homeContent.socialLinks || {}) as Record<string, string>,
            }}
            schoolName={school.name}
            schoolSubdomain={school.subdomain}
            affiliationBoard={school.affiliation_board}
            sections={sections}
            isPreviewMode={true}
          />
        </div>
      </div>
    </div>
  );
};
