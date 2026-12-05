import React, { useState, useEffect, useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Menu,
  X,
  ArrowRight,
  ChevronDown,
  LayoutDashboard,
  Users,
  CreditCard,
  CalendarCheck,
  Globe,
  Bus,
  MessageSquare,
  GraduationCap,
  ShieldCheck,
  Sparkles,
  School,
  Briefcase,
  FileSpreadsheet,
  HelpCircle,
  Scale,
} from "lucide-react";
import { MyZkoolLogo } from "../common/MyZkoolLogo";

export interface NavbarProps {
  onOpenDemo: () => void;
  onOpenLogin?: () => void;
}

interface DropdownLinkItem {
  label: string;
  desc: string;
  href: string;
  targetId?: string;
  isRoute?: boolean;
  icon: React.ElementType;
  badge?: string;
}

const PRODUCT_LINKS: DropdownLinkItem[] = [
  {
    label: "All ERP Features & Modules",
    desc: "Students, admissions, fee management, attendance & transport",
    href: "/features",
    isRoute: true,
    icon: Sparkles,
  },
  {
    label: "School Website Builder India",
    desc: "CBSE-ready CMS, themes, notices, SEO & admission enquiries",
    href: "/school-website-builder",
    isRoute: true,
    icon: Globe,
  },
  {
    label: "Interactive Product Showcase",
    desc: "Explore Principal Overview, Fees, Attendance & CMS",
    href: "/#product-showcase",
    targetId: "product-showcase",
    icon: LayoutDashboard,
  },
  {
    label: "Students & Admissions",
    desc: "Directory, 9-step wizard, Excel import & QR IDs",
    href: "/#students-admissions",
    targetId: "students-admissions",
    icon: Users,
  },
  {
    label: "Fee Management & Receipts",
    desc: "Structures, invoices, concessions & UPI payment links",
    href: "/#fee-management",
    targetId: "fee-management",
    icon: CreditCard,
  },
  {
    label: "Smart Attendance & QR",
    desc: "Daily class roll call, QR ID scanning & reports",
    href: "/#attendance-management",
    targetId: "attendance-management",
    icon: CalendarCheck,
  },
  {
    label: "Transport Management",
    desc: "Vehicles, routes, fee zones & fleet staffing",
    href: "/#transport-management",
    targetId: "transport-management",
    icon: Bus,
    badge: "Pro",
  },
  {
    label: "Examinations & Results",
    desc: "Marks entry & report card compilation workflow",
    href: "/#academics",
    targetId: "academics",
    icon: GraduationCap,
    badge: "In Rollout",
  },
];

const SOLUTIONS_LINKS: DropdownLinkItem[] = [
  {
    label: "For School Owners & Trustees",
    desc: "Fee visibility, approvals & digital institutional growth",
    href: "/#solutions",
    targetId: "solutions",
    icon: School,
  },
  {
    label: "For Principals & Directors",
    desc: "Daily campus overview, attendance & enquiry pipelines",
    href: "/#solutions",
    targetId: "solutions",
    icon: LayoutDashboard,
  },
  {
    label: "For Accounts & Office Staff",
    desc: "Counter receipts, Day Close, dues & WhatsApp reminders",
    href: "/#fee-management",
    targetId: "fee-management",
    icon: Briefcase,
  },
  {
    label: "Built for Indian Schools",
    desc: "CBSE, ICSE, State Boards, INR + GST & Aadhaar 4-digit policy",
    href: "/#indian-schools",
    targetId: "indian-schools",
    icon: ShieldCheck,
  },
];

