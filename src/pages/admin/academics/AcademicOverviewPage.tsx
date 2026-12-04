import React, { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import {
  Layers,
  Grid,
  BookOpen,
  UserCheck,
  Clock,
  FileText,
  ClipboardList,
  AlertTriangle,
  CalendarDays,
  ArrowRight,
  AlertCircle,
} from "lucide-react";
import { academicsRequest } from "../../../lib/academicsApi";
import { AcademicsNavHeader } from "../../../components/admin/academics/AcademicsNavHeader";
import type { AcademicSessionRecord, AcademicOverviewData } from "../../../types/academics";

export default function AcademicOverviewPage() {
  const [sessions, setSessions] = useState<AcademicSessionRecord[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>("");
  const [overview, setOverview] = useState<AcademicOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async (ayId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const [sessList, data] = await Promise.all([
        academicsRequest<AcademicSessionRecord[]>("/sessions"),
        academicsRequest<AcademicOverviewData>(
          ayId ? `/overview?academicYearId=${encodeURIComponent(ayId)}` : "/overview"
        ),
      ]);
      setSessions(sessList);
      setOverview(data);
      if (data.session?.id && !ayId) {
        setSelectedSessionId(data.session.id);
      }
    } catch (err: any) {
      setError(err.message || "Failed to load academic overview.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSessionChange = (newId: string) => {
    setSelectedSessionId(newId);
    loadData(newId);
  };

  const metrics = overview?.metrics;

  return (
    <div className="max-w-[1440px] mx-auto pb-12 space-y-6">
      <AcademicsNavHeader
        title="Academic Overview"
        subtitle="Real-time summary of classes, subjects, teacher allocations, syllabus progress, and today's schedule."
        sessions={sessions}
        selectedSessionId={selectedSessionId}
        onSessionChange={handleSessionChange}
        actions={
          <div className="flex items-center gap-2">
            <Link
              to="/admin/academics/classes"
              className="px-3.5 py-2 rounded-xl border border-[#E6EAF3] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#141A2E]"
            >
              Manage Classes
            </Link>
            <Link
              to="/admin/academics/timetable"
              className="px-3.5 py-2 rounded-xl bg-[#2158E0] hover:bg-[#1a4ec4] text-white text-xs font-semibold"
            >
              View Timetable
            </Link>
          </div>
        }
      />

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-2xl bg-white border border-[#E6EAF3] animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          {/* Primary KPI Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Link
              to="/admin/academics/classes"
              className="bg-white border border-[#E6EAF3] rounded-2xl p-5 hover:border-blue-200 transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#5B6478]">Total Classes</span>
                <Layers className="w-4 h-4 text-[#2158E0]" />
              </div>
              <div className="text-2xl font-bold text-[#141A2E] mt-2 font-heading">
                {metrics?.totalClasses ?? 0}
              </div>
              <div className="text-[11px] text-[#5B6478] mt-1">
                {metrics?.enrolledStudents ?? 0} active students
              </div>
            </Link>

            <Link
              to="/admin/academics/classes"
              className="bg-white border border-[#E6EAF3] rounded-2xl p-5 hover:border-blue-200 transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#5B6478]">Active Sections</span>
                <Grid className="w-4 h-4 text-[#1FAE7A]" />
              </div>
              <div className="text-2xl font-bold text-[#141A2E] mt-2 font-heading">
                {metrics?.activeSections ?? 0}
              </div>
              <div className="text-[11px] text-[#5B6478] mt-1">Across configured classes</div>
            </Link>

            <Link
              to="/admin/academics/subjects"
              className="bg-white border border-[#E6EAF3] rounded-2xl p-5 hover:border-blue-200 transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#5B6478]">Total Subjects</span>
                <BookOpen className="w-4 h-4 text-[#2158E0]" />
              </div>
              <div className="text-2xl font-bold text-[#141A2E] mt-2 font-heading">
                {metrics?.totalSubjects ?? 0}
              </div>
              <div className="text-[11px] text-[#5B6478] mt-1">Compulsory & electives</div>
            </Link>

            <Link
              to="/admin/academics/subjects"
              className="bg-white border border-[#E6EAF3] rounded-2xl p-5 hover:border-blue-200 transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#5B6478]">Assigned Teachers</span>
                <UserCheck className="w-4 h-4 text-[#1FAE7A]" />
              </div>
              <div className="text-2xl font-bold text-[#141A2E] mt-2 font-heading">
                {metrics?.assignedTeachers ?? 0}
              </div>
              <div className="text-[11px] text-[#5B6478] mt-1">Class & subject teachers</div>
            </Link>
          </div>

          {/* Operations Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Link
              to="/admin/academics/timetable"
              className="bg-white border border-[#E6EAF3] rounded-2xl p-4 flex items-center justify-between hover:border-blue-200"
            >
              <div>
                <p className="text-xs font-semibold text-[#5B6478]">Today's Classes</p>
                <p className="text-xl font-bold text-[#141A2E] mt-1">{metrics?.todaysClasses ?? 0}</p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2158E0] flex items-center justify-center">
                <Clock className="w-5 h-5" />
              </div>
            </Link>

            <Link
              to="/admin/academics/lesson-plans"
              className="bg-white border border-[#E6EAF3] rounded-2xl p-4 flex items-center justify-between hover:border-blue-200"
            >
              <div>
                <p className="text-xs font-semibold text-[#5B6478]">Pending Lesson Plans</p>
                <p className="text-xl font-bold text-[#141A2E] mt-1">{metrics?.pendingLessonPlans ?? 0}</p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                <FileText className="w-5 h-5" />
              </div>
            </Link>

            <Link
              to="/admin/academics/homework"
              className="bg-white border border-[#E6EAF3] rounded-2xl p-4 flex items-center justify-between hover:border-blue-200"
            >
              <div>
                <p className="text-xs font-semibold text-[#5B6478]">Active Homework</p>
                <p className="text-xl font-bold text-[#141A2E] mt-1">{metrics?.activeHomework ?? 0}</p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#1FAE7A] flex items-center justify-center">
                <ClipboardList className="w-5 h-5" />
              </div>
            </Link>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Syllabus Completion */}
            <div className="bg-white border border-[#E6EAF3] rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-[#141A2E]">Syllabus Completion</h2>
                <Link to="/admin/academics/syllabus" className="text-xs font-semibold text-[#2158E0] hover:underline">
                  Details
                </Link>
              </div>

              {overview?.syllabusProgressByClass && overview.syllabusProgressByClass.length > 0 ? (
                <div className="space-y-3">
                  {overview.syllabusProgressByClass.map((item) => (
                    <div key={item.class_id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span className="text-[#141A2E]">{item.class_name}</span>
                        <span className="text-[#5B6478]">
                          {item.completion_pct}% ({item.completed_chapters}/{item.total_chapters})
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full bg-[#1FAE7A] rounded-full"
                          style={{ width: `${item.completion_pct}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-8 text-center text-xs text-[#5B6478] border border-dashed border-[#E6EAF3] rounded-xl">
                  No syllabus chapters configured yet for this session.
                </div>
              )}
            </div>

            {/* Today's Timetable Preview */}
            <div className="bg-white border border-[#E6EAF3] rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-[#141A2E]">Today's Timetable</h2>
                <Link to="/admin/academics/timetable" className="text-xs font-semibold text-[#2158E0] hover:underline">
                  Full grid
                </Link>
              </div>

              {overview?.todaysSchedule && overview.todaysSchedule.length > 0 ? (
                <div className="divide-y divide-[#E6EAF3]">
                  {overview.todaysSchedule.map((slot) => (
                    <div key={slot.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <p className="font-semibold text-[#141A2E]">
                          {slot.class_name}-{slot.section_name} · {slot.subject_name}
                        </p>
                        <p className="text-[#5B6478]">{slot.teacher_name || "Unassigned teacher"}</p>
                      </div>
                      <span className="px-2 py-0.5 rounded-md bg-[#F8FAFC] border border-[#E6EAF3] font-semibold text-[#141A2E]">
                        {slot.period_name}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-8 text-center text-xs text-[#5B6478] border border-dashed border-[#E6EAF3] rounded-xl">
                  No published timetable classes scheduled for today.
                </div>
              )}
            </div>

            {/* Upcoming Events & Warnings */}
            <div className="space-y-4">
              {overview?.warnings && overview.warnings.length > 0 && (
                <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-amber-800">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>Configuration Alerts</span>
                  </div>
                  {overview.warnings.map((w) => (
                    <Link
                      key={w.code}
                      to={w.href}
                      className="block p-2.5 rounded-xl bg-white border border-amber-100 hover:border-amber-300 transition-colors"
                    >
                      <div className="flex items-center justify-between text-xs font-semibold text-[#141A2E]">
                        <span>{w.title}</span>
                        <ArrowRight className="w-3.5 h-3.5 text-amber-700" />
                      </div>
                      <p className="text-[11px] text-[#5B6478] mt-0.5">{w.description}</p>
                    </Link>
                  ))}
                </div>
              )}

              <div className="bg-white border border-[#E6EAF3] rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-[#141A2E]">Upcoming Academic Events</h2>
                  <Link to="/admin/academics/sessions" className="text-xs font-semibold text-[#2158E0] hover:underline">
                    Calendar
                  </Link>
                </div>
                {overview?.upcomingEvents && overview.upcomingEvents.length > 0 ? (
                  <div className="divide-y divide-[#E6EAF3]">
                    {overview.upcomingEvents.map((ev) => (
                      <div key={ev.id} className="py-2 flex items-start gap-2.5 text-xs">
                        <CalendarDays className="w-4 h-4 text-[#2158E0] shrink-0 mt-0.5" />
                        <div>
                          <p className="font-semibold text-[#141A2E]">{ev.title}</p>
                          <p className="text-[#5B6478]">{ev.start_date}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="py-6 text-center text-xs text-[#5B6478] border border-dashed border-[#E6EAF3] rounded-xl">
                    No upcoming events scheduled.
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
