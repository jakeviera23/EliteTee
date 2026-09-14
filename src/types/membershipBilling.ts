/**
 * Membership billing types (Stripe subscriptions V1).
 * Entitlement is derived server-side from billing_source + stripe_subscription_status.
 * No past-due grace in V1.
 */

export type MembershipBillingSource = "stripe" | "grandfathered" | "comped";

/** Subset of Stripe Subscription.status values we persist as raw text. */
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
  last_stripe_event_id: string | null;
  created_at: string;
  updated_at: string;
};
