import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  Search,
  Download,
  UserPlus,
  Clock,
  CheckCircle2,
  AlertCircle,
  X,
  Phone,
  Mail,
} from "lucide-react";
import { WebsiteHeader } from "./WebsiteHeader";
import { websiteApiRequest } from "../../../lib/websiteApi";
import type { SchoolWebsite, AdmissionEnquiry, AdmissionEnquiryActivity } from "../../../types/website";

const STATUS_OPTIONS = [
  { value: "all", label: "All Enquiries" },
  { value: "new", label: "New" },
  { value: "contacted", label: "Contacted" },
  { value: "follow_up", label: "Follow-Up" },
  { value: "admission_in_progress", label: "Admission In Progress" },
  { value: "converted", label: "Converted" },
  { value: "closed", label: "Closed" },
];

export default function AdmissionEnquiriesPage() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<"enquiries" | "applications" | "messages">("enquiries");
  const [website, setWebsite] = useState<SchoolWebsite | null>(null);
  const [enquiries, setEnquiries] = useState<(AdmissionEnquiry & Record<string, any>)[]>([]);
  const [applications, setApplications] = useState<any[]>([]);
  const [contactMessages, setContactMessages] = useState<any[]>([]);
  const [staffMembers, setStaffMembers] = useState<Array<{ auth_id: string; full_name: string }>>([]);
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  // Detail Drawer
  const [active, setActive] = useState<any | null>(null);
  const [activities, setActivities] = useState<AdmissionEnquiryActivity[]>([]);
  const [editStatus, setEditStatus] = useState("new");
  const [editNotes, setEditNotes] = useState("");
  const [editAssignedTo, setEditAssignedTo] = useState("");
  const [editFollowUp, setEditFollowUp] = useState("");
  const [isUpdating, setIsUpdating] = useState(false);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== "all") qs.set("status", statusFilter);
      if (search.trim()) qs.set("search", search.trim());

      const [boot, enqRes, appRes, msgRes] = await Promise.all([
        websiteApiRequest<{ website: SchoolWebsite; staffMembers: any[] }>("/bootstrap"),
        websiteApiRequest<{ enquiries: any[] }>(`/enquiries?${qs.toString()}`),
        websiteApiRequest<{ applications: any[] }>("/applications").catch(() => ({ applications: [] })),
        websiteApiRequest<{ messages: any[] }>("/contact-messages").catch(() => ({ messages: [] })),
      ]);
      setWebsite(boot.website);
      setStaffMembers(boot.staffMembers || []);
      setEnquiries(enqRes.enquiries || []);
      setApplications(appRes.applications || []);
      setContactMessages(msgRes.messages || []);
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to load enquiries." });
    } finally {
      setIsLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openDetail = async (enq: any) => {
    setActive(enq);
    setEditStatus(enq.status === "follow-up" ? "follow_up" : enq.status || "new");
    setEditNotes(enq.internal_notes || "");
    setEditAssignedTo(enq.assigned_to || "");
    setEditFollowUp(enq.follow_up_at ? String(enq.follow_up_at).slice(0, 16) : "");
    try {
      const res = await websiteApiRequest<{ activities: AdmissionEnquiryActivity[] }>(
        `/enquiries/${enq.id}/activities`
      );
      setActivities(res.activities || []);
    } catch {
      setActivities([]);
    }
  };

  const handleUpdateContactStatus = async (messageId: string, status: string) => {
    try {
      const res = await websiteApiRequest<{ message: any }>(`/contact-messages/${messageId}`, {
        method: "PATCH",
        body: { status },
      });
      setContactMessages((prev) => prev.map((m) => (m.id === messageId ? res.message : m)));
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to update message status." });
    }
  };

  const handleSaveUpdate = async () => {
    if (!active) return;
    setIsUpdating(true);
    setFeedback(null);
    try {
      const res = await websiteApiRequest<{ enquiry: any }>(`/enquiries/${active.id}`, {
        method: "PATCH",
        body: {
          status: editStatus,
          internal_notes: editNotes || null,
          assigned_to: editAssignedTo || null,
          follow_up_at: editFollowUp ? new Date(editFollowUp).toISOString() : null,
        },
      });
      setEnquiries((prev) => prev.map((e) => (e.id === active.id ? res.enquiry : e)));
      setActive(res.enquiry);
      const actRes = await websiteApiRequest<{ activities: AdmissionEnquiryActivity[] }>(
        `/enquiries/${active.id}/activities`
      );
      setActivities(actRes.activities || []);
      setFeedback({ type: "success", message: "Enquiry status and notes saved." });
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Update failed." });
    } finally {
      setIsUpdating(false);
    }
  };

  const handleConvertToAdmission = async (enqId: string) => {
    try {
      const res = await websiteApiRequest<{ wizardUrl: string }>(`/enquiries/${enqId}/convert`, {
        method: "POST",
      });
      navigate(res.wizardUrl);
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Could not start admission conversion." });
    }
  };

  const handleExportCsv = () => {
    if (!enquiries.length) return;
    const headers = ["Date", "Student Name", "Parent Name", "Phone", "Email", "Class Grade", "Status", "Notes"];
    const rows = enquiries.map((e) => [
      new Date(e.created_at).toLocaleDateString("en-IN"),
      e.student_name || "",
      e.parent_name,
      e.phone,
      e.email || "",
      e.class_grade,
      e.status,
      `"${String(e.internal_notes || "").replace(/"/g, '""')}"`,
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `admission_enquiries_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <WebsiteHeader
        title="Admission Enquiries"
        description="Track prospective parent enquiries, assign staff follow-ups, and convert leads into student admissions."
        website={website}
        actions={
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!enquiries.length}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            Export CSV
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

      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab("enquiries")}
          className={`px-4 py-2 rounded-lg text-xs font-semibold ${
            activeTab === "enquiries"
              ? "bg-blue-600 text-white"
              : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
          }`}
        >
          Admission Enquiries ({enquiries.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("applications")}
          className={`px-4 py-2 rounded-lg text-xs font-semibold ${
            activeTab === "applications"
              ? "bg-blue-600 text-white"
              : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
          }`}
        >
          Online Applications ({applications.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("messages")}
          className={`px-4 py-2 rounded-lg text-xs font-semibold ${
            activeTab === "messages"
              ? "bg-blue-600 text-white"
              : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
          }`}
        >
          Contact Us Messages ({contactMessages.length})
        </button>
      </div>

      {activeTab === "applications" ? (
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          {applications.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No online admission applications submitted yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500 uppercase">
                    <th className="px-4 py-3">Ref # & Date</th>
                    <th className="px-4 py-3">Applicant & Parent</th>
                    <th className="px-4 py-3">Class & Session</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {applications.map((app) => (
                    <tr key={app.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 text-xs">
                        <div className="font-mono font-bold text-blue-700">{app.reference_no}</div>
                        <div className="text-slate-500">{new Date(app.created_at).toLocaleDateString("en-IN")}</div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="font-semibold text-slate-900">{app.student_name}</div>
                        <div className="text-slate-600">Parent: {app.parent_name} • {app.phone}</div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="font-semibold text-slate-800">{app.class_grade}</div>
                        <div className="text-slate-500">{app.academic_year || "Current Session"}</div>
                      </td>
                      <td className="px-4 py-3">
                        <select
                          value={app.status || "submitted"}
                          onChange={(e) => {
                            const status = e.target.value;
                            websiteApiRequest(`/applications/${app.id}`, { method: "PATCH", body: { status } }).then((res: any) =>
                              setApplications((prev) => prev.map((x) => (x.id === app.id ? res.application : x)))
                            );
                          }}
                          className="px-2.5 py-1 text-xs border border-slate-300 rounded-lg bg-white capitalize"
                        >
                          <option value="submitted">Submitted</option>
                          <option value="under_review">Under Review</option>
                          <option value="shortlisted">Shortlisted</option>
                          <option value="converted">Converted</option>
                          <option value="rejected">Rejected</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : activeTab === "messages" ? (
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          {contactMessages.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No contact form messages received yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500 uppercase">
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Sender</th>
                    <th className="px-4 py-3">Subject & Message</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {contactMessages.map((msg) => (
                    <tr key={msg.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                        {new Date(msg.created_at).toLocaleDateString("en-IN")}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="font-semibold text-slate-900">{msg.sender_name}</div>
                        <div className="text-slate-600">{msg.email}</div>
                        {msg.phone && <div className="text-slate-500">{msg.phone}</div>}
                      </td>
                      <td className="px-4 py-3 text-xs max-w-md">
                        <div className="font-semibold text-slate-900">{msg.subject}</div>
                        <div className="text-slate-600 line-clamp-2 mt-0.5">{msg.message}</div>
                      </td>
                      <td className="px-4 py-3">
                        <select
                          value={msg.status || "new"}
                          onChange={(e) => handleUpdateContactStatus(msg.id, e.target.value)}
                          className="px-2.5 py-1 text-xs border border-slate-300 rounded-lg bg-white capitalize"
                        >
                          <option value="new">New</option>
                          <option value="in_progress">In Progress</option>
                          <option value="resolved">Resolved</option>
                          <option value="spam">Spam</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {STATUS_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setStatusFilter(opt.value)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                statusFilter === opt.value
                  ? "bg-slate-900 text-white"
                  : "bg-white border border-slate-200 text-slate-600"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search parent, student, phone..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          />
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
        {isLoading ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading enquiries...</div>
        ) : enquiries.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No admission enquiries match the selected filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500 uppercase">
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Parent & Student</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">Seeking Class</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {enquiries.map((enq) => (
                  <tr key={enq.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                      {new Date(enq.created_at).toLocaleDateString("en-IN")}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{enq.parent_name}</div>
                      {enq.student_name && (
                        <div className="text-xs text-slate-500">Student: {enq.student_name}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 space-y-0.5">
                      <div className="flex items-center gap-1">
                        <Phone className="w-3 h-3" /> {enq.phone}
                      </div>
                      {enq.email && (
                        <div className="flex items-center gap-1 text-slate-500">
                          <Mail className="w-3 h-3" /> {enq.email}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold text-slate-700">{enq.class_grade}</td>
                    <td className="px-4 py-3">
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize bg-slate-100 text-slate-800">
                        {String(enq.status).replace(/_/g, " ")}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openDetail(enq)}
                        className="px-3 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-100"
                      >
                        Manage
                      </button>
                      {!enq.converted_student_id && enq.status !== "converted" && (
                        <button
                          type="button"
                          onClick={() => handleConvertToAdmission(enq.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          Admit Student
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
        </>
      )}

      {active && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex justify-end">
          <div className="bg-white w-full max-w-lg h-full flex flex-col shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">{active.parent_name}</h3>
                <p className="text-xs text-slate-500">
                  {active.class_grade} • {active.phone}
                </p>
              </div>
              <button type="button" onClick={() => setActive(null)} className="p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {active.message && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-700">
                  <div className="text-xs font-semibold text-slate-500 mb-1">Parent Message</div>
                  {active.message}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Pipeline Status</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {STATUS_OPTIONS.filter((o) => o.value !== "all").map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Assign Staff</label>
                  <select
                    value={editAssignedTo}
                    onChange={(e) => setEditAssignedTo(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Unassigned</option>
                    {staffMembers.map((st) => (
                      <option key={st.auth_id} value={st.auth_id}>
                        {st.full_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" /> Follow-up Date & Time
                </label>
                <input
                  type="datetime-local"
                  value={editFollowUp}
                  onChange={(e) => setEditFollowUp(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Internal Counselor Notes</label>
                <textarea
                  rows={3}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Staff notes (e.g. Called parent, campus tour scheduled)..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isUpdating}
                  onClick={handleSaveUpdate}
                  className="flex-1 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60"
                >
                  {isUpdating ? "Saving..." : "Save Enquiry Update"}
                </button>
                {!active.converted_student_id && active.status !== "converted" && (
                  <button
                    type="button"
                    onClick={() => handleConvertToAdmission(active.id)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700"
                  >
                    <UserPlus className="w-4 h-4" />
                    Convert to Admission
                  </button>
                )}
              </div>

              <div className="pt-4 border-t border-slate-200 space-y-2.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Activity Log ({activities.length})
                </h4>
                {activities.length === 0 ? (
                  <p className="text-xs text-slate-400">No logged status updates yet.</p>
                ) : (
                  <div className="space-y-2">
                    {activities.map((a) => (
                      <div key={a.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                        <div className="font-semibold text-slate-800 capitalize">
                          {a.activity_type.replace(/_/g, " ")}
                          {a.new_status ? ` → ${a.new_status.replace(/_/g, " ")}` : ""}
                        </div>
                        {a.note && <div className="text-slate-600 mt-0.5">{a.note}</div>}
                        <div className="text-[10px] text-slate-400 mt-1">
                          {new Date(a.created_at).toLocaleString("en-IN")}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
