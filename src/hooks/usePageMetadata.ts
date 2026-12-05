import { useEffect } from "react";

export interface PageMetadataOptions {
  title: string;
  description?: string;
  canonical?: string;
  keywords?: string;
  ogType?: "website" | "article";
  ogImage?: string;
  twitterCard?: "summary" | "summary_large_image";
  noindex?: boolean;
  structuredData?: Record<string, unknown> | Array<Record<string, unknown>>;
}

const DEFAULT_TITLE = "MyZkool ERP | School Management Software & Website Builder India";
const DEFAULT_DESCRIPTION =
  "One unified platform for school websites, admissions, fee collection, attendance, and parent reminders. Built for Indian K-12 schools with no IT team required.";
const DEFAULT_OG_IMAGE = "https://myzkool.in/assets/landing/og-preview.jpg";

function setMetaTag(selector: string, attribute: string, value: string, createIfMissing: { tag: string; attrName: string; attrVal: string }) {
  let element = document.querySelector(selector);
  if (!element) {
    element = document.createElement(createIfMissing.tag);
    element.setAttribute(createIfMissing.attrName, createIfMissing.attrVal);
    document.head.appendChild(element);
  }
  element.setAttribute(attribute, value);
}

export function usePageMetadata({
  title,
  description = DEFAULT_DESCRIPTION,
  canonical,
  keywords,
  ogType = "website",
  ogImage = DEFAULT_OG_IMAGE,
  twitterCard = "summary_large_image",
  noindex = false,
  structuredData,
}: PageMetadataOptions) {
  useEffect(() => {
    // 1. Format and set page title
    const fullTitle = title.includes("MyZkool") ? title : `${title} | MyZkool`;
    const previousTitle = document.title;
    document.title = fullTitle;

    // 2. Set meta description & keywords
    setMetaTag('meta[name="description"]', "content", description, {
      tag: "meta",
      attrName: "name",
      attrVal: "description",
    });

    if (keywords) {
      setMetaTag('meta[name="keywords"]', "content", keywords, {
        tag: "meta",
        attrName: "name",
        attrVal: "keywords",
      });
    }

    // 3. Set OpenGraph tags
    setMetaTag('meta[property="og:title"]', "content", fullTitle, {
      tag: "meta",
      attrName: "property",
      attrVal: "og:title",
    });
    setMetaTag('meta[property="og:description"]', "content", description, {
      tag: "meta",
      attrName: "property",
      attrVal: "og:description",
    });
    setMetaTag('meta[property="og:type"]', "content", ogType, {
      tag: "meta",
      attrName: "property",
      attrVal: "og:type",
    });
    if (canonical) {
      setMetaTag('meta[property="og:url"]', "content", canonical, {
        tag: "meta",
        attrName: "property",
        attrVal: "og:url",
      });
    }
    setMetaTag('meta[property="og:image"]', "content", ogImage, {
      tag: "meta",
      attrName: "property",
      attrVal: "og:image",
    });

    // 4. Set Twitter tags
    setMetaTag('meta[name="twitter:card"]', "content", twitterCard, {
      tag: "meta",
      attrName: "name",
      attrVal: "twitter:card",
    });
    setMetaTag('meta[name="twitter:title"]', "content", fullTitle, {
      tag: "meta",
      attrName: "name",
      attrVal: "twitter:title",
    });
    setMetaTag('meta[name="twitter:description"]', "content", description, {
      tag: "meta",
      attrName: "name",
      attrVal: "twitter:description",
    });
    setMetaTag('meta[name="twitter:image"]', "content", ogImage, {
      tag: "meta",
      attrName: "name",
      attrVal: "twitter:image",
    });

    // 5. Canonical URL (remove on noindex routes so non-canonical private/404 pages do not assert canonical)
    const existingCanonical = document.querySelector('link[rel="canonical"]');
    if (canonical && !noindex) {
      setMetaTag('link[rel="canonical"]', "href", canonical, {
        tag: "link",
        attrName: "rel",
        attrVal: "canonical",
      });
    } else if (noindex && existingCanonical) {
      existingCanonical.remove();
    }

    // 6. Robots indexing
    const robotsContent = noindex ? "noindex, nofollow" : "index, follow";
    setMetaTag('meta[name="robots"]', "content", robotsContent, {
      tag: "meta",
      attrName: "name",
      attrVal: "robots",
    });

    // 7. Inject JSON-LD structured data if provided
    let scriptEl = document.getElementById("jsonld-structured-data") as HTMLScriptElement | null;
    if (structuredData && !noindex) {
      if (!scriptEl) {
        scriptEl = document.createElement("script");
        scriptEl.id = "jsonld-structured-data";
        scriptEl.type = "application/ld+json";
        document.head.appendChild(scriptEl);
      }
      scriptEl.textContent = JSON.stringify(structuredData);
    } else if (scriptEl) {
      scriptEl.remove();
    }

    return () => {
      document.title = previousTitle || DEFAULT_TITLE;
      const cleanScript = document.getElementById("jsonld-structured-data");
      if (cleanScript) {
        cleanScript.remove();
      }
    };
  }, [title, description, canonical, keywords, ogType, ogImage, twitterCard, noindex, structuredData]);
}

export default usePageMetadata;
