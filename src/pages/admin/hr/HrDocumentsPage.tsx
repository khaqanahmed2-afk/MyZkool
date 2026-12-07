import React, { useEffect, useState } from "react";
import { Upload, Eye, Check, X, Trash2, FileText, Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import { hrRequest } from "../../../lib/hrApi";
import type { HrStaffDocument, HrStaffRecord } from "../../../types/hr";
import { HrPageHeader } from "../../../components/admin/hr/HrPageHeader";

export default function HrDocumentsPage() {
  const [docs, setDocs] = useState<HrStaffDocument[]>([]);
  const [staffList, setStaffList] = useState<HrStaffRecord[]>([]);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [expiringOnly, setExpiringOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    staff_id: "",
    doc_category: "identity",
    doc_type: "Aadhaar Card",
    title: "",
    document_number_masked: "",
    expiry_date: "",
    file_name: "",
    mime_type: "",
    base64_content: "",
  });

  async function loadAll() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (categoryFilter !== "all") qs.set("doc_category", categoryFilter);
      if (expiringOnly) qs.set("expiring_soon_days", "30");
      const [d, s] = await Promise.all([
        hrRequest<HrStaffDocument[]>(`/documents?${qs.toString()}`),
        hrRequest<HrStaffRecord[]>("/staff"),
      ]);
      setDocs(d || []);
      setStaffList(s || []);
      if (!form.staff_id && s?.length) setForm((f) => ({ ...f, staff_id: s[0].id }));
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [categoryFilter, expiringOnly]);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setForm((prev) => ({
        ...prev,
        file_name: file.name,
        mime_type: file.type,
        base64_content: String(reader.result),
        title: prev.title || file.name,
      }));
    };
    reader.readAsDataURL(file);
  }

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      await hrRequest("/documents", { method: "POST", body: form });
      setUploadOpen(false);
      setForm((f) => ({ ...f, title: "", document_number_masked: "", expiry_date: "", file_name: "", base64_content: "" }));
      setMsg({ type: "ok", text: "Private document securely uploaded to school-private-assets." });
      loadAll();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    } finally {
      setSaving(false);
    }
  }

  async function handleOpenSigned(docId: string) {
    try {
      const res = await hrRequest<{ signed_url: string }>(`/documents/${docId}/signed-url`);
      window.open(res.signed_url, "_blank", "noopener,noreferrer");
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    }
  }

  async function handleVerify(docId: string, verification_status: "verified" | "rejected") {
    try {
      await hrRequest(`/documents/${docId}/verify`, { method: "PUT", body: { verification_status } });
      loadAll();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    }
  }

  async function handleDelete(docId: string) {
    if (!confirm("Archive this private staff document?")) return;
    try {
      await hrRequest(`/documents/${docId}`, { method: "DELETE" });
      loadAll();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    }
  }

  return (
    <div className="max-w-7xl mx-auto pb-12">
      <HrPageHeader
        title="Private Staff Documents & Compliance"
        subtitle="Store Aadhaar, PAN, B.Ed certificates, appointment letters, and police verification securely in private school storage."
        breadcrumb="Documents"
        actions={
          <button onClick={() => setUploadOpen(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2158E0] text-white text-xs font-semibold cursor-pointer">
            <Upload className="w-4 h-4" /> Upload Document
          </button>
        }
      />

      {msg && (
        <div className={`mb-4 flex items-center gap-2 p-3 rounded-xl text-xs font-medium border ${msg.type === "ok" ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-rose-50 border-rose-200 text-rose-700"}`}>
          {msg.type === "ok" ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{msg.text}</span>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-[#E6EAF3] p-4 mb-5 flex flex-wrap items-center gap-3 text-xs">
        <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="px-3 py-2 border border-slate-200 rounded-xl bg-white">
          <option value="all">All Categories</option>
          <option value="identity">Identity Proof (Aadhaar / PAN)</option>
          <option value="qualification">Qualification & Degree</option>
          <option value="contract">Appointment / Contract</option>
          <option value="compliance">Police Verification & Compliance</option>
          <option value="medical">Medical Fitness</option>
        </select>
        <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
          <input type="checkbox" checked={expiringOnly} onChange={(e) => setExpiringOnly(e.target.checked)} />
          Expiring Within 30 Days
        </label>
      </div>

      <div className="bg-white rounded-2xl border border-[#E6EAF3] overflow-hidden">
        {loading ? (
          <div className="p-12 text-center"><Loader2 className="w-6 h-6 animate-spin text-[#2158E0] mx-auto" /></div>
        ) : docs.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-400">
            <FileText className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            No private documents uploaded yet.
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-[#E6EAF3] text-[11px]">
              <tr>
                <th className="px-4 py-3">Staff Member</th>
                <th className="px-4 py-3">Document Title & Type</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Expiry</th>
                <th className="px-4 py-3">Verification</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {docs.map((d) => (
                <tr key={d.id}>
                  <td className="px-4 py-3 font-bold text-[#141A2E]">{d.staff_name} <span className="font-normal text-slate-400">({d.employee_code || "—"})</span></td>
                  <td className="px-4 py-3">
                    <div className="font-semibold">{d.title}</div>
                    <div className="text-[11px] text-slate-400">{d.doc_type} {d.document_number_masked ? `• #${d.document_number_masked}` : ""}</div>
                  </td>
                  <td className="px-4 py-3 capitalize">{d.doc_category}</td>
                  <td className="px-4 py-3 font-mono">{d.expiry_date || "—"}</td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${d.verification_status === "verified" ? "bg-emerald-50 text-emerald-700" : d.verification_status === "rejected" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700"}`}>
                      {d.verification_status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right space-x-1 whitespace-nowrap">
                    {d.object_key && (
                      <button onClick={() => handleOpenSigned(d.id)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                        <Eye className="w-3 h-3" /> View
                      </button>
                    )}
                    {d.verification_status !== "verified" && (
                      <button onClick={() => handleVerify(d.id, "verified")} className="p-1.5 rounded-lg bg-emerald-600 text-white cursor-pointer" title="Mark Verified"><Check className="w-3 h-3" /></button>
                    )}
                    {d.verification_status !== "rejected" && (
                      <button onClick={() => handleVerify(d.id, "rejected")} className="p-1.5 rounded-lg bg-amber-600 text-white cursor-pointer" title="Reject"><X className="w-3 h-3" /></button>
                    )}
                    <button onClick={() => handleDelete(d.id)} className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {uploadOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleUpload} className="bg-white rounded-2xl max-w-md w-full p-6 space-y-3 text-xs shadow-xl">
            <h2 className="text-base font-bold text-[#141A2E]">Upload Private Staff Document</h2>
            <div>
              <label className="block font-semibold mb-1">Staff Member *</label>
              <select required value={form.staff_id} onChange={(e) => setForm({ ...form, staff_id: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl">
                {staffList.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Category</label>
                <select value={form.doc_category} onChange={(e) => setForm({ ...form, doc_category: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl">
                  <option value="identity">Identity</option>
                  <option value="qualification">Qualification</option>
                  <option value="contract">Contract / Offer</option>
                  <option value="compliance">Police / Compliance</option>
                  <option value="medical">Medical</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Document Type *</label>
                <input required value={form.doc_type} onChange={(e) => setForm({ ...form, doc_type: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
              </div>
            </div>
            <div>
              <label className="block font-semibold mb-1">Document Title *</label>
              <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="block font-semibold mb-1">Masked Ref #</label><input value={form.document_number_masked} onChange={(e) => setForm({ ...form, document_number_masked: e.target.value })} placeholder="XXXX-1234" className="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div>
              <div><label className="block font-semibold mb-1">Expiry Date</label><input type="date" value={form.expiry_date} onChange={(e) => setForm({ ...form, expiry_date: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-xl" /></div>
            </div>
            <div>
              <label className="block font-semibold mb-1">Attach File (PDF/JPG/PNG, max 5MB)</label>
              <input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" onChange={handleFileChange} className="w-full text-[11px]" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setUploadOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-[#2158E0] text-white font-semibold cursor-pointer">
                {saving ? "Uploading..." : "Save Document"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
