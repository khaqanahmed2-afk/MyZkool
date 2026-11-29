import React, { useState, useRef } from "react";
import { Link } from "react-router-dom";
import {
  Mail,
  Phone,
  MessageSquare,
  MapPin,
  Clock,
  Send,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
} from "lucide-react";
import { BUSINESS_LEGAL_INFO } from "../../data/businessInfo";
import { Reveal } from "../common/Reveal";

export const ContactSection: React.FC = () => {
  const [name, setName] = useState("");
  const [schoolName, setSchoolName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [consent, setConsent] = useState(true);
  const [status, setStatus] = useState<"idle" | "submitting" | "success" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");
  const isSubmittingRef = useRef(false);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmittingRef.current || status === "submitting") return;

    if (name.trim().length < 2) {
      setErrorMessage("Please enter your full name.");
      return;
    }
    const cleanPhone = phone.replace(/\D/g, "");
    const normalizedPhone =
      cleanPhone.length === 12 && cleanPhone.startsWith("91")
        ? cleanPhone.slice(2)
        : cleanPhone;
    if (normalizedPhone.length < 10) {
      setErrorMessage("Please enter a valid 10-digit WhatsApp or mobile number.");
      return;
    }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErrorMessage("Please enter a valid email address or leave it blank.");
      return;
    }
    if (message.trim().length < 5) {
      setErrorMessage("Please share a short message about your school requirements.");
      return;
    }
    if (!consent) {
      setErrorMessage("Please accept contact consent before submitting.");
      return;
    }

    setErrorMessage("");
    isSubmittingRef.current = true;
    setStatus("submitting");

    const formData = new FormData(e.currentTarget);
    formData.append("access_key", "00db5821-a619-418f-bc9f-480cd6782d9f");
    formData.append("subject", `Contact Sales Inquiry: ${schoolName.trim() || name.trim()}`);
    formData.append("from_name", "MyZkool Contact Section");

    try {
      const response = await fetch("https://api.web3forms.com/submit", {
        method: "POST",
        headers: { Accept: "application/json" },
        body: formData,
      });
      if (!response.ok) {
        throw new Error(`Request failed (${response.status})`);
      }
      const data = await response.json();
      if (data.success) {
        setStatus("success");
      } else {
        setStatus("error");
        setErrorMessage(data.message || "Could not submit your inquiry right now.");
      }
    } catch {
      setStatus("error");
      setErrorMessage("Network error while sending inquiry.");
    } finally {
      isSubmittingRef.current = false;
    }
  };

  const resetForm = () => {
    setStatus("idle");
    setName("");
    setSchoolName("");
    setPhone("");
    setEmail("");
    setMessage("");
    setErrorMessage("");
  };

  return (
    <section
      id="contact"
      className="py-16 md:py-24 bg-white border-b border-[#E2E8F0] scroll-mt-20"
      aria-label="Contact Sales and Support"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="max-w-3xl mx-auto text-center mb-12">
            <div className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-[#1D4ED8] text-xs font-bold tracking-wider uppercase mb-3.5">
              Contact &amp; Sales
            </div>
            <h2 className="text-3xl sm:text-4xl font-bold font-heading text-[#0F172A] tracking-tight">
              Speak Directly With Our Onboarding &amp; Sales Team
            </h2>
            <p className="mt-3 text-base text-[#475569]">
              Have questions about Custom multi-branch pricing, Excel data
              migration, or a guided product demo? Reach out below.
            </p>
          </div>
        </Reveal>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: Official Contact Details */}
          <div className="lg:col-span-5 rounded-3xl border border-[#E2E8F0] bg-[#F8FAFC] p-6 sm:p-8 space-y-6">
            <div>
              <h3 className="text-lg font-bold font-heading text-[#0F172A]">
                Direct Channels
              </h3>
              <p className="text-xs sm:text-sm text-[#475569] mt-1">
                Operated by {BUSINESS_LEGAL_INFO.legalProprietor} ({BUSINESS_LEGAL_INFO.businessStructure}, {BUSINESS_LEGAL_INFO.registration}).
              </p>
            </div>

            <div className="space-y-4 text-sm">
              <a
                href={BUSINESS_LEGAL_INFO.phoneHref}
                className="flex items-start gap-3 p-3.5 rounded-2xl bg-white border border-[#E2E8F0] hover:border-[#2563EB]/40 transition-colors"
              >
                <Phone className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <div className="text-xs font-bold text-[#0F172A]">Phone</div>
                  <div className="text-xs text-[#475569]">{BUSINESS_LEGAL_INFO.phoneDisplay}</div>
                </div>
              </a>

              <a
                href="https://wa.me/919555954854?text=Hi%2C%20I%20would%20like%20to%20discuss%20MyZkool%20for%20our%20school."
                target="_blank"
                rel="noreferrer"
                className="flex items-start gap-3 p-3.5 rounded-2xl bg-white border border-[#E2E8F0] hover:border-emerald-300 transition-colors"
              >
                <MessageSquare className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <div className="text-xs font-bold text-[#0F172A]">WhatsApp Sales &amp; Support</div>
                  <div className="text-xs text-emerald-700 font-medium">Chat on +91 95559 54854</div>
                </div>
              </a>

              <a
                href={BUSINESS_LEGAL_INFO.emailHref}
                className="flex items-start gap-3 p-3.5 rounded-2xl bg-white border border-[#E2E8F0] hover:border-[#2563EB]/40 transition-colors"
              >
                <Mail className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#0F172A]">Official Email</div>
                  <div className="text-xs text-[#475569] break-all">{BUSINESS_LEGAL_INFO.email}</div>
                </div>
              </a>

              <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-white border border-[#E2E8F0]">
                <MapPin className="w-4 h-4 text-[#64748B] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <div className="text-xs font-bold text-[#0F172A]">Registered Office</div>
                  <div className="text-xs text-[#475569]">{BUSINESS_LEGAL_INFO.address}</div>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-white border border-[#E2E8F0]">
                <Clock className="w-4 h-4 text-[#64748B] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <div className="text-xs font-bold text-[#0F172A]">Working Hours</div>
                  <div className="text-xs text-[#475569]">
                    {BUSINESS_LEGAL_INFO.workingDays}, {BUSINESS_LEGAL_INFO.workingHours} (Closed {BUSINESS_LEGAL_INFO.weeklyHoliday})
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Inline Contact Sales Form */}
          <div className="lg:col-span-7 rounded-3xl border border-[#E2E8F0] bg-white p-6 sm:p-8 shadow-sm">
            {status === "success" ? (
              <div className="py-10 text-center space-y-4">
                <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-7 h-7" aria-hidden="true" />
                </div>
                <h3 className="text-xl font-bold font-heading text-[#0F172A]">
                  Message Sent Successfully
                </h3>
                <p className="text-sm text-[#475569] max-w-md mx-auto">
                  Thank you, {name}. Our team will respond during working hours (Sat–Thu, 10 AM–6 PM IST) via WhatsApp or email.
                </p>
                <button
                  type="button"
                  onClick={resetForm}
                  className="px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer transition-colors"
                >
                  Send Another Inquiry
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                <input type="hidden" name="botcheck" style={{ display: "none" }} />

                <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#F1F5F9]">
                  <h3 className="text-base sm:text-lg font-bold font-heading text-[#0F172A]">
                    Send a Message to Sales &amp; Support
                  </h3>
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#64748B]">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                    <span>Protected Form</span>
                  </span>
                </div>

                {errorMessage && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{errorMessage}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="contact-name" className="block text-xs font-bold text-[#0F172A] mb-1">
                      Your Name *
                    </label>
                    <input
                      id="contact-name"
                      type="text"
                      name="name"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Principal / Administrator Name"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD5E1] focus:border-[#2563EB] focus:ring-1 focus:ring-[#2563EB] text-sm text-[#0F172A] outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="contact-school" className="block text-xs font-bold text-[#0F172A] mb-1">
                      School / Institution Name
                    </label>
                    <input
                      id="contact-school"
                      type="text"
                      name="school_name"
                      value={schoolName}
                      onChange={(e) => setSchoolName(e.target.value)}
                      placeholder="e.g. Modern Public Academy"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD5E1] focus:border-[#2563EB] focus:ring-1 focus:ring-[#2563EB] text-sm text-[#0F172A] outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="contact-phone" className="block text-xs font-bold text-[#0F172A] mb-1">
                      WhatsApp / Mobile Number *
                    </label>
                    <input
                      id="contact-phone"
                      type="tel"
                      name="phone"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 95559 54854"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD5E1] focus:border-[#2563EB] focus:ring-1 focus:ring-[#2563EB] text-sm text-[#0F172A] outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="contact-email" className="block text-xs font-bold text-[#0F172A] mb-1">
                      Email Address (Optional)
                    </label>
                    <input
                      id="contact-email"
                      type="email"
                      name="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="principal@school.edu.in"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD5E1] focus:border-[#2563EB] focus:ring-1 focus:ring-[#2563EB] text-sm text-[#0F172A] outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="contact-message" className="block text-xs font-bold text-[#0F172A] mb-1">
                    How can we help your school? *
                  </label>
                  <textarea
                    id="contact-message"
                    name="message"
                    rows={3}
                    required
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Share your student strength, modules of interest, or questions about migration and pricing..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD5E1] focus:border-[#2563EB] focus:ring-1 focus:ring-[#2563EB] text-sm text-[#0F172A] outline-none resize-y"
                  />
                </div>

                <label className="flex items-start gap-2.5 text-[11px] text-[#475569] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    name="contact_consent"
                    checked={consent}
                    onChange={(e) => setConsent(e.target.checked)}
                    className="mt-0.5 rounded text-[#2563EB] focus:ring-[#2563EB] border-[#CBD5E1] cursor-pointer"
                  />
                  <span>
                    I agree to be contacted by MyZkool regarding this inquiry in accordance with the{" "}
                    <Link to="/privacy-policy" className="text-[#1D4ED8] underline font-semibold">
                      Privacy Policy
                    </Link>{" "}
                    and{" "}
                    <Link to="/terms-of-service" className="text-[#1D4ED8] underline font-semibold">
                      Terms of Service
                    </Link>.
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={status === "submitting"}
                  className="w-full sm:w-auto px-7 py-3 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold text-sm shadow-sm shadow-[#2563EB]/20 inline-flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
                >
                  <span>{status === "submitting" ? "Sending Message..." : "Contact Sales Team"}</span>
                  <Send className="w-4 h-4" aria-hidden="true" />
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};

export default ContactSection;
