import React, { useState, useEffect, useCallback } from "react";
import { Users, Eye, TrendingUp, ShieldCheck, Globe, Laptop, Smartphone, Tablet } from "lucide-react";
import { WebsiteHeader } from "./WebsiteHeader";
import { websiteApiRequest } from "../../../lib/websiteApi";
import type { SchoolWebsite, WebsiteAnalyticsSummary } from "../../../types/website";

export default function WebsiteAnalyticsPage() {
  const [website, setWebsite] = useState<SchoolWebsite | null>(null);
  const [summary, setSummary] = useState<(WebsiteAnalyticsSummary & { enquiriesCount?: number; conversionRate?: number }) | null>(null);
  const [period, setPeriod] = useState<"today" | "7d" | "30d" | "90d" | "custom">("7d");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [isLoading, setIsLoading] = useState(true);

  const loadAnalytics = useCallback(async () => {
    setIsLoading(true);
    try {
      const qs = new URLSearchParams({ period });
      if (period === "custom" && customStart) qs.set("start", new Date(customStart).toISOString());
      if (period === "custom" && customEnd) qs.set("end", new Date(`${customEnd}T23:59:59Z`).toISOString());

      const [boot, anal] = await Promise.all([
        websiteApiRequest<{ website: SchoolWebsite }>("/bootstrap"),
        websiteApiRequest<{ summary: any }>(`/analytics?${qs.toString()}`),
      ]);
      setWebsite(boot.website);
      setSummary(anal.summary);
    } catch {
      setSummary(null);
    } finally {
      setIsLoading(false);
    }
  }, [period, customStart, customEnd]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const maxViews = Math.max(1, ...(summary?.trafficTrends || []).map((d) => d.pageViews));

  return (
    <div className="space-y-6">
      <WebsiteHeader
        title="Website Analytics"
        description="Authentic public website telemetry. Preview sessions and automated bots are strictly excluded."
        website={website}
      />

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
          {[
            { id: "today", label: "Today" },
            { id: "7d", label: "7 Days" },
            { id: "30d", label: "30 Days" },
            { id: "90d", label: "90 Days" },
            { id: "custom", label: "Custom" },
          ].map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setPeriod(r.id as any)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md ${
                period === r.id ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>

        {period === "custom" && (
          <div className="flex items-center gap-2 text-xs">
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
            />
            <span>to</span>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
            />
          </div>
        )}

        <div className="flex items-center gap-1.5 text-xs text-emerald-700 font-medium">
          <ShieldCheck className="w-4 h-4" />
          Internal admin previews & bots excluded
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase text-slate-500">Unique Visitors</span>
            <Users className="w-4 h-4 text-blue-600" />
          </div>
          <div className="mt-2 text-3xl font-bold text-slate-900">
            {isLoading ? "—" : summary?.uniqueVisitors ?? 0}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase text-slate-500">Page Views</span>
            <Eye className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="mt-2 text-3xl font-bold text-slate-900">
            {isLoading ? "—" : summary?.totalPageViews ?? 0}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase text-slate-500">Enquiries Received</span>
            <TrendingUp className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2 text-3xl font-bold text-slate-900">
            {isLoading ? "—" : summary?.enquiriesCount ?? 0}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase text-slate-500">Enquiry Conversion</span>
            <Globe className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-3xl font-bold text-slate-900">
            {isLoading ? "—" : `${summary?.conversionRate ?? 0}%`}
          </div>
        </div>
      </div>

      {!isLoading && !summary?.hasData ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          No recorded public website visits in this period yet. Once your school website is published and visited by parents, authentic traffic charts will populate here.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Daily Traffic Trend</h3>
            <div className="space-y-2.5">
              {(summary?.trafficTrends || []).map((day) => (
                <div key={day.date} className="space-y-1">
                  <div className="flex justify-between text-xs text-slate-600">
                    <span>{day.date}</span>
                    <span className="font-semibold">
                      {day.visitors} visitors • {day.pageViews} views
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-600 rounded-full"
                      style={{ width: `${Math.round((day.pageViews / maxViews) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">Top Visited Pages</h3>
              <div className="space-y-2 text-xs">
                {(summary?.viewsByPage || []).slice(0, 6).map((p) => (
                  <div key={p.path} className="flex items-center justify-between py-1 border-b border-slate-100">
                    <span className="font-mono text-slate-700">{p.path}</span>
                    <span className="font-bold text-slate-900">{p.views}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">Device Breakdown</h3>
              <div className="space-y-2 text-xs">
                {(summary?.deviceBreakdown || []).map((d) => (
                  <div key={d.device} className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 capitalize text-slate-700">
                      {d.device === "mobile" ? (
                        <Smartphone className="w-3.5 h-3.5" />
                      ) : d.device === "tablet" ? (
                        <Tablet className="w-3.5 h-3.5" />
                      ) : (
                        <Laptop className="w-3.5 h-3.5" />
                      )}
                      {d.device}
                    </span>
                    <span className="font-semibold text-slate-900">
                      {d.count} ({d.percentage}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">Traffic Sources / Referrers</h3>
              <div className="space-y-2 text-xs">
                {(summary?.referrers || []).slice(0, 5).map((r) => (
                  <div key={r.source} className="flex items-center justify-between">
                    <span className="text-slate-700 truncate">{r.source}</span>
                    <span className="font-semibold text-slate-900">{r.count}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
