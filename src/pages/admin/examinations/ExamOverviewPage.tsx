import React, { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import {
  Award,
  Calendar,
  Edit3,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  AlertCircle,
} from "lucide-react";
import { academicsRequest } from "../../../lib/academicsApi";
import { examinationsRequest } from "../../../lib/examinationsApi";
import { ExaminationsNavHeader } from "../../../components/admin/examinations/ExaminationsNavHeader";
import type { AcademicSessionRecord } from "../../../types/academics";
import type { ExamOverviewData } from "../../../types/examinations";

export default function ExamOverviewPage() {
  const [sessions, setSessions] = useState<AcademicSessionRecord[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [overview, setOverview] = useState<ExamOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async (ayId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const [sessList, data] = await Promise.all([
        academicsRequest<AcademicSessionRecord[]>("/sessions"),
        examinationsRequest<ExamOverviewData>(
          ayId ? `/overview?academicYearId=${encodeURIComponent(ayId)}` : "/overview"
        ),
      ]);
      setSessions(sessList);
      setOverview(data);
      if (!ayId && sessList.length > 0) {
        const cur = sessList.find((s) => s.is_current || s.status === "active") || sessList[0];
        if (cur) setSelectedSessionId(cur.id);
      }
    } catch (err: any) {
      setError(err.message || "Failed to load examination overview.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const metrics = overview?.metrics;

  return (
    <div className="space-y-6 pb-12">
      <ExaminationsNavHeader
        title="Examination Overview"
        subtitle="Live examination pipeline, pending marks batches, and published results summary."
        sessions={sessions}
        selectedSessionId={selectedSessionId}
        onSessionChange={(id) => {
          setSelectedSessionId(id);
          loadData(id);
        }}
        actions={
          <Link
            to="/admin/examinations/setup"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#2158E0] rounded-xl hover:bg-blue-700"
          >
            Exam Setup
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        }
      />

      {error && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-medium">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-8 text-center text-sm text-[#5B6478]">
          Loading examination metrics...
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl border border-[#E6EAF3] p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#5B6478]">Total Exams</span>
                <Award className="w-4 h-4 text-[#2158E0]" />
              </div>
              <p className="text-2xl font-bold text-[#141A2E] mt-2">{metrics?.totalExams ?? 0}</p>
            </div>

            <div className="bg-white rounded-2xl border border-[#E6EAF3] p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#5B6478]">Upcoming Exams</span>
                <Calendar className="w-4 h-4 text-[#1FAE7A]" />
              </div>
              <p className="text-2xl font-bold text-[#141A2E] mt-2">{metrics?.upcomingExams ?? 0}</p>
            </div>

            <div className="bg-white rounded-2xl border border-[#E6EAF3] p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#5B6478]">Marks Entry Pending</span>
                <Edit3 className="w-4 h-4 text-amber-600" />
              </div>
              <p className="text-2xl font-bold text-[#141A2E] mt-2">{metrics?.marksEntryPending ?? 0}</p>
            </div>

            <div className="bg-white rounded-2xl border border-[#E6EAF3] p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#5B6478]">Published Results</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              </div>
              <p className="text-2xl font-bold text-[#141A2E] mt-2">{metrics?.publishedResults ?? 0}</p>
            </div>
          </div>

          {overview?.warnings && overview.warnings.length > 0 && (
            <div className="space-y-2">
              {overview.warnings.map((w) => (
                <Link
                  key={w.code}
                  to={w.href}
                  className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-amber-50/70 border border-amber-200 hover:bg-amber-50"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-700 mt-0.5 shrink-0" />
                    <div>
                      <p className="text-sm font-bold text-amber-900">{w.title}</p>
                      <p className="text-xs text-amber-800">{w.description}</p>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-amber-700 shrink-0" />
                </Link>
              ))}
            </div>
          )}

          <div className="bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm">
            <h2 className="text-base font-bold text-[#141A2E] mb-4">Recent Examinations</h2>
            {!overview?.recentExams.length ? (
              <p className="text-sm text-[#5B6478] py-8 text-center">No examinations created yet.</p>
            ) : (
              <div className="divide-y divide-[#E6EAF3]">
                {overview.recentExams.map((ex) => (
                  <div key={ex.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-[#141A2E]">{ex.name}</p>
                      <p className="text-xs text-[#5B6478]">
                        {ex.exam_type_name} {ex.start_date ? `· ${ex.start_date} to ${ex.end_date || ex.start_date}` : ""}
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-full text-xs font-semibold capitalize bg-[#F8FAFC] border border-[#E6EAF3] self-start sm:self-center">
                      {ex.status.replace("_", " ")}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
