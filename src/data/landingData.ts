import {
  Users,
  CalendarCheck,
  CreditCard,
  Globe,
  UserPlus,
  GraduationCap,
  Bus,
  School,
  Settings2,
  CheckCircle2,
  ShieldCheck,
  Smartphone,
  BookOpen,
  Building2,
  Briefcase,
  Award,
  Rocket,
  CreditCard as PlanIcon,
  MessageSquare,
  FileSpreadsheet,
  Lock,
  Database,
  Headphones,
} from "lucide-react";
import type { FAQItem, ComparisonRow } from "../types/landing";

/* ── Hero Feature Pills ─────────────────────────────────────────── */
export const FEATURE_PILLS = [
  { label: "Admissions", icon: UserPlus, color: "text-indigo-600", bg: "bg-indigo-50" },
  { label: "Students", icon: Users, color: "text-[#2563EB]", bg: "bg-[#EFF6FF]" },
  { label: "Attendance", icon: CalendarCheck, color: "text-emerald-700", bg: "bg-emerald-50" },
  { label: "Fees & UPI", icon: CreditCard, color: "text-rose-600", bg: "bg-rose-50" },
  { label: "Transport", icon: Bus, color: "text-amber-700", bg: "bg-amber-50" },
  { label: "School Website", icon: Globe, color: "text-teal-700", bg: "bg-teal-50" },
];

/* ── Hero Feature Strip ─────────────────────────────────────────── */
export const FEATURE_STRIP_ITEMS = [
  {
    num: "01",
    icon: Users,
    title: "Student Management",
    desc: "Unified directory, bulk Excel import, promotions, TC register, and QR ID cards.",
    iconColor: "text-[#2563EB]",
    iconBg: "bg-[#EFF6FF]",
  },
  {
    num: "02",
    icon: CalendarCheck,
    title: "Smart Attendance",
    desc: "Daily roll call, QR ID card scanning, attendance history, and class reports.",
    iconColor: "text-emerald-700",
    iconBg: "bg-emerald-50",
  },
  {
    num: "03",
    icon: CreditCard,
    title: "Fee Counter & Online Pay",
    desc: "Structures, bulk invoices, counter receipts, concessions, and Razorpay UPI links.",
    iconColor: "text-indigo-600",
    iconBg: "bg-indigo-50",
  },
  {
    num: "04",
    icon: UserPlus,
    title: "Admissions Workflow",
    desc: "9-step admission wizard synced directly with website admission enquiries.",
    iconColor: "text-sky-700",
    iconBg: "bg-sky-50",
  },
  {
    num: "05",
    icon: Globe,
    title: "School Website CMS",
    desc: "Built-in CMS to manage pages, themes, notices, SEO, and your school subdomain.",
    iconColor: "text-teal-700",
    iconBg: "bg-teal-50",
  },
];

/* ── Verifiable Platform & Indian K-12 Trust Signals ────────────── */
export const TRUST_CLAIMS = [
  {
    title: "Multi-Tenant Data Isolation",
    detail: "Dedicated workspace isolation per school",
    icon: ShieldCheck,
  },
  {
    title: "No IT Team Required",
    detail: "Designed for busy school offices",
    icon: Users,
  },
  {
    title: "UPI, Cards & NetBanking",
    detail: "Online fee links powered by Razorpay",
    icon: CreditCard,
  },
  {
    title: "Indian Curriculum Ready",
    detail: "CBSE, ICSE / ISC & State Boards",
    icon: School,
  },
];

/* ── Problems & MyZkool Solutions ───────────────────────────────── */
export interface ProblemSolutionPair {
  area: string;
  problem: string;
  solution: string;
}

export const PROBLEM_SOLUTION_PAIRS: ProblemSolutionPair[] = [
  {
    area: "Fee Collection & Reconciliation",
    problem:
      "Handwritten receipt books, mismatched daily cash totals, and awkward phone follow-ups for overdue fees.",
    solution:
      "Structured fee ledgers, instant receipts, Day Close reconciliation, and WhatsApp payment links with UPI & card settlement.",
  },
  {
    area: "Admissions & Student Registers",
    problem:
      "Paper admission files, scattered spreadsheets across classes, and hours spent preparing Transfer Certificates or ID cards.",
    solution:
      "9-step admission wizard, bulk Excel import with opening balances, class promotion pipeline, TC register, and QR-verified ID cards.",
  },
  {
    area: "Attendance & Daily Tracking",
    problem:
      "Manual paper roll calls with delayed visibility for principals and zero centralized monthly summary.",
    solution:
      "One-tap daily roll call, QR ID card scanner attendance, historical edits with logs, and class-wise attendance reports.",
  },
  {
    area: "School Website & Parent Trust",
    problem:
      "Outdated or broken school websites managed by outside vendors whenever notices or photos need updating.",
    solution:
      "Built-in Website Builder with live preview, themes, notice publishing, SEO, and direct admission enquiry capture.",
  },
];

