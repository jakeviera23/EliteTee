import type { MembershipBillingSource } from "../types/membershipBilling";

export type MembershipEntitlementInput = {
  billing_source: MembershipBillingSource;
  stripe_subscription_status: string | null;
  comped_expires_at?: string | null;
  /** Defaults to Date.now(); injectable for tests. */
  nowMs?: number;
};

/**
 * Pure entitlement rule for EliteTee membership V1.
 * - grandfathered: always entitled
 * - comped: entitled until optional expires_at
 * - stripe: entitled only when raw status is active or trialing (no past_due grace)
 * - missing row / unknown source: not entitled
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

  if (input.billing_source === "stripe") {
    const status = (input.stripe_subscription_status ?? "").trim().toLowerCase();
    return status === "active" || status === "trialing";
  }

  return false;
}
