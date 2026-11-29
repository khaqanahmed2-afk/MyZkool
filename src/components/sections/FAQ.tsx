import React, { useState } from "react";
import { ChevronDown, HelpCircle, MessageCircle } from "lucide-react";
import { FAQS } from "../../data/landingData";
import { Reveal } from "../common/Reveal";

export const FAQ: React.FC = () => {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  const toggle = (index: number) => {
    setOpenIndex(openIndex === index ? null : index);
  };

  return (
    <section
      className="py-16 md:py-24 bg-[#F8FAFC] border-b border-[#E2E8F0] scroll-mt-20"
      id="faq"
      aria-label="Frequently Asked Questions"
    >
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="text-center mb-12">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-[#BFDBFE] text-[#1D4ED8] text-xs font-bold tracking-wider uppercase mb-3.5">
              <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Frequently Asked Questions</span>
            </div>
            <h2 className="text-3xl sm:text-4xl font-bold font-heading text-[#0F172A] tracking-tight">
              Common Questions from School Leaders
            </h2>
            <p className="mt-3 text-base text-[#475569]">
              Straightforward answers on onboarding, pricing, student data
              protection, and live modules.
            </p>
          </div>
        </Reveal>

        <div className="space-y-3.5">
          {FAQS.map((faq, idx) => {
            const isOpen = openIndex === idx;
            const panelId = `faq-panel-${idx}`;
            const buttonId = `faq-button-${idx}`;
            return (
              <div
                key={faq.question}
                className="bg-white rounded-2xl border border-[#E2E8F0] overflow-hidden shadow-2xs"
              >
                <h3>
                  <button
                    id={buttonId}
                    type="button"
                    onClick={() => toggle(idx)}
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    className="w-full p-5 sm:p-6 text-left flex items-center justify-between gap-4 hover:bg-[#F8FAFC] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#2563EB] transition-colors cursor-pointer"
                  >
                    <span className="font-heading font-bold text-base sm:text-lg text-[#0F172A]">
                      {faq.question}
                    </span>
                    <span
                      className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-transform duration-200 ${
                        isOpen
                          ? "rotate-180 bg-[#EFF6FF] text-[#2563EB]"
                          : "bg-[#F1F5F9] text-[#0F172A]"
                      }`}
                    >
                      <ChevronDown className="w-4 h-4" aria-hidden="true" />
                    </span>
                  </button>
                </h3>

                <div
                  id={panelId}
                  role="region"
                  aria-labelledby={buttonId}
                  hidden={!isOpen}
                  className="px-5 pb-6 sm:px-6 sm:pb-6 text-sm sm:text-base text-[#475569] leading-relaxed border-t border-[#F1F5F9] pt-4"
                >
                  {faq.answer}
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-10 p-5 rounded-2xl bg-white border border-[#E2E8F0] flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-left">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <MessageCircle className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <div className="text-sm font-bold text-[#0F172A]">
                Need clarification tailored to your school?
              </div>
              <div className="text-xs text-[#64748B]">
                Message our onboarding desk directly on WhatsApp (+91 95559 54854).
              </div>
            </div>
          </div>
          <a
            href="https://wa.me/919555954854?text=Hi%2C%20I%20have%20a%20question%20regarding%20our%20school%20setup%20on%20MyZkool"
            target="_blank"
            rel="noreferrer"
            className="px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold shadow-2xs transition-colors shrink-0"
          >
            Chat on WhatsApp
          </a>
        </div>
      </div>
    </section>
  );
};

export default FAQ;
