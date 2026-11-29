import React, { useState, useRef, useEffect } from "react";
import {
  LayoutDashboard,
  CreditCard,
  CalendarCheck,
  Globe,
  Maximize2,
  X,
  ArrowRight,
  Lock,
} from "lucide-react";
import { ASSETS } from "../../assets";
import { Reveal } from "../common/Reveal";

export interface DashboardPreviewProps {
  onOpenDemo?: () => void;
}

type ShowcaseTabId = "principal" | "fees" | "attendance" | "website";

interface ShowcaseTab {
  id: ShowcaseTabId;
  label: string;
  title: string;
  routeLabel: string;
  caption: string;
  image: string;
  mobileImage: string;
  alt: string;
  icon: React.ElementType;
}

const SHOWCASE_TABS: ShowcaseTab[] = [
  {
    id: "principal",
    label: "Principal Overview",
    title: "Unified School Control Panel",
    routeLabel: "app.myzkool.in/control-panel",
    caption:
      "Monitor active student strength, daily attendance status, pending fee totals, and quick actions from a single principal workspace.",
    image: ASSETS.LANDING.PRINCIPAL_OVERVIEW,
    mobileImage: ASSETS.LANDING.PRINCIPAL_OVERVIEW_MOBILE,
    alt: "MyZkool Principal Overview dashboard showing total students, attendance status, pending fees, and quick actions",
    icon: LayoutDashboard,
  },
  {
    id: "fees",
    label: "Fee Counter",
    title: "Fee Management & Collection Ledger",
    routeLabel: "app.myzkool.in/control-panel/fees",
    caption:
      "Track realized collections, outstanding and overdue dues, monthly trends, recent counter receipts, and pending student balances.",
    image: ASSETS.LANDING.FEE_COUNTER,
    mobileImage: ASSETS.LANDING.FEE_COUNTER_MOBILE,
    alt: "MyZkool Fee Management dashboard showing collected fees, outstanding dues, monthly trend, and recent receipts",
    icon: CreditCard,
  },
  {
    id: "attendance",
    label: "Smart Roll Call",
    title: "Daily & QR Attendance Tracking",
    routeLabel: "app.myzkool.in/control-panel/attendance",
    caption:
      "Review class-wise attendance across sections, launch daily roll call or QR ID card scanning, and inspect attendance reports.",
    image: ASSETS.LANDING.SMART_ROLL_CALL,
    mobileImage: ASSETS.LANDING.SMART_ROLL_CALL_MOBILE,
    alt: "MyZkool Attendance Dashboard showing class-wise attendance status and QR scanner launcher",
    icon: CalendarCheck,
  },
  {
    id: "website",
    label: "School Website CMS",
    title: "Built-in School Website Editor",
    routeLabel: "app.myzkool.in/website-builder",
    caption:
      "Edit homepage sections, upload photos, publish notices, and launch your school website without external developers.",
    image: ASSETS.LANDING.SCHOOL_WEBSITE_CMS,
    mobileImage: ASSETS.LANDING.SCHOOL_WEBSITE_CMS_MOBILE,
    alt: "MyZkool Website Content Editor alongside a live published school website preview",
    icon: Globe,
  },
];