const RESOURCES_LINKS: DropdownLinkItem[] = [
  {
    label: "Guided School Onboarding",
    desc: "4-step setup from registration to live workspace",
    href: "/#how-it-works",
    targetId: "how-it-works",
    icon: Sparkles,
  },
  {
    label: "Data Migration & Support",
    desc: "Excel import, opening balances & Sat–Thu IST helpdesk",
    href: "/#onboarding-support",
    targetId: "onboarding-support",
    icon: FileSpreadsheet,
  },
  {
    label: "Security & Data Protection",
    desc: "Tenant isolation, TLS, daily backups & Aadhaar policy",
    href: "/#security-privacy",
    targetId: "security-privacy",
    icon: ShieldCheck,
  },
  {
    label: "Product Roadmap",
    desc: "Upcoming Parent Portal, Staff HR & Library modules",
    href: "/#roadmap",
    targetId: "roadmap",
    icon: MessageSquare,
  },
  {
    label: "Book a Free Demo",
    desc: "Schedule a live ERP & website walkthrough for your school",
    href: "/demo",
    isRoute: true,
    icon: Sparkles,
  },
  {
    label: "Frequently Asked Questions",
    desc: "Clear answers for principals & school trustees",
    href: "/faq",
    isRoute: true,
    icon: HelpCircle,
  },
  {
    label: "Legal & Grievance Redressal",
    desc: "Privacy Policy, Terms, Refunds & Officer contact",
    href: "/grievance-officer",
    isRoute: true,
    icon: Scale,
  },
];

type DropdownKey = "product" | "solutions" | "resources";

