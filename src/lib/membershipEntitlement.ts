import type {
  MembershipBillingSource,
  MembershipPricingTier,
} from "../types/membershipBilling";

export type MembershipEntitlementInput = {
  billing_source: MembershipBillingSource;
  pricing_tier: MembershipPricingTier;
  stripe_subscription_status: string | null;
  /**
   * Founding cohort pay window end. NULL means launch deadline not set yet —
   * founding members remain entitled (safe deploy). Once set, entitled while now < deadline.
   */
  transition_deadline?: string | null;
  comped_expires_at?: string | null;
  /** Defaults to Date.now(); injectable for tests. */
  nowMs?: number;
};

function isStripeEntitled(status: string | null | undefined): boolean {
  const normalized = (status ?? "").trim().toLowerCase();
  return normalized === "active" || normalized === "trialing";
}

function isWithinFoundingTransition(input: MembershipEntitlementInput, nowMs: number): boolean {
  if (input.pricing_tier !== "founding") return false;

  // Deadline not set yet (pre-launch / safe deploy): keep access.
  if (input.transition_deadline == null || input.transition_deadline === "") {
    return true;
  }

  const deadlineMs = Date.parse(input.transition_deadline);
  if (Number.isNaN(deadlineMs)) return false;
  return nowMs < deadlineMs;
}

/**
 * Pure entitlement rule for EliteTee membership V1.
 * - admin grandfathered: always entitled
 * - admin comped: entitled until optional expires_at
 * - stripe: entitled only for active|trialing (no past_due grace)
 * - founding transition: entitled while deadline is null OR now < deadline
 * - otherwise not entitled (e.g. standard unpaid, founding past deadline unpaid)
 */
export function isMembershipEntitled(input: MembershipEntitlementInput | null | undefined): boolean {
  if (!input) return false;

  const nowMs = input.nowMs ?? Date.now();

  if (input.billing_source === "grandfathered") {
    return true;
  }

  if (input.billing_source === "comped") {
    if (!input.comped_expires_at) return true;
    const expires = Date.parse(input.comped_expires_at);
    if (Number.isNaN(expires)) return false;
    return expires > nowMs;
  }

  if (input.billing_source === "stripe" && isStripeEntitled(input.stripe_subscription_status)) {
    return true;
  }

  // Unpaid founding cohort during transition (including pre-launch null deadline).
  if (isWithinFoundingTransition(input, nowMs)) {
    return true;
  }

  return false;
}
