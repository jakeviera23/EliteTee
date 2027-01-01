/**
 * Member-facing billing summary + Customer Portal helpers.
 * Never accept another member's IDs. Never expose Stripe customer/subscription IDs.
 */

import type { MembershipBillingSource, MembershipPricingTier } from "../types/membershipBilling";
import { supabase } from "./supabase";

export type OwnMembershipBillingSummary = {
  ok: boolean;
  reason?: string;
  member_profile_id?: string;
  pricing_tier: MembershipPricingTier | null;
  billing_source: MembershipBillingSource | null;
  billing_required: boolean;
  entitled: boolean;
  transition_deadline: string | null;
  stripe_subscription_status: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  has_stripe_customer: boolean;
  payment_required: boolean;
};

const BILLING_SOURCES = new Set(["none", "stripe", "grandfathered", "comped"]);

function asTier(value: unknown): MembershipPricingTier | null {
  const tier = String(value ?? "").trim().toLowerCase();
  return tier === "founding" || tier === "standard" ? tier : null;
}

function asSource(value: unknown): MembershipBillingSource | null {
  const source = String(value ?? "").trim().toLowerCase();
  return BILLING_SOURCES.has(source) ? (source as MembershipBillingSource) : null;
}

export function parseOwnMembershipBillingSummary(
  data: unknown,
): OwnMembershipBillingSummary | null {
  if (!data || typeof data !== "object") return null;
  const row = data as Record<string, unknown>;
  return {
    ok: row.ok === true,
    reason: typeof row.reason === "string" ? row.reason : undefined,
    member_profile_id: typeof row.member_profile_id === "string" ? row.member_profile_id : undefined,
    pricing_tier: asTier(row.pricing_tier),
    billing_source: asSource(row.billing_source),
    billing_required: row.billing_required !== false,
    entitled: row.entitled === true,
    transition_deadline:
      typeof row.transition_deadline === "string" ? row.transition_deadline : null,
    stripe_subscription_status:
      typeof row.stripe_subscription_status === "string" ? row.stripe_subscription_status : null,
    current_period_end: typeof row.current_period_end === "string" ? row.current_period_end : null,
    cancel_at_period_end: row.cancel_at_period_end === true,
    has_stripe_customer: row.has_stripe_customer === true,
    payment_required: row.payment_required === true,
  };
}

export function membershipBillingStatusLabel(summary: OwnMembershipBillingSummary): string {
  if (summary.billing_source === "grandfathered") return "Complimentary membership";
  if (summary.billing_source === "comped") return "Complimentary membership";
  if (summary.billing_source === "stripe") {
    const status = (summary.stripe_subscription_status ?? "").trim().toLowerCase();
    if (status === "active" || status === "trialing") {
      return summary.cancel_at_period_end ? "Active — cancels at period end" : "Active";
    }
    if (status === "past_due" || status === "unpaid") return "Payment failed";
    if (status === "canceled") return "Canceled";
    if (status) return status.replace(/_/g, " ");
  }
  if (summary.pricing_tier === "founding" && summary.entitled) {
    return "Founding member access";
  }
  if (summary.payment_required) return "Payment required";
  return "Membership billing";
}

export function membershipBillingStatusDetail(summary: OwnMembershipBillingSummary): string {
  if (summary.billing_source === "grandfathered" || summary.billing_source === "comped") {
    return "Your membership is complimentary. No payment method is required.";
  }
  if (summary.pricing_tier === "founding" && summary.entitled && summary.billing_source !== "stripe") {
    if (!summary.transition_deadline) {
      return "Founding members keep access while the founding window remains open. You will not be charged until billing is opened for your membership.";
    }
    return "Founding members keep access through the founding window. You can add a payment method before that window closes.";
  }
  if (summary.billing_source === "stripe" && summary.current_period_end) {
    const date = new Date(summary.current_period_end);
    if (!Number.isNaN(date.getTime())) {
      const formatted = date.toLocaleDateString(undefined, {
        month: "long",
        day: "numeric",
        year: "numeric",
      });
      return summary.cancel_at_period_end
        ? `Access continues through ${formatted}.`
        : `Current period renews on ${formatted}.`;
    }
  }
  if (summary.payment_required) {
    return "Choose a monthly or annual plan to activate membership billing.";
  }
  return "Manage your EliteTee membership billing.";
}

export async function fetchOwnMembershipBillingSummary(): Promise<{
  data: OwnMembershipBillingSummary | null;
  error: Error | null;
}> {
  if (!supabase) {
    return { data: null, error: new Error("Supabase is not configured.") };
  }

  const { data, error } = await supabase.rpc("get_own_membership_billing_summary");
  if (error) {
    return { data: null, error: new Error(error.message) };
  }
  return { data: parseOwnMembershipBillingSummary(data), error: null };
}

export type CreateMembershipPortalResult =
  | { ok: true; url: string }
  | { ok: false; error: string; code?: string };

export async function createMembershipPortalSession(): Promise<CreateMembershipPortalResult> {
  if (!supabase) {
    return { ok: false, error: "Supabase is not configured.", code: "config" };
  }

  const { data, error } = await supabase.functions.invoke("create-membership-portal", {
    body: {},
  });

  if (error) {
    return { ok: false, error: error.message ?? "Billing portal request failed", code: "invoke" };
  }

  const row = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  const url = typeof row?.url === "string" ? row.url.trim() : "";
  if (!url) {
    return {
      ok: false,
      error: typeof row?.error === "string" ? row.error : "Billing portal URL missing",
      code: typeof row?.code === "string" ? row.code : "portal",
    };
  }

  return { ok: true, url };
}
