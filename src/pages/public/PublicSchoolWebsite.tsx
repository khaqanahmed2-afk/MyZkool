import React, { useState, useEffect, useMemo } from "react";
import { useParams, useLocation, useNavigate, Link, Navigate } from "react-router-dom";
import { Building2, Wrench, ShieldAlert } from "lucide-react";
import { getSubdomainFromHost } from "../../utils/subdomain";
import { isReservedSubdomain } from "../../constants/subdomains";
import { publicWebsiteApiRequest } from "../../lib/websiteApi";
import { homeContentToSections } from "../../../packages/shared/src/websiteSections";
import { getWebsitePageTemplate } from "../../../packages/shared/src/websitePageCatalog";
import { usePageMetadata } from "../../hooks/usePageMetadata";
import {
  SchoolWebsiteRenderer,
  type EnquirySubmissionPayload,
  type ContactSubmissionPayload,
  type PublicErpContextPayload,
  type AdmissionApplicationPayload,
  type TcLookupResult,
} from "../../components/website/SchoolWebsiteRenderer";
import type { SchoolWebsite, WebsitePost } from "../../types/website";

interface PublicResolvedData {
  found: boolean;
  published: boolean;
  maintenance: boolean;
  maintenanceMessage?: string;
  school?: any;
  website?: (SchoolWebsite & {
    social_links?: Record<string, string>;
    office_hours?: string | null;
    google_maps_embed_url?: string | null;
    custom_css?: string | null;
  }) | null;
  pages?: Array<{
    id: string;
    slug: string;
    title: string;
    page_type?: string;
    is_enabled?: boolean;
    status?: string;
    show_in_navigation?: boolean;
    show_in_footer?: boolean;
    parent_page_id?: string | null;
    featured_image?: string | null;
    seo_title?: string | null;
    seo_description?: string | null;
    canonical_url?: string | null;
    allow_indexing?: boolean;
    sections?: any[];
    draft_sections?: any[];
    content?: Record<string, any>;
  }>;
  posts?: WebsitePost[];
  documents?: any[];
  publicErp?: PublicErpContextPayload;
  cbseDisclosure?: any;
  annualReports?: any[];
  navigationItems?: any[];
  redirects?: Array<{ from_slug: string; to_slug: string }>;
}