export interface RoleSolutionItem {
  id: "owners" | "principals" | "office" | "teachers";
  role: string;
  headline: string;
  points: string[];
}

export const ROLE_SOLUTIONS: RoleSolutionItem[] = [
  {
    id: "owners",
    role: "School Owners & Trustees",
    headline: "Full visibility over collections, enrolments, and institutional growth",
    points: [
      "Track realized collections vs pending dues and overdue aging in real time",
      "Launch an official school website on a dedicated subdomain without external agencies",
      "Enforce creator-checker approval rules for sensitive discounts, refunds, and waivers",
    ],
  },
  {
    id: "principals",
    role: "Principals & Directors",
    headline: "Monitor daily campus operations without chasing manual files",
    points: [
      "Principal overview showing class-wise strength, daily attendance status, and pending tasks",
      "Monitor class capacity, admissions pipeline, and website enquiries in one dashboard",
      "Review Day Close cash, cheque registers, and concession summaries anytime",
    ],
  },
  {
    id: "office",
    role: "Accountants & Office Clerks",
    headline: "Collect fees, issue receipts, and handle admissions in seconds",
    points: [
      "Record cash, UPI, cheque, and card payments with automatic printable A4 receipts",
      "Generate bulk term invoices and import previous balances cleanly via Excel",
      "Send WhatsApp fee due reminders with OTP-verified online payment links",
    ],
  },
  {
    id: "teachers",
    role: "Teachers & Coordinators",
    headline: "Complete roll call rapidly with zero technical overhead",
    points: [
      "Mark Present, Absent, Late, or On Leave per class & section in under a minute",
      "Use camera-based QR ID card scanning where enabled at gate or classroom",
      "Access accurate, up-to-date class student rosters anytime",
    ],
  },
];

/* ── Complete ERP Bento Grid Modules ────────────────────────────── */
export interface BentoModule {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  icon: React.ElementType;
  iconColor: string;
  iconBg: string;
  status: "Available Now" | "Pro Plan" | "In Rollout" | "Planned";
  href: string;
  span?: "wide" | "normal";
}

export const BENTO_MODULES: BentoModule[] = [
  {
    id: "students",
    title: "Student & Admission Management",
    subtitle: "Directory, 9-Step Wizard, Promotions, TC & QR IDs",
    description:
      "Maintain every student's academic, guardian, medical, transport, and document lifecycle in a single tenant-isolated directory with bulk Excel import.",
    icon: Users,
    iconColor: "text-[#2563EB]",
    iconBg: "bg-[#EFF6FF] border-[#BFDBFE]",
    status: "Available Now",
    href: "#students-admissions",
    span: "wide",
  },
  {
    id: "fees",
    title: "Fee Management & Financial Control",
    subtitle: "Structures, Invoices, Counter, Concessions & Razorpay Links",
    description:
      "Automate fee billing, record counter collections, manage cheque registers and refunds, close daily cash drawers, and collect via UPI links.",
    icon: CreditCard,
    iconColor: "text-emerald-700",
    iconBg: "bg-emerald-50 border-emerald-200",
    status: "Available Now",
    href: "#fee-management",
    span: "wide",
  },
  {
    id: "attendance",
    title: "Smart Attendance & QR Roll Call",
    subtitle: "Class Registers, QR ID Scanning & Reports",
    description:
      "Fast daily roll call, QR ID scanner workflows, late/leave status tracking, and exportable attendance reports.",
    icon: CalendarCheck,
    iconColor: "text-teal-700",
    iconBg: "bg-teal-50 border-teal-200",
    status: "Available Now",
    href: "#attendance-management",
  },
  {
    id: "website",
    title: "School Website Builder CMS",
    subtitle: "Themes, Pages, Notices, SEO & Subdomain",
    description:
      "Publish a custom school website with draft preview, photo gallery, notices, and direct admission enquiry sync.",
    icon: Globe,
    iconColor: "text-[#2563EB]",
    iconBg: "bg-[#EFF6FF] border-[#BFDBFE]",
    status: "Available Now",
    href: "#website-builder",
  },
  {
    id: "transport",
    title: "School Transport & Fleet",
    subtitle: "Vehicles, Drivers, Routes & Fee Zones",
    description:
      "Manage buses, drivers, route stops, distance fee slabs, bulk assignments, and annual renewals integrated into student ledgers.",
    icon: Bus,
    iconColor: "text-amber-700",
    iconBg: "bg-amber-50 border-amber-200",
    status: "Pro Plan",
    href: "#transport-management",
  },
  {
    id: "communication",
    title: "WhatsApp Fee Links & Notices",
    subtitle: "OTP-Verified Payment Links & Public Circulars",
    description:
      "Share fee reminders and Razorpay payment links via WhatsApp and publish circulars on your school website without app installs.",
    icon: MessageSquare,
    iconColor: "text-emerald-700",
    iconBg: "bg-emerald-50 border-emerald-200",
    status: "Available Now",
    href: "#communication",
  },
  {
    id: "exams",
    title: "Examinations & Report Cards",
    subtitle: "Marks Entry, Grading & Printable Cards",
    description:
      "Structured exam scheduling, subject-wise marks registers, and downloadable report cards currently rolling out to workspaces.",
    icon: GraduationCap,
    iconColor: "text-indigo-600",
    iconBg: "bg-indigo-50 border-indigo-200",
    status: "In Rollout",
    href: "#academics",
  },
  {
    id: "parent-hr",
    title: "Parent Portal & Staff HR Suite",
    subtitle: "Dedicated App, Staff Directory & Payroll",
    description:
      "Dedicated parent login portal, teacher/staff HR directory, and payroll management tracked transparently on our product roadmap.",
    icon: Briefcase,
    iconColor: "text-slate-600",
    iconBg: "bg-slate-100 border-slate-200",
    status: "Planned",
    href: "#roadmap",
  },
];

