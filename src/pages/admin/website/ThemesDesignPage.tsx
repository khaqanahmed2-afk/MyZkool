import React, { useState, useEffect } from "react";
import { Palette, Check, Save, CheckCircle2, AlertCircle, Sparkles } from "lucide-react";
import { WebsiteHeader } from "./WebsiteHeader";
import { websiteApiRequest } from "../../../lib/websiteApi";
import { WEBSITE_THEMES, type SchoolWebsite, type WebsiteThemeTemplate } from "../../../types/website";

export default function ThemesDesignPage() {
  const [website, setWebsite] = useState<SchoolWebsite | null>(null);
  const [themeId, setThemeId] = useState("academic-classic");
  const [primaryColor, setPrimaryColor] = useState("#2158E0");
  const [secondaryColor, setSecondaryColor] = useState("#141A2E");
  const [accentColor, setAccentColor] = useState("#10B981");
  const [fontFamily, setFontFamily] = useState("Inter, sans-serif");
  const [headerStyle, setHeaderStyle] = useState<"standard" | "centered" | "minimal">("standard");
  const [footerStyle, setFooterStyle] = useState<"standard" | "rich" | "compact">("rich");
  const [customCss, setCustomCss] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  useEffect(() => {
    (async () => {
      setIsLoading(true);
      try {
        const boot = await websiteApiRequest<{ website: any }>("/bootstrap");
        if (boot.website) {
          const w = boot.website;
          setWebsite(w);
          setThemeId(w.theme_id || "academic-classic");
          setPrimaryColor(w.primary_color || "#2158E0");
          setSecondaryColor(w.secondary_color || "#141A2E");
          setAccentColor(w.accent_color || "#10B981");
          setFontFamily(w.font_family || "Inter, sans-serif");
          setHeaderStyle((w.header_style as any) || "standard");
          setFooterStyle((w.footer_style as any) || "rich");
          setCustomCss(w.custom_css || "");
        }
      } catch (err: any) {
        setFeedback({ type: "error", message: err?.message || "Failed to load theme settings." });
      } finally {
        setIsLoading(false);
      }
    })();
  }, []);

  const persistDesign = async (patch: Record<string, any>, successMsg: string) => {
    setIsSaving(true);
    setFeedback(null);
    try {
      const res = await websiteApiRequest<{ website: SchoolWebsite }>("/draft", {
        method: "PUT",
        body: patch,
      });
      setWebsite(res.website);
      setFeedback({ type: "success", message: successMsg });
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to update theme." });
    } finally {
      setIsSaving(false);
    }
  };

  const applyPreset = (t: WebsiteThemeTemplate) => {
    setThemeId(t.id);
    setPrimaryColor(t.primaryColor);
    setSecondaryColor(t.secondaryColor);
    setAccentColor(t.accentColor);
    setFontFamily(t.fontFamily);
    setHeaderStyle(t.headerStyle);
    setFooterStyle(t.footerStyle);
    persistDesign(
      {
        theme_id: t.id,
        primary_color: t.primaryColor,
        secondary_color: t.secondaryColor,
        accent_color: t.accentColor,
        font_family: t.fontFamily,
        header_style: t.headerStyle,
        footer_style: t.footerStyle,
      },
      `Applied '${t.name}' theme to draft without affecting existing page content.`
    );
  };

  return (
    <div className="space-y-6">
      <WebsiteHeader
        title="Themes & Design"
        description="Switch visual themes, palettes, typography, and header/footer styles without losing your existing content."
        website={website}
        actions={
          <button
            type="button"
            disabled={isSaving}
            onClick={() =>
              persistDesign(
                {
                  theme_id: themeId,
                  primary_color: primaryColor,
                  secondary_color: secondaryColor,
                  accent_color: accentColor,
                  font_family: fontFamily,
                  header_style: headerStyle,
                  footer_style: footerStyle,
                  custom_css: customCss || null,
                },
                "Design tokens saved to draft."
              )
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            {isSaving ? "Saving..." : "Save Design"}
          </button>
        }
      />

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border flex items-center justify-between text-sm ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          <span className="flex items-center gap-2">
            {feedback.type === "success" ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            {feedback.message}
          </span>
          <button type="button" onClick={() => setFeedback(null)} className="text-xs underline">
            Dismiss
          </button>
        </div>
      )}

      {isLoading ? (
        <div className="p-10 text-center text-sm text-slate-500">Loading themes...</div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {WEBSITE_THEMES.map((t) => {
              const active = themeId === t.id;
              return (
                <div
                  key={t.id}
                  className={`rounded-2xl border p-4 bg-white space-y-3 transition-all ${
                    active ? "border-blue-600 ring-2 ring-blue-100" : "border-slate-200"
                  }`}
                >
                  <div
                    className={`h-24 rounded-xl bg-gradient-to-br ${t.previewAccent} p-3 flex flex-col justify-between text-white`}
                  >
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-white/20 w-fit">
                      {t.badge}
                    </span>
                    <div className="text-sm font-bold">{t.name}</div>
                  </div>
                  <p className="text-xs text-slate-600 min-h-[36px]">{t.description}</p>
                  <div className="flex items-center justify-between pt-1">
                    <div className="flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-full border" style={{ backgroundColor: t.primaryColor }} />
                      <span className="w-5 h-5 rounded-full border" style={{ backgroundColor: t.secondaryColor }} />
                      <span className="w-5 h-5 rounded-full border" style={{ backgroundColor: t.accentColor }} />
                    </div>
                    <button
                      type="button"
                      onClick={() => applyPreset(t)}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg ${
                        active
                          ? "bg-blue-50 text-blue-700"
                          : "bg-slate-900 text-white hover:bg-slate-800"
                      }`}
                    >
                      {active ? <Check className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
                      {active ? "Selected" : "Apply Theme"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Palette className="w-4 h-4 text-blue-600" />
                Colours & Typography
              </h3>
              <div className="grid grid-cols-3 gap-4">
                {[
                  { label: "Primary Colour", val: primaryColor, set: setPrimaryColor },
                  { label: "Secondary Colour", val: secondaryColor, set: setSecondaryColor },
                  { label: "Accent Colour", val: accentColor, set: setAccentColor },
                ].map((c) => (
                  <div key={c.label}>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">{c.label}</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={c.val}
                        onChange={(e) => c.set(e.target.value)}
                        className="w-9 h-9 rounded border border-slate-300 cursor-pointer"
                      />
                      <input
                        type="text"
                        value={c.val}
                        onChange={(e) => c.set(e.target.value)}
                        className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Font Family</label>
                  <select
                    value={fontFamily}
                    onChange={(e) => setFontFamily(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Inter, sans-serif">Inter (Modern Clean)</option>
                    <option value="Plus Jakarta Sans, sans-serif">Plus Jakarta Sans</option>
                    <option value="Outfit, sans-serif">Outfit</option>
                    <option value="Space Grotesk, sans-serif">Space Grotesk</option>
                    <option value="Cinzel, serif">Cinzel (Classic Serif)</option>
                    <option value="Georgia, serif">Georgia Serif</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Header Layout</label>
                  <select
                    value={headerStyle}
                    onChange={(e) => setHeaderStyle(e.target.value as any)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="standard">Standard</option>
                    <option value="centered">Centered</option>
                    <option value="minimal">Minimal</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Footer Layout</label>
                  <select
                    value={footerStyle}
                    onChange={(e) => setFooterStyle(e.target.value as any)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="rich">Rich Multi-Column</option>
                    <option value="standard">Standard</option>
                    <option value="compact">Compact</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">Custom CSS Rules (Sanitized)</h3>
              <p className="text-xs text-slate-500">
                Optional custom styling tokens. External @import scripts and unsafe expressions are automatically stripped.
              </p>
              <textarea
                rows={5}
                value={customCss}
                onChange={(e) => setCustomCss(e.target.value)}
                placeholder="/* Example: .school-hero { letter-spacing: -0.02em; } */"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-slate-50"
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