export const DashboardPreview: React.FC<DashboardPreviewProps> = ({
  onOpenDemo,
}) => {
  const [activeTabId, setActiveTabId] = useState<ShowcaseTabId>("principal");
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const activeTab =
    SHOWCASE_TABS.find((t) => t.id === activeTabId) || SHOWCASE_TABS[0];

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (lightboxOpen && !dialog.open) {
      dialog.showModal();
    } else if (!lightboxOpen && dialog.open) {
      dialog.close();
    }
  }, [lightboxOpen]);

  const handleTabKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    let nextIndex = index;
    if (e.key === "ArrowRight") {
      nextIndex = (index + 1) % SHOWCASE_TABS.length;
    } else if (e.key === "ArrowLeft") {
      nextIndex = (index - 1 + SHOWCASE_TABS.length) % SHOWCASE_TABS.length;
    } else if (e.key === "Home") {
      nextIndex = 0;
    } else if (e.key === "End") {
      nextIndex = SHOWCASE_TABS.length - 1;
    } else {
      return;
    }

    e.preventDefault();
    const nextTab = SHOWCASE_TABS[nextIndex];
    setActiveTabId(nextTab.id);
    tabRefs.current[nextIndex]?.focus();
  };

  return (
    <section
      className="py-16 md:py-24 bg-[#F8FAFC] border-b border-[#E2E8F0] scroll-mt-20"
      id="product-showcase"
      aria-label="Interactive Product Preview"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="max-w-3xl mx-auto text-center mb-10 sm:mb-12">
            <div className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-[#1D4ED8] text-xs font-bold tracking-wider uppercase mb-3.5">
              Interactive Product Preview
            </div>
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold font-heading text-[#0F172A] tracking-tight leading-tight">
              Designed for Clarity, Built for Daily School Work
            </h2>
            <p className="mt-3.5 text-base sm:text-lg text-[#475569] leading-relaxed max-w-2xl mx-auto">
              Switch through authentic workspace screens across school
              administration, fee collection, smart attendance, and website
              publishing.
            </p>
          </div>
        </Reveal>

        {/* Accessible Tab List */}
        <div
          role="tablist"
          aria-label="MyZkool product screens"
          className="mb-8 flex flex-wrap items-center justify-center gap-2 p-1.5 bg-white border border-[#E2E8F0] rounded-2xl sm:rounded-full shadow-2xs max-w-3xl mx-auto"
        >
          {SHOWCASE_TABS.map((tab, index) => {
            const Icon = tab.icon;
            const isSelected = tab.id === activeTabId;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[index] = el;
                }}
                id={`showcase-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls={`showcase-panel-${tab.id}`}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => setActiveTabId(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, index)}
                className={`flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] cursor-pointer ${
                  isSelected
                    ? "bg-[#2563EB] text-white shadow-xs"
                    : "text-[#475569] hover:text-[#0F172A] hover:bg-[#F8FAFC]"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Browser-Framed Interactive Image Showcase */}
        <div className="max-w-5xl mx-auto bg-white rounded-2xl sm:rounded-3xl border border-[#E2E8F0] shadow-xl shadow-slate-900/5 overflow-hidden">
          {/* Top Chrome Bar */}
          <div className="px-4 sm:px-6 py-3 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between gap-3">
            <div className="flex items-center gap-1.5" aria-hidden="true">
              <span className="w-2.5 h-2.5 rounded-full bg-[#FCA5A5]" />
              <span className="w-2.5 h-2.5 rounded-full bg-[#FCD34D]" />
              <span className="w-2.5 h-2.5 rounded-full bg-[#86EFAC]" />
            </div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-white border border-[#E2E8F0] text-[11px] font-medium text-[#64748B]">
              <Lock className="w-3 h-3 text-emerald-600" aria-hidden="true" />
              <span>{activeTab.routeLabel}</span>
            </div>
            <span className="hidden sm:inline-flex text-[11px] font-bold text-[#2563EB] bg-[#EFF6FF] border border-[#BFDBFE] px-2.5 py-0.5 rounded-full">
              Implemented Interface
            </span>
          </div>

          {SHOWCASE_TABS.map((tab) => {
            const isTabActive = tab.id === activeTabId;
            return (
              <div
                key={tab.id}
                id={`showcase-panel-${tab.id}`}
                role="tabpanel"
                aria-labelledby={`showcase-tab-${tab.id}`}
                hidden={!isTabActive}
                className={isTabActive ? "block" : "hidden"}
              >
                <div className="relative aspect-video w-full bg-[#F1F5F9] overflow-hidden">
                  {isTabActive && (
                    <img
                      src={tab.image}
                      srcSet={`${tab.mobileImage} 640w, ${tab.image} 1024w`}
                      sizes="(max-width: 640px) 100vw, (max-width: 1024px) 92vw, 1024px"
                      alt={tab.alt}
                      width={1024}
                      height={576}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover object-top block"
                    />
                  )}

                  <button
                    type="button"
                    onClick={() => setLightboxOpen(true)}
                    aria-label={`Enlarge ${tab.label} screenshot`}
                    className="absolute bottom-3 right-3 sm:bottom-4 sm:right-4 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F172A]/85 hover:bg-[#0F172A] text-white text-xs font-semibold shadow-sm backdrop-blur-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white transition-colors cursor-pointer"
                  >
                    <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Enlarge</span>
                  </button>
                </div>

                <div className="px-5 py-4 sm:px-7 sm:py-5 bg-white border-t border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm sm:text-base font-bold font-heading text-[#0F172A]">
                      {tab.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-[#475569] mt-0.5">
                      {tab.caption}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLightboxOpen(true)}
                    className="text-xs font-semibold text-[#1D4ED8] hover:underline self-start sm:self-center shrink-0 cursor-pointer"
                  >
                    Inspect Full Screen &rarr;
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Walkthrough CTA */}
        <div className="mt-8 text-center flex flex-col sm:flex-row items-center justify-center gap-3">
          <button
            type="button"
            onClick={onOpenDemo}
            className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-xl shadow-sm shadow-[#2563EB]/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] transition-colors cursor-pointer"
          >
            <span>Book a Live Product Walkthrough</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Accessible Full-Size Screenshot Lightbox */}
      <dialog
        ref={dialogRef}
        aria-labelledby="lightbox-title"
        onCancel={(e) => {
          e.preventDefault();
          setLightboxOpen(false);
        }}
        onClick={(e) => {
          if (e.target === dialogRef.current) setLightboxOpen(false);
        }}
        className="fixed inset-0 z-50 m-0 p-4 sm:p-6 w-full h-full max-w-none max-h-none border-0 bg-slate-950/80 backdrop-blur-xs open:flex items-center justify-center backdrop:bg-transparent"
      >
        <div
          className="bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl max-w-5xl w-full overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-5 py-3.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between gap-4">
            <h3
              id="lightbox-title"
              className="text-sm sm:text-base font-bold font-heading text-[#0F172A]"
            >
              {activeTab.label}: {activeTab.title}
            </h3>
            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              aria-label="Close screenshot preview"
              className="p-2 rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-[#E2E8F0]/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
          <div className="bg-[#F1F5F9]">
            <img
              src={activeTab.image}
              alt={activeTab.alt}
              width={1024}
              height={576}
              className="w-full h-auto max-h-[80vh] object-contain block mx-auto"
            />
          </div>
        </div>
      </dialog>
    </section>
  );
};

export default DashboardPreview;