/* ── How It Works (Aligned with Actual Onboarding Flow) ─────────── */
export const HOW_IT_WORKS_STEPS = [
  {
    number: "01",
    tag: "Step 1",
    title: "School Profile & Admin Setup",
    desc: "Register your administrator account and add your school name, affiliated board, address, and logo.",
    icon: School,
  },
  {
    number: "02",
    tag: "Step 2",
    title: "Academic Year & Classes",
    desc: "Set your active session dates, configure class order and sections, and define seat capacities.",
    icon: Settings2,
  },
  {
    number: "03",
    tag: "Step 3",
    title: "Plan Selection & 14-Day Trial",
    desc: "Pick Basic or Pro with a 14-day free trial and flexible monthly, 6-month, or annual Razorpay billing.",
    icon: PlanIcon,
  },
  {
    number: "04",
    tag: "Step 4",
    title: "Import Data & Launch Website",
    desc: "Claim your school subdomain, upload students via Excel, and begin collecting fees and attendance.",
    icon: Rocket,
  },
];

export const ONBOARDING_SUPPORT_PILLARS = [
  {
    title: "Excel Migration & Balance Import",
    desc: "Bulk-import student directories and previous academic dues from spreadsheets instead of typing records one by one.",
    icon: FileSpreadsheet,
  },
  {
    title: "Guided Setup Assistance",
    desc: "Direct onboarding help for configuring fee structures, classes, and subdomain website sections.",
    icon: Headphones,
  },
  {
    title: "Direct Support Hours (IST)",
    desc: "Reach our support team Saturday to Thursday, 10 AM to 6 PM IST via WhatsApp, phone, or email.",
    icon: MessageSquare,
  },
];

/* ── Security & Privacy Pillars (Verified Against legalPolicies.ts & Codebase) ─ */
export const SECURITY_PILLARS = [
  {
    title: "Tenant-Isolated Cloud Hosting",
    desc: "Each school operates in an isolated database workspace hosted in the India cloud region (Supabase & Vercel).",
    icon: Database,
  },
  {
    title: "TLS Transport & Sensitive Field Encryption",
    desc: "All traffic is encrypted in transit via TLS, with application-level cryptographic protection on sensitive student attributes.",
    icon: Lock,
  },
  {
    title: "Aadhaar Last-4-Digit Privacy Policy",
    desc: "Aadhaar input remains optional and stores only the last 4 digits; full Aadhaar numbers are never required or stored.",
    icon: ShieldCheck,
  },
  {
    title: "Daily Backups & Governance Controls",
    desc: "Automated daily database backups, 60-day post-expiry retention policy, self-serve Data Purge tools, and documented Grievance Redressal.",
    icon: CheckCircle2,
  },
];

