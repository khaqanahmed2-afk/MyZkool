import React, { useState, useEffect, useCallback } from "react";
import {
  Calendar,
  CalendarDays,
  Plus,
  CheckCircle2,
  Archive,
  Clock,
  Layers,
  AlertCircle,
  Trash2,
  Copy,
  RefreshCw,
} from "lucide-react";
import { useAuth } from "../../../hooks/useAuth";
import { academicsRequest } from "../../../lib/academicsApi";
import { AcademicsNavHeader } from "../../../components/admin/academics/AcademicsNavHeader";
import { CarryForwardModal } from "../../../components/admin/fees/CarryForwardModal";
import type {
  AcademicSessionRecord,
  AcademicTerm,
  AcademicCalendarEvent,
  SchoolWorkingDay,
  AcademicYearStatus,
  CalendarEventType,
} from "../../../types/academics";

type SessionTab = "years" | "terms" | "calendar";

const STATUS_BADGE: Record<AcademicYearStatus, { label: string; classes: string }> = {
  draft: { label: "Draft", classes: "bg-slate-100 text-slate-700 border-slate-200" },
  active: { label: "Active", classes: "bg-emerald-50 text-[#1FAE7A] border-emerald-200" },
  closing: { label: "Year-end closing", classes: "bg-amber-50 text-amber-700 border-amber-200" },
  archived: { label: "Archived", classes: "bg-slate-100 text-slate-500 border-slate-200" },
};

const EVENT_TYPE_LABELS: Record<CalendarEventType, string> = {
  holiday: "Holiday",
  exam: "Examination",
  event: "School event",
  ptm: "Parent-teacher meeting",
  vacation: "Vacation",
  other: "Other",
};

