/**
 * Checkout return handling for /invite/:token?checkout=success|cancel.
 * Query params are UX-only — never grant entitlement from checkout=success.
 */

import type { InviteActivationResult } from "./inviteCompletion";
import { finishInviteActivationAfterAuth } from "./inviteCompletion";
import type { MembershipPricingTier } from "../types/membershipBilling";
import { supabase } from "./supabase";

export type CheckoutReturnKind = "success" | "cancel" | "none";

export function parseCheckoutReturnParam(
  search: string | URLSearchParams | null | undefined,
): CheckoutReturnKind {
  const params =
    typeof search === "string"
      ? new URLSearchParams(search.startsWith("?") ? search.slice(1) : search)
      : search ?? new URLSearchParams();

  const raw = (params.get("checkout") ?? "").trim().toLowerCase();
  if (raw === "success") return "success";
  if (raw === "cancel") return "cancel";
  return "none";
}

/** checkout=success must never itself mean entitled. */
export function checkoutSuccessGrantsAccess(): false {
  return false;
}

export type MembershipCheckoutPlanContext = {
  ok: boolean;
  reason?: string;
  application_id?: string;
  member_profile_id?: string | null;
  pricing_tier?: MembershipPricingTier | null;
  billing_required?: boolean;
  entitled?: boolean;
  billing_source?: string | null;
  has_billing_row?: boolean;
  stripe_subscription_status?: string | null;
  payment_required?: boolean;
};

export async function fetchMembershipCheckoutPlanContext(): Promise<{
  data: MembershipCheckoutPlanContext | null;
  error: Error | null;
}> {
  if (!supabase) {
    return { data: null, error: new Error("Supabase is not configured.") };
  }

  const { data, error } = await supabase.rpc("get_membership_checkout_plan_context");
  if (error) {
    return { data: null, error: new Error(error.message) };
  }

  if (!data || typeof data !== "object") {
    return { data: null, error: null };
  }

  const row = data as Record<string, unknown>;
  const tierRaw = String(row.pricing_tier ?? "").trim().toLowerCase();
  const pricing_tier =
    tierRaw === "founding" || tierRaw === "standard" ? tierRaw : null;

  return {
    data: {
      ok: row.ok === true,
      reason: typeof row.reason === "string" ? row.reason : undefined,
      application_id: typeof row.application_id === "string" ? row.application_id : undefined,
      member_profile_id:
        typeof row.member_profile_id === "string" ? row.member_profile_id : null,
      pricing_tier,
      billing_required: row.billing_required === true,
      entitled: row.entitled === true,
      billing_source: typeof row.billing_source === "string" ? row.billing_source : null,
      has_billing_row: row.has_billing_row === true,
      stripe_subscription_status:
        typeof row.stripe_subscription_status === "string"
          ? row.stripe_subscription_status
          : null,
      payment_required: row.payment_required === true,
    },
    error: null,
  };
}

export type CheckoutConfirmationPollResult =
  | { status: "activated"; activation: InviteActivationResult }
  | { status: "pending"; activation: InviteActivationResult | null }
  | { status: "failed"; activation: InviteActivationResult | null; message: string };

export type CheckoutConfirmationDeps = {
  finishInviteActivationAfterAuth: typeof finishInviteActivationAfterAuth;
  fetchMembershipCheckoutPlanContext: typeof fetchMembershipCheckoutPlanContext;
  sleep?: (ms: number) => Promise<void>;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * After Stripe redirects with ?checkout=success, wait for webhook-derived entitlement
 * then continue invite activation. Does not treat the query param as payment proof.
 */
export async function waitForCheckoutEntitlementThenActivate(
  options: {
    inviteToken: string;
    maxAttempts?: number;
    intervalMs?: number;
  },
  deps: CheckoutConfirmationDeps = {
    finishInviteActivationAfterAuth,
    fetchMembershipCheckoutPlanContext,
    sleep: defaultSleep,
  },
): Promise<CheckoutConfirmationPollResult> {
  const maxAttempts = options.maxAttempts ?? 8;
  const intervalMs = options.intervalMs ?? 1500;
  const sleep = deps.sleep ?? defaultSleep;

  let lastActivation: InviteActivationResult | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const { data: plan } = await deps.fetchMembershipCheckoutPlanContext();
    if (plan?.entitled) {
      const activation = await deps.finishInviteActivationAfterAuth({
        inviteToken: options.inviteToken,
      });
      lastActivation = activation;
      if (activation.ok) {
        return { status: "activated", activation };
      }
      // Entitled but activation failed (e.g. email mismatch) — stop polling.
      return {
        status: "failed",
        activation,
        message: activation.message,
      };
    }

    // Also try activation in case entitlement flipped mid-poll via redeem path.
    const activation = await deps.finishInviteActivationAfterAuth({
      inviteToken: options.inviteToken,
    });
    lastActivation = activation;
    if (activation.ok) {
      return { status: "activated", activation };
    }

    if (activation.reason !== "payment_required" && attempt === maxAttempts - 1) {
      return {
        status: "failed",
        activation,
        message: activation.message,
      };
    }

    if (attempt < maxAttempts - 1) {
      await sleep(intervalMs);
    }
  }

  return {
    status: "pending",
    activation: lastActivation,
  };
}
