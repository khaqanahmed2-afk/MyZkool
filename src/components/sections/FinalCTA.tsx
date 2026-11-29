import React from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CheckCircle2, ShieldCheck } from "lucide-react";

export interface FinalCTAProps {
  onOpenDemo: () => void;
}

export const FinalCTA: React.FC<FinalCTAProps> = ({ onOpenDemo }) => {
  return (
    <section
      className="py-16 md:py-24 bg-[#0F172A] text-white"
      id="final-cta"
      aria-label="Get started with MyZkool"
    >
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/10 border border-white/20 text-blue-200 text-xs font-semibold mb-6">
          <ShieldCheck className="w-4 h-4 text-emerald-400" aria-hidden="true" />
          <span>14-day free trial &bull; Guided onboarding &bull; No setup fee</span>
        </div>

        <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold font-heading text-white tracking-tight leading-tight max-w-3xl mx-auto">
          Ready to Bring Your School Operations Into One Workspace?
        </h2>

        <p className="mt-5 text-base sm:text-lg text-slate-300 max-w-2xl mx-auto leading-relaxed">
          Manage admissions, fees, attendance, transport, and your school
          website from one clean, dependable platform built for Indian schools.
        </p>

        <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3.5">
          <button
            type="button"
            onClick={onOpenDemo}
            id="final-cta-btn"
            className="w-full sm:w-auto px-7 py-3.5 text-sm sm:text-base font-bold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-xl shadow-md shadow-[#2563EB]/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>Book a Free Demo</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>

          <Link
            to="/register"
            className="w-full sm:w-auto px-7 py-3.5 text-sm sm:text-base font-semibold text-white bg-white/10 hover:bg-white/15 border border-white/25 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white transition-colors inline-flex items-center justify-center"
          >
            Register School
          </Link>

          <a
            href="#pricing"
            className="w-full sm:w-auto px-6 py-3.5 text-sm sm:text-base font-semibold text-blue-200 hover:text-white transition-colors inline-flex items-center justify-center"
          >
            View Pricing
          </a>
        </div>

        <div className="mt-10 pt-8 border-t border-white/10 flex flex-wrap items-center justify-center gap-6 sm:gap-10 text-xs sm:text-sm text-slate-300">
          {[
            "Personalized product walkthrough",
            "Guided school onboarding",
            "Excel student data import",
          ].map((item) => (
            <div key={item} className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              <span>{item}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};

export default FinalCTA;