export default function PublicSchoolWebsite() {
  const params = useParams<{
    subdomain?: string;
    pageSlug?: string;
    "*"?: string;
  }>();
  const paramSubdomain = params.subdomain;
  const paramWildcardSlug = params["*"] || params.pageSlug;
  const location = useLocation();
  const navigate = useNavigate();

  const hostSubdomain =
    typeof window !== "undefined" && window.location.hostname
      ? getSubdomainFromHost(window.location.hostname)
      : null;

  const hostname = typeof window !== "undefined" ? window.location.hostname : "";
  const isCustomDomainHost =
    Boolean(hostname) &&
    !hostname.includes("localhost") &&
    !hostname.includes("127.0.0.1") &&
    !hostname.includes("myzkool") &&
    !hostname.endsWith(".vercel.app");

  const effectiveSubdomain = (paramSubdomain || hostSubdomain || "").toLowerCase().trim();

  const activeSlug = useMemo(() => {
    if (paramWildcardSlug) return paramWildcardSlug.toLowerCase().replace(/^\/+|\/+$/g, "") || "home";
    if (!paramSubdomain && (hostSubdomain || isCustomDomainHost)) {
      const cleaned = location.pathname.replace(/^\/+|\/+$/g, "").toLowerCase();
      return cleaned || "home";
    }
    return "home";
  }, [paramWildcardSlug, paramSubdomain, hostSubdomain, isCustomDomainHost, location.pathname]);

  const [resolved, setResolved] = useState<PublicResolvedData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const matchedPage = useMemo(() => {
    const pages = resolved?.pages || [];
    const bySlug = pages.find((p) => p.slug === activeSlug && p.is_enabled !== false);
    if (bySlug) return bySlug;
    // Check canonical template or legacy alias mapping cleanly (e.g. /school-history -> /about/history or reverse)
    const tpl = getWebsitePageTemplate(activeSlug);
    if (tpl) {
      const byAlias = pages.find(
        (p) =>
          p.is_enabled !== false &&
          (p.slug === tpl.slug || tpl.legacyAliases?.includes(p.slug))
      );
      if (byAlias) return byAlias;
    }
    if (activeSlug === "home") {
      return pages.find((p) => p.slug === "home") || pages[0] || null;
    }
    return null;
  }, [resolved?.pages, activeSlug]);

  const pageMissing = Boolean(
    resolved?.published && resolved?.website && activeSlug !== "home" && !matchedPage
  );

  const siteDisplayName = resolved?.website?.site_name || resolved?.school?.name || "School Website";
  const publicOrigin =
    resolved?.website?.custom_domain && resolved?.website?.custom_domain_status === "verified"
      ? `https://${resolved.website.custom_domain}`
      : effectiveSubdomain
      ? `https://${effectiveSubdomain}.${import.meta.env.VITE_PUBLIC_DOMAIN || "myzkool.in"}`
      : typeof window !== "undefined"
      ? window.location.origin
      : "";

  const canonicalUrl =
    matchedPage?.canonical_url ||
    (publicOrigin ? (activeSlug === "home" ? `${publicOrigin}/` : `${publicOrigin}/${activeSlug}`) : undefined);

  const structuredData = useMemo(() => {
    if (!resolved?.published || !resolved?.website || !resolved?.school) return undefined;
    const schoolSchema: Record<string, unknown> = {
      "@context": "https://schema.org",
      "@type": "School",
      name: siteDisplayName,
      url: publicOrigin || undefined,
      description: resolved.website.seo_description || resolved.website.tagline || undefined,
      email: resolved.website.contact_email || resolved.school.official_email || undefined,
      telephone: resolved.website.contact_phone || resolved.school.contact_phone || undefined,
      address:
        resolved.website.address || resolved.website.city
          ? {
              "@type": "PostalAddress",
              streetAddress: resolved.website.address || undefined,
              addressLocality: resolved.website.city || resolved.school.city || undefined,
              addressRegion: resolved.website.state || resolved.school.state || undefined,
              postalCode: resolved.website.postal_code || resolved.school.pin_code || undefined,
              addressCountry: "IN",
            }
          : undefined,
    };

    const breadcrumb: Record<string, unknown> = {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        {
          "@type": "ListItem",
          position: 1,
          name: "Home",
          item: publicOrigin ? `${publicOrigin}/` : "/",
        },
        ...(matchedPage && matchedPage.slug !== "home"
          ? [
              {
                "@type": "ListItem",
                position: 2,
                name: matchedPage.title,
                item: canonicalUrl || `/${matchedPage.slug}`,
              },
            ]
          : []),
      ],
    };

    return [schoolSchema, breadcrumb];
  }, [resolved, siteDisplayName, publicOrigin, matchedPage, canonicalUrl]);

  usePageMetadata({
    title: pageMissing
      ? `Page Not Found | ${siteDisplayName}`
      : matchedPage?.seo_title ||
        (matchedPage && matchedPage.slug !== "home"
          ? `${matchedPage.title} | ${siteDisplayName}`
          : resolved?.website?.seo_title ||
            (resolved?.school ? `${siteDisplayName} — Official Website` : "School Website")),
    description:
      matchedPage?.seo_description ||
      resolved?.website?.seo_description ||
      resolved?.website?.tagline ||
      `Official website of ${siteDisplayName}.`,
    canonical: canonicalUrl,
    ogImage: matchedPage?.featured_image || resolved?.website?.og_image_url || resolved?.website?.logo_url || undefined,
    noindex:
      !resolved?.published ||
      resolved?.website?.allow_indexing === false ||
      matchedPage?.allow_indexing === false ||
      pageMissing,
    structuredData,
  });

  useEffect(() => {
    let active = true;

    async function loadPublicSite() {
      if (!isCustomDomainHost && (!effectiveSubdomain || isReservedSubdomain(effectiveSubdomain))) {
        setNotFound(true);
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      try {
        const qs = new URLSearchParams();
        if (effectiveSubdomain) qs.set("subdomain", effectiveSubdomain);
        if (hostname) qs.set("host", hostname);

        const data = await publicWebsiteApiRequest<PublicResolvedData>(
          `/resolve?${qs.toString()}`
        );

        if (!active) return;

        // Check slug redirect table if visitor hit an old renamed slug
        const redirectHit = (data.redirects || []).find(
          (r) => r.from_slug.toLowerCase() === activeSlug
        );
        if (redirectHit && redirectHit.to_slug !== activeSlug) {
          const prefix = paramSubdomain ? `/s/${effectiveSubdomain}` : "";
          const target = redirectHit.to_slug === "home" ? prefix || "/" : `${prefix}/${redirectHit.to_slug}`;
          navigate(target, { replace: true });
          return;
        }

        setResolved(data);
        setNotFound(!data.found);

        // Log authentic visitor analytics (non-blocking, excluding unpublished draft views)
        if (data.published && data.website?.id && data.school?.id && effectiveSubdomain) {
          const visitorKey = `myzkool_vis_${data.school.id}`;
          let visitorHash = "";
          try {
            visitorHash = localStorage.getItem(visitorKey) || "";
            if (!visitorHash) {
              visitorHash = `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
              localStorage.setItem(visitorKey, visitorHash);
            }
          } catch {}

          publicWebsiteApiRequest(`/${encodeURIComponent(effectiveSubdomain)}/analytics`, {
            method: "POST",
            body: {
              page_path: location.pathname || "/",
              visitor_hash: visitorHash,
              referrer: document.referrer || null,
              is_preview: false,
            },
          }).catch(() => {});
        }
      } catch {
        if (active) setNotFound(true);
      } finally {
        if (active) setIsLoading(false);
      }
    }

    loadPublicSite();
    return () => {
      active = false;
    };
  }, [effectiveSubdomain, hostname, isCustomDomainHost, activeSlug, location.pathname, navigate, paramSubdomain]);

  if (!isCustomDomainHost && (!effectiveSubdomain || isReservedSubdomain(effectiveSubdomain))) {
    return <Navigate to="/" replace />;
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 border-3 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-medium text-slate-600">Loading school website...</p>
        </div>
      </div>
    );
  }

  if (notFound || !resolved?.school) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 p-8 text-center space-y-4 shadow-sm">
          <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
            <Building2 className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-bold text-slate-900">School Website Not Found</h1>
          <p className="text-sm text-slate-600">
            No registered school matches this web address ({effectiveSubdomain || hostname}).
          </p>
          <Link
            to="/"
            className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
          >
            Return to MyZkool
          </Link>
        </div>
      </div>
    );
  }

  if (!resolved.published || !resolved.website) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white rounded-3xl border border-slate-200 p-8 text-center space-y-4 shadow-sm">
          <div className="w-14 h-14 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-bold text-slate-900">{resolved.school.name}</h1>
          <p className="text-sm text-slate-600">
            This school website is currently in draft mode and has not been published yet.
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <Link
              to="/login"
              className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
            >
              School Admin Login
            </Link>
            <Link
              to="/parent-login"
              className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50"
            >
              Parent Portal
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (resolved.maintenance) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white rounded-3xl border border-slate-200 p-8 text-center space-y-4 shadow-sm">
          <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
            <Wrench className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-bold text-slate-900">{resolved.website.site_name}</h1>
          <p className="text-sm text-slate-600">{resolved.maintenanceMessage}</p>
        </div>
      </div>
    );
  }

  if (pageMissing) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 p-8 text-center space-y-4 shadow-sm">
          <div className="w-14 h-14 rounded-2xl bg-slate-100 text-slate-700 flex items-center justify-center mx-auto font-bold text-xl">
            404
          </div>
          <h1 className="text-2xl font-bold text-slate-900">Page Not Available</h1>
          <p className="text-sm text-slate-600">
            The requested page (<span className="font-mono text-xs">/{activeSlug}</span>) is not published on {siteDisplayName}.
          </p>
          <button
            type="button"
            onClick={() => navigate(paramSubdomain ? `/s/${effectiveSubdomain}` : "/")}
            className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
          >
            Go to School Homepage
          </button>
        </div>
      </div>
    );
  }

  const pageSections =
    Array.isArray(matchedPage?.sections) && matchedPage!.sections!.length > 0
      ? matchedPage!.sections!
      : Array.isArray(matchedPage?.draft_sections) && matchedPage!.draft_sections!.length > 0
      ? matchedPage!.draft_sections!
      : homeContentToSections(matchedPage?.content, resolved.school, resolved.website);

  const handleNavigateSlug = (slug: string) => {
    if (paramSubdomain) {
      navigate(slug === "home" ? `/s/${effectiveSubdomain}` : `/s/${effectiveSubdomain}/${slug}`);
    } else {
      navigate(slug === "home" ? "/" : `/${slug}`);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSubmitEnquiry = async (
    payload: EnquirySubmissionPayload
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      const sub = resolved.school.subdomain || effectiveSubdomain;
      await publicWebsiteApiRequest(`/${encodeURIComponent(sub)}/enquiry`, {
        method: "POST",
        body: {
          ...payload,
          source_page: location.pathname || "/",
        },
      });
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || "Failed to submit enquiry." };
    }
  };

  const handleSubmitContact = async (
    payload: ContactSubmissionPayload
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      const sub = resolved.school.subdomain || effectiveSubdomain;
      await publicWebsiteApiRequest(`/${encodeURIComponent(sub)}/contact`, {
        method: "POST",
        body: {
          ...payload,
          source_page: location.pathname || "/contact",
        },
      });
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || "Failed to send message." };
    }
  };

  const handleSubmitAdmissionApplication = async (
    payload: AdmissionApplicationPayload
  ): Promise<{ success: boolean; referenceNo?: string; error?: string }> => {
    try {
      const sub = resolved.school.subdomain || effectiveSubdomain;
      const res = await publicWebsiteApiRequest<{ referenceNo?: string }>(
        `/${encodeURIComponent(sub)}/admission-application`,
        {
          method: "POST",
          body: payload,
        }
      );
      return { success: true, referenceNo: res?.referenceNo };
    } catch (err: any) {
      return { success: false, error: err?.message || "Failed to submit admission application." };
    }
  };

  const handleLookupTc = async (
    tcNumber: string,
    admissionNumber: string
  ): Promise<TcLookupResult> => {
    try {
      const sub = resolved.school.subdomain || effectiveSubdomain;
      const qs = new URLSearchParams({
        tc_number: tcNumber,
        admission_number: admissionNumber,
      });
      const res = await publicWebsiteApiRequest<TcLookupResult>(
        `/${encodeURIComponent(sub)}/tc-lookup?${qs.toString()}`
      );
      return res;
    } catch (err: any) {
      return {
        found: false,
        error: err?.message || "No matching Transfer Certificate found.",
      };
    }
  };

  return (
    <SchoolWebsiteRenderer
      website={resolved.website}
      schoolName={resolved.school.name}
      schoolSubdomain={resolved.school.subdomain || effectiveSubdomain}
      affiliationBoard={resolved.school.affiliation_board}
      sections={pageSections}
      pages={resolved.pages || []}
      activeSlug={matchedPage?.slug || "home"}
      posts={resolved.posts || []}
      documents={resolved.documents || []}
      publicErp={resolved.publicErp}
      cbseDisclosure={resolved.cbseDisclosure}
      annualReports={resolved.annualReports || []}
      navigationItems={resolved.navigationItems || []}
      isPreviewMode={false}
      onNavigateSlug={handleNavigateSlug}
      onSubmitEnquiry={handleSubmitEnquiry}
      onSubmitContact={handleSubmitContact}
      onSubmitAdmissionApplication={handleSubmitAdmissionApplication}
      onLookupTc={handleLookupTc}
    />
  );
}
