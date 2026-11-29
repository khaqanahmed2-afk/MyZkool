import type {
  SubscriptionPlan,
  BillingCycle,
  PlanPriceCalculation,
} from "../types/subscription";

const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

const inrCentsFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export const formatINR = (amount: number | null | undefined): string => {
  if (amount === null || amount === undefined) return "Custom Quote";
  return inrFormatter.format(amount);
};

export const formatINRCents = (amount: number | null | undefined): string => {
  if (amount === null || amount === undefined) return "Custom Quote";
  return inrCentsFormatter.format(amount);
};

/**
 * Pure pricing & statutory 18% GST calculation for landing and onboarding views.
 */
export function calculatePlanPricing(
  plan: SubscriptionPlan,
  billingCycle: BillingCycle
): PlanPriceCalculation {
  const isCustomQuote =
    plan.slug.toLowerCase() === "custom" || plan.price_monthly === null;

  if (isCustomQuote) {
    return {
      planSlug: plan.slug,
      billingCycle,
      baseMonthlyRate: null,
      durationMonths:
        billingCycle === "monthly" ? 1 : billingCycle === "six_months" ? 6 : 12,
      subtotal: null,
      discountPercent: 0,
      savingsAmount: 0,
      effectiveMonthlyRate: null,
      gstRatePercent: 18,
      gstAmount: null,
      totalAmountWithGst: null,
      formattedSubtotal: "Custom Quote",
      formattedGst: "Custom Quote",
      formattedTotal: "Custom Quote",
      isCustomQuote: true,
    };
  }

  const baseMonthlyRate = plan.price_monthly ?? 0;
  let durationMonths = 1;
  let discountPercent = 0;
  let subtotal = baseMonthlyRate;

  if (billingCycle === "monthly") {
    durationMonths = 1;
    discountPercent = 0;
    subtotal = plan.price_monthly ?? 0;
  } else if (billingCycle === "six_months") {
    durationMonths = 6;
    discountPercent = 5;
    subtotal = plan.price_six_months ?? Math.round(baseMonthlyRate * 6 * 0.95);
  } else if (billingCycle === "yearly") {
    durationMonths = 12;
    discountPercent = 10;
    subtotal = plan.price_yearly ?? Math.round(baseMonthlyRate * 12 * 0.9);
  }

  const effectiveMonthlyRate = Math.round(subtotal / durationMonths);
  const regularTotal = baseMonthlyRate * durationMonths;
  const savingsAmount = Math.max(0, regularTotal - subtotal);
  const gstRatePercent = 18;
  const gstAmount = Math.round(subtotal * 0.18 * 100) / 100;
  const totalAmountWithGst = Math.round((subtotal + gstAmount) * 100) / 100;

  return {
    planSlug: plan.slug,
    billingCycle,
    baseMonthlyRate,
    durationMonths,
    subtotal,
    discountPercent,
    savingsAmount,
    effectiveMonthlyRate,
    gstRatePercent,
    gstAmount,
    totalAmountWithGst,
    formattedSubtotal: formatINR(subtotal),
    formattedGst: formatINRCents(gstAmount),
    formattedTotal: formatINRCents(totalAmountWithGst),
    isCustomQuote: false,
  };
}
