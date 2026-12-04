import React, { useState, useEffect, useCallback, useMemo } from "react";
import QRCode from "qrcode";
import {
  IdCard,
  Sparkles,
  Printer,
  CheckCircle2,
  AlertCircle,
  Ban,
  Send,
  Settings,
  X,
} from "lucide-react";
import { academicsRequest } from "../../../lib/academicsApi";
import { examinationsRequest } from "../../../lib/examinationsApi";
import { ExaminationsNavHeader } from "../../../components/admin/examinations/ExaminationsNavHeader";
import type { AcademicSessionRecord, AcademicClassRecord } from "../../../types/academics";
import type {
  ExamRecord,
  ExamRoomRecord,
  AdmitCardTemplateRecord,
  ExamAdmitCardRecord,
  ExamScheduleEntryRecord,
} from "../../../types/examinations";

export default function AdmitCardsPage() {
  const [sessions, setSessions] = useState<AcademicSessionRecord[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [exams, setExams] = useState<ExamRecord[]>([]);
  const [selectedExamId, setSelectedExamId] = useState("");
  const [classes, setClasses] = useState<AcademicClassRecord[]>([]);
  const [selectedClassId, setSelectedClassId] = useState("");

  const [admitCards, setAdmitCards] = useState<ExamAdmitCardRecord[]>([]);
  const [schedule, setSchedule] = useState<ExamScheduleEntryRecord[]>([]);
  const [rooms, setRooms] = useState<ExamRoomRecord[]>([]);
  const [selectedRoomId, setSelectedRoomId] = useState("");
  const [templates, setTemplates] = useState<AdmitCardTemplateRecord[]>([]);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [tplName, setTplName] = useState("Standard Hall Ticket");
  const [tplShowPhoto, setTplShowPhoto] = useState(true);
  const [tplShowQr, setTplShowQr] = useState(true);
  const [tplShowInstructions, setTplShowInstructions] = useState(true);
  const [tplInstructionsText, setTplInstructionsText] = useState(
    "1. Bring this admit card to every examination paper.\n2. Report 15 minutes before scheduled start time."
  );
  const [tplHeaderNote, setTplHeaderNote] = useState("");
  const [tplFooterNote, setTplFooterNote] = useState("");
  const [qrMap, setQrMap] = useState<Record<string, string>>({});

  const [rollPrefix, setRollPrefix] = useState("EX");
  const [startNumber, setStartNumber] = useState(1001);
  const [printCardId, setPrintCardId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToastMsg = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const loadSessions = useCallback(async () => {
    try {
      const list = await academicsRequest<AcademicSessionRecord[]>("/sessions");
      setSessions(list);
      const cur = list.find((s) => s.is_current || s.status === "active") || list[0];
      if (cur) setSelectedSessionId(cur.id);
      else setLoading(false);
    } catch (err: any) {
      setError(err.message || "Failed to load sessions.");
      setLoading(false);
    }
  }, []);

  const loadExamCards = useCallback(async (exId: string, clsId?: string) => {
    if (!exId) {
      setAdmitCards([]);
      setSchedule([]);
      return;
    }
    try {
      const q = new URLSearchParams({ examId: exId });
      if (clsId) q.set("classId", clsId);
      const [cards, sched] = await Promise.all([
        examinationsRequest<ExamAdmitCardRecord[]>(`/admit-cards?${q.toString()}`),
        examinationsRequest<ExamScheduleEntryRecord[]>(`/schedule?examId=${encodeURIComponent(exId)}`),
      ]);
      setAdmitCards(cards);
      setSchedule(sched);

      // Generate QR data URLs cleanly
      const entries = await Promise.all(
        cards.map(async (c) => {
          const url = await QRCode.toDataURL(
            JSON.stringify({ exam_id: exId, roll: c.roll_number, code: c.verification_code }),
            { width: 96, margin: 1 }
          ).catch(() => "");
          return [c.id, url] as const;
        })
      );
      setQrMap(Object.fromEntries(entries));
    } catch (err: any) {
      setError(err.message || "Failed to load admit cards.");
    }
  }, []);

  const loadWorkspace = useCallback(
    async (ayId: string) => {
      if (!ayId) return;
      setLoading(true);
      setError(null);
      try {
        const [clsList, exList, rList, tplList] = await Promise.all([
          academicsRequest<AcademicClassRecord[]>(`/classes?academicYearId=${encodeURIComponent(ayId)}`),
          examinationsRequest<ExamRecord[]>(`/exams?academicYearId=${encodeURIComponent(ayId)}`),
          examinationsRequest<ExamRoomRecord[]>("/rooms"),
          examinationsRequest<AdmitCardTemplateRecord[]>("/admit-cards/templates"),
        ]);
        setClasses(clsList);
        setExams(exList);
        setRooms(rList);
        setTemplates(tplList);
        if (tplList[0]) {
          setTplName(tplList[0].name);
          setTplShowPhoto(tplList[0].show_photo);
          setTplShowQr(tplList[0].show_qr);
          setTplShowInstructions(tplList[0].show_instructions);
          setTplInstructionsText(tplList[0].instructions_text || "");
          setTplHeaderNote(tplList[0].header_note || "");
          setTplFooterNote(tplList[0].footer_note || "");
        }
        const exId = selectedExamId && exList.some((x) => x.id === selectedExamId) ? selectedExamId : exList[0]?.id || "";
        setSelectedExamId(exId);
        if (exId) await loadExamCards(exId, selectedClassId || undefined);
      } catch (err: any) {
        setError(err.message || "Failed to load admit cards workspace.");
      } finally {
        setLoading(false);
      }
    },
    [selectedExamId, selectedClassId, loadExamCards]
  );

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (selectedSessionId) loadWorkspace(selectedSessionId);
  }, [selectedSessionId]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExamId) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await examinationsRequest<{ generated: number }>("/admit-cards/generate", {
        method: "POST",
        body: {
          exam_id: selectedExamId,
          roll_prefix: rollPrefix.trim(),
          start_number: startNumber,
          class_id: selectedClassId || null,
          room_id: selectedRoomId || null,
          template_id: templates[0]?.id || null,
        },
      });
      showToastMsg(`Generated ${res.generated} admit cards and unique exam roll numbers.`);
      await loadExamCards(selectedExamId, selectedClassId || undefined);
    } catch (err: any) {
      setError(err.message || "Failed to generate admit cards.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (cardId: string, status: "issued" | "withheld" | "revoked") => {
    setSubmitting(true);
    try {
      await examinationsRequest(`/admit-cards/${cardId}/status`, {
        method: "PATCH",
        body: { status },
      });
      showToastMsg(`Admit card updated to ${status}.`);
      await loadExamCards(selectedExamId, selectedClassId || undefined);
    } catch (err: any) {
      setError(err.message || "Failed to update admit card status.");
    } finally {
      setSubmitting(false);
    }
  };

  const currentExam = useMemo(() => exams.find((x) => x.id === selectedExamId) || null, [exams, selectedExamId]);
  const printableCards = useMemo(
    () =>
      printCardId
        ? admitCards.filter((c) => c.id === printCardId)
        : admitCards.filter((c) => c.status === "generated" || c.status === "issued"),
    [admitCards, printCardId]
  );

  return (
    <div className="space-y-6 pb-12">
      <div className="print:hidden">
        <ExaminationsNavHeader
          title="Admit Cards & Roll Numbers"
          subtitle="Generate unique exam roll numbers, issue or withhold admit cards, and print A4 hall tickets with date sheets."
          sessions={sessions}
          selectedSessionId={selectedSessionId}
          onSessionChange={(id) => setSelectedSessionId(id)}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowTemplateModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#141A2E] bg-white border border-[#E6EAF3] rounded-xl hover:bg-[#F8FAFC]"
              >
                <Settings className="w-3.5 h-3.5" />
                Template
              </button>
              <button
                type="button"
                disabled={printableCards.length === 0}
                onClick={() => {
                  setPrintCardId(null);
                  setTimeout(() => window.print(), 100);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#2158E0] rounded-xl hover:bg-blue-700 disabled:opacity-50"
              >
                <Printer className="w-3.5 h-3.5" />
                Print All Eligible ({admitCards.filter((c) => c.status !== "withheld" && c.status !== "revoked").length})
              </button>
            </div>
          }
        />
      </div>

      {toast && (
        <div className="print:hidden flex items-center gap-2 px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-medium">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {error && (
        <div className="print:hidden flex items-center justify-between gap-2 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-medium">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* GENERATOR CONTROLS */}
      <form
        onSubmit={handleGenerate}
        className="print:hidden bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
      >
        <div>
          <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">Examination</label>
          <select
            value={selectedExamId}
            onChange={(e) => {
              setSelectedExamId(e.target.value);
              loadExamCards(e.target.value, selectedClassId || undefined);
            }}
            className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC]"
          >
            {exams.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">Class Filter</label>
          <select
            value={selectedClassId}
            onChange={(e) => {
              setSelectedClassId(e.target.value);
              loadExamCards(selectedExamId, e.target.value || undefined);
            }}
            className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC]"
          >
            <option value="">All Exam Classes</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">Roll Prefix</label>
          <input
            type="text"
            value={rollPrefix}
            onChange={(e) => setRollPrefix(e.target.value)}
            placeholder="EX"
            className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">Start Sequence</label>
          <input
            type="number"
            min={1}
            value={startNumber}
            onChange={(e) => setStartNumber(Number(e.target.value))}
            className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold uppercase text-[#5B6478] mb-1">Exam Hall (Opt.)</label>
          <select
            value={selectedRoomId}
            onChange={(e) => setSelectedRoomId(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl bg-[#F8FAFC]"
          >
            <option value="">Unassigned</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} (Cap {r.capacity})
              </option>
            ))}
          </select>
        </div>

        <button
          type="submit"
          disabled={submitting || !selectedExamId}
          className="inline-flex items-center justify-center gap-1.5 py-2.5 px-4 text-sm font-semibold text-white bg-[#1FAE7A] rounded-xl hover:bg-emerald-700 disabled:opacity-50"
        >
          <Sparkles className="w-4 h-4" />
          Generate Roll & Cards
        </button>
      </form>

      {/* SCREEN TABLE */}
      <div className="print:hidden bg-white rounded-2xl border border-[#E6EAF3] p-5 shadow-sm overflow-x-auto">
        <div className="flex items-center gap-2 mb-4">
          <IdCard className="w-4 h-4 text-[#2158E0]" />
          <h2 className="text-base font-bold text-[#141A2E]">Generated Admit Cards ({admitCards.length})</h2>
        </div>

        {loading ? (
          <p className="text-sm text-[#5B6478] py-8 text-center">Loading admit cards...</p>
        ) : admitCards.length === 0 ? (
          <p className="text-sm text-[#5B6478] py-8 text-center">
            No admit cards generated yet. Click Generate Roll & Cards above.
          </p>
        ) : (
          <table className="w-full text-left border-collapse min-w-[680px]">
            <thead>
              <tr className="border-b border-[#E6EAF3] text-xs uppercase text-[#5B6478]">
                <th className="py-2.5 px-3">Exam Roll No</th>
                <th className="py-2.5 px-3">Student</th>
                <th className="py-2.5 px-3">Class & Section</th>
                <th className="py-2.5 px-3">Verify Code</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6EAF3] text-sm">
              {admitCards.map((c) => (
                <tr key={c.id}>
                  <td className="py-2.5 px-3 font-bold text-[#2158E0]">{c.roll_number}</td>
                  <td className="py-2.5 px-3 font-semibold text-[#141A2E]">
                    {c.student_name}
                    <span className="block text-[11px] font-normal text-[#5B6478]">Adm: {c.admission_no}</span>
                  </td>
                  <td className="py-2.5 px-3">
                    {c.class_name} {c.section_name ? `- ${c.section_name}` : ""}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-xs text-[#5B6478]">{c.verification_code}</td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-semibold capitalize ${
                        c.status === "issued"
                          ? "bg-emerald-50 text-emerald-700"
                          : c.status === "withheld" || c.status === "revoked"
                          ? "bg-red-50 text-red-700"
                          : "bg-blue-50 text-[#2158E0]"
                      }`}
                    >
                      {c.status}
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleStatusChange(c.id, "issued")}
                        className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg"
                        title="Mark Issued"
                      >
                        <Send className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStatusChange(c.id, "withheld")}
                        className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg"
                        title="Withhold Admit Card"
                      >
                        <Ban className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={c.status === "withheld" || c.status === "revoked"}
                        onClick={() => {
                          setPrintCardId(c.id);
                          setTimeout(() => window.print(), 100);
                        }}
                        className="p-1.5 text-[#2158E0] hover:bg-blue-50 rounded-lg disabled:opacity-40"
                        title="Print Single Admit Card"
                      >
                        <Printer className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* PRINT-ONLY A4 ADMIT CARDS */}
      <div className="hidden print:block space-y-6">
        {printableCards.map((c) => {
          const classSched = schedule.filter((s) => !c.class_id || s.class_id === c.class_id);
          return (
            <div key={c.id} className="border-2 border-slate-800 p-6 rounded-lg break-after-page bg-white text-slate-900">
              <div className="flex items-start justify-between border-b-2 border-slate-300 pb-3 mb-4">
                <div>
                  <h1 className="text-xl font-bold uppercase tracking-wide">Examination Admit Card</h1>
                  <p className="text-sm font-semibold text-slate-700">{currentExam?.name || "Examination"}</p>
                  {tplHeaderNote && <p className="text-xs text-slate-600 mt-0.5">{tplHeaderNote}</p>}
                </div>
                <div className="flex items-center gap-3">
                  {tplShowPhoto && c.photo_url && (
                    <img src={c.photo_url} alt={c.student_name} className="w-16 h-16 object-cover border border-slate-300" />
                  )}
                  {tplShowQr && qrMap[c.id] && <img src={qrMap[c.id]} alt="Verification QR" className="w-16 h-16" />}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-sm mb-4">
                <p>
                  <strong>Roll Number:</strong> {c.roll_number}
                </p>
                <p>
                  <strong>Admission No:</strong> {c.admission_no}
                </p>
                <p>
                  <strong>Student Name:</strong> {c.student_name}
                </p>
                <p>
                  <strong>Class / Section:</strong> {c.class_name} {c.section_name ? `- ${c.section_name}` : ""}
                </p>
                {c.father_name && (
                  <p>
                    <strong>Father Name:</strong> {c.father_name}
                  </p>
                )}
                {(c.room_name || c.seat_number) && (
                  <p>
                    <strong>Exam Hall / Seat:</strong> {c.room_name || "TBD"} {c.seat_number ? `(${c.seat_number})` : ""}
                  </p>
                )}
                <p>
                  <strong>Verification Code:</strong> {c.verification_code}
                </p>
              </div>

              {classSched.length > 0 && (
                <table className="w-full text-xs border-collapse border border-slate-400 mb-6">
                  <thead>
                    <tr className="bg-slate-100">
                      <th className="border border-slate-400 p-1.5 text-left">Date</th>
                      <th className="border border-slate-400 p-1.5 text-left">Time</th>
                      <th className="border border-slate-400 p-1.5 text-left">Subject</th>
                    </tr>
                  </thead>
                  <tbody>
                    {classSched.map((s) => (
                      <tr key={s.id}>
                        <td className="border border-slate-400 p-1.5">{s.exam_date}</td>
                        <td className="border border-slate-400 p-1.5">
                          {s.start_time.slice(0, 5)} – {s.end_time.slice(0, 5)}
                        </td>
                        <td className="border border-slate-400 p-1.5 font-semibold">{s.subject_name}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {tplShowInstructions && tplInstructionsText && (
                <div className="text-[11px] border border-slate-300 bg-slate-50 p-2.5 mb-4 whitespace-pre-line">
                  <strong>Instructions:</strong>
                  {"\n"}
                  {tplInstructionsText}
                </div>
              )}

              <div className="flex justify-between pt-8 text-xs font-semibold">
                <span>Student Signature</span>
                <span>Class Teacher</span>
                <span>Controller of Examinations</span>
              </div>
              {tplFooterNote && <p className="text-[10px] text-slate-500 mt-3 text-center">{tplFooterNote}</p>}
            </div>
          );
        })}
      </div>

      {/* ADMIT CARD TEMPLATE MODAL */}
      {showTemplateModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-2xl border border-[#E6EAF3] max-w-md w-full p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#141A2E]">Admit Card Template Settings</h3>
              <button type="button" onClick={() => setShowTemplateModal(false)}>
                <X className="w-5 h-5 text-[#5B6478]" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setSubmitting(true);
                try {
                  await examinationsRequest("/admit-cards/templates", {
                    method: "PUT",
                    body: {
                      id: templates[0]?.id,
                      name: tplName,
                      show_photo: tplShowPhoto,
                      show_qr: tplShowQr,
                      show_instructions: tplShowInstructions,
                      instructions_text: tplInstructionsText || null,
                      header_note: tplHeaderNote || null,
                      footer_note: tplFooterNote || null,
                      is_default: true,
                    },
                  });
                  setShowTemplateModal(false);
                  showToastMsg("Admit card template saved.");
                  await loadWorkspace(selectedSessionId);
                } catch (err: any) {
                  setError(err.message || "Failed to save template.");
                } finally {
                  setSubmitting(false);
                }
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-xs font-semibold text-[#5B6478] mb-1">Template Name</label>
                <input
                  type="text"
                  required
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                />
              </div>
              <div className="flex flex-wrap gap-4 text-xs font-medium">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={tplShowPhoto} onChange={(e) => setTplShowPhoto(e.target.checked)} />
                  Show Photo
                </label>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={tplShowQr} onChange={(e) => setTplShowQr(e.target.checked)} />
                  Show QR Code
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={tplShowInstructions}
                    onChange={(e) => setTplShowInstructions(e.target.checked)}
                  />
                  Show Instructions
                </label>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5B6478] mb-1">Header Sub-note</label>
                <input
                  type="text"
                  value={tplHeaderNote}
                  onChange={(e) => setTplHeaderNote(e.target.value)}
                  placeholder="Optional school motto or affiliation"
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5B6478] mb-1">Exam Instructions</label>
                <textarea
                  rows={3}
                  value={tplInstructionsText}
                  onChange={(e) => setTplInstructionsText(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5B6478] mb-1">Footer Note</label>
                <input
                  type="text"
                  value={tplFooterNote}
                  onChange={(e) => setTplFooterNote(e.target.value)}
                  placeholder="Optional verification note"
                  className="w-full px-3 py-2 text-sm border border-[#E6EAF3] rounded-xl"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowTemplateModal(false)} className="px-3 py-2 text-xs text-[#5B6478]">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#2158E0] rounded-xl"
                >
                  Save Template
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