export default function AcademicSessionsPage() {
  const { refreshSchool, schoolId, user } = useAuth() as any;
  const [activeTab, setActiveTab] = useState<SessionTab>("years");
  const [sessions, setSessions] = useState<AcademicSessionRecord[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>("");
  const [terms, setTerms] = useState<AcademicTerm[]>([]);
  const [events, setEvents] = useState<AcademicCalendarEvent[]>([]);
  const [workingDays, setWorkingDays] = useState<SchoolWorkingDay[]>([]);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Create Session Modal
  const [showCreateSession, setShowCreateSession] = useState(false);
  const [newStartYear, setNewStartYear] = useState<number>(new Date().getFullYear());
  const [newEndYear, setNewEndYear] = useState<number>(new Date().getFullYear() + 1);
  const [newLabel, setNewLabel] = useState<string>(`${new Date().getFullYear()}–${new Date().getFullYear() + 1}`);
  const [newStartDate, setNewStartDate] = useState<string>(`${new Date().getFullYear()}-04-01`);
  const [newEndDate, setNewEndDate] = useState<string>(`${new Date().getFullYear() + 1}-03-31`);
  const [newFormat, setNewFormat] = useState<"apr_mar" | "jan_dec" | "custom">("apr_mar");
  const [newStatus, setNewStatus] = useState<"draft" | "active">("draft");
  const [copyFromYearId, setCopyFromYearId] = useState<string>("");

  // Copy Structure Modal
  const [copyTargetId, setCopyTargetId] = useState<string | null>(null);
  const [copySourceId, setCopySourceId] = useState<string>("");
  const [showCarryForwardModal, setShowCarryForwardModal] = useState(false);
  const [cfSourceSessionId, setCfSourceSessionId] = useState<string | undefined>(undefined);

  // Create Term Modal
  const [showCreateTerm, setShowCreateTerm] = useState(false);
  const [termName, setTermName] = useState("");
  const [termCode, setTermCode] = useState("");
  const [termOrder, setTermOrder] = useState(1);
  const [termStart, setTermStart] = useState("");
  const [termEnd, setTermEnd] = useState("");

  // Create Event Modal
  const [showCreateEvent, setShowCreateEvent] = useState(false);
  const [eventTitle, setEventTitle] = useState("");
  const [eventType, setEventType] = useState<CalendarEventType>("holiday");
  const [eventStart, setEventStart] = useState("");
  const [eventEnd, setEventEnd] = useState("");
  const [eventDesc, setEventDesc] = useState("");
  const [eventIsHoliday, setEventIsHoliday] = useState(true);

  const showToastMessage = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await academicsRequest<AcademicSessionRecord[]>("/sessions");
      setSessions(list);
      setSelectedSessionId((prev) => {
        if (prev && list.some((s) => s.id === prev)) return prev;
        return list.find((s) => s.is_current || s.status === "active")?.id || list[0]?.id || "";
      });
    } catch (err: any) {
      setError(err.message || "Failed to load academic sessions.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadSessionDetails = useCallback(async (ayId: string) => {
    if (!ayId) return;
    try {
      const [termsData, eventsData, daysData] = await Promise.all([
        academicsRequest<AcademicTerm[]>(`/terms?academicYearId=${encodeURIComponent(ayId)}`),
        academicsRequest<AcademicCalendarEvent[]>(`/calendar-events?academicYearId=${encodeURIComponent(ayId)}`),
        academicsRequest<SchoolWorkingDay[]>(`/working-days?academicYearId=${encodeURIComponent(ayId)}`),
      ]);
      setTerms(termsData);
      setEvents(eventsData);
      setWorkingDays(daysData);
    } catch (err: any) {
      setError(err.message || "Failed to load session configuration.");
    }
  }, []);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (selectedSessionId) {
      loadSessionDetails(selectedSessionId);
    }
  }, [selectedSessionId, loadSessionDetails]);

  const selectedSession = sessions.find((s) => s.id === selectedSessionId) || null;

  const handleFormatPresetChange = (fmt: "apr_mar" | "jan_dec" | "custom") => {
    setNewFormat(fmt);
    if (fmt === "apr_mar") {
      const ey = newStartYear + 1;
      setNewEndYear(ey);
      setNewLabel(`${newStartYear}–${ey}`);
      setNewStartDate(`${newStartYear}-04-01`);
      setNewEndDate(`${ey}-03-31`);
    } else if (fmt === "jan_dec") {
      setNewEndYear(newStartYear);
      setNewLabel(`${newStartYear}`);
      setNewStartDate(`${newStartYear}-01-01`);
      setNewEndDate(`${newStartYear}-12-31`);
    }
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await academicsRequest<{ session: AcademicSessionRecord; copySummary?: any }>("/sessions", {
        method: "POST",
        body: {
          start_year: newStartYear,
          end_year: newEndYear,
          label: newLabel.trim(),
          start_date: newStartDate,
          end_date: newEndDate,
          status: newStatus,
          is_current: newStatus === "active",
          academic_year_format: newFormat,
          copy_from_year_id: copyFromYearId || null,
        },
      });
      setShowCreateSession(false);
      setCopyFromYearId("");
      await loadSessions();
      setSelectedSessionId(res.session.id);
      await refreshSchool().catch(() => {});
      showToastMessage(
        res.copySummary
          ? `Session ${res.session.label} created (${res.copySummary.classes_copied || 0} classes copied).`
          : `Session ${res.session.label} created.`
      );
    } catch (err: any) {
      setError(err.message || "Failed to create academic session.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusTransition = async (session: AcademicSessionRecord, nextStatus: AcademicYearStatus) => {
    const confirmMsg =
      nextStatus === "archived"
        ? `Archive "${session.label}"? Historical enrollments, attendance, fees, and exam results remain preserved and accessible via session filters.`
        : nextStatus === "active"
        ? `Set "${session.label}" as the active school academic session?`
        : `Move "${session.label}" to ${nextStatus} state?`;

    if (!window.confirm(confirmMsg)) return;

    setSubmitting(true);
    setError(null);
    try {
      await academicsRequest<AcademicSessionRecord>(`/sessions/${session.id}`, {
        method: "PATCH",
        body: { status: nextStatus },
      });
      await loadSessions();
      await refreshSchool().catch(() => {});
      showToastMessage(`Session "${session.label}" updated to ${nextStatus}.`);
    } catch (err: any) {
      setError(err.message || "Failed to update session status.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyStructure = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!copyTargetId || !copySourceId) return;
    setSubmitting(true);
    setError(null);
    try {
      const summary = await academicsRequest<any>(`/sessions/${copyTargetId}/copy-structure`, {
        method: "POST",
        body: { from_year_id: copySourceId },
      });
      setCopyTargetId(null);
      setCopySourceId("");
      showToastMessage(
        `Copied ${summary.classes_copied} classes, ${summary.sections_copied} sections, and ${summary.subjects_copied} subjects.`
      );
    } catch (err: any) {
      setError(err.message || "Failed to copy structure.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateTerm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSessionId) return;
    setSubmitting(true);
    setError(null);
    try {
      await academicsRequest<AcademicTerm>("/terms", {
        method: "POST",
        body: {
          academic_year_id: selectedSessionId,
          name: termName.trim(),
          code: termCode.trim() || null,
          sort_order: termOrder,
          start_date: termStart,
          end_date: termEnd,
          is_active: true,
        },
      });
      setShowCreateTerm(false);
      setTermName("");
      setTermCode("");
      await loadSessionDetails(selectedSessionId);
      showToastMessage("Academic term created.");
    } catch (err: any) {
      setError(err.message || "Failed to create term.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleTermStatus = async (term: AcademicTerm) => {
    try {
      await academicsRequest<AcademicTerm>(`/terms/${term.id}`, {
        method: "PATCH",
        body: { status: term.status === "active" ? "archived" : "active", is_active: term.status !== "active" },
      });
      if (selectedSessionId) await loadSessionDetails(selectedSessionId);
    } catch (err: any) {
      setError(err.message || "Failed to update term.");
    }
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSessionId) return;
    setSubmitting(true);
    setError(null);
    try {
      await academicsRequest<AcademicCalendarEvent>("/calendar-events", {
        method: "POST",
        body: {
          academic_year_id: selectedSessionId,
          event_type: eventType,
          title: eventTitle.trim(),
          description: eventDesc.trim() || null,
          start_date: eventStart,
          end_date: eventEnd || eventStart,
          is_holiday: eventIsHoliday,
        },
      });
      setShowCreateEvent(false);
      setEventTitle("");
      setEventDesc("");
      await loadSessionDetails(selectedSessionId);
      showToastMessage("Calendar event added.");
    } catch (err: any) {
      setError(err.message || "Failed to add calendar event.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteEvent = async (eventId: string) => {
    if (!window.confirm("Remove this calendar event?")) return;
    try {
      await academicsRequest(`/calendar-events/${eventId}`, { method: "DELETE" });
      if (selectedSessionId) await loadSessionDetails(selectedSessionId);
      showToastMessage("Calendar event removed.");
    } catch (err: any) {
      setError(err.message || "Failed to delete event.");
    }
  };

  const handleToggleWorkingDay = async (weekday: number) => {
    if (!selectedSessionId) return;
    const updated = workingDays.map((d) =>
      d.weekday === weekday ? { ...d, is_working: !d.is_working } : d
    );
    setWorkingDays(updated);
    try {
      await academicsRequest("/working-days", {
        method: "PUT",
        body: {
          academic_year_id: selectedSessionId,
          days: updated.map((d) => ({ weekday: d.weekday, is_working: d.is_working, label: d.label })),
        },
      });
      showToastMessage("Working days updated.");
    } catch (err: any) {
      setError(err.message || "Failed to save working days.");
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto pb-12">
      <AcademicsNavHeader
        title="Academic Sessions"
        subtitle="Manage academic years, terms, holidays, working days, and session structure rollovers."
        sessions={sessions}
        selectedSessionId={selectedSessionId}
        onSessionChange={setSelectedSessionId}
        tabs={[
          { id: "years", label: "Academic Years", icon: Calendar, badge: sessions.length },
          { id: "terms", label: "Terms", icon: Layers, badge: terms.length },
          { id: "calendar", label: "Academic Calendar", icon: CalendarDays, badge: events.length },
        ]}
        activeTab={activeTab}
        onTabChange={(t) => setActiveTab(t as SessionTab)}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            {sessions.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  setCfSourceSessionId(undefined);
                  setShowCarryForwardModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold cursor-pointer transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Carry Forward Fee Balances</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setNewStartYear(new Date().getFullYear() + 1);
                setNewEndYear(new Date().getFullYear() + 2);
                setNewLabel(`${new Date().getFullYear() + 1}–${new Date().getFullYear() + 2}`);
                setNewStartDate(`${new Date().getFullYear() + 1}-04-01`);
                setNewEndDate(`${new Date().getFullYear() + 2}-03-31`);
                setCopyFromYearId(selectedSessionId || "");
                setShowCreateSession(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2158E0] hover:bg-[#1a4ec4] text-white text-xs font-semibold shadow-xs cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>New Academic Session</span>
            </button>
          </div>
        }
      />

      {toast && (
        <div className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#1FAE7A] shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {error && (
        <div className="mb-4 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)} className="text-red-500 hover:text-red-700 cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-44 rounded-2xl bg-white border border-[#E6EAF3] animate-pulse p-5" />
          ))}
        </div>
      ) : activeTab === "years" ? (
        sessions.length === 0 ? (
          <div className="bg-white border border-[#E6EAF3] rounded-2xl p-10 text-center">
            <Calendar className="w-10 h-10 text-slate-300 mx-auto mb-3" />
            <h3 className="text-base font-bold text-[#141A2E]">No academic sessions configured</h3>
            <p className="text-xs text-[#5B6478] mt-1 mb-4">
              Create your first academic year to configure terms, classes, subjects, and enrollments.
            </p>
            <button
              type="button"
              onClick={() => setShowCreateSession(true)}
              className="px-4 py-2 rounded-xl bg-[#2158E0] text-white text-xs font-semibold cursor-pointer"
            >
              Create Academic Session
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {sessions.map((s) => {
              const badge = STATUS_BADGE[s.status] || STATUS_BADGE.draft;
              return (
                <div
                  key={s.id}
                  className={`bg-white rounded-2xl border p-5 flex flex-col justify-between gap-4 transition-shadow hover:shadow-sm ${
                    s.id === selectedSessionId ? "border-[#2158E0] ring-1 ring-blue-100" : "border-[#E6EAF3]"
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold text-[#141A2E] font-heading">{s.label}</h3>
                        <p className="text-xs text-[#5B6478] mt-0.5">
                          {s.start_date} to {s.end_date}
                        </p>
                      </div>
                      <span className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${badge.classes}`}>
                        {badge.label}
                      </span>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-[#5B6478]">
                      <span className="px-2 py-0.5 bg-[#F8FAFC] border border-[#E6EAF3] rounded-md">
                        Cycle: {s.academic_year_format === "apr_mar" ? "April–March" : s.academic_year_format === "jan_dec" ? "Jan–Dec" : "Custom"}
                      </span>
                      {s.is_current && (
                        <span className="px-2 py-0.5 bg-blue-50 text-[#2158E0] font-semibold rounded-md">
                          Default Active Session
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#E6EAF3] flex flex-wrap items-center gap-2">
                    {s.status !== "active" && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleStatusTransition(s, "active")}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1FAE7A] hover:bg-emerald-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Activate</span>
                      </button>
                    )}
                    {s.status === "active" && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleStatusTransition(s, "closing")}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-semibold cursor-pointer"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>Begin Closing</span>
                      </button>
                    )}
                    {s.status !== "archived" && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleStatusTransition(s, "archived")}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[#141A2E] text-xs font-semibold cursor-pointer"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        <span>Archive</span>
                      </button>
                    )}
                    {sessions.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          setCopyTargetId(s.id);
                          const other = sessions.find((o) => o.id !== s.id);
                          setCopySourceId(other?.id || "");
                        }}
                        className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E6EAF3] hover:bg-[#F8FAFC] text-[#5B6478] text-xs font-semibold cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Setup</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : activeTab === "terms" ? (
        <div className="bg-white border border-[#E6EAF3] rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#141A2E]">
                Academic Terms {selectedSession ? `· ${selectedSession.label}` : ""}
              </h2>
              <p className="text-xs text-[#5B6478]">
                Define academic terms (e.g., Term 1, Term 2, Semester 1) used across exams and report cards.
              </p>
            </div>
            <button
              type="button"
              disabled={!selectedSessionId}
              onClick={() => {
                setTermOrder(terms.length + 1);
                setTermStart(selectedSession?.start_date || "");
                setTermEnd(selectedSession?.end_date || "");
                setShowCreateTerm(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2158E0] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Term</span>
            </button>
          </div>

          {terms.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#5B6478] border border-dashed border-[#E6EAF3] rounded-xl">
              No academic terms created for this session yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E6EAF3] text-xs font-semibold text-[#5B6478]">
                    <th className="py-2.5 px-3">Order</th>
                    <th className="py-2.5 px-3">Term Name</th>
                    <th className="py-2.5 px-3">Code</th>
                    <th className="py-2.5 px-3">Date Range</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6EAF3] text-sm">
                  {terms.map((t) => (
                    <tr key={t.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-3 px-3 text-xs text-[#5B6478] font-medium">#{t.sort_order}</td>
                      <td className="py-3 px-3 font-semibold text-[#141A2E]">{t.name}</td>
                      <td className="py-3 px-3 text-xs font-mono text-[#5B6478]">{t.code || "—"}</td>
                      <td className="py-3 px-3 text-xs text-[#5B6478]">
                        {t.start_date} → {t.end_date}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            t.status === "active"
                              ? "bg-emerald-50 text-[#1FAE7A]"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {t.status === "active" ? "Active" : "Archived"}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleToggleTermStatus(t)}
                          className="text-xs font-semibold text-[#2158E0] hover:underline cursor-pointer"
                        >
                          {t.status === "active" ? "Archive" : "Restore"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Working Days Config */}
          <div className="bg-white border border-[#E6EAF3] rounded-2xl p-5 space-y-4">
            <div>
              <h2 className="text-base font-bold text-[#141A2E]">Working Weekdays</h2>
              <p className="text-xs text-[#5B6478]">
                Configure active instructional days for {selectedSession?.label || "this session"}. Used by Timetable & Attendance.
              </p>
            </div>
            <div className="space-y-2">
              {workingDays.map((day) => (
                <label
                  key={day.weekday}
                  className="flex items-center justify-between p-3 rounded-xl border border-[#E6EAF3] hover:bg-[#F8FAFC] cursor-pointer"
                >
                  <span className="text-sm font-medium text-[#141A2E]">
                    {day.label || `Day ${day.weekday}`}
                  </span>
                  <input
                    type="checkbox"
                    checked={day.is_working}
                    onChange={() => handleToggleWorkingDay(day.weekday)}
                    className="w-4 h-4 accent-[#2158E0] rounded cursor-pointer"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Academic Calendar Events */}
          <div className="lg:col-span-2 bg-white border border-[#E6EAF3] rounded-2xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#141A2E]">Holidays & Academic Events</h2>
                <p className="text-xs text-[#5B6478]">
                  Manage school holidays, exam windows, PTMs, and academic events.
                </p>
              </div>
              <button
                type="button"
                disabled={!selectedSessionId}
                onClick={() => {
                  const today = new Date().toISOString().split("T")[0];
                  setEventStart(today);
                  setEventEnd(today);
                  setShowCreateEvent(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2158E0] text-white text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Event</span>
              </button>
            </div>

            {events.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#5B6478] border border-dashed border-[#E6EAF3] rounded-xl">
                No calendar events or holidays added for this session.
              </div>
            ) : (
              <div className="divide-y divide-[#E6EAF3]">
                {events.map((ev) => (
                  <div key={ev.id} className="py-3 flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-[#141A2E]">{ev.title}</span>
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-blue-50 text-[#2158E0]">
                          {EVENT_TYPE_LABELS[ev.event_type]}
                        </span>
                        {ev.is_holiday && (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-rose-50 text-rose-700">
                            Holiday
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#5B6478] mt-0.5">
                        {ev.start_date === ev.end_date ? ev.start_date : `${ev.start_date} – ${ev.end_date}`}
                        {ev.description ? ` · ${ev.description}` : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteEvent(ev.id)}
                      aria-label={`Delete ${ev.title}`}
                      className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create Academic Session Modal */}
      {showCreateSession && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E6EAF3] shadow-xl max-w-lg w-full p-6 space-y-4">
            <h3 className="text-lg font-bold text-[#141A2E] font-heading">Create Academic Session</h3>
            <form onSubmit={handleCreateSession} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#141A2E] mb-1">Cycle Format</label>
                  <select
                    value={newFormat}
                    onChange={(e) => handleFormatPresetChange(e.target.value as any)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  >
                    <option value="apr_mar">April – March</option>
                    <option value="jan_dec">January – December</option>
                    <option value="custom">Custom</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#141A2E] mb-1">Initial Status</label>
                  <select
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value as any)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  >
                    <option value="draft">Draft (Prepare in advance)</option>
                    <option value="active">Active (Set as current)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#141A2E] mb-1">Start Year</label>
                  <input
                    type="number"
                    value={newStartYear}
                    onChange={(e) => setNewStartYear(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#141A2E] mb-1">End Year</label>
                  <input
                    type="number"
                    value={newEndYear}
                    onChange={(e) => setNewEndYear(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#141A2E] mb-1">Session Label</label>
                <input
                  type="text"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="e.g. 2027–2028"
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#141A2E] mb-1">Start Date</label>
                  <input
                    type="date"
                    value={newStartDate}
                    onChange={(e) => setNewStartDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#141A2E] mb-1">End Date</label>
                  <input
                    type="date"
                    value={newEndDate}
                    onChange={(e) => setNewEndDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    required
                  />
                </div>
              </div>

              {sessions.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-[#141A2E] mb-1">
                    Copy Classes, Sections & Subjects From (Optional)
                  </label>
                  <select
                    value={copyFromYearId}
                    onChange={(e) => setCopyFromYearId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  >
                    <option value="">Start blank (do not copy)</option>
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateSession(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#5B6478] border border-[#E6EAF3] rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#2158E0] rounded-xl cursor-pointer disabled:opacity-50"
                >
                  {submitting ? "Creating..." : "Create Session"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Copy Structure Modal */}
      {copyTargetId && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E6EAF3] shadow-xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-bold text-[#141A2E]">Copy Academic Structure</h3>
            <p className="text-xs text-[#5B6478]">
              Copies active classes, sections, subjects, class-subject mappings, and working days without copying student enrollments or financial records.
            </p>
            <form onSubmit={handleCopyStructure} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#141A2E] mb-1">Source Session</label>
                <select
                  value={copySourceId}
                  onChange={(e) => setCopySourceId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  required
                >
                  {sessions
                    .filter((s) => s.id !== copyTargetId)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                </select>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCopyTargetId(null)}
                  className="px-4 py-2 text-xs font-semibold text-[#5B6478] border border-[#E6EAF3] rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || !copySourceId}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2158E0] rounded-xl cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{submitting ? "Copying..." : "Copy Structure"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Term Modal */}
      {showCreateTerm && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E6EAF3] shadow-xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-bold text-[#141A2E]">Add Academic Term</h3>
            <form onSubmit={handleCreateTerm} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#141A2E] mb-1">Term Name</label>
                <input
                  type="text"
                  value={termName}
                  onChange={(e) => setTermName(e.target.value)}
                  placeholder="e.g. Term 1 (Apr–Sep)"
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#141A2E] mb-1">Code (Optional)</label>
                  <input
                    type="text"
                    value={termCode}
                    onChange={(e) => setTermCode(e.target.value)}
                    placeholder="e.g. T1"
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#141A2E] mb-1">Sort Order</label>
                  <input
                    type="number"
                    min={1}
                    value={termOrder}
                    onChange={(e) => setTermOrder(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#141A2E] mb-1">Start Date</label>
                  <input
                    type="date"
                    value={termStart}
                    onChange={(e) => setTermStart(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#141A2E] mb-1">End Date</label>
                  <input
                    type="date"
                    value={termEnd}
                    onChange={(e) => setTermEnd(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    required
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateTerm(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#5B6478] border border-[#E6EAF3] rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#2158E0] rounded-xl cursor-pointer"
                >
                  {submitting ? "Saving..." : "Save Term"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Calendar Event Modal */}
      {showCreateEvent && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E6EAF3] shadow-xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-bold text-[#141A2E]">Add Calendar Event</h3>
            <form onSubmit={handleCreateEvent} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#141A2E] mb-1">Title</label>
                <input
                  type="text"
                  value={eventTitle}
                  onChange={(e) => setEventTitle(e.target.value)}
                  placeholder="e.g. Summer Vacation / Annual PTM"
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#141A2E] mb-1">Event Type</label>
                  <select
                    value={eventType}
                    onChange={(e) => {
                      const t = e.target.value as CalendarEventType;
                      setEventType(t);
                      setEventIsHoliday(t === "holiday" || t === "vacation");
                    }}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                  >
                    {Object.entries(EVENT_TYPE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 text-xs font-semibold text-[#141A2E] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={eventIsHoliday}
                      onChange={(e) => setEventIsHoliday(e.target.checked)}
                      className="w-4 h-4 accent-[#2158E0]"
                    />
                    <span>School holiday</span>
                  </label>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#141A2E] mb-1">Start Date</label>
                  <input
                    type="date"
                    value={eventStart}
                    onChange={(e) => setEventStart(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#141A2E] mb-1">End Date</label>
                  <input
                    type="date"
                    value={eventEnd}
                    onChange={(e) => setEventEnd(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#141A2E] mb-1">Description (Optional)</label>
                <textarea
                  rows={2}
                  value={eventDesc}
                  onChange={(e) => setEventDesc(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateEvent(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#5B6478] border border-[#E6EAF3] rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#2158E0] rounded-xl cursor-pointer"
                >
                  {submitting ? "Saving..." : "Add Event"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {schoolId && (
        <CarryForwardModal
          isOpen={showCarryForwardModal}
          onClose={() => setShowCarryForwardModal(false)}
          schoolId={schoolId}
          academicYears={sessions}
          defaultSourceYearId={cfSourceSessionId}
          actorId={user?.id}
          onSuccess={(res) => {
            showToastMessage(
              `Carried forward ${res.students_carried_forward} student receivable(s) cleanly.`
            );
          }}
        />
      )}
    </div>
  );
}
