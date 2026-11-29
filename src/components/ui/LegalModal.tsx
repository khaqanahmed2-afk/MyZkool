import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { X, Scale, ExternalLink } from "lucide-react";
import type { LegalDocType } from "../../types/landing";
import {
  PRIVACY_POLICY,
  TERMS_OF_SERVICE,
  REFUND_POLICY,
  GRIEVANCE_POLICY,
  BUSINESS_LEGAL_INFO,
  type LegalPolicyDocument,
} from "../../data/legalPolicies";

export type { LegalDocType };

export interface LegalModalProps {
  isOpen: boolean;
  initialDoc?: LegalDocType;
  onClose: () => void;
}

const DOC_MAP: Record<LegalDocType, LegalPolicyDocument> = {
  privacy: PRIVACY_POLICY,
  terms: TERMS_OF_SERVICE,
  refund: REFUND_POLICY,
  grievance: GRIEVANCE_POLICY,
};

export const LegalModal: React.FC<LegalModalProps> = ({
  isOpen,
  initialDoc = "privacy",
  onClose,
}) => {
  const [activeDoc, setActiveDoc] = useState<LegalDocType>(initialDoc);

  useEffect(() => {
    if (initialDoc) {
      setActiveDoc(initialDoc);
    }
  }, [initialDoc]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    if (isOpen) {
      window.addEventListener("keydown", handleKeyDown);
    }
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const currentPolicy = DOC_MAP[activeDoc];

  return (
    <dialog
      ref={(el) => {
        if (el && !el.open) {
          el.showModal();
          el.onclick = (e) => {
            if (e.target === el) onClose();
          };
        }
      }}
      className="fixed inset-0 z-50 m-0 p-4 w-full h-full max-w-none max-h-none border-0 bg-black/60 backdrop-blur-xs flex items-center justify-center backdrop:bg-transparent"
      aria-labelledby="legal-modal-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div
        className="bg-white w-full max-w-2xl rounded-3xl shadow-2xl border border-[#E6EAF3] overflow-hidden relative max-h-[88vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-5 bg-[#F8FAFC] border-b border-[#E6EAF3] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-[#2158E0] flex items-center justify-center shrink-0">
              <Scale className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h3
                id="legal-modal-title"
                className="text-base font-bold font-heading text-[#141A2E]"
              >
                Legal &amp; Trust Policies
              </h3>
              <p className="text-[11px] text-[#5B6478]">
                Effective Date: {currentPolicy.effectiveDate} • Sole Proprietor:{" "}
                {BUSINESS_LEGAL_INFO.legalProprietor}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full hover:bg-[#E2E8F0] text-[#5B6478] transition-colors cursor-pointer"
            aria-label="Close legal modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab switcher */}
        <div className="px-5 pt-3 bg-[#F8FAFC] border-b border-[#E6EAF3] flex gap-2 overflow-x-auto text-xs font-semibold">
          {(
            [
              { id: "privacy", label: "Privacy Policy" },
              { id: "terms", label: "Terms of Service" },
              { id: "refund", label: "Refund & Cancellation" },
              { id: "grievance", label: "Grievance Redressal" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveDoc(tab.id)}
              className={`py-2 px-3 rounded-t-lg transition-colors whitespace-nowrap cursor-pointer ${
                activeDoc === tab.id
                  ? "bg-white text-[#2158E0] border-t border-x border-[#E6EAF3] -mb-px"
                  : "text-[#5B6478] hover:text-[#141A2E]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Scrollable Document Content */}
        <div className="p-6 overflow-y-auto space-y-5 text-xs sm:text-sm text-[#475569] leading-relaxed">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E6EAF3]">
            <div>
              <h4 className="font-bold text-[#141A2E] text-base">
                {currentPolicy.title}
              </h4>
              <p className="text-xs text-[#5B6478]">
                Effective Date: {currentPolicy.effectiveDate} • Last Updated:{" "}
                {currentPolicy.lastUpdated}
              </p>
            </div>
            <Link
              to={currentPolicy.route}
              onClick={onClose}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2158E0] hover:underline"
            >
              <span>Open Full Page</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          {currentPolicy.sections.map((section) => (
            <div key={section.id} className="space-y-2">
              <h5 className="font-bold text-[#141A2E] text-sm">
                {section.heading}
              </h5>
              {section.paragraphs?.map((p, idx) => (
                <p key={idx}>{p}</p>
              ))}
              {section.bullets && (
                <ul className="list-disc pl-5 space-y-1">
                  {section.bullets.map((b, bIdx) => (
                    <li key={bIdx}>{b}</li>
                  ))}
                </ul>
              )}
              {section.subsections?.map((sub) => (
                <div key={sub.id} className="pl-3 border-l-2 border-[#D8E4F8] space-y-1.5 mt-2">
                  <h6 className="font-semibold text-[#141A2E] text-xs sm:text-sm">
                    {sub.heading}
                  </h6>
                  {sub.paragraphs?.map((p, pIdx) => (
                    <p key={pIdx}>{p}</p>
                  ))}
                  {sub.bullets && (
                    <ul className="list-disc pl-5 space-y-1">
                      {sub.bullets.map((b, bIdx) => (
                        <li key={bIdx}>{b}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
              {section.contactCard && (
                <div className="p-4 bg-[#F8FAFF] border border-[#E6EAF3] rounded-2xl space-y-1.5 text-xs text-[#141A2E]">
                  <div>
                    <strong>Name:</strong> {BUSINESS_LEGAL_INFO.grievanceOfficer} (
                    {BUSINESS_LEGAL_INFO.grievanceDesignation})
                  </div>
                  <div>
                    <strong>Business:</strong> {BUSINESS_LEGAL_INFO.businessName} (
                    {BUSINESS_LEGAL_INFO.businessStructure},{" "}
                    {BUSINESS_LEGAL_INFO.registration})
                  </div>
                  <div>
                    <strong>Address:</strong> {BUSINESS_LEGAL_INFO.address}
                  </div>
                  <div>
                    <strong>Email:</strong>{" "}
                    <a
                      href={BUSINESS_LEGAL_INFO.emailHref}
                      className="text-[#2158E0] font-semibold underline"
                    >
                      {BUSINESS_LEGAL_INFO.email}
                    </a>
                  </div>
                  <div>
                    <strong>Phone:</strong>{" "}
                    <a
                      href={BUSINESS_LEGAL_INFO.phoneHref}
                      className="text-[#2158E0] font-semibold underline"
                    >
                      {BUSINESS_LEGAL_INFO.phoneDisplay}
                    </a>
                  </div>
                  <div>
                    <strong>Hours:</strong> {BUSINESS_LEGAL_INFO.workingDays},{" "}
                    {BUSINESS_LEGAL_INFO.workingHours} (Weekly Holiday:{" "}
                    {BUSINESS_LEGAL_INFO.weeklyHoliday})
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="p-4 bg-[#F8FAFC] border-t border-[#E6EAF3] flex items-center justify-between gap-3">
          <span className="text-[11px] text-[#5B6478]">
            © 2026 MyZkool. Owned and operated by {BUSINESS_LEGAL_INFO.legalProprietor}.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-full bg-[#2158E0] hover:bg-[#1a4ec4] text-white text-xs font-semibold cursor-pointer transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </dialog>
  );
};

export default LegalModal;
