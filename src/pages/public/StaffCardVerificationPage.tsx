import React, { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { ShieldCheck, ShieldAlert, Loader2, Building2, Briefcase, Hash } from "lucide-react";

export default function StaffCardVerificationPage() {
  const { token } = useParams<{ token: string }>();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    fetch(`/api/public/verify/staff/${encodeURIComponent(token)}`)
      .then((r) => r.json())
      .then(setData)
      .catch((err) => setData({ is_valid: false, error: err.message }))
      .finally(() => setLoading(false));
  }, [token]);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between p-4 sm:p-8 font-sans">
      <header className="max-w-md w-full mx-auto flex items-center justify-between py-2">
        <Link to="/" className="font-bold text-base text-slate-900">
          My<span className="text-[#2158E0]">Zkool</span>
        </Link>
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 bg-white px-2.5 py-1 rounded-full border border-slate-200">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" /> Staff ID Verification
        </span>
      </header>

      <main className="max-w-md w-full mx-auto my-8">
        {loading ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center">
            <Loader2 className="w-8 h-8 animate-spin text-[#2158E0] mx-auto mb-3" />
            <p className="text-xs text-slate-500">Verifying school staff credential...</p>
          </div>
        ) : !data || (!data.is_valid && !data.staff) ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center space-y-3 shadow-lg">
            <ShieldAlert className="w-10 h-10 text-rose-600 mx-auto" />
            <h1 className="text-lg font-bold text-slate-900">Invalid Verification Code</h1>
            <p className="text-xs text-slate-500">{data?.error || "Staff ID card not found."}</p>
          </div>
        ) : (
          <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xl">
            <div className={`p-5 text-white text-center ${data.is_valid ? "bg-emerald-600" : "bg-rose-600"}`}>
              <div className="text-sm font-bold uppercase tracking-wider">
                {data.is_valid ? "Verified Active School Staff" : `Card ${data.card_status || "Inactive"}`}
              </div>
              {data.revocation_reason && <p className="text-xs opacity-90 mt-1">{data.revocation_reason}</p>}
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="text-center">
                <h2 className="text-lg font-extrabold text-slate-900">{data.staff?.full_name}</h2>
                <p className="text-slate-600 font-semibold">{data.staff?.designation}</p>
              </div>
              <div className="space-y-2 bg-slate-50 p-4 rounded-2xl border border-slate-100">
                <div className="flex items-center gap-2"><Building2 className="w-4 h-4 text-slate-400" /> <strong>{data.school?.name}</strong></div>
                <div className="flex items-center gap-2"><Briefcase className="w-4 h-4 text-slate-400" /> Department: <strong>{data.staff?.department_name || "Faculty"}</strong></div>
                <div className="flex items-center gap-2"><Hash className="w-4 h-4 text-slate-400" /> Emp Code: <strong>{data.staff?.employee_code || "—"}</strong></div>
              </div>
            </div>
          </div>
        )}
      </main>

      <footer className="text-center text-[11px] text-slate-400">
        Powered by MyZkool School Identity Verification
      </footer>
    </div>
  );
}
