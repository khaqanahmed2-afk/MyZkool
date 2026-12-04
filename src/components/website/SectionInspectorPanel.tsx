import React, { useState } from "react";
import { Image as ImageIcon, Plus, Trash2, MapPin, Palette } from "lucide-react";
import type { WebsiteSectionBlock } from "../../../packages/shared/src/schemas/website";
import { MediaPickerModal } from "./MediaPickerModal";

interface SectionInspectorPanelProps {
  section: WebsiteSectionBlock | null;
  onChange: (updated: WebsiteSectionBlock) => void;
}

const ITEM_BASED_TYPES = new Set([
  "quick_links",
  "stats",
  "programmes",
  "academics",
  "curriculum",
  "facilities",
  "infrastructure_showcase",
  "faculty",
  "achievements",
  "academic_results",
  "board_toppers",
  "academic_calendar",
  "school_timings",
  "school_houses",
  "clubs_activities",
  "student_council",
  "gallery",
  "video_gallery",
  "image_carousel",
  "testimonials",
  "admission_process",
  "eligibility_criteria",
  "required_documents",
  "faq",
  "downloads",
  "mandatory_disclosure",
  "fee_structure",
  "transport_info",
  "student_life",
  "school_history",
  "management_committee",
  "board_affiliation",
  "annual_reports",
  "rich_content",
]);

