/**
 * Admin membership billing helpers (Stage 6).
 * Comp/grandfather are server RPC-only — members cannot self-assign free status.
 */

import type {
  MembershipBillingRecord,
  MembershipBillingSource,
  MembershipPricingTier,
  StripeSubscriptionStatus,
} from "../types/membershipBilling";
import { supabase } from "./supabase";

export type AdminBillingStatusKind =
  | "standard_paid"
  | "founding_paid"
  | "comped"
  | "grandfathered"
  | "standard_unpaid"
  | "founding_unpaid"
  | "unknown";

export type AdminBillingStatus = {
  kind: AdminBillingStatusKind;
  label: string;
};

export type AdminMembershipBillingRow = Pick<
  MembershipBillingRecord,
  | "member_profile_id"
  | "billing_source"
  | "pricing_tier"
  | "billing_required"
  | "stripe_subscription_status"
  | "comped_by_email"
  | "comped_reason"
  | "comped_expires_at"
> & {
  comped_at?: string | null;
  grandfathered_by_email?: string | null;
  grandfathered_reason?: string | null;
  grandfathered_at?: string | null;
};

function normalizeStatus(status: string | null | undefined): string {
  return (status ?? "").trim().toLowerCase();
}

function isStripePaid(status: string | null | undefined): boolean {
  const normalized = normalizeStatus(status);
  return normalized === "active" || normalized === "trialing";
}

/** Human-readable billing badge for admin member cards. */
export function describeAdminBillingStatus(input: {
  billing_source?: MembershipBillingSource | null;
  pricing_tier?: MembershipPricingTier | null;
  stripe_subscription_status?: string | null;
} | null | undefined): AdminBillingStatus {
  if (!input?.billing_source && !input?.pricing_tier) {
    return { kind: "unknown", label: "Billing unset" };
  }

  if (input.billing_source === "grandfathered") {
    return { kind: "grandfathered", label: "Grandfathered" };
  }

  if (input.billing_source === "comped") {
    return { kind: "comped", label: "Comped" };
  }

  const paid = input.billing_source === "stripe" && isStripePaid(input.stripe_subscription_status);

  if (input.pricing_tier === "founding") {
    return paid
      ? { kind: "founding_paid", label: "Founding paid" }
      : { kind: "founding_unpaid", label: "Founding — unpaid" };
  }

  if (input.pricing_tier === "standard") {
    return paid
      ? { kind: "standard_paid", label: "Standard paid" }
      : { kind: "standard_unpaid", label: "Standard — payment required" };
  }

  return { kind: "unknown", label: "Billing unset" };
}

export function validateAdminCompReason(reason: string | null | undefined): {
  ok: true;
  reason: string;
} | {
  ok: false;
  error: string;
} {
  const trimmed = (reason ?? "").trim();
  if (trimmed.length < 3) {
    return { ok: false, error: "Comp reason is required (at least 3 characters)." };
  }
  return { ok: true, reason: trimmed };
}

/** Shape written on approve for new post-rollout applicants (tests / docs). */
export function standardApprovalBillingDefaults(): {
  pricing_tier: "standard";
  billing_required: true;
  billing_source: "none";
} {
  return {
    pricing_tier: "standard",
    billing_required: true,
    billing_source: "none",
  };
}

export async function ensureStandardBillingOnApproval(options: {
  applicationId: string;
  memberProfileId: string;
}) {
  if (!supabase) {
    return { data: null, error: new Error("Supabase is not configured.") };
  }

  const { data, error } = await supabase.rpc("admin_ensure_standard_billing_on_approval", {
    p_application_id: options.applicationId,
    p_member_profile_id: options.memberProfileId,
  });

  if (error) {
    return { data: null, error: new Error(error.message) };
  }

  return { data, error: null };
}

export async function setMembershipComped(options: {
  memberProfileId: string;
  reason: string;
  expiresAt?: string | null;
}) {
  if (!supabase) {
    return { data: null, error: new Error("Supabase is not configured.") };
  }

  const validated = validateAdminCompReason(options.reason);
  if (!validated.ok) {
    return { data: null, error: new Error(validated.error) };
  }

  const { data, error } = await supabase.rpc("admin_set_membership_comped", {
    p_member_profile_id: options.memberProfileId,
    p_reason: validated.reason,
    p_expires_at: options.expiresAt?.trim() || null,
  });

  if (error) {
    return { data: null, error: new Error(error.message) };
  }

  return { data, error: null };
}

export async function setMembershipGrandfathered(options: {
  memberProfileId: string;
  reason?: string | null;
}) {
  if (!supabase) {
    return { data: null, error: new Error("Supabase is not configured.") };
  }

  const { data, error } = await supabase.rpc("admin_set_membership_grandfathered", {
    p_member_profile_id: options.memberProfileId,
    p_reason: options.reason?.trim() || null,
  });

  if (error) {
    return { data: null, error: new Error(error.message) };
  }

  return { data, error: null };
}

export async function fetchMembershipBillingForAdmin(profileIds: string[]) {
  if (!supabase) {
    return { data: [] as AdminMembershipBillingRow[], error: new Error("Supabase is not configured.") };
  }

  const ids = [...new Set(profileIds.map((id) => id.trim()).filter(Boolean))];
  if (ids.length === 0) {
    return { data: [], error: null };
  }

  const { data, error } = await supabase
    .from("membership_billing")
    .select(
      "member_profile_id, billing_source, pricing_tier, billing_required, stripe_subscription_status, comped_by_email, comped_reason, comped_expires_at, comped_at, grandfathered_by_email, grandfathered_reason, grandfathered_at",
    )
    .in("member_profile_id", ids);

  if (error) {
    return { data: [] as AdminMembershipBillingRow[], error: new Error(error.message) };
  }

  const rows = (data ?? []).map((row) => {
    const record = row as Record<string, unknown>;
    return {
      member_profile_id: String(record.member_profile_id ?? ""),
      billing_source: String(record.billing_source ?? "none") as MembershipBillingSource,
      pricing_tier: String(record.pricing_tier ?? "standard") as MembershipPricingTier,
      billing_required: record.billing_required === true,
      stripe_subscription_status: record.stripe_subscription_status
        ? (String(record.stripe_subscription_status) as StripeSubscriptionStatus)
        : null,
      comped_by_email: record.comped_by_email ? String(record.comped_by_email) : null,
      comped_reason: record.comped_reason ? String(record.comped_reason) : null,
      comped_expires_at: record.comped_expires_at ? String(record.comped_expires_at) : null,
      comped_at: record.comped_at ? String(record.comped_at) : null,
      grandfathered_by_email: record.grandfathered_by_email
        ? String(record.grandfathered_by_email)
        : null,
      grandfathered_reason: record.grandfathered_reason
        ? String(record.grandfathered_reason)
        : null,
      grandfathered_at: record.grandfathered_at ? String(record.grandfathered_at) : null,
    } satisfies AdminMembershipBillingRow;
  });

  return { data: rows, error: null };
}
