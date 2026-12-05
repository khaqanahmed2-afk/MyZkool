import React from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check, ChevronRight, Lock } from "lucide-react";
import { ASSETS } from "../../assets";
import { FEATURE_PILLS, FEATURE_STRIP_ITEMS } from "../../data/landingData";

export interface HeroProps {
  onOpenDemo: () => void;
}

export const Hero: React.FC<HeroProps> = ({ onOpenDemo }) => {
  const scrollToShowcase = () => {
    const el =
      document.getElementById("product-showcase") ||
      document.getElementById("features") ||
      document.getElementById("how-it-works");
    if (el) el.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <>
      <section
        className="relative pt-10 pb-12 md:pt-14 md:pb-16 lg:pt-16 lg:pb-20 bg-gradient-to-b from-[#EFF6FF] via-[#F8FAFF] to-white overflow-hidden"
        aria-label="Hero"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-10 xl:gap-12 items-center">
            {/* Left: Primary Value Proposition */}
            <div className="lg:col-span-5 space-y-6">
              <div
                id="hero-eyebrow"
                className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-[#2563EB]/20 text-[#1D4ED8] text-xs sm:text-[13px] font-semibold shadow-2xs"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[#2563EB]" aria-hidden="true" />
                <span>School Management ERP &amp; Website Platform</span>
              </div>

              <h1
                id="hero-headline"
                className="text-[2.125rem] sm:text-[2.75rem] lg:text-[2.75rem] xl:text-[3.25rem] font-extrabold font-heading leading-[1.12] tracking-tight text-[#0F172A]"
              >
                One Platform.
                <br />
                Your Entire School,
                <br />
                <span className="text-[#2563EB]">Simplified.</span>
              </h1>

              <p
                id="hero-subhead"
                className="text-base sm:text-[17px] text-[#475569] leading-relaxed max-w-[490px]"
              >
                MyZkool ERP unifies student records, school fee management, daily
                attendance, transport, and an integrated school website builder in
                one affordable cloud workspace — serving K-12 schools in Lucknow,
                Ayodhya, Uttar Pradesh, and across India.
              </p>

              {/* Core Module Indicators */}
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#64748B]">
                  Implemented Core Modules
                </p>
                <ul
                  className="flex flex-wrap gap-2 p-0 m-0 list-none"
                  id="hero-feature-pills"
                >
                  {FEATURE_PILLS.map((pill) => {
                    const Icon = pill.icon;
                    return (
                      <li
                        key={pill.label}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#E2E8F0] text-[#0F172A] text-xs font-medium shadow-2xs"
                      >
                        <span className={`${pill.bg} p-1 rounded-full`}>
                          <Icon
                            className={`w-3 h-3 ${pill.color} shrink-0`}
                            aria-hidden="true"
                          />
                        </span>
                        <span>{pill.label}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>

              {/* Primary & Secondary CTAs */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={onOpenDemo}
                  id="hero-primary-cta"
                  className="inline-flex items-center justify-center gap-2 px-7 py-3.5 text-[15px] font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-xl shadow-sm shadow-[#2563EB]/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] transition-colors cursor-pointer"
                >
                  <span>Book a Free Demo</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={scrollToShowcase}
                  id="hero-secondary-cta"
                  className="inline-flex items-center justify-center gap-2 px-6 py-3.5 text-[15px] font-semibold text-[#2563EB] bg-white border border-[#2563EB] hover:bg-[#EFF6FF] rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] transition-colors cursor-pointer"
                >
                  <span>Explore MyZkool</span>
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              {/* School Registration Link */}
              <p className="text-xs sm:text-[13px] text-[#475569]">
                Ready to get started?{" "}
                <Link
                  to="/register"
                  id="hero-register-link"
                  className="font-semibold text-[#2563EB] hover:text-[#1D4ED8] hover:underline inline-flex items-center gap-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] rounded"
                >
                  <span>Register your school</span>
                  <span aria-hidden="true">&rarr;</span>
                </Link>
              </p>

              {/* Key Highlights */}
              <div className="flex flex-wrap items-center gap-y-2 gap-x-5 text-[13px] text-[#475569] font-medium pt-1">
                {[
                  "14-day free trial",
                  "No setup fee",
                  "Guided onboarding",
                ].map((point) => (
                  <div key={point} className="flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
                      <Check
                        className="w-3 h-3 text-emerald-700 stroke-[2.5]"
                        aria-hidden="true"
                      />
                    </span>
                    <span>{point}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Right: Authentic Product Visual inside Crisp Browser Window */}
            <div className="lg:col-span-7 flex items-center justify-center lg:justify-end">
              <div className="w-full max-w-[740px] rounded-2xl overflow-hidden border border-[#E2E8F0] bg-white shadow-xl shadow-slate-900/8">
                {/* Browser Chrome Bar */}
                <div className="flex items-center justify-between px-4 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0]">
                  <div className="flex items-center gap-1.5" aria-hidden="true">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#FCA5A5]" />
                    <span className="w-2.5 h-2.5 rounded-full bg-[#FCD34D]" />
                    <span className="w-2.5 h-2.5 rounded-full bg-[#86EFAC]" />
                  </div>
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-white border border-[#E2E8F0] text-[11px] font-medium text-[#64748B]">
                    <Lock className="w-3 h-3 text-emerald-600" aria-hidden="true" />
                    <span>app.myzkool.in</span>
                  </div>
                  <span className="text-[11px] font-semibold text-[#2563EB] hidden sm:inline">
                    School Portal
                  </span>
                </div>

                <picture>
                  <source
                    type="image/avif"
                    srcSet={`${ASSETS.LANDING.HERO_MOBILE_480_AVIF} 480w, ${ASSETS.LANDING.HERO_MOBILE_720_AVIF} 720w, ${ASSETS.LANDING.HERO_AVIF} 1024w`}
                    sizes="(max-width: 640px) 92vw, (max-width: 1024px) 90vw, 720px"
                  />
                  <source
                    type="image/webp"
                    srcSet={`${ASSETS.LANDING.HERO_MOBILE_480} 480w, ${ASSETS.LANDING.HERO_MOBILE} 640w, ${ASSETS.LANDING.HERO_MOBILE_720} 720w, ${ASSETS.LANDING.HERO} 1024w`}
                    sizes="(max-width: 640px) 92vw, (max-width: 1024px) 90vw, 720px"
                  />
                  <img
                    src={ASSETS.LANDING.HERO}
                    alt="MyZkool school management platform preview featuring Student Management, Attendance, and Fee Management interfaces"
                    className="w-full h-auto block object-cover"
                    width={1024}
                    height={703}
                    loading="eager"
                    decoding="async"
                    fetchPriority="high"
                  />
                </picture>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Core Operational Pillar Strip */}
      <div
        className="w-full bg-[#EFF6FF] border-t border-b border-[#DBEAFE]"
        aria-label="Core feature overview"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[#DBEAFE]">
            {FEATURE_STRIP_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.num}
                  className="flex flex-col gap-2.5 px-5 py-6 hover:bg-[#E0ECFF]/60 transition-colors duration-200"
                >
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`w-8 h-8 rounded-lg ${item.iconBg} border border-white flex items-center justify-center shrink-0 shadow-2xs`}
                    >
                      <Icon
                        className={`w-4 h-4 ${item.iconColor}`}
                        aria-hidden="true"
                      />
                    </div>
                    <span className="text-[11px] font-bold text-[#2563EB] tracking-wider">
                      {item.num}
                    </span>
                  </div>
                  <div>
                    <h2 className="text-[13px] font-bold text-[#0F172A] mb-0.5">
                      {item.title}
                    </h2>
                    <p className="text-xs text-[#475569] leading-relaxed">
                      {item.desc}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </>
  );
};

export default Hero;
