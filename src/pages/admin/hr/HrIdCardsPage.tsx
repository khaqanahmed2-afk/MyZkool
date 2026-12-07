import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Printer, CreditCard, ShieldAlert, CheckCircle2, Loader2, AlertCircle } from "lucide-react";
import { hrRequest } from "../../../lib/hrApi";
import type { HrStaffIdCard } from "../../../types/hr";
import { HrPageHeader } from "../../../components/admin/hr/HrPageHeader";

const THEMES: Record<string, { name: string; primary: string; accent: string }> = {
  modern_blue_yellow: { name: "Classic Royal Blue", primary: "#0F2C59", accent: "#FBBF24" },
  emerald_academy: { name: "Emerald Academy", primary: "#065F46", accent: "#34D399" },
  crimson_heritage: { name: "Crimson Heritage", primary: "#7F1D1D", accent: "#F59E0B" },
};

export default function HrIdCardsPage() {
  const [cards, setCards] = useState<HrStaffIdCard[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [qrDataUrls, setQrDataUrls] = useState<Record<string, string>>({});
  const [themeId, setThemeId] = useState("modern_blue_yellow");
  const [validUntil, setValidUntil] = useState("");
  const [loading, setLoading] = useState(true);
  const [issuing, setIssuing] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  async function loadCards() {
    setLoading(true);
    try {
      const list = await hrRequest<HrStaffIdCard[]>("/id-cards");
      setCards(list || []);
      const urls: Record<string, string> = {};
      await Promise.all(
        (list || [])
          .filter((c) => c.verification_url)
          .map(async (c) => {
            urls[c.staff_id] = await QRCode.toDataURL(c.verification_url, { width: 140, margin: 1 });
          })
      );
      setQrDataUrls(urls);
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadCards();
  }, []);

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleIssueSelected() {
    const staff_ids = selectedIds.size > 0 ? Array.from(selectedIds) : cards.map((c) => c.staff_id);
    if (staff_ids.length === 0) return;
    setIssuing(true);
    setMsg(null);
    try {
      const res = await hrRequest<{ issuedCount: number }>("/id-cards/issue", {
        method: "POST",
        body: { staff_ids, theme_id: themeId, valid_until: validUntil || null },
      });
      setMsg({ type: "ok", text: `Issued / refreshed CR80 QR ID cards for ${res.issuedCount} staff member(s).` });
      await loadCards();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    } finally {
      setIssuing(false);
    }
  }

  async function handleRevoke(card: HrStaffIdCard) {
    if (!card.id) return;
    const reason = prompt(`Revocation reason for ${card.full_name}:`, "Resigned / Card Lost");
    if (reason === null) return;
    try {
      await hrRequest(`/id-cards/${card.id}/status`, {
        method: "PUT",
        body: { card_status: "revoked", revocation_reason: reason },
      });
      loadCards();
    } catch (e: any) {
      setMsg({ type: "err", text: e.message });
    }
  }

  const theme = THEMES[themeId] || THEMES.modern_blue_yellow;

  return (
    <div className="max-w-7xl mx-auto pb-12">
      <div className="print:hidden">
        <HrPageHeader
          title="Staff ID Cards Studio (CR80 + QR)"
          subtitle="Generate printable CR80 staff ID cards with cryptographically signed QR verification tokens."
          breadcrumb="ID Cards"
          actions={
            <>
              <button onClick={handleIssueSelected} disabled={issuing} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2158E0] text-white text-xs font-semibold cursor-pointer">
                {issuing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CreditCard className="w-3.5 h-3.5" />}
                {selectedIds.size > 0 ? `Issue Selected (${selectedIds.size})` : "Issue All Active"}
              </button>
              <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold cursor-pointer">
                <Printer className="w-3.5 h-3.5" /> Print CR80 Sheet
              </button>
            </>
          }
        />

        {msg && (
          <div className={`mb-4 flex items-center gap-2 p-3 rounded-xl text-xs font-medium border ${msg.type === "ok" ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-rose-50 border-rose-200 text-rose-700"}`}>
            {msg.type === "ok" ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            <span>{msg.text}</span>
          </div>
        )}

        <div className="bg-white rounded-2xl border border-[#E6EAF3] p-4 mb-6 flex flex-wrap items-center gap-4 text-xs">
          <div>
            <label className="font-semibold mr-2">Card Theme:</label>
            <select value={themeId} onChange={(e) => setThemeId(e.target.value)} className="px-3 py-1.5 border border-slate-200 rounded-xl">
              {Object.entries(THEMES).map(([k, v]) => <option key={k} value={k}>{v.name}</option>)}
            </select>
          </div>
          <div>
            <label className="font-semibold mr-2">Valid Until:</label>
            <input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} className="px-3 py-1.5 border border-slate-200 rounded-xl" />
          </div>
          <button
            onClick={() => setSelectedIds(selectedIds.size === cards.length ? new Set() : new Set(cards.map((c) => c.staff_id)))}
            className="text-[#2158E0] font-semibold cursor-pointer"
          >
            {selectedIds.size === cards.length ? "Clear Selection" : "Select All Staff"}
          </button>
        </div>
      </div>

      {loading ? (
        <div className="p-12 text-center"><Loader2 className="w-6 h-6 animate-spin text-[#2158E0] mx-auto" /></div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 print:grid-cols-2 print:gap-4">
          {cards.map((c) => {
            const isSelected = selectedIds.has(c.staff_id);
            const isPrinted = selectedIds.size === 0 || isSelected;
            return (
              <div key={c.staff_id} className={`space-y-2 ${!isPrinted ? "print:hidden" : ""}`}>
                <div className="flex items-center justify-between text-xs print:hidden">
                  <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                    <input type="checkbox" checked={isSelected} onChange={() => toggleSelect(c.staff_id)} />
                    {c.full_name}
                  </label>
                  <div className="flex items-center gap-2">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${c.card_status === "active" ? "bg-emerald-50 text-emerald-700" : c.card_status === "revoked" ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-500"}`}>
                      {c.card_status}
                    </span>
                    {c.id && c.card_status === "active" && (
                      <button onClick={() => handleRevoke(c)} className="text-rose-500 hover:underline cursor-pointer" title="Revoke Card">
                        <ShieldAlert className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* CR80 Landscape Card (~85.6mm x 54mm ratio) */}
                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm break-inside-avoid" style={{ minHeight: 204 }}>
                  <div className="px-4 py-2.5 text-white flex items-center justify-between" style={{ backgroundColor: theme.primary }}>
                    <div className="flex items-center gap-2 min-w-0">
                      {c.school_logo_url && <img src={c.school_logo_url} alt="" className="w-7 h-7 rounded-md bg-white object-contain p-0.5" />}
                      <div className="truncate">
                        <div className="text-xs font-bold truncate">{c.school_name}</div>
                        <div className="text-[9px] opacity-85 truncate">{[c.school_city, c.school_state].filter(Boolean).join(", ")}</div>
                      </div>
                    </div>
                    <span className="text-[9px] font-bold uppercase px-2 py-0.5 rounded-full text-slate-900 shrink-0" style={{ backgroundColor: theme.accent }}>
                      STAFF ID
                    </span>
                  </div>

                  <div className="p-3.5 flex items-center justify-between gap-3 text-[11px]">
                    <div className="flex items-center gap-3 min-w-0">
                      {c.photo_url ? (
                        <img src={c.photo_url} alt={c.full_name} className="w-16 h-20 rounded-xl object-cover border border-slate-200 shrink-0" />
                      ) : (
                        <div className="w-16 h-20 rounded-xl bg-slate-100 text-slate-500 font-bold text-lg flex items-center justify-center shrink-0">
                          {(c.full_name?.[0] || "S").toUpperCase()}
                        </div>
                      )}
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-sm font-extrabold text-[#141A2E] truncate">{c.full_name}</div>
                        <div className="font-semibold text-[#2158E0] truncate">{c.designation || c.role}</div>
                        <div className="text-slate-500 truncate">{c.department_name || "General Faculty"}</div>
                        <div className="pt-1 font-mono text-[10px] text-slate-600">
                          Code: <strong>{c.employee_code || "—"}</strong>
                          {c.blood_group ? ` • BG: ${c.blood_group}` : ""}
                        </div>
                        {c.emergency_contact_phone && <div className="text-[10px] text-slate-500">Emergency: {c.emergency_contact_phone}</div>}
                      </div>
                    </div>

                    <div className="text-center shrink-0">
                      {qrDataUrls[c.staff_id] ? (
                        <img src={qrDataUrls[c.staff_id]} alt="QR Verify" className="w-16 h-16 border border-slate-200 rounded-lg" />
                      ) : (
                        <div className="w-16 h-16 rounded-lg border border-dashed border-slate-300 flex items-center justify-center text-[9px] text-slate-400">
                          Not Issued
                        </div>
                      )}
                      {c.card_number && <div className="text-[8px] font-mono text-slate-400 mt-0.5">{c.card_number}</div>}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
