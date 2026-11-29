import React, { useState } from "react";
import { Link } from "react-router-dom";
import { Check, X } from "lucide-react";
import { PRICING_COMPARISON_ROWS } from "../../data/landingData";
import { DEFAULT_SUBSCRIPTION_PLANS } from "../../types/subscription";
import { calculatePlanPricing, formatINR } from "../../utils/pricing";
import { PLANS } from "../../constants/plans";
import { Reveal } from "../common/Reveal";

export interface PricingProps {
  onOpenDemo: (selectedPlan?: string) => void;
}

type CycleKey = "monthly" | "six_months" | "yearly";

function ComparisonCell({
  value,
  highlightText = false,
}: {
  value: boolean | string;
  highlightText?: boolean;
}) {
  if (typeof value !== "boolean") {
    return (
      <span
        className={`text-xs ${
          highlightText ? "font-bold text-[#1D4ED8]" : "font-semibold text-[#334155]"
        }`}
      >
        {value}
      </span>
    );
  }

  return value ? (
    <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-50 text-emerald-700">
      <Check className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
      <span className="sr-only">Included</span>
    </span>
  ) : (
    <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-slate-100 text-slate-600">
      <X className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
      <span className="sr-only">Not included</span>
    </span>
  );
}

export const Pricing: React.FC<PricingProps> = ({ onOpenDemo }) => {
  const [billingCycle, setBillingCycle] = useState<CycleKey>("monthly");

  const basicPlan = DEFAULT_SUBSCRIPTION_PLANS.find((p) => p.slug === "basic")!;
  const proPlan = DEFAULT_SUBSCRIPTION_PLANS.find((p) => p.slug === "pro")!;
  const customPlan = DEFAULT_SUBSCRIPTION_PLANS.find((p) => p.slug === "custom")!;

  const basicCalc = calculatePlanPricing(basicPlan, billingCycle);
  const proCalc = calculatePlanPricing(proPlan, billingCycle);

  return (
    <section
      className="py-16 md:py-24 bg-[#F8FAFC] border-b border-[#E2E8F0] scroll-mt-20"
      id="pricing"
      aria-label="Pricing and Plan Comparison"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <Reveal>
          <div className="max-w-3xl mx-auto text-center mb-12">
            <div className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-[#1D4ED8] text-xs font-bold tracking-wider uppercase mb-3.5">
              Transparent Pricing
            </div>
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold font-heading text-[#0F172A] tracking-tight">
              Clear Plans Built for Indian Schools
            </h2>
            <p className="mt-3.5 text-base sm:text-lg text-[#475569]">
              Every plan includes a 14-day free trial. Choose a billing interval
              that suits your school&apos;s budget.
            </p>

            {/* Billing Cycle Switcher */}
            <div
              role="group"
              aria-label="Billing interval"
              className="mt-8 inline-flex items-center p-1.5 bg-white rounded-full border border-[#E2E8F0] max-w-md w-full justify-between shadow-2xs"
            >
              <button
                type="button"
                onClick={() => setBillingCycle("monthly")}
                aria-pressed={billingCycle === "monthly"}
                className={`flex-1 py-2 text-xs sm:text-sm font-semibold rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] cursor-pointer ${
                  billingCycle === "monthly"
                    ? "bg-[#2563EB] text-white shadow-2xs"
                    : "text-[#475569] hover:text-[#0F172A]"
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle("six_months")}
                aria-pressed={billingCycle === "six_months"}
                className={`flex-1 py-2 text-xs sm:text-sm font-semibold rounded-full transition-colors flex items-center justify-center gap-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] cursor-pointer ${
                  billingCycle === "six_months"
                    ? "bg-[#2563EB] text-white shadow-2xs"
                    : "text-[#475569] hover:text-[#0F172A]"
                }`}
              >
                <span>6 Months</span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                    billingCycle === "six_months"
                      ? "bg-[#1D4ED8] text-white"
                      : "bg-emerald-100 text-emerald-800"
                  }`}
                >
                  5% off
                </span>
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle("yearly")}
                aria-pressed={billingCycle === "yearly"}
                className={`flex-1 py-2 text-xs sm:text-sm font-semibold rounded-full transition-colors flex items-center justify-center gap-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] cursor-pointer ${
                  billingCycle === "yearly"
                    ? "bg-[#2563EB] text-white shadow-2xs"
                    : "text-[#475569] hover:text-[#0F172A]"
                }`}
              >
                <span>12 Months</span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                    billingCycle === "yearly"
                      ? "bg-[#1D4ED8] text-white"
                      : "bg-emerald-100 text-emerald-800"
                  }`}
                >
                  10% off
                </span>
              </button>
            </div>
          </div>
        </Reveal>

        {/* 3-Tier Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-8 items-stretch mb-14">
          {/* 1. Basic Plan */}
          <div className="bg-white rounded-3xl border border-[#E2E8F0] p-7 flex flex-col justify-between shadow-2xs">
            <div>
              <div className="flex justify-between items-center gap-2 mb-4">
                <h3 className="text-xl font-bold font-heading text-[#0F172A]">
                  {basicPlan.name}
                </h3>
                <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[#475569]">
                  {basicPlan.student_capacity_label}
                </span>
              </div>

              <div className="mb-6">
                <div className="flex items-baseline gap-1">
                  <span className="text-4xl font-extrabold font-heading text-[#0F172A]">
                    {formatINR(basicCalc.effectiveMonthlyRate)}
                  </span>
                  <span className="text-sm text-[#64748B]">/ month</span>
                </div>
                <div className="text-xs text-[#64748B] mt-1">
                  {billingCycle === "monthly"
                    ? "Billed monthly (+ 18% GST)"
                    : `${basicCalc.formattedSubtotal} billed ${
                        billingCycle === "six_months" ? "every 6 months" : "annually"
                      } (${basicCalc.discountPercent}% off, + 18% GST)`}
                </div>
              </div>

              <div className="space-y-3 pb-6 border-t border-[#E2E8F0] pt-5 text-sm text-[#0F172A]">
                <div className="font-semibold text-xs text-[#64748B] uppercase tracking-wider">
                  Includes:
                </div>
                {[
                  `Up to ${PLANS.basic.studentCap} students & ${basicPlan.max_staff} staff`,
                  `Website Builder (up to ${PLANS.basic.features.website} pages, ${PLANS.basic.features.website_storage_mb} MB storage)`,
                  "Admissions & Student Directory + QR ID Cards",
                  "Fees, Invoicing & Razorpay Online Links",
                  "Daily & QR Attendance Tracking",
                  "WhatsApp Fee Reminders & Digital Receipts",
                ].map((feat) => (
                  <div key={feat} className="flex items-start gap-2.5">
                    <Check
                      className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>{feat}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2.5">
              <Link
                to="/register"
                className="w-full py-3 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold text-sm text-center block focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] transition-colors"
              >
                Start 14-Day Free Trial
              </Link>
              <button
                type="button"
                onClick={() => onOpenDemo("Basic")}
                className="w-full py-2.5 px-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] hover:border-[#2563EB] hover:text-[#2563EB] font-semibold text-xs transition-colors cursor-pointer"
              >
                Book Basic Plan Demo
              </button>
            </div>
          </div>

          {/* 2. Pro Plan */}
          <div className="bg-[#2563EB] text-white rounded-3xl border-2 border-[#1D4ED8] p-7 flex flex-col justify-between shadow-xl shadow-[#2563EB]/20 relative">
            <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 bg-[#0F172A] text-white px-4 py-1 rounded-full text-xs font-bold tracking-wide uppercase">
              Most Popular
            </div>

            <div>
              <div className="flex justify-between items-center gap-2 mb-4 mt-1">
                <h3 className="text-xl font-bold font-heading text-white">
                  {proPlan.name}
                </h3>
                <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-[#1D4ED8] border border-white/25 text-white">
                  {proPlan.student_capacity_label}
                </span>
              </div>

              <div className="mb-6">
                <div className="flex items-baseline gap-1">
                  <span className="text-4xl font-extrabold font-heading text-white">
                    {formatINR(proCalc.effectiveMonthlyRate)}
                  </span>
                  <span className="text-sm text-[#EFF6FF]">/ month</span>
                </div>
                <div className="text-xs text-[#EFF6FF] mt-1">
                  {billingCycle === "monthly"
                    ? "Billed monthly (+ 18% GST)"
                    : `${proCalc.formattedSubtotal} billed ${
                        billingCycle === "six_months" ? "every 6 months" : "annually"
                      } (${proCalc.discountPercent}% off, + 18% GST)`}
                </div>
              </div>

              <div className="space-y-3 pb-6 border-t border-white/20 pt-5 text-sm text-white">
                <div className="font-semibold text-xs text-[#EFF6FF] uppercase tracking-wider">
                  Everything in Basic, plus:
                </div>
                {[
                  `Up to ${PLANS.pro.studentCap.toLocaleString("en-IN")} students & ${proPlan.max_staff} staff`,
                  `Website Builder (up to ${PLANS.pro.features.website} pages, 1 GB storage)`,
                  "Transport Management (Vehicles, Routes & Zones)",
                  "Bulk Transport Assignment & Renewals",
                  "Priority Administrative Support",
                ].map((feat) => (
                  <div key={feat} className="flex items-start gap-2.5">
                    <Check
                      className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>{feat}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2.5">
              <Link
                to="/register"
                className="w-full py-3 px-4 rounded-xl bg-white text-[#2563EB] hover:bg-[#EFF6FF] font-bold text-sm text-center block focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white transition-colors"
              >
                Start 14-Day Free Trial
              </Link>
              <button
                type="button"
                onClick={() => onOpenDemo("Pro")}
                className="w-full py-2.5 px-4 rounded-xl border border-white/30 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-semibold text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white transition-colors cursor-pointer"
              >
                Book Pro Plan Demo
              </button>
            </div>
          </div>

          {/* 3. Custom Plan */}
          <div className="bg-white rounded-3xl border border-[#E2E8F0] p-7 flex flex-col justify-between shadow-2xs">
            <div>
              <div className="flex justify-between items-center gap-2 mb-4">
                <h3 className="text-xl font-bold font-heading text-[#0F172A]">
                  {customPlan.name}
                </h3>
                <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-[#F8FAFC] border border-[#E2E8F0] text-[#475569]">
                  {customPlan.student_capacity_label}
                </span>
              </div>

              <div className="mb-6">
                <div className="flex items-baseline gap-1">
                  <span className="text-3xl font-extrabold font-heading text-[#0F172A]">
                    Custom Quote
                  </span>
                </div>
                <div className="text-xs text-[#64748B] mt-1">
                  For large schools or multi-branch groups
                </div>
              </div>

              <div className="space-y-3 pb-6 border-t border-[#E2E8F0] pt-5 text-sm text-[#0F172A]">
                <div className="font-semibold text-xs text-[#64748B] uppercase tracking-wider">
                  Everything in Pro, plus:
                </div>
                {[
                  "Support for 1,800+ students",
                  "Multi-branch school configuration",
                  "Dedicated onboarding specialist",
                  "Tailored institutional billing terms",
                ].map((feat) => (
                  <div key={feat} className="flex items-start gap-2.5">
                    <Check
                      className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>{feat}</span>
                  </div>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => onOpenDemo("Custom")}
              className="w-full py-3 px-4 rounded-xl border border-[#2563EB] bg-white text-[#2563EB] hover:bg-[#EFF6FF] font-semibold text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] transition-colors cursor-pointer"
            >
              Contact Sales for a Quote
            </button>
          </div>
        </div>

        {/* Billing & GST Footnote */}
        <div className="mb-14 max-w-3xl mx-auto text-center space-y-1.5 text-xs text-[#64748B]">
          <p className="font-medium text-[#0F172A]">
            All plans include a 14-day free trial. Prepay for 6 months (5% off)
            or 12 months (10% off).
          </p>
          <p>
            Prices shown are exclusive of 18% GST. Accepted payment methods via
            Razorpay: UPI, Debit/Credit Cards, and NetBanking.{" "}
            <Link to="/refund-policy" className="text-[#2563EB] hover:underline font-medium">
              Refund Policy
            </Link>
          </p>
        </div>

        {/* Detailed Plan Comparison Table */}
        <div
          className="bg-white rounded-2xl sm:rounded-3xl border border-[#E2E8F0] shadow-2xs overflow-hidden"
          id="comparison-table"
        >
          <div className="p-6 sm:p-8 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-xl sm:text-2xl font-bold font-heading text-[#0F172A]">
                Detailed Plan Comparison
              </h3>
              <p className="text-sm text-[#475569] mt-1">
                Verified limits and active modules included in each tier.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenDemo()}
              className="text-xs font-semibold px-4 py-2.5 bg-[#2563EB] text-white rounded-xl hover:bg-[#1D4ED8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] transition-colors cursor-pointer"
            >
              Talk to Our Team
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-white text-[#0F172A]">
                  <th scope="col" className="py-4 px-6 font-bold text-sm sm:text-base">
                    Capability / Limit
                  </th>
                  <th
                    scope="col"
                    className="py-4 px-6 font-bold text-sm sm:text-base text-center w-40"
                  >
                    Basic
                  </th>
                  <th
                    scope="col"
                    className="py-4 px-6 font-bold text-sm sm:text-base text-center w-44 bg-[#EFF6FF]/70 text-[#2563EB]"
                  >
                    Pro
                  </th>
                  <th
                    scope="col"
                    className="py-4 px-6 font-bold text-sm sm:text-base text-center w-40"
                  >
                    Custom
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {PRICING_COMPARISON_ROWS.map((row, idx) => (
                  <tr
                    key={row.feature}
                    className={idx % 2 === 0 ? "bg-white" : "bg-[#F8FAFC]"}
                  >
                    <th
                      scope="row"
                      className="py-3.5 px-6 font-medium text-[#0F172A] text-left"
                    >
                      {row.feature}
                    </th>

                    {/* Basic cell */}
                    <td className="py-3.5 px-6 text-center">
                      <ComparisonCell value={row.basic} />
                    </td>

                    {/* Pro cell */}
                    <td className="py-3.5 px-6 text-center bg-[#EFF6FF]/40">
                      <ComparisonCell value={row.pro} highlightText />
                    </td>

                    {/* Custom cell */}
                    <td className="py-3.5 px-6 text-center">
                      <ComparisonCell value={row.custom} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
};

export default Pricing;
