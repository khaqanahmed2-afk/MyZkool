import React from "react";
import { Link } from "react-router-dom";
import {
  Mail,
  MessageSquare,
  MapPin,
  Instagram,
  Phone,
  Clock,
} from "lucide-react";
import type { LegalDocType } from "../../types/landing";
import { MyZkoolLogo } from "../common/MyZkoolLogo";
import { BUSINESS_LEGAL_INFO } from "../../data/businessInfo";

export interface FooterProps {
  onOpenLegal?: (doc: LegalDocType) => void;
}

export const Footer: React.FC<FooterProps> = () => {
  return (
    <footer className="bg-white border-t border-[#E2E8F0] pt-16 pb-12 text-[#475569]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-10 lg:gap-8 pb-12 border-b border-[#E2E8F0]">
          {/* Brand Column */}
          <div className="lg:col-span-2 space-y-4">
            <MyZkoolLogo size={42} showText={true} />

            <p className="text-sm text-[#475569] leading-relaxed max-w-sm">
              Cloud school ERP and website platform built for Indian K-12
              institutions.
            </p>

            <div className="text-xs text-[#475569] pt-1 space-y-1.5">
              <p className="font-medium text-[#0F172A]">
                Owned and operated by {BUSINESS_LEGAL_INFO.legalProprietor},{" "}
                {BUSINESS_LEGAL_INFO.businessStructure} (
                {BUSINESS_LEGAL_INFO.registration})
              </p>
              <div className="flex items-start gap-1.5">
                <MapPin
                  className="w-3.5 h-3.5 text-[#2563EB] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span>{BUSINESS_LEGAL_INFO.address}</span>
              </div>
            </div>
          </div>

          {/* Product & Solutions Column */}
          <div>
            <h2 className="font-heading font-bold text-sm text-[#0F172A] tracking-wider uppercase mb-4">
              Platform &amp; Company
            </h2>
            <ul className="space-y-2.5 text-sm">
              <li>
                <Link
                  to="/features"
                  className="hover:text-[#2563EB] transition-colors font-medium text-[#0F172A]"
                >
                  ERP Features &amp; Modules
                </Link>
              </li>
              <li>
                <Link
                  to="/school-website-builder"
                  className="hover:text-[#2563EB] transition-colors font-medium text-[#0F172A]"
                >
                  School Website Builder India
                </Link>
              </li>
              <li>
                <Link
                  to="/pricing"
                  className="hover:text-[#2563EB] transition-colors font-medium text-[#0F172A]"
                >
                  Pricing &amp; Plans
                </Link>
              </li>
              <li>
                <Link
                  to="/about"
                  className="hover:text-[#2563EB] transition-colors font-medium text-[#2563EB]"
                >
                  About MyZkool
                </Link>
              </li>
              <li>
                <Link
                  to="/contact"
                  className="hover:text-[#2563EB] transition-colors font-medium text-[#0F172A]"
                >
                  Contact &amp; Book Demo
                </Link>
              </li>
              <li>
                <a
                  href="/#fee-management"
                  className="hover:text-[#2563EB] transition-colors"
                >
                  School Fee Management
                </a>
              </li>
              <li>
                <a
                  href="/#students-admissions"
                  className="hover:text-[#2563EB] transition-colors"
                >
                  Students &amp; Admissions
                </a>
              </li>
              <li>
                <Link
                  to="/demo"
                  className="hover:text-[#2563EB] transition-colors font-medium text-[#0F172A]"
                >
                  Book a Free Demo
                </Link>
              </li>
              <li>
                <Link
                  to="/faq"
                  className="hover:text-[#2563EB] transition-colors font-medium text-[#0F172A]"
                >
                  Frequently Asked Questions
                </Link>
              </li>
              <li>
                <a
                  href="/#security-privacy"
                  className="hover:text-[#2563EB] transition-colors"
                >
                  Security &amp; Privacy
                </a>
              </li>
            </ul>
          </div>

          {/* Legal & Trust Column */}
          <div>
            <h2 className="font-heading font-bold text-sm text-[#0F172A] tracking-wider uppercase mb-4">
              Legal &amp; Trust
            </h2>
            <ul className="space-y-2.5 text-sm">
              <li>
                <Link
                  to="/privacy-policy"
                  className="hover:text-[#2563EB] transition-colors"
                >
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link
                  to="/terms-of-service"
                  className="hover:text-[#2563EB] transition-colors"
                >
                  Terms of Service
                </Link>
              </li>
              <li>
                <Link
                  to="/refund-policy"
                  className="hover:text-[#2563EB] transition-colors"
                >
                  Refund &amp; Cancellation
                </Link>
              </li>
              <li>
                <Link
                  to="/grievance-officer"
                  className="hover:text-[#2563EB] transition-colors"
                >
                  Grievance Redressal
                </Link>
              </li>
              <li>
                <a
                  href="/#roadmap"
                  className="hover:text-[#2563EB] transition-colors"
                >
                  Product Roadmap
                </a>
              </li>
              <li>
                <a
                  href="/#faq"
                  className="hover:text-[#2563EB] transition-colors"
                >
                  FAQ
                </a>
              </li>
            </ul>
          </div>

          {/* Contact Us Column */}
          <div>
            <h2 className="font-heading font-bold text-sm text-[#0F172A] tracking-wider uppercase mb-4">
              Contact Us
            </h2>
            <ul className="space-y-3 text-sm">
              <li className="flex items-start gap-2 text-xs text-[#475569]">
                <MapPin
                  className="w-4 h-4 text-[#64748B] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span>{BUSINESS_LEGAL_INFO.address}</span>
              </li>
              <li>
                <a
                  href={BUSINESS_LEGAL_INFO.emailHref}
                  className="inline-flex items-center gap-2 text-[#0F172A] hover:text-[#2563EB] transition-colors break-all"
                >
                  <Mail className="w-4 h-4 text-[#64748B] shrink-0" aria-hidden="true" />
                  <span>{BUSINESS_LEGAL_INFO.email}</span>
                </a>
              </li>
              <li>
                <a
                  href={BUSINESS_LEGAL_INFO.phoneHref}
                  className="inline-flex items-center gap-2 text-[#0F172A] hover:text-[#2563EB] transition-colors"
                  aria-label={`Call ${BUSINESS_LEGAL_INFO.phoneDisplay}`}
                >
                  <Phone className="w-4 h-4 text-[#64748B] shrink-0" aria-hidden="true" />
                  <span>{BUSINESS_LEGAL_INFO.phoneDisplay}</span>
                </a>
              </li>
              <li>
                <a
                  href="https://wa.me/919555954854?text=Hi%2C%20I%27d%20like%20to%20know%20more%20about%20MyZkool"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 text-emerald-700 font-semibold hover:text-emerald-800 transition-colors"
                  aria-label="WhatsApp Support (+91 95559 54854, opens in new tab)"
                >
                  <MessageSquare className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>WhatsApp Support</span>
                </a>
              </li>
              <li>
                <a
                  href="https://www.instagram.com/myzkool"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 text-[#BE185D] hover:text-[#9D174D] transition-colors font-medium"
                >
                  <Instagram className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>@myzkool</span>
                </a>
              </li>
              <li className="flex items-center gap-2 text-xs text-[#64748B]">
                <Clock className="w-3.5 h-3.5 text-[#64748B] shrink-0" aria-hidden="true" />
                <span>{BUSINESS_LEGAL_INFO.workingHoursShort}</span>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Line */}
        <div className="pt-8 flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-[#64748B]">
          <div className="flex flex-wrap items-center justify-center md:justify-start gap-x-2 gap-y-1 text-center md:text-left">
            <span>© 2026 MyZkool. All rights reserved.</span>
            <span>&bull;</span>
            <span>
              Owned and operated by {BUSINESS_LEGAL_INFO.legalProprietor}, Sole
              Proprietor.
            </span>
            <span>&bull;</span>
            <span>Made in India</span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4 text-[11px]">
            <Link to="/privacy-policy" className="hover:text-[#2563EB] hover:underline">
              Privacy Policy
            </Link>
            <span>&bull;</span>
            <Link to="/terms-of-service" className="hover:text-[#2563EB] hover:underline">
              Terms of Service
            </Link>
            <span>&bull;</span>
            <Link to="/refund-policy" className="hover:text-[#2563EB] hover:underline">
              Refund &amp; Cancellation
            </Link>
            <span>&bull;</span>
            <Link to="/grievance-officer" className="hover:text-[#2563EB] hover:underline">
              Grievance Officer
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