export const SectionInspectorPanel: React.FC<SectionInspectorPanelProps> = ({
  section,
  onChange,
}) => {
  const [pickerTarget, setPickerTarget] = useState<
    { kind: "section" } | { kind: "item"; index: number } | { kind: "itemFile"; index: number } | { kind: "slide"; index: number } | null
  >(null);

  if (!section) {
    return (
      <div className="p-5 text-center text-sm text-slate-500">
        Click any section in the left outline or center preview to configure its content, images, spacing, and colours.
      </div>
    );
  }

  const s = section.settings || {};

  const updateSetting = (key: string, value: any) => {
    onChange({
      ...section,
      settings: {
        ...s,
        [key]: value,
      },
    });
  };

  const items = Array.isArray(s.items) ? s.items : [];

  const handleAddItem = () => {
    const id = `item-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const template =
      section.type === "stats"
        ? { id, value: "98%", label: "Annual Result" }
        : section.type === "testimonials"
        ? { id, quote: "A wonderful learning environment.", author: "Parent Name", role: "Parent, Class V" }
        : section.type === "gallery"
        ? { id, title: "Campus Activity", category: "campus", imageUrl: "" }
        : section.type === "video_gallery"
        ? { id, title: "Campus Highlight", videoUrl: "", category: "Campus Tour", description: "" }
        : section.type === "faq"
        ? { id, question: "Common Parent Question?", answer: "Clear answer provided by school office." }
        : section.type === "downloads" || section.type === "mandatory_disclosure"
        ? { id, title: "Official Document", category: "Circular", fileUrl: "", dateLabel: "2026-27" }
        : section.type === "fee_structure"
        ? { id, title: "Tuition Fee Schedule", amountLabel: "₹24,000 / Year", description: "Includes academic & lab charges." }
        : section.type === "faculty"
        ? { id, title: "Faculty Name", role: "Senior Educator (M.Sc., B.Ed.)", description: "10+ years teaching experience." }
        : { id, title: "New Entry", description: "Brief overview details." };

    updateSetting("items", [...items, template]);
  };

  const slides = Array.isArray((s as any).slides) ? (s as any).slides : [];
  const handleAddSlide = () => {
    const id = `slide-${Date.now().toString(36)}`;
    updateSetting("slides", [
      ...slides,
      { id, title: s.heading || "Welcome to Our Campus", subtitle: s.subheading || "", imageUrl: s.imageUrl || "", ctaText: s.ctaText || "Admissions", ctaUrl: s.ctaUrl || "#enquiry" },
    ]);
  };
  const handleUpdateSlide = (index: number, patch: Record<string, any>) => {
    updateSetting("slides", slides.map((sl: any, idx: number) => (idx === index ? { ...sl, ...patch } : sl)));
  };
  const handleRemoveSlide = (index: number) => {
    updateSetting("slides", slides.filter((_: any, idx: number) => idx !== index));
  };

  const handleUpdateItem = (index: number, patch: Record<string, any>) => {
    const next = items.map((item, idx) => (idx === index ? { ...item, ...patch } : item));
    updateSetting("items", next);
  };

  const handleRemoveItem = (index: number) => {
    updateSetting(
      "items",
      items.filter((_, idx) => idx !== index)
    );
  };

  return (
    <div className="space-y-4">
      <div className="pb-3 border-b border-slate-200">
        <div className="text-xs font-bold uppercase tracking-wider text-blue-600">
          {section.type.replace(/_/g, " ")}
        </div>
        <h3 className="text-sm font-bold text-slate-900 mt-0.5">{section.label}</h3>
      </div>

      {/* Heading / Title */}
      {section.type !== "stats" || s.heading !== undefined ? (
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Heading / Title</label>
          <input
            type="text"
            value={s.heading || ""}
            onChange={(e) => updateSetting("heading", e.target.value)}
            className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
          />
        </div>
      ) : null}

      {/* Subheading */}
      {section.type !== "header_nav" && section.type !== "footer" && section.type !== "contact_footer" && (
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Subheading</label>
          <input
            type="text"
            value={s.subheading || ""}
            onChange={(e) => updateSetting("subheading", e.target.value)}
            className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
          />
        </div>
      )}

      {/* Badge text */}
      {["hero", "admission_announcement"].includes(section.type) && (
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Badge Text</label>
          <input
            type="text"
            value={s.badgeText || ""}
            onChange={(e) => updateSetting("badgeText", e.target.value)}
            className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
          />
        </div>
      )}

      {/* Leadership fields */}
      {["principal", "chairman"].includes(section.type) && (
        <div className="grid grid-cols-1 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Leader Name</label>
            <input
              type="text"
              value={s.personName || ""}
              onChange={(e) => updateSetting("personName", e.target.value)}
              className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Designation</label>
            <input
              type="text"
              value={s.personTitle || ""}
              onChange={(e) => updateSetting("personTitle", e.target.value)}
              className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
            />
          </div>
        </div>
      )}

      {/* Vision & Mission statements */}
      {section.type === "vision_mission" && (
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Vision Statement</label>
            <textarea
              rows={3}
              value={(s as any).visionText || ""}
              onChange={(e) => updateSetting("visionText", e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Mission Statement</label>
            <textarea
              rows={3}
              value={(s as any).missionText || ""}
              onChange={(e) => updateSetting("missionText", e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
        </div>
      )}

      {/* Body description */}
      {["about", "principal", "chairman", "curriculum", "fee_structure", "transport_info", "school_history", "board_affiliation", "image_with_text", "rich_content", "footer", "contact_footer"].includes(section.type) && (
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            {section.type === "footer" ? "Copyright & Footer Text" : "Description / Message"}
          </label>
          <textarea
            rows={4}
            value={s.description || ""}
            onChange={(e) => updateSetting("description", e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
      )}

      {/* Primary & Secondary Buttons */}
      {["header_nav", "hero", "admission_announcement", "admission_cta_banner", "custom_cta", "admission_enquiry", "online_admission_form", "tc_search", "admission_cta"].includes(section.type) && (
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Button Label</label>
            <input
              type="text"
              value={s.ctaText || ""}
              onChange={(e) => updateSetting("ctaText", e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Button Link</label>
            <input
              type="text"
              value={s.ctaUrl || ""}
              onChange={(e) => updateSetting("ctaUrl", e.target.value)}
              placeholder="#enquiry"
              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
          </div>
        </div>
      )}

      {/* Section Image */}
      {["hero", "about", "principal", "chairman", "image_with_text"].includes(section.type) && (
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-slate-700">Section Image</label>
          {s.imageUrl && (
            <img
              src={s.imageUrl}
              alt="Selected asset"
              className="w-full h-28 object-cover rounded-lg border border-slate-200"
            />
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPickerTarget({ kind: "section" })}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <ImageIcon className="w-3.5 h-3.5 text-blue-600" />
              {s.imageUrl ? "Change Image" : "Select / Upload Image"}
            </button>
            {s.imageUrl && (
              <button
                type="button"
                onClick={() => updateSetting("imageUrl", "")}
                className="px-2.5 py-1.5 text-xs text-rose-600 border border-rose-200 rounded-lg hover:bg-rose-50"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}

      {/* Google Maps URL */}
      {section.type === "maps" && (
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
            <MapPin className="w-3.5 h-3.5 text-blue-600" />
            Google Maps Embed URL
          </label>
          <input
            type="text"
            value={s.mapEmbedUrl || ""}
            onChange={(e) => updateSetting("mapEmbedUrl", e.target.value)}
            placeholder="https://www.google.com/maps/embed?pb=..."
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
          />
          <p className="text-[11px] text-slate-400 mt-1">
            Paste a Google Maps Share -&gt; Embed iframe src URL.
          </p>
        </div>
      )}

      {/* Hero Slider Slides */}
      {section.type === "hero" && (
        <div className="pt-2 border-t border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
              Hero Slider Slides ({slides.length})
            </span>
            <button
              type="button"
              onClick={handleAddSlide}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-blue-600 bg-blue-50 rounded-lg hover:bg-blue-100"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Slide
            </button>
          </div>
          {slides.length === 0 ? (
            <p className="text-[11px] text-slate-500">
              Add slides to turn the hero banner into an automatic image carousel, or leave empty to use the single banner above.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {slides.map((sl: any, idx: number) => (
                <div key={sl.id || idx} className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-500">Slide #{idx + 1}</span>
                    <button type="button" onClick={() => handleRemoveSlide(idx)} className="p-1 text-rose-500 hover:bg-rose-50 rounded">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <input
                    type="text"
                    value={sl.title || ""}
                    onChange={(e) => handleUpdateSlide(idx, { title: e.target.value })}
                    placeholder="Slide Headline"
                    className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded bg-white font-medium"
                  />
                  <input
                    type="text"
                    value={sl.subtitle || ""}
                    onChange={(e) => handleUpdateSlide(idx, { subtitle: e.target.value })}
                    placeholder="Slide Subheading"
                    className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
                  />
                  <div className="flex items-center gap-2">
                    {sl.imageUrl && (
                      <img src={sl.imageUrl} alt={sl.title || "Slide"} className="w-12 h-9 object-cover rounded border border-slate-200" />
                    )}
                    <button
                      type="button"
                      onClick={() => setPickerTarget({ kind: "slide", index: idx })}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1 text-[11px] font-medium border border-slate-300 rounded bg-white hover:bg-slate-100"
                    >
                      <ImageIcon className="w-3 h-3 text-blue-600" />
                      {sl.imageUrl ? "Change Slide Image" : "Pick Slide Image"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Structured Items List */}
      {ITEM_BASED_TYPES.has(section.type) && (
        <div className="pt-2 border-t border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
              Items ({items.length})
            </span>
            <button
              type="button"
              onClick={handleAddItem}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-blue-600 bg-blue-50 rounded-lg hover:bg-blue-100"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Item
            </button>
          </div>

          <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
            {items.map((item, idx) => (
              <div
                key={item.id || idx}
                className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-500">#{idx + 1}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveItem(idx)}
                    className="p-1 text-rose-500 hover:bg-rose-50 rounded"
                    aria-label="Remove item"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {section.type === "stats" ? (
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={item.value || ""}
                      onChange={(e) => handleUpdateItem(idx, { value: e.target.value })}
                      placeholder="Value (e.g. 1200+)"
                      className="px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
                    />
                    <input
                      type="text"
                      value={item.label || ""}
                      onChange={(e) => handleUpdateItem(idx, { label: e.target.value })}
                      placeholder="Label"
                      className="px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
                    />
                  </div>
                ) : section.type === "testimonials" ? (
                  <>
                    <textarea
                      rows={2}
                      value={item.quote || ""}
                      onChange={(e) => handleUpdateItem(idx, { quote: e.target.value })}
                      placeholder="Quote..."
                      className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={item.author || ""}
                        onChange={(e) => handleUpdateItem(idx, { author: e.target.value })}
                        placeholder="Author"
                        className="px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
                      />
                      <input
                        type="text"
                        value={item.role || ""}
                        onChange={(e) => handleUpdateItem(idx, { role: e.target.value })}
                        placeholder="Role (e.g. Parent)"
                        className="px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
                      />
                    </div>
                  </>
                ) : section.type === "faq" ? (
                  <>
                    <input
                      type="text"
                      value={(item as any).question || item.title || ""}
                      onChange={(e) => handleUpdateItem(idx, { question: e.target.value })}
                      placeholder="Question..."
                      className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded bg-white font-medium"
                    />
                    <textarea
                      rows={2}
                      value={(item as any).answer || item.description || ""}
                      onChange={(e) => handleUpdateItem(idx, { answer: e.target.value })}
                      placeholder="Answer..."
                      className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
                    />
                  </>
                ) : section.type === "video_gallery" ? (
                  <>
                    <input
                      type="text"
                      value={item.title || ""}
                      onChange={(e) => handleUpdateItem(idx, { title: e.target.value })}
                      placeholder="Video Title"
                      className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded bg-white font-medium"
                    />
                    <input
                      type="url"
                      value={(item as any).videoUrl || ""}
                      onChange={(e) => handleUpdateItem(idx, { videoUrl: e.target.value })}
                      placeholder="https://youtube.com/watch?v=... or Vimeo URL"
                      className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
                    />
                    <input
                      type="text"
                      value={item.category || ""}
                      onChange={(e) => handleUpdateItem(idx, { category: e.target.value })}
                      placeholder="Category (Campus Tour, Event...)"
                      className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
                    />
                  </>
                ) : section.type === "downloads" || section.type === "mandatory_disclosure" ? (
                  <>
                    <input
                      type="text"
                      value={item.title || ""}
                      onChange={(e) => handleUpdateItem(idx, { title: e.target.value })}
                      placeholder="Document Title"
                      className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded bg-white font-medium"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={item.category || ""}
                        onChange={(e) => handleUpdateItem(idx, { category: e.target.value })}
                        placeholder="Category"
                        className="px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
                      />
                      <input
                        type="text"
                        value={(item as any).dateLabel || ""}
                        onChange={(e) => handleUpdateItem(idx, { dateLabel: e.target.value })}
                        placeholder="Session / Year"
                        className="px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
                      />
                    </div>
                    <input
                      type="text"
                      value={(item as any).fileUrl || ""}
                      onChange={(e) => handleUpdateItem(idx, { fileUrl: e.target.value })}
                      placeholder="PDF URL or select from Media Library"
                      className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => setPickerTarget({ kind: "itemFile", index: idx })}
                      className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-1 text-[11px] font-medium border border-slate-300 rounded bg-white hover:bg-slate-100"
                    >
                      <ImageIcon className="w-3 h-3 text-blue-600" />
                      Choose File from Media Library
                    </button>
                  </>
                ) : (
                  <>
                    <input
                      type="text"
                      value={item.title || ""}
                      onChange={(e) => handleUpdateItem(idx, { title: e.target.value })}
                      placeholder="Title"
                      className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded bg-white font-medium"
                    />
                    {section.type === "faculty" && (
                      <input
                        type="text"
                        value={item.role || ""}
                        onChange={(e) => handleUpdateItem(idx, { role: e.target.value })}
                        placeholder="Qualification / Department"
                        className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
                      />
                    )}
                    {section.type === "fee_structure" && (
                      <input
                        type="text"
                        value={(item as any).amountLabel || ""}
                        onChange={(e) => handleUpdateItem(idx, { amountLabel: e.target.value })}
                        placeholder="Amount (e.g. ₹24,000 / Year)"
                        className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
                      />
                    )}
                    {section.type === "gallery" ? (
                      <>
                        <input
                          type="text"
                          value={item.category || "campus"}
                          onChange={(e) => handleUpdateItem(idx, { category: e.target.value })}
                          placeholder="Category (campus, sports, labs...)"
                          className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
                        />
                        <label className="flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean((item as any).consentConfirmed)}
                            onChange={(e) => handleUpdateItem(idx, { consentConfirmed: e.target.checked })}
                          />
                          Parental consent confirmed for student photo
                        </label>
                      </>
                    ) : (
                      <textarea
                        rows={2}
                        value={item.description || ""}
                        onChange={(e) => handleUpdateItem(idx, { description: e.target.value })}
                        placeholder="Description"
                        className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
                      />
                    )}
                    {item.imageUrl && (
                      <div className="flex items-center gap-2">
                        <img
                          src={item.imageUrl}
                          alt={item.title || "Item image"}
                          className="w-12 h-10 object-cover rounded border border-slate-200 bg-white"
                        />
                        <button
                          type="button"
                          onClick={() => handleUpdateItem(idx, { imageUrl: "" })}
                          className="text-[11px] text-rose-600 hover:underline"
                        >
                          Remove Photo
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => setPickerTarget({ kind: "item", index: idx })}
                      className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-1 text-[11px] font-medium border border-slate-300 rounded bg-white hover:bg-slate-100 cursor-pointer"
                    >
                      <ImageIcon className="w-3 h-3 text-blue-600" />
                      {item.imageUrl ? "Replace Photo" : "Add Photo"}
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Visual Appearance & Spacing */}
      <div className="pt-3 border-t border-slate-200 space-y-3">
        <div className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
          <Palette className="w-3.5 h-3.5 text-slate-500" />
          Appearance & Spacing
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Section Spacing</label>
          <select
            value={s.spacing || "normal"}
            onChange={(e) => updateSetting("spacing", e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="compact">Compact</option>
            <option value="normal">Normal</option>
            <option value="spacious">Spacious</option>
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Background</label>
            <div className="flex items-center gap-1.5">
              <input
                type="color"
                value={s.backgroundColor || "#FFFFFF"}
                onChange={(e) => updateSetting("backgroundColor", e.target.value)}
                className="w-7 h-7 rounded border border-slate-300 cursor-pointer"
              />
              <button
                type="button"
                onClick={() => updateSetting("backgroundColor", "")}
                className="text-[11px] text-slate-500 hover:text-slate-900"
              >
                Reset
              </button>
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Text Colour</label>
            <div className="flex items-center gap-1.5">
              <input
                type="color"
                value={s.textColor || "#0F172A"}
                onChange={(e) => updateSetting("textColor", e.target.value)}
                className="w-7 h-7 rounded border border-slate-300 cursor-pointer"
              />
              <button
                type="button"
                onClick={() => updateSetting("textColor", "")}
                className="text-[11px] text-slate-500 hover:text-slate-900"
              >
                Reset
              </button>
            </div>
          </div>
        </div>
      </div>

      <MediaPickerModal
        isOpen={Boolean(pickerTarget)}
        onClose={() => setPickerTarget(null)}
        defaultCategory={
          section.type === "hero"
            ? "hero"
            : section.type === "principal" || section.type === "chairman"
            ? "principal"
            : section.type === "gallery"
            ? "gallery"
            : section.type === "facilities"
            ? "facilities"
            : "general"
        }
        onSelect={(media) => {
          if (!pickerTarget) return;
          if (pickerTarget.kind === "section") {
            updateSetting("imageUrl", media.file_url);
          } else if (pickerTarget.kind === "slide") {
            handleUpdateSlide(pickerTarget.index, { imageUrl: media.file_url });
          } else if (pickerTarget.kind === "itemFile") {
            handleUpdateItem(pickerTarget.index, { fileUrl: media.file_url });
          } else {
            handleUpdateItem(pickerTarget.index, { imageUrl: media.file_url });
          }
        }}
      />
    </div>
  );
};
