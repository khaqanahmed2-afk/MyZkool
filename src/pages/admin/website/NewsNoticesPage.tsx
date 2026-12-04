import React, { useState, useEffect, useCallback } from "react";
import {
  Plus,
  Search,
  Edit3,
  Trash2,
  Calendar,
  Pin,
  Star,
  Paperclip,
  CheckCircle2,
  AlertCircle,
  X,
  Clock,
} from "lucide-react";
import { WebsiteHeader } from "./WebsiteHeader";
import { websiteApiRequest } from "../../../lib/websiteApi";
import { MediaPickerModal } from "../../../components/website/MediaPickerModal";
import type { SchoolWebsite, WebsitePost, WebsitePostCategory } from "../../../types/website";

export default function NewsNoticesPage() {
  const [website, setWebsite] = useState<SchoolWebsite | null>(null);
  const [posts, setPosts] = useState<any[]>([]);
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [search, setSearch] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<any | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<WebsitePostCategory>("notice");
  const [priority, setPriority] = useState<"normal" | "important" | "urgent">("normal");
  const [isFeatured, setIsFeatured] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const [featuredImage, setFeaturedImage] = useState("");
  const [attachmentUrl, setAttachmentUrl] = useState("");
  const [attachmentName, setAttachmentName] = useState("");
  const [publicationDate, setPublicationDate] = useState(new Date().toISOString().split("T")[0]);
  const [expiryDate, setExpiryDate] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [isPublished, setIsPublished] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [pickerType, setPickerType] = useState<"image" | "attachment" | null>(null);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [boot, postsRes] = await Promise.all([
        websiteApiRequest<{ website: SchoolWebsite }>("/bootstrap"),
        websiteApiRequest<{ posts: WebsitePost[] }>(
          `/posts?category=${encodeURIComponent(selectedCategory)}`
        ),
      ]);
      setWebsite(boot.website);
      setPosts(postsRes.posts || []);
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to load notices." });
    } finally {
      setIsLoading(false);
    }
  }, [selectedCategory]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openCreate = () => {
    setEditingPost(null);
    setTitle("");
    setDescription("");
    setCategory("notice");
    setPriority("normal");
    setIsFeatured(false);
    setIsPinned(false);
    setFeaturedImage("");
    setAttachmentUrl("");
    setAttachmentName("");
    setPublicationDate(new Date().toISOString().split("T")[0]);
    setExpiryDate("");
    setEventDate("");
    setIsPublished(true);
    setIsModalOpen(true);
  };

  const openEdit = (p: any) => {
    setEditingPost(p);
    setTitle(p.title || "");
    setDescription(p.description || "");
    setCategory((p.category as WebsitePostCategory) || "notice");
    setPriority((p.priority as any) || "normal");
    setIsFeatured(Boolean(p.is_featured));
    setIsPinned(Boolean(p.is_pinned));
    setFeaturedImage(p.featured_image || "");
    setAttachmentUrl(p.attachment_url || "");
    setAttachmentName(p.attachment_name || "");
    setPublicationDate(p.publication_date ? String(p.publication_date).slice(0, 10) : new Date().toISOString().split("T")[0]);
    setExpiryDate(p.expiry_date ? String(p.expiry_date).slice(0, 10) : "");
    setEventDate(p.event_date ? String(p.event_date).slice(0, 10) : "");
    setIsPublished(Boolean(p.is_published));
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setFeedback(null);
    try {
      const payload = {
        title: title.trim(),
        description: description.trim(),
        category,
        priority,
        is_featured: isFeatured,
        is_pinned: isPinned,
        featured_image: featuredImage || null,
        attachment_url: attachmentUrl || null,
        attachment_name: attachmentName || null,
        publication_date: new Date(publicationDate).toISOString(),
        expiry_date: expiryDate ? new Date(`${expiryDate}T23:59:59Z`).toISOString() : null,
        event_date: eventDate ? new Date(eventDate).toISOString() : null,
        is_published: isPublished,
        status: isPublished ? "published" : "draft",
      };

      if (editingPost) {
        const res = await websiteApiRequest<{ post: any }>(`/posts/${editingPost.id}`, {
          method: "PUT",
          body: payload,
        });
        setPosts((prev) => prev.map((item) => (item.id === editingPost.id ? res.post : item)));
        setFeedback({ type: "success", message: "Notice updated successfully." });
      } else {
        const res = await websiteApiRequest<{ post: any }>("/posts", {
          method: "POST",
          body: payload,
        });
        setPosts((prev) => [res.post, ...prev]);
        setFeedback({ type: "success", message: "Notice published successfully." });
      }
      setIsModalOpen(false);
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to save notice." });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (post: any) => {
    if (!window.confirm(`Delete '${post.title}'?`)) return;
    try {
      await websiteApiRequest(`/posts/${post.id}`, { method: "DELETE" });
      setPosts((prev) => prev.filter((p) => p.id !== post.id));
      setFeedback({ type: "success", message: "Post deleted." });
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Delete failed." });
    }
  };

  const nowIso = new Date().toISOString();
  const filtered = posts.filter((p) =>
    !search.trim() ? true : p.title?.toLowerCase().includes(search.toLowerCase().trim())
  );

  return (
    <div className="space-y-6">
      <WebsiteHeader
        title="News, Notices & Events"
        description="Publish circulars with PDF attachments, scheduled dates, automatic expiry, and pinning."
        website={website}
        actions={
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700"
          >
            <Plus className="w-4 h-4" />
            Add Notice / Event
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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {["all", "notice", "announcement", "news", "event"].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize ${
                selectedCategory === cat ? "bg-slate-900 text-white" : "bg-white border border-slate-200 text-slate-600"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search posts..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          />
        </div>
      </div>

      {isLoading ? (
        <div className="p-10 text-center text-sm text-slate-500">Loading posts...</div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-xl p-10 text-center text-sm text-slate-500">
          No news, circulars, or events found. Click &ldquo;Add Notice / Event&rdquo; to publish one.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((p) => {
            const isExpired = p.expiry_date && p.expiry_date <= nowIso;
            const isScheduled = p.is_published && p.publication_date > nowIso;
            return (
              <div key={p.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="px-2 py-0.5 text-[11px] font-bold uppercase rounded bg-blue-50 text-blue-700">
                      {p.category}
                    </span>
                    {p.priority !== "normal" && (
                      <span
                        className={`px-2 py-0.5 text-[11px] font-bold uppercase rounded ${
                          p.priority === "urgent" ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {p.priority}
                      </span>
                    )}
                    {p.is_pinned && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700">
                        <Pin className="w-3 h-3" /> Pinned
                      </span>
                    )}
                    {p.is_featured && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700">
                        <Star className="w-3 h-3" /> Featured
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => openEdit(p)} className="p-1.5 rounded hover:bg-slate-100 text-slate-600">
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button type="button" onClick={() => handleDelete(p)} className="p-1.5 rounded hover:bg-rose-50 text-rose-600">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div>
                  <h3 className="text-base font-bold text-slate-900">{p.title}</h3>
                  <p className="text-sm text-slate-600 mt-1 line-clamp-2 whitespace-pre-line">{p.description}</p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs text-slate-500">
                  <div className="flex items-center gap-3">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5" />
                      {new Date(p.publication_date).toLocaleDateString("en-IN")}
                    </span>
                    {p.attachment_url && (
                      <a
                        href={p.attachment_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-blue-600 hover:underline font-medium"
                      >
                        <Paperclip className="w-3.5 h-3.5" />
                        {p.attachment_name || "Attachment"}
                      </a>
                    )}
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full font-semibold ${
                      !p.is_published
                        ? "bg-slate-100 text-slate-700"
                        : isExpired
                        ? "bg-rose-100 text-rose-700"
                        : isScheduled
                        ? "bg-amber-100 text-amber-800"
                        : "bg-emerald-100 text-emerald-700"
                    }`}
                  >
                    {!p.is_published ? "Draft" : isExpired ? "Expired (Hidden)" : isScheduled ? "Scheduled" : "Live"}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full max-h-[90vh] flex flex-col shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingPost ? "Edit Notice / Event" : "Create Notice / Event"}
              </h3>
              <button type="button" onClick={() => setIsModalOpen(false)} className="p-1 rounded hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Title *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as WebsitePostCategory)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="notice">Official Notice</option>
                    <option value="announcement">Announcement</option>
                    <option value="news">Campus News</option>
                    <option value="event">Upcoming Event</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Priority</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as any)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="normal">Normal</option>
                    <option value="important">Important</option>
                    <option value="urgent">Urgent Alert</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Publish Status</label>
                  <select
                    value={isPublished ? "published" : "draft"}
                    onChange={(e) => setIsPublished(e.target.value === "published")}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="published">Published / Scheduled</option>
                    <option value="draft">Save as Draft</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Full Description *</label>
                <textarea
                  required
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" /> Publish Date
                  </label>
                  <input
                    type="date"
                    value={publicationDate}
                    onChange={(e) => setPublicationDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Expiry Date (Auto-hide)</label>
                  <input
                    type="date"
                    value={expiryDate}
                    onChange={(e) => setExpiryDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Event Date (Optional)</label>
                  <input
                    type="date"
                    value={eventDate}
                    onChange={(e) => setEventDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-slate-700">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={isPinned} onChange={(e) => setIsPinned(e.target.checked)} />
                  Pin to top of notices
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={isFeatured} onChange={(e) => setIsFeatured(e.target.checked)} />
                  Mark as Featured
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">PDF Circular / Attachment</label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPickerType("attachment")}
                      className="px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50"
                    >
                      {attachmentUrl ? "Replace Attachment" : "Upload / Select PDF"}
                    </button>
                    {attachmentName && <span className="text-xs text-slate-500 truncate">{attachmentName}</span>}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Cover Image (Optional)</label>
                  <button
                    type="button"
                    onClick={() => setPickerType("image")}
                    className="px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50"
                  >
                    {featuredImage ? "Change Cover Image" : "Select Image"}
                  </button>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60"
                >
                  {isSaving ? "Saving..." : "Save Notice"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <MediaPickerModal
        isOpen={Boolean(pickerType)}
        onClose={() => setPickerType(null)}
        accept={pickerType === "attachment" ? "all" : "image"}
        defaultCategory="notices"
        onSelect={(media) => {
          if (pickerType === "attachment") {
            setAttachmentUrl(media.file_url);
            setAttachmentName(media.file_name);
          } else if (pickerType === "image") {
            setFeaturedImage(media.file_url);
          }
        }}
      />
    </div>
  );
}
