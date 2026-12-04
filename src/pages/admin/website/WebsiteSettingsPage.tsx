import React, { useState, useEffect } from "react";
import {
  Save,
  Rocket,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Image as ImageIcon,
  Wrench,
} from "lucide-react";
import { WebsiteHeader } from "./WebsiteHeader";
import { websiteApiRequest } from "../../../lib/websiteApi";
import { MediaPickerModal } from "../../../components/website/MediaPickerModal";
import type { SchoolWebsite } from "../../../types/website";

export default function WebsiteSettingsPage() {
  const [website, setWebsite] = useState<any | null>(null);
  const [canPublish, setCanPublish] = useState(false);

  const [siteName, setSiteName] = useState("");
  const [tagline, setTagline] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [faviconUrl, setFaviconUrl] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [officeHours, setOfficeHours] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [mapsUrl, setMapsUrl] = useState("");
  const [admissionEnabled, setAdmissionEnabled] = useState(true);
  const [parentPortalEnabled, setParentPortalEnabled] = useState(true);
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState("");
  const [socialLinks, setSocialLinks] = useState({
    facebook: "",
    twitter: "",
    instagram: "",
    youtube: "",
    linkedin: "",
  });

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [pickerTarget, setPickerTarget] = useState<"logo" | "favicon" | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  useEffect(() => {
    (async () => {
      setIsLoading(true);
      try {
        const boot = await websiteApiRequest<{
          website: any;
          permissions?: { canPublish?: boolean };
        }>("/bootstrap");
        setCanPublish(Boolean(boot.permissions?.canPublish));
        if (boot.website) {
          const w = boot.website;
          setWebsite(w);
          setSiteName(w.site_name || "");
          setTagline(w.tagline || "");
          setLogoUrl(w.logo_url || "");
          setFaviconUrl(w.favicon_url || "");
          setContactEmail(w.contact_email || "");
          setContactPhone(w.contact_phone || "");
          setOfficeHours(w.office_hours || "");
          setAddress(w.address || "");
          setCity(w.city || "");
          setState(w.state || "");
          setPostalCode(w.postal_code || "");
          setMapsUrl(w.google_maps_embed_url || "");
          setAdmissionEnabled(w.admission_enabled ?? true);
          setParentPortalEnabled(w.parent_portal_enabled ?? true);
          setMaintenanceMode(Boolean(w.maintenance_mode));
          setMaintenanceMessage(
            w.maintenance_message ||
              "Our school website is undergoing scheduled maintenance. Please check back shortly."
          );
          setSocialLinks({
            facebook: w.social_links?.facebook || "",
            twitter: w.social_links?.twitter || "",
            instagram: w.social_links?.instagram || "",
            youtube: w.social_links?.youtube || "",
            linkedin: w.social_links?.linkedin || "",
          });
        }
      } catch (err: any) {
        setFeedback({ type: "error", message: err?.message || "Failed to load settings." });
      } finally {
        setIsLoading(false);
      }
    })();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setFeedback(null);
    try {
      const res = await websiteApiRequest<{ website: SchoolWebsite }>("/draft", {
        method: "PUT",
        body: {
          site_name: siteName.trim(),
          tagline: tagline.trim() || null,
          logo_url: logoUrl || null,
          favicon_url: faviconUrl || null,
          contact_email: contactEmail.trim() || null,
          contact_phone: contactPhone.trim() || null,
          office_hours: officeHours.trim() || null,
          address: address.trim() || null,
          city: city.trim() || null,
          state: state.trim() || null,
          postal_code: postalCode.trim() || null,
          google_maps_embed_url: mapsUrl.trim() || null,
          admission_enabled: admissionEnabled,
          parent_portal_enabled: parentPortalEnabled,
          maintenance_mode: maintenanceMode,
          maintenance_message: maintenanceMessage.trim() || null,
          social_links: socialLinks,
        },
      });
      setWebsite(res.website);
      setFeedback({ type: "success", message: "Website settings saved to draft." });
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to save settings." });
    } finally {
      setIsSaving(false);
    }
  };

  const handlePublishToggle = async (publish: boolean) => {
    setIsPublishing(true);
    setFeedback(null);
    try {
      const endpoint = publish ? "/publish" : "/unpublish";
      const res = await websiteApiRequest<{ website: SchoolWebsite }>(endpoint, {
        method: "POST",
      });
      setWebsite(res.website);
      setFeedback({
        type: "success",
        message: publish ? "School website published live!" : "School website unpublished to draft mode.",
      });
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Action failed." });
    } finally {
      setIsPublishing(false);
    }
  };

  return (
    <div className="space-y-6">
      <WebsiteHeader
        title="Website Settings & Controls"
        description="Configure school branding assets, contact details, social links, Google Maps, maintenance mode, and publication state."
        website={website}
        actions={
          <div className="flex items-center gap-2">
            {canPublish && website && (
              <button
                type="button"
                disabled={isPublishing}
                onClick={() => handlePublishToggle(!website.published)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg ${
                  website.published
                    ? "bg-amber-100 text-amber-800 hover:bg-amber-200"
                    : "bg-emerald-600 text-white hover:bg-emerald-700"
                }`}
              >
                {website.published ? <EyeOff className="w-3.5 h-3.5" /> : <Rocket className="w-3.5 h-3.5" />}
                {website.published ? "Unpublish Site" : "Publish Website"}
              </button>
            )}
            <button
              type="button"
              disabled={isSaving}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              {isSaving ? "Saving..." : "Save Settings"}
            </button>
          </div>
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
        <div className="p-10 text-center text-sm text-slate-500">Loading settings...</div>
      ) : (
        <form onSubmit={handleSave} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-xs">
              <h3 className="text-sm font-bold text-slate-900">School Identity & Assets</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Website Title</label>
                  <input
                    type="text"
                    required
                    value={siteName}
                    onChange={(e) => setSiteName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tagline / Motto</label>
                  <input
                    type="text"
                    value={tagline}
                    onChange={(e) => setTagline(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">School Logo</label>
                  <div className="flex items-center gap-3">
                    {logoUrl && <img src={logoUrl} alt="Logo" className="w-10 h-10 object-contain rounded border" />}
                    <button
                      type="button"
                      onClick={() => setPickerTarget("logo")}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50"
                    >
                      <ImageIcon className="w-3.5 h-3.5 text-blue-600" />
                      Select Logo
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Browser Favicon</label>
                  <div className="flex items-center gap-3">
                    {faviconUrl && <img src={faviconUrl} alt="Favicon" className="w-8 h-8 object-contain rounded border" />}
                    <button
                      type="button"
                      onClick={() => setPickerTarget("favicon")}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50"
                    >
                      <ImageIcon className="w-3.5 h-3.5 text-blue-600" />
                      Select Favicon
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-xs">
              <h3 className="text-sm font-bold text-slate-900">Contact, Office Hours & Maps</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Contact Email</label>
                  <input
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Contact Phone</label>
                  <input
                    type="text"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Office Hours</label>
                  <input
                    type="text"
                    value={officeHours}
                    onChange={(e) => setOfficeHours(e.target.value)}
                    placeholder="Mon – Sat, 8:00 AM – 2:30 PM"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">PIN / Postal Code</label>
                  <input
                    type="text"
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Street Address</label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">City</label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">State</label>
                  <input
                    type="text"
                    value={state}
                    onChange={(e) => setState(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Google Maps Embed URL
                  </label>
                  <input
                    type="text"
                    value={mapsUrl}
                    onChange={(e) => setMapsUrl(e.target.value)}
                    placeholder="https://www.google.com/maps/embed?pb=..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-xs">
              <h3 className="text-sm font-bold text-slate-900">Portal & Module Toggles</h3>
              <label className="flex items-center justify-between text-sm">
                <span className="font-medium text-slate-700">Enable Online Admission Enquiries</span>
                <input
                  type="checkbox"
                  checked={admissionEnabled}
                  onChange={(e) => setAdmissionEnabled(e.target.checked)}
                />
              </label>
              <label className="flex items-center justify-between text-sm">
                <span className="font-medium text-slate-700">Show Parent Portal Login Link</span>
                <input
                  type="checkbox"
                  checked={parentPortalEnabled}
                  onChange={(e) => setParentPortalEnabled(e.target.checked)}
                />
              </label>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3 shadow-xs">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Wrench className="w-4 h-4 text-amber-600" />
                Maintenance Mode
              </h3>
              <label className="flex items-center justify-between text-sm">
                <span className="font-medium text-slate-700">Put Public Website in Maintenance Mode</span>
                <input
                  type="checkbox"
                  checked={maintenanceMode}
                  onChange={(e) => setMaintenanceMode(e.target.checked)}
                />
              </label>
              <textarea
                rows={2}
                value={maintenanceMessage}
                onChange={(e) => setMaintenanceMessage(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3 shadow-xs">
              <h3 className="text-sm font-bold text-slate-900">Social Media Links</h3>
              {(["facebook", "instagram", "youtube", "twitter", "linkedin"] as const).map((net) => (
                <div key={net}>
                  <label className="block text-[11px] font-semibold uppercase text-slate-500 mb-1">
                    {net}
                  </label>
                  <input
                    type="url"
                    value={socialLinks[net]}
                    onChange={(e) => setSocialLinks((prev) => ({ ...prev, [net]: e.target.value }))}
                    placeholder={`https://${net}.com/...`}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              ))}
            </div>
          </div>
        </form>
      )}

      <MediaPickerModal
        isOpen={Boolean(pickerTarget)}
        onClose={() => setPickerTarget(null)}
        defaultCategory="logo"
        onSelect={(m) => {
          if (pickerTarget === "logo") setLogoUrl(m.file_url);
          if (pickerTarget === "favicon") setFaviconUrl(m.file_url);
        }}
      />
    </div>
  );
}