/* ── Planned / Upcoming Roadmap Items ───────────────────────────── */
export const ROADMAP_ITEMS = [
  {
    title: "Examinations & Report Cards Rollout",
    stage: "In Staged Rollout",
    icon: Award,
    desc: "Self-serve examination scheduling, subject-wise marks entry, and printable board-aligned report cards in the admin portal.",
  },
  {
    title: "Dedicated Parent Portal & Mobile App",
    stage: "Planned",
    icon: Smartphone,
    desc: "Dedicated parent login dashboard and mobile experience alongside today's zero-login WhatsApp payment and receipt links.",
  },
  {
    title: "Staff Directory & Payroll Management",
    stage: "Planned",
    icon: Briefcase,
    desc: "Full faculty & staff profiles, attendance tracking, and monthly salary registers (extending today's live Transport Staff directory).",
  },
  {
    title: "Unified School Communication Hub",
    stage: "Planned",
    icon: MessageSquare,
    desc: "Centralized class-wise notice composer complementing today's fee due reminders and website news updates.",
  },
  {
    title: "Library & Asset Inventory",
    stage: "Planned",
    icon: BookOpen,
    desc: "Book circulation tracking, accession registers, and school infrastructure inventory workflows.",
  },
  {
    title: "Multi-Branch Group Reporting",
    stage: "Planned",
    icon: Building2,
    desc: "Consolidated management dashboards for trusts operating multiple campuses across cities.",
  },
];

/* ── Pricing Comparison Table (Verified Against plans.ts & Live Modules) ─ */
export const PRICING_COMPARISON_ROWS: ComparisonRow[] = [
  { feature: "Student capacity", basic: "Up to 800", pro: "Up to 1,800", custom: "1,800+" },
  { feature: "Staff capacity", basic: "Up to 50", pro: "Up to 150", custom: "Custom" },
  { feature: "School Website Builder", basic: "Up to 8 pages (200 MB)", pro: "Up to 20 pages (1 GB)", custom: "Custom" },
  { feature: "Admissions Wizard, Excel Import & Directory", basic: true, pro: true, custom: true },
  { feature: "QR-Verified Student ID Cards & TC Register", basic: true, pro: true, custom: true },
  { feature: "Fee Structures, Invoicing, Concessions & Day Close", basic: true, pro: true, custom: true },
  { feature: "Razorpay Online Fee Payment Links (UPI / Cards)", basic: true, pro: true, custom: true },
  { feature: "Daily & QR ID Card Attendance + Reports", basic: true, pro: true, custom: true },
  { feature: "WhatsApp Fee Reminders & Digital Receipts", basic: true, pro: true, custom: true },
  { feature: "Transport Management (Vehicles, Routes & Zones)", basic: false, pro: true, custom: true },
  { feature: "Multi-Branch & Dedicated Onboarding SLA", basic: false, pro: false, custom: true },
];

/* ── FAQ Items ───────────────────────────────────────────────────── */
export const FAQS: FAQItem[] = [
  {
    question: "Do we need an IT person to set up or manage MyZkool?",
    answer:
      "No. MyZkool is built for school principals and administrative staff. Guided onboarding walks you through school profile setup, academic years, classes, website publishing, and Excel student import step by step.",
  },
  {
    question: "Will parents need to download an app to pay fees or view receipts?",
    answer:
      "No. Today, parents receive fee reminders and payment links over WhatsApp, verify quickly with WhatsApp OTP, and pay via UPI, cards, or net banking through Razorpay without installing an app. A dedicated Parent Portal & Mobile App is on our upcoming product roadmap.",
  },
  {
    question: "Can we migrate our existing student lists and pending fee balances?",
    answer:
      "Yes. MyZkool includes built-in Excel student bulk import and previous fee balance import workflows, and our onboarding team helps format your existing registers or spreadsheets cleanly.",
  },
  {
    question: "How does pricing, GST, and the 14-day free trial work?",
    answer:
      "Every plan starts with a 14-day free trial. Basic starts at ₹999/month (up to 800 students) and Pro starts at ₹1,799/month (up to 1,800 students, including Transport Management). Prices are exclusive of 18% GST, with 5% off on 6-month prepay and 10% off on 12-month prepay. Approved refunds under our 7-day policy are processed within 7–10 business days.",
  },
  {
    question: "Is our school data isolated, backed up, and Aadhaar-compliant?",
    answer:
      "Yes. Every school operates in a tenant-isolated cloud workspace in the India region with daily automated database backups, TLS encryption, role-based access control, and 60-day post-expiry data retention. For Aadhaar, MyZkool optionally stores only the last four digits and never requires complete Aadhaar numbers.",
  },
  {
    question: "Which education boards and fee workflows are supported?",
    answer:
      "MyZkool supports CBSE, ICSE / ISC, State Boards, and independent K-12 institutions. Fee workflows cover monthly/term structures, sibling or custom concessions, late fee rules, cash/cheque/UPI counter collection, Day Close reconciliation, and financial reports.",
  },
  {
    question: "Are Examinations, Staff Payroll, and Parent Portal live right now?",
    answer:
      "Admissions, Student Records, Fee Management, Attendance, School Website Builder, and Transport (on Pro) are live today. Examinations & Report Cards is in staged rollout, while a dedicated Parent Portal app and full Staff & Payroll suite are clearly listed on our upcoming roadmap.",
  },
];
