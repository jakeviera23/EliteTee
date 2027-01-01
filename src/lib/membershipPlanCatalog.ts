/**
 * Member-facing membership plan catalog (display only).
 * Amounts are fixed product copy keyed by server-owned pricing_tier.
 * Never take tier from URL/query params. Never expose Stripe Price IDs.
 */

import type { MembershipPricingTier } from "../types/membershipBilling";
import type { MembershipCheckoutInterval } from "./membershipCheckout";
import { MEMBERSHIP_CATALOG_DISPLAY_USD } from "./membershipCheckout";

export const MEMBERSHIP_PLAN_HEADLINE = "EliteTee Membership";

export const MEMBERSHIP_PLAN_LEAD =
  "Join a private network built for serious golfers — build trusted relationships, discover courses, connect when traveling, and expand your golf network through the game.";

export const MEMBERSHIP_PLAN_DISCLAIMER =
  "EliteTee membership does not guarantee access to any golf club, tee time, or specific introduction.";

export const FOUNDING_MEMBER_PRICING_LABEL = "Founding Member Pricing";

export const FOUNDING_MEMBER_PRICING_NOTE =
  "This preferred rate is available because you joined EliteTee early.";

export type MembershipPlanOption = {
  interval: MembershipCheckoutInterval;
  /** Display dollars, e.g. 40 */
  amountUsd: number;
  label: string;
  /** e.g. "$40/month" */
  priceLabel: string;
  /** Annual savings vs 12× monthly, when interval is year; otherwise null */
  annualSavingsUsd: number | null;
  annualSavingsLabel: string | null;
};

export type MembershipPlanCatalog = {
  pricingTier: MembershipPricingTier;
  headline: string;
  lead: string;
  disclaimer: string;
  foundingLabel: string | null;
  foundingNote: string | null;
  options: MembershipPlanOption[];
};

function annualSavings(monthly: number, yearly: number): number {
  return monthly * 12 - yearly;
}

/**
 * Build the two selectable plans for a server-owned tier.
 * Rejects unknown tiers rather than inventing Founding for Standard users.
 */
export function buildMembershipPlanCatalog(
  pricingTier: MembershipPricingTier | null | undefined,
): MembershipPlanCatalog | null {
  if (pricingTier !== "founding" && pricingTier !== "standard") {
    return null;
  }

  if (pricingTier === "founding") {
    const month = MEMBERSHIP_CATALOG_DISPLAY_USD.founding_month;
    const year = MEMBERSHIP_CATALOG_DISPLAY_USD.founding_year;
    const savings = annualSavings(month, year);
    return {
      pricingTier: "founding",
      headline: MEMBERSHIP_PLAN_HEADLINE,
      lead: MEMBERSHIP_PLAN_LEAD,
      disclaimer: MEMBERSHIP_PLAN_DISCLAIMER,
      foundingLabel: FOUNDING_MEMBER_PRICING_LABEL,
      foundingNote: FOUNDING_MEMBER_PRICING_NOTE,
      options: [
        {
          interval: "month",
          amountUsd: month,
          label: "Monthly",
          priceLabel: `$${month}/month`,
          annualSavingsUsd: null,
          annualSavingsLabel: null,
        },
        {
          interval: "year",
          amountUsd: year,
          label: "Annual",
          priceLabel: `$${year}/year`,
          annualSavingsUsd: savings,
          annualSavingsLabel: `Saves $${savings} vs paying monthly for 12 months`,
        },
      ],
    };
  }

  const month = MEMBERSHIP_CATALOG_DISPLAY_USD.standard_month;
  const year = MEMBERSHIP_CATALOG_DISPLAY_USD.standard_year;
  const savings = annualSavings(month, year);
  return {
    pricingTier: "standard",
    headline: MEMBERSHIP_PLAN_HEADLINE,
    lead: MEMBERSHIP_PLAN_LEAD,
    disclaimer: MEMBERSHIP_PLAN_DISCLAIMER,
    foundingLabel: null,
    foundingNote: null,
    options: [
      {
        interval: "month",
        amountUsd: month,
        label: "Monthly",
        priceLabel: `$${month}/month`,
        annualSavingsUsd: null,
        annualSavingsLabel: null,
      },
      {
        interval: "year",
        amountUsd: year,
        label: "Annual",
        priceLabel: `$${year}/year`,
        annualSavingsUsd: savings,
        annualSavingsLabel: `Saves $${savings} vs paying monthly for 12 months`,
      },
    ],
  };
}

/**
 * Resolve display tier from server plan context only.
 * Query params / client hints must not override this.
 */
export function resolvePlanCatalogFromServerTier(
  serverPricingTier: string | null | undefined,
): MembershipPlanCatalog | null {
  const tier = String(serverPricingTier ?? "").trim().toLowerCase();
  if (tier === "founding" || tier === "standard") {
    return buildMembershipPlanCatalog(tier);
  }
  return null;
}
