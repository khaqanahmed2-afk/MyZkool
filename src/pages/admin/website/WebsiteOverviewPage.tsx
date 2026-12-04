import React, { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import {
  Globe,
  ExternalLink,
  Edit3,
  Users,
  Eye,
  FileText,
  MessageSquare,
  Calendar,
  Copy,
  Check,
  Plus,
  Image as ImageIcon,
  Rocket,
  HardDrive,
  Bell,
  Link2,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { useAuth } from "../../../hooks/useAuth";
import { websiteApiRequest } from "../../../lib/websiteApi";
import { formatSchoolWebsiteUrl } from "../../../services/websiteService";
import type { WebsiteOverviewMetrics, SchoolWebsite, AdmissionEnquiry } from "../../../types/website";
import { WebsiteHeader } from "./WebsiteHeader";

interface OverviewResponse {
  school: any;
  website: SchoolWebsite;
  metrics: WebsiteOverviewMetrics;
  recentEnquiries: AdmissionEnquiry[];
}

export default function WebsiteOverviewPage() {
  const { school } = useAuth();
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [period, setPeriod] = useState<"today" | "7d" | "30d" | "90d">("7d");
  const [isLoading, setIsLoading] = useState(true);
  const [isPublishing, setIsPublishing] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const loadOverview = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await websiteApiRequest<OverviewResponse>(`/overview?period=${period}`);
      setData(res);
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to load website overview." });
    } finally {
      setIsLoading(false);
    }
  }, [period]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const subdomain = data?.school?.subdomain || school?.subdomain || "";
  const publicUrl = subdomain ? formatSchoolWebsiteUrl(subdomain) : "";
  const previewPath = subdomain ? `/s/${subdomain}` : "";
  const metrics = data?.metrics;

  const handleCopyUrl = () => {
    if (!publicUrl) return;
    navigator.clipboard.writeText(publicUrl);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  const handlePublishChanges = async () => {
    setIsPublishing(true);
    setFeedback(null);
    try {
      await websiteApiRequest("/publish", { method: "POST" });
      setFeedback({ type: "success", message: "Website changes published live successfully!" });
      await loadOverview();
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to publish website." });
    } finally {
      setIsPublishing(false);
    }
  };

  const formatMb = (bytes?: number) => `${((bytes || 0) / (1024 * 1024)).toFixed(1)} MB`;

  return (
    <div className="space-y-6">
      <WebsiteHeader
        title="Website Overview"
        description="Real-time statistics, publication status, storage quota, and quick actions for your school website."
        website={data?.website}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePublishChanges}
              disabled={isPublishing}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 shadow-xs disabled:opacity-60"
            >
              <Rocket className="w-4 h-4" />
              {isPublishing ? "Publishing..." : "Publish Changes"}
            </button>
            <Link
              to="/admin/website/editor"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 shadow-xs"
            >
              <Edit3 className="w-4 h-4" />
              Edit Website
            </Link>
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
            {feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600" />
            )}
            {feedback.message}
          </span>
          <button type="button" onClick={() => setFeedback(null)} className="text-xs font-semibold underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Website Status & Domain Banner */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`px-2.5 py-1 rounded-full text-xs font-bold uppercase tracking-wide ${
                metrics?.status === "published"
                  ? "bg-emerald-100 text-emerald-800"
                  : metrics?.status === "maintenance"
                  ? "bg-amber-100 text-amber-800"
                  : "bg-slate-100 text-slate-700"
              }`}
            >
              Status: {metrics?.status || "draft"}
            </span>
            {metrics?.hasUnpublishedChanges && (
              <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                Unpublished Draft Changes
              </span>
            )}
            <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200 inline-flex items-center gap-1">
              <Link2 className="w-3 h-3" />
              Domain: {metrics?.customDomain ? `${metrics.customDomain} (${metrics.customDomainStatus})` : "Default Subdomain"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Globe className="w-4 h-4 text-blue-600" />
            <code className="font-mono text-xs sm:text-sm bg-slate-100 px-2.5 py-1 rounded text-slate-800">
              {publicUrl || "Subdomain configured on setup"}
            </code>
            <button
              type="button"
              onClick={handleCopyUrl}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
              title="Copy URL"
            >
              {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
          <div className="text-xs text-slate-500">
            <div>Last Published</div>
            <div className="font-semibold text-slate-800">
              {metrics?.lastPublishedAt
                ? new Date(metrics.lastPublishedAt).toLocaleString("en-IN")
                : "Not published yet"}
            </div>
          </div>
          {previewPath && (
            <div className="flex items-center gap-2">
              <a
                href={previewPath}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50"
              >
                <Eye className="w-3.5 h-3.5" />
                Preview Website
              </a>
              <a
                href={publicUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Visit Live Website
              </a>
            </div>
          )}
        </div>
      </div>

      {/* Period Filter */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h2 className="text-base font-bold text-slate-900">Website Performance & Inventory</h2>
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
          {[
            { id: "today", label: "Today" },
            { id: "7d", label: "7 Days" },
            { id: "30d", label: "30 Days" },
            { id: "90d", label: "90 Days" },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setPeriod(opt.id as any)}
              className={`px-3 py-1 text-xs font-semibold rounded-md ${
                period === opt.id ? "bg-blue-600 text-white" : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* 6 Authentic Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase text-slate-500">Website Visitors</span>
            <Users className="w-4 h-4 text-blue-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {isLoading ? "—" : metrics?.totalVisitors ?? 0}
          </div>
          <p className="text-xs text-slate-500 mt-1">Unique non-preview visitor sessions</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase text-slate-500">Page Views</span>
            <Eye className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {isLoading ? "—" : metrics?.totalPageViews ?? 0}
          </div>
          <p className="text-xs text-slate-500 mt-1">Verified public hits in selected period</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase text-slate-500">Pages (Published / Draft)</span>
            <FileText className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {isLoading ? "—" : `${metrics?.publishedPagesCount ?? 0} / ${metrics?.draftPagesCount ?? 0}`}
          </div>
          <p className="text-xs text-slate-500 mt-1">Total {metrics?.totalPagesCount ?? 0} website pages</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase text-slate-500">Admission Enquiries</span>
            <MessageSquare className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {isLoading ? "—" : metrics?.totalEnquiries ?? 0}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {metrics?.newEnquiriesCount ?? 0} awaiting initial response
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase text-slate-500">Published Notices</span>
            <Bell className="w-4 h-4 text-rose-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {isLoading ? "—" : metrics?.publishedNoticesCount ?? 0}
          </div>
          <p className="text-xs text-slate-500 mt-1">Active scheduled & non-expired notices</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase text-slate-500">Media Storage Usage</span>
            <HardDrive className="w-4 h-4 text-slate-600" />
          </div>
          <div className="mt-2 text-lg font-bold text-slate-900">
            {isLoading
              ? "—"
              : `${formatMb(metrics?.storageQuota.usedBytes)} / ${formatMb(metrics?.storageQuota.limitBytes)}`}
          </div>
          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden mt-2">
            <div
              className="h-full bg-blue-600 rounded-full transition-all"
              style={{ width: `${metrics?.storageQuota.percentUsed ?? 0}%` }}
            />
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {metrics?.mediaCount ?? 0} files • {metrics?.storageQuota.planName || "Basic"} quota
          </p>
        </div>
      </div>

      {/* Quick Actions Grid + Recent Enquiries */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Quick Actions</h3>
          <div className="grid grid-cols-2 gap-3">
            <Link
              to="/admin/website/editor"
              className="p-3 rounded-xl border border-slate-200 hover:border-blue-500 hover:bg-blue-50/40 text-sm font-semibold text-slate-800 flex items-center gap-2"
            >
              <Edit3 className="w-4 h-4 text-blue-600" />
              Edit Website
            </Link>
            <Link
              to="/admin/website/pages"
              className="p-3 rounded-xl border border-slate-200 hover:border-blue-500 hover:bg-blue-50/40 text-sm font-semibold text-slate-800 flex items-center gap-2"
            >
              <Plus className="w-4 h-4 text-emerald-600" />
              Create New Page
            </Link>
            <Link
              to="/admin/website/news"
              className="p-3 rounded-xl border border-slate-200 hover:border-blue-500 hover:bg-blue-50/40 text-sm font-semibold text-slate-800 flex items-center gap-2"
            >
              <Calendar className="w-4 h-4 text-amber-600" />
              Add Notice
            </Link>
            <Link
              to="/admin/website/media"
              className="p-3 rounded-xl border border-slate-200 hover:border-blue-500 hover:bg-blue-50/40 text-sm font-semibold text-slate-800 flex items-center gap-2"
            >
              <ImageIcon className="w-4 h-4 text-indigo-600" />
              Upload Media
            </Link>
            <Link
              to="/admin/website/enquiries"
              className="col-span-2 p-3 rounded-xl border border-slate-200 hover:border-blue-500 hover:bg-blue-50/40 text-sm font-semibold text-slate-800 flex items-center justify-between"
            >
              <span className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-rose-600" />
                View Admission Enquiries
              </span>
              <span className="px-2 py-0.5 text-xs rounded-full bg-amber-100 text-amber-800">
                {metrics?.newEnquiriesCount ?? 0} New
              </span>
            </Link>
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Recent Admission Enquiries</h3>
            <Link to="/admin/website/enquiries" className="text-xs font-semibold text-blue-600 hover:underline">
              View All
            </Link>
          </div>
          {!data?.recentEnquiries?.length ? (
            <div className="py-8 text-center text-sm text-slate-500">
              No admission enquiries received yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.recentEnquiries.map((enq) => (
                <div key={enq.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      {enq.parent_name} {enq.student_name ? `• Student: ${enq.student_name}` : ""}
                    </div>
                    <div className="text-xs text-slate-500">
                      {enq.class_grade} • {enq.phone}
                    </div>
                  </div>
                  <span className="px-2.5 py-0.5 text-xs font-semibold rounded-full capitalize bg-slate-100 text-slate-700">
                    {enq.status.replace(/_/g, " ")}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