export const Navbar: React.FC<NavbarProps> = ({ onOpenDemo }) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openDropdown, setOpenDropdown] = useState<DropdownKey | null>(null);
  const [mobileExpanded, setMobileExpanded] = useState<DropdownKey | null>("product");
  const headerRef = useRef<HTMLElement | null>(null);
  const location = useLocation();
  const navigate = useNavigate();

  // Close menus on route change
  useEffect(() => {
    setMobileMenuOpen(false);
    setOpenDropdown(null);
  }, [location.pathname, location.hash]);

  // Close on Escape or outside click
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobileMenuOpen(false);
        setOpenDropdown(null);
      }
    };
    const handlePointerDown = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setOpenDropdown(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, []);

  // Lock background scroll while mobile drawer is open
  useEffect(() => {
    document.body.style.overflow = mobileMenuOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [mobileMenuOpen]);

  const navigateToTarget = (
    e: React.MouseEvent<HTMLAnchorElement>,
    href: string,
    targetId?: string,
    isRoute?: boolean
  ) => {
    setMobileMenuOpen(false);
    setOpenDropdown(null);

    if (isRoute) return;

    if (targetId && location.pathname === "/") {
      e.preventDefault();
      const el = document.getElementById(targetId);
      if (el) {
        el.scrollIntoView({ behavior: "smooth" });
        window.history.pushState(null, "", `#${targetId}`);
      }
      return;
    }

    if (targetId && location.pathname !== "/") {
      e.preventDefault();
      navigate(href);
      setTimeout(() => {
        document.getElementById(targetId)?.scrollIntoView({ behavior: "smooth" });
      }, 150);
    }
  };

  const renderDesktopDropdown = (
    key: DropdownKey,
    label: string,
    items: DropdownLinkItem[],
    wide = false
  ) => {
    const isOpen = openDropdown === key;
    return (
      <div
        className="relative"
        onMouseEnter={() => setOpenDropdown(key)}
        onMouseLeave={() => setOpenDropdown((cur) => (cur === key ? null : cur))}
      >
        <button
          type="button"
          aria-expanded={isOpen}
          aria-haspopup="true"
          onClick={() => setOpenDropdown((cur) => (cur === key ? null : key))}
          className={`inline-flex items-center gap-1 px-2.5 py-2 text-[13.5px] font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
            isOpen
              ? "text-[#2563EB] bg-[#EFF6FF]"
              : "text-[#475569] hover:text-[#2563EB] hover:bg-[#F8FAFC]"
          }`}
        >
          <span>{label}</span>
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform duration-150 ${
              isOpen ? "rotate-180 text-[#2563EB]" : "text-[#64748B]"
            }`}
            aria-hidden="true"
          />
        </button>

        {isOpen && (
          <div
            className={`absolute left-0 top-full pt-2 z-50 ${
              wide ? "w-[540px]" : "w-[340px]"
            }`}
          >
            <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-xl shadow-slate-900/10 p-3">
              <div
                className={`grid gap-1.5 ${
                  wide ? "grid-cols-2" : "grid-cols-1"
                }`}
              >
                {items.map((item) => {
                  const Icon = item.icon;
                  const content = (
                    <>
                      <span className="w-8 h-8 rounded-lg bg-[#EFF6FF] border border-[#DBEAFE] text-[#2563EB] flex items-center justify-center shrink-0 mt-0.5">
                        <Icon className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="text-[13px] font-semibold text-[#0F172A] group-hover:text-[#2563EB] transition-colors truncate">
                            {item.label}
                          </span>
                          {item.badge && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE] shrink-0">
                              {item.badge}
                            </span>
                          )}
                        </span>
                        <span className="block text-[11.5px] text-[#64748B] leading-snug mt-0.5">
                          {item.desc}
                        </span>
                      </span>
                    </>
                  );

                  return item.isRoute ? (
                    <Link
                      key={item.label}
                      to={item.href}
                      onClick={() => setOpenDropdown(null)}
                      className="group flex items-start gap-2.5 p-2.5 rounded-xl hover:bg-[#F8FAFC] transition-colors"
                    >
                      {content}
                    </Link>
                  ) : (
                    <a
                      key={item.label}
                      href={item.href}
                      onClick={(e) =>
                        navigateToTarget(e, item.href, item.targetId)
                      }
                      className="group flex items-start gap-2.5 p-2.5 rounded-xl hover:bg-[#F8FAFC] transition-colors"
                    >
                      {content}
                    </a>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderMobileAccordion = (
    key: DropdownKey,
    title: string,
    items: DropdownLinkItem[]
  ) => {
    const isExpanded = mobileExpanded === key;
    return (
      <div className="border-b border-[#E2E8F0] last:border-b-0 py-1">
        <button
          type="button"
          onClick={() => setMobileExpanded(isExpanded ? null : key)}
          aria-expanded={isExpanded}
          className="w-full flex items-center justify-between px-3 py-2.5 text-sm font-bold text-[#0F172A] rounded-xl hover:bg-[#F8FAFC] cursor-pointer"
        >
          <span>{title}</span>
          <ChevronDown
            className={`w-4 h-4 text-[#64748B] transition-transform ${
              isExpanded ? "rotate-180 text-[#2563EB]" : ""
            }`}
            aria-hidden="true"
          />
        </button>
        {isExpanded && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-1 px-2 pb-3 pt-1">
            {items.map((item) => {
              const Icon = item.icon;
              return item.isRoute ? (
                <Link
                  key={item.label}
                  to={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-[#334155] hover:bg-[#EFF6FF] hover:text-[#2563EB]"
                >
                  <Icon className="w-3.5 h-3.5 text-[#2563EB] shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              ) : (
                <a
                  key={item.label}
                  href={item.href}
                  onClick={(e) => navigateToTarget(e, item.href, item.targetId)}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-[#334155] hover:bg-[#EFF6FF] hover:text-[#2563EB]"
                >
                  <Icon className="w-3.5 h-3.5 text-[#2563EB] shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                  {item.badge && (
                    <span className="ml-auto text-[10px] font-semibold text-[#2563EB] bg-[#EFF6FF] px-1.5 py-0.5 rounded-full">
                      {item.badge}
                    </span>
                  )}
                </a>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-40 w-full bg-white border-b border-[#E2E8F0] transition-colors shadow-2xs"
    >
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 xl:px-8">
        <div className="flex items-center justify-between h-20 flex-nowrap gap-4">
          {/* Official Brand Logo */}
          <Link
            to="/"
            className="flex items-center gap-2.5 group shrink-0"
            id="navbar-logo"
            aria-label="MyZkool Homepage"
            onClick={() => {
              setMobileMenuOpen(false);
              setOpenDropdown(null);
            }}
          >
            <MyZkoolLogo size={38} showText={true} />
          </Link>

          {/* Desktop Navigation Links (xl+ single horizontal line) */}
          <nav
            className="hidden xl:flex items-center justify-center flex-nowrap gap-1 shrink min-w-0"
            aria-label="Main Navigation"
          >
            {renderDesktopDropdown("product", "Product", PRODUCT_LINKS, true)}
            {renderDesktopDropdown("solutions", "Solutions", SOLUTIONS_LINKS)}

            <Link
              to="/pricing"
              className={`px-2.5 py-2 text-[13.5px] font-medium rounded-lg transition-colors whitespace-nowrap ${
                location.pathname === "/pricing"
                  ? "text-[#2563EB] bg-[#EFF6FF]"
                  : "text-[#475569] hover:text-[#2563EB] hover:bg-[#F8FAFC]"
              }`}
            >
              Pricing
            </Link>

            {renderDesktopDropdown("resources", "Resources", RESOURCES_LINKS)}

            <Link
              to="/about"
              className={`px-2.5 py-2 text-[13.5px] font-medium rounded-lg transition-colors whitespace-nowrap ${
                location.pathname === "/about"
                  ? "text-[#2563EB] bg-[#EFF6FF]"
                  : "text-[#475569] hover:text-[#2563EB] hover:bg-[#F8FAFC]"
              }`}
            >
              About
            </Link>

            <Link
              to="/contact"
              className={`px-2.5 py-2 text-[13.5px] font-medium rounded-lg transition-colors whitespace-nowrap ${
                location.pathname === "/contact"
                  ? "text-[#2563EB] bg-[#EFF6FF]"
                  : "text-[#475569] hover:text-[#2563EB] hover:bg-[#F8FAFC]"
              }`}
            >
              Contact
            </Link>
          </nav>

          {/* Desktop Action Buttons */}
          <div className="hidden xl:flex items-center gap-2 shrink-0 flex-nowrap">
            <Link
              to="/login"
              rel="nofollow"
              id="navbar-login-btn"
              className="h-10 px-3.5 flex items-center justify-center text-sm font-semibold text-[#0F172A] hover:text-[#2563EB] hover:bg-[#F8FAFC] transition-colors rounded-full whitespace-nowrap"
            >
              Login
            </Link>
            <Link
              to="/register"
              rel="nofollow"
              id="navbar-register-btn"
              className="h-10 px-4 flex items-center justify-center text-sm font-semibold text-[#2563EB] bg-white border border-[#2563EB] hover:bg-[#EFF6FF] active:scale-[0.98] transition-all rounded-full shadow-2xs whitespace-nowrap"
            >
              Register School
            </Link>
            <button
              type="button"
              onClick={onOpenDemo}
              id="navbar-demo-btn"
              className="h-10 px-4.5 flex items-center justify-center text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-[0.98] transition duration-200 rounded-full shadow-sm shadow-[#2563EB]/20 gap-2 cursor-pointer whitespace-nowrap"
            >
              <span>Book Free Demo</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Tablet & Mobile Right Action Group */}
          <div className="flex xl:hidden items-center gap-2 sm:gap-2.5 shrink-0 flex-nowrap">
            <Link
              to="/register"
              className="hidden md:inline-flex items-center justify-center h-9 px-3.5 text-xs sm:text-sm font-semibold text-[#2563EB] bg-white border border-[#2563EB] hover:bg-[#EFF6FF] active:scale-[0.98] transition-all rounded-full shadow-2xs whitespace-nowrap"
            >
              Register School
            </Link>

            <button
              type="button"
              onClick={onOpenDemo}
              className="inline-flex items-center justify-center h-9 px-3 sm:px-3.5 text-xs sm:text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-[0.98] transition-all rounded-full shadow-xs whitespace-nowrap cursor-pointer"
            >
              <span>Book Demo</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="h-9 w-9 flex items-center justify-center p-1.5 text-[#0F172A] hover:text-[#2563EB] hover:bg-[#F8FAFC] rounded-lg transition-colors cursor-pointer"
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-navigation"
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile & Tablet Drawer Menu */}
      {mobileMenuOpen && (
        <>
          <div
            className="fixed inset-0 top-20 bg-slate-900/40 backdrop-blur-xs z-30 xl:hidden"
            aria-hidden="true"
            onClick={() => setMobileMenuOpen(false)}
          />
          <nav
            id="mobile-navigation"
            aria-label="Mobile and Tablet Navigation"
            className="relative z-40 xl:hidden bg-white border-b border-[#E2E8F0] px-4 sm:px-6 py-4 shadow-2xl max-h-[calc(100vh-5rem)] overflow-y-auto"
          >
            <div className="space-y-1 pb-3">
              {renderMobileAccordion("product", "Product", PRODUCT_LINKS)}
              {renderMobileAccordion("solutions", "Solutions", SOLUTIONS_LINKS)}
              {renderMobileAccordion("resources", "Resources", RESOURCES_LINKS)}

              <div className="grid grid-cols-1 md:grid-cols-4 gap-1 pt-2 border-t border-[#E2E8F0]">
                <Link
                  to="/features"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center justify-between px-3 py-2.5 text-sm font-semibold text-[#0F172A] hover:text-[#2563EB] hover:bg-[#F8FAFC] rounded-xl"
                >
                  <span>Features</span>
                  <span className="text-slate-300 font-light">&rarr;</span>
                </Link>
                <Link
                  to="/pricing"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center justify-between px-3 py-2.5 text-sm font-semibold text-[#0F172A] hover:text-[#2563EB] hover:bg-[#F8FAFC] rounded-xl"
                >
                  <span>Pricing</span>
                  <span className="text-slate-300 font-light">&rarr;</span>
                </Link>
                <Link
                  to="/about"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center justify-between px-3 py-2.5 text-sm font-semibold text-[#0F172A] hover:text-[#2563EB] hover:bg-[#F8FAFC] rounded-xl"
                >
                  <span>About</span>
                  <span className="text-slate-300 font-light">&rarr;</span>
                </Link>
                <Link
                  to="/contact"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center justify-between px-3 py-2.5 text-sm font-semibold text-[#0F172A] hover:text-[#2563EB] hover:bg-[#F8FAFC] rounded-xl"
                >
                  <span>Contact</span>
                  <span className="text-slate-300 font-light">&rarr;</span>
                </Link>
              </div>
            </div>

            <div className="pt-4 border-t border-[#E2E8F0] flex flex-col md:flex-row items-center gap-2.5">
              <Link
                to="/login"
                rel="nofollow"
                onClick={() => setMobileMenuOpen(false)}
                id="mobile-login-btn"
                className="w-full md:flex-1 h-11 flex items-center justify-center font-medium text-[#0F172A] border border-[#E2E8F0] hover:border-[#2563EB]/30 hover:bg-[#F8FAFC] rounded-full transition-colors"
              >
                Login
              </Link>
              <Link
                to="/register"
                rel="nofollow"
                onClick={() => setMobileMenuOpen(false)}
                id="mobile-register-btn"
                className="w-full md:flex-1 h-11 flex items-center justify-center font-semibold text-[#2563EB] border border-[#2563EB] bg-white hover:bg-[#EFF6FF] active:scale-[0.98] rounded-full transition-colors shadow-2xs"
              >
                Register School
              </Link>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenDemo();
                }}
                id="mobile-demo-btn"
                className="w-full md:flex-1 h-11 flex items-center justify-center font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-full shadow-md shadow-[#2563EB]/20 gap-2 cursor-pointer transition-colors"
              >
                <span>Book Free Demo</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </nav>
        </>
      )}
    </header>
  );
};

export default Navbar;
