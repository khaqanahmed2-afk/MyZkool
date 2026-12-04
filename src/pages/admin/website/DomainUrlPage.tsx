import React, { useState, useEffect, useCallback } from "react";
import {
  Globe,
  Link2,
  Copy,
  Check,
  RefreshCw,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
} from "lucide-react";
import { WebsiteHeader } from "./WebsiteHeader";
import { websiteApiRequest } from "../../../lib/websiteApi";
import { formatSchoolWebsiteUrl } from "../../../services/websiteService";
import type {
  SchoolWebsite,
  WebsiteDnsRecordInstruction,
  WebsiteDomainVerificationResult,
} from "../../../types/website";

interface DomainStateResponse {
  subdomain: string;
  customDomain: string | null;
  status: string;
  verificationToken: string | null;
  verifiedAt: string | null;
  lastCheckedAt: string | null;
  lastError: string | null;
  vercelConfigured: boolean;
  instructions: WebsiteDnsRecordInstruction[];
}

export default function DomainUrlPage() {
  const [website, setWebsite] = useState<SchoolWebsite | null>(null);
  const [domainInfo, setDomainInfo] = useState<DomainStateResponse | null>(null);
  const [customDomainInput, setCustomDomainInput] = useState("");
  const [verificationResult, setVerificationResult] = useState<WebsiteDomainVerificationResult | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const loadDomain = useCallback(async () => {
    setIsLoading(true);
    try {
      const [boot, dom] = await Promise.all([
        websiteApiRequest<{ website: SchoolWebsite }>("/bootstrap"),
        websiteApiRequest<DomainStateResponse>("/domain"),
      ]);
      setWebsite(boot.website);
      setDomainInfo(dom);
      setCustomDomainInput(dom.customDomain || "");
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to load domain settings." });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDomain();
  }, [loadDomain]);

  const handleCopy = (key: string, value: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleSaveCustomDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setFeedback(null);
    setVerificationResult(null);
    try {
      const clean = customDomainInput.trim() || null;
      await websiteApiRequest("/domain", {
        method: "PUT",
        body: { custom_domain: clean },
      });
      await loadDomain();
      setFeedback({
        type: "success",
        message: clean
          ? `Domain '${clean}' saved. Configure the DNS records below and run DNS Verification.`
          : "Custom domain disconnected cleanly.",
      });
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to update custom domain." });
    } finally {
      setIsSaving(false);
    }
  };

  const handleVerifyDns = async () => {
    setIsVerifying(true);
    setFeedback(null);
    try {
      const result = await websiteApiRequest<WebsiteDomainVerificationResult>("/domain/verify", {
        method: "POST",
      });
      setVerificationResult(result);
      await loadDomain();
      setFeedback({
        type: result.status === "verified" ? "success" : "error",
        message: result.message,
      });
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "DNS verification failed." });
    } finally {
      setIsVerifying(false);
    }
  };

  const subdomain = domainInfo?.subdomain || website?.subdomain || "";
  const defaultUrl = subdomain ? formatSchoolWebsiteUrl(subdomain) : "";

  return (
    <div className="space-y-6">
      <WebsiteHeader
        title="Domain & URL Management"
        description="Manage your default MyZkool subdomain, connect a branded custom school domain, and verify live DNS & SSL status."
        website={website}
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

      {isLoading ? (
        <div className="p-10 text-center text-sm text-slate-500">Loading domain configuration...</div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Default Subdomain Card */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-xs">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Globe className="w-4 h-4 text-blue-600" />
              Default MyZkool Address
            </div>
            <p className="text-xs text-slate-600">
              Your school&rsquo;s instant HTTPS web address is active automatically on MyZkool.
            </p>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
              <code className="text-xs font-mono text-slate-800 truncate">{defaultUrl}</code>
              <button
                type="button"
                onClick={() => handleCopy("subdomain", defaultUrl)}
                className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100"
              >
                {copiedKey === "subdomain" ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
            {subdomain && (
              <a
                href={`/s/${subdomain}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open School Website
              </a>
            )}
          </div>

          {/* Custom Domain & Real DNS Verification */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5 shadow-xs">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Link2 className="w-4 h-4 text-indigo-600" />
                Custom Branded Domain
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize ${
                  domainInfo?.status === "verified"
                    ? "bg-emerald-100 text-emerald-800"
                    : domainInfo?.status === "pending_verification"
                    ? "bg-amber-100 text-amber-800"
                    : "bg-slate-100 text-slate-700"
                }`}
              >
                Status: {(domainInfo?.status || "unconfigured").replace(/_/g, " ")}
              </span>
            </div>

            <form onSubmit={handleSaveCustomDomain} className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={customDomainInput}
                onChange={(e) => setCustomDomainInput(e.target.value)}
                placeholder="www.greenwoodschool.in"
                className="flex-1 px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                disabled={isSaving}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60"
              >
                {isSaving ? "Saving..." : "Save Domain"}
              </button>
            </form>

            {domainInfo?.customDomain && (
              <div className="space-y-4 pt-3 border-t border-slate-100">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="text-xs font-semibold text-slate-700">
                    Required DNS Records at Your Registrar
                  </div>
                  <button
                    type="button"
                    disabled={isVerifying}
                    onClick={handleVerifyDns}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isVerifying ? "animate-spin" : ""}`} />
                    {isVerifying ? "Checking DNS..." : "Verify DNS & SSL"}
                  </button>
                </div>

                <div className="space-y-2">
                  {domainInfo.instructions.map((rec, i) => (
                    <div
                      key={i}
                      className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div>
                          <span className="font-bold text-indigo-700">{rec.type}</span> • Host:{" "}
                          <code className="font-mono bg-white px-1.5 py-0.5 rounded border">{rec.host}</code>
                        </div>
                        <div className="text-slate-600">
                          Value: <code className="font-mono bg-white px-1.5 py-0.5 rounded border">{rec.value}</code>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy(`rec-${i}`, rec.value)}
                        className="px-2.5 py-1 border border-slate-300 rounded bg-white text-slate-700 hover:bg-slate-100 w-fit"
                      >
                        {copiedKey === `rec-${i}` ? "Copied" : "Copy Value"}
                      </button>
                    </div>
                  ))}
                </div>

                {verificationResult && (
                  <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 text-xs space-y-1">
                    <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-blue-600" />
                      Latest Live DNS Check ({new Date(verificationResult.checkedAt).toLocaleTimeString("en-IN")})
                    </div>
                    <div>CNAME/A Routing: {verificationResult.cnameVerified ? "Verified" : "Not detected yet"}</div>
                    <div>Ownership TXT Record: {verificationResult.txtVerified ? "Verified" : "Not detected yet"}</div>
                    <div>SSL Certificate Status: {verificationResult.sslStatus.replace(/_/g, " ")}</div>
                    {!verificationResult.vercelConfigured && (
                      <div className="text-amber-700 mt-1">
                        Note: Edge SSL auto-provisioning uses Vercel Domains API when VERCEL_API_TOKEN & VERCEL_PROJECT_ID are configured.
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
