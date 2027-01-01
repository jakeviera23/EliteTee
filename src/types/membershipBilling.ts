/**
 * Membership billing types (Stripe subscriptions V1).
 * Entitlement is derived server-side — never trust the client for price IDs or tier.
 */

export type MembershipBillingSource = "none" | "stripe" | "grandfathered" | "comped";

export type MembershipPricingTier = "founding" | "standard";

/** Subset of Stripe Subscription.status values we may persist as raw text. */
export type StripeSubscriptionStatus =
  | "active"
  | "trialing"
  | "past_due"
  | "canceled"
  | "unpaid"
  | "incomplete"
  | "incomplete_expired"
  | "paused"
  | string;

export type MembershipBillingRecord = {
  id: string;
  member_profile_id: string;
  membership_application_id: string | null;
  user_id: string | null;
  billing_source: MembershipBillingSource;
  pricing_tier: MembershipPricingTier;
  billing_required: boolean;
  /** NULL until launch sets rollout+14 days. NULL does not revoke access. */
  transition_deadline: string | null;
  stripe_subscription_status: string | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  stripe_price_id: string | null;
  stripe_product_id: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  comped_by_email: string | null;
  comped_reason: string | null;
  comped_expires_at: string | null;
  /** When admin set billing_source=comped (Stage 6+). */
  comped_at?: string | null;
  grandfathered_by_email?: string | null;
  grandfathered_reason?: string | null;
  grandfathered_at?: string | null;
  last_stripe_event_id: string | null;
  created_at: string;
  updated_at: string;
};

/** Intended founding window length after production rollout (days). */
export const FOUNDING_TRANSITION_DAYS = 14;
