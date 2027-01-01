/**
 * EliteTee membership Checkout Session helpers (Stage 4).
 * Client may supply only { interval: "month" | "year" }.
 * Server selects Stripe Price IDs from membership_billing.pricing_tier + env map.
 * Never trust client price IDs, tiers, or amounts.
 *
 * Idempotency: always pass a fresh attemptKey per intentional Checkout start so
 * cancel → retry cannot reuse an abandoned Stripe Checkout Session.
 */

import type {
  MembershipBillingSource,
  MembershipPricingTier,
} from "../types/membershipBilling";
import { supabase } from "./supabase";

export type MembershipCheckoutInterval = "month" | "year";

/** Catalog display amounts (USD) — documentation/tests only; never taken from the client. */
export const MEMBERSHIP_CATALOG_DISPLAY_USD = {
  founding_month: 40,
  founding_year: 299,
  standard_month: 40,
  standard_year: 400,
} as const;

export const MEMBERSHIP_CHECKOUT_PRICE_ENV_KEYS = {
  founding_month: "STRIPE_PRICE_FOUNDING_MONTHLY",
  founding_year: "STRIPE_PRICE_FOUNDING_YEARLY",
  standard_month: "STRIPE_PRICE_STANDARD_MONTHLY",
  standard_year: "STRIPE_PRICE_STANDARD_YEARLY",
} as const;

export type MembershipCheckoutPriceMap = {
  foundingMonthly: string;
  foundingYearly: string;
  standardMonthly: string;
  standardYearly: string;
};

export type MembershipCheckoutBillingSnapshot = {
  billing_source: MembershipBillingSource;
  pricing_tier: MembershipPricingTier;
  stripe_subscription_status: string | null;
  stripe_subscription_id?: string | null;
  stripe_customer_id?: string | null;
  comped_expires_at?: string | null;
};

export type MembershipCheckoutEligibility =
  | { allowed: true }
  | {
      allowed: false;
      code:
        | "grandfathered"
        | "comped"
        | "subscription_active"
        | "missing_tier";
      message: string;
    };

const FORBIDDEN_CLIENT_KEYS = [
  "priceId",
  "price_id",
  "stripePriceId",
  "stripe_price_id",
  "price",
  "pricing_tier",
  "pricingTier",
  "tier",
  "amount",
  "amounts",
  "unit_amount",
] as const;

function isCompedStillValid(
  expiresAt: string | null | undefined,
  nowMs: number,
): boolean {
  if (expiresAt == null || expiresAt === "") return true;
  const expires = Date.parse(expiresAt);
  if (Number.isNaN(expires)) return false;
  return expires > nowMs;
}

function normalizeStatus(status: string | null | undefined): string {
  return (status ?? "").trim().toLowerCase();
}

/**
 * Reject client-supplied price IDs / tiers / amounts. Accept only interval.
 */
export function parseMembershipCheckoutRequest(body: unknown):
  | { ok: true; interval: MembershipCheckoutInterval }
  | { ok: false; error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "Invalid JSON body" };
  }

  const row = body as Record<string, unknown>;
  for (const key of FORBIDDEN_CLIENT_KEYS) {
    if (key in row && row[key] !== undefined && row[key] !== null) {
      return {
        ok: false,
        error: "Client must not supply Stripe price IDs, tiers, or amounts",
      };
    }
  }

  const interval = String(row.interval ?? "").trim().toLowerCase();
  if (interval !== "month" && interval !== "year") {
    return { ok: false, error: 'interval must be "month" or "year"' };
  }

  return { ok: true, interval };
}

/**
 * Map server-owned pricing_tier + client interval → Stripe Price ID from env map.
 * Founding members can only receive founding prices; standard only standard.
 */
export function resolveMembershipCheckoutPriceId(options: {
  pricingTier: MembershipPricingTier;
  interval: MembershipCheckoutInterval;
  prices: MembershipCheckoutPriceMap;
}): string {
  const { pricingTier, interval, prices } = options;

  if (pricingTier === "founding") {
    const priceId =
      interval === "month" ? prices.foundingMonthly.trim() : prices.foundingYearly.trim();
    if (!priceId) {
      throw new Error(
        `Missing Stripe price for founding/${interval} (${MEMBERSHIP_CHECKOUT_PRICE_ENV_KEYS[`founding_${interval}`]})`,
      );
    }
    return priceId;
  }

  if (pricingTier === "standard") {
    const priceId =
      interval === "month" ? prices.standardMonthly.trim() : prices.standardYearly.trim();
    if (!priceId) {
      throw new Error(
        `Missing Stripe price for standard/${interval} (${MEMBERSHIP_CHECKOUT_PRICE_ENV_KEYS[`standard_${interval}`]})`,
      );
    }
    return priceId;
  }

  throw new Error("Unsupported pricing_tier");
}

export function evaluateMembershipCheckoutEligibility(
  billing: MembershipCheckoutBillingSnapshot,
  nowMs: number = Date.now(),
): MembershipCheckoutEligibility {
  if (billing.pricing_tier !== "founding" && billing.pricing_tier !== "standard") {
    return {
      allowed: false,
      code: "missing_tier",
      message: "Membership pricing tier is not configured",
    };
  }

  if (billing.billing_source === "grandfathered") {
    return {
      allowed: false,
      code: "grandfathered",
      message: "Checkout is not required for grandfathered memberships",
    };
  }

  if (
    billing.billing_source === "comped" &&
    isCompedStillValid(billing.comped_expires_at, nowMs)
  ) {
    return {
      allowed: false,
      code: "comped",
      message: "Checkout is not required for comped memberships",
    };
  }

  const status = normalizeStatus(billing.stripe_subscription_status);
  if (status === "active" || status === "trialing") {
    return {
      allowed: false,
      code: "subscription_active",
      message: "An active membership subscription already exists",
    };
  }

  return { allowed: true };
}

export function buildMembershipCheckoutMetadata(options: {
  applicationId: string;
  memberProfileId: string;
  pricingTier: MembershipPricingTier;
  interval: MembershipCheckoutInterval;
}): Record<string, string> {
  return {
    elitetee_application_id: options.applicationId,
    elitetee_member_profile_id: options.memberProfileId,
    elitetee_pricing_tier: options.pricingTier,
    elitetee_interval: options.interval,
  };
}

/**
 * UX-only checkout return URLs. Success must never grant entitlement (webhook SoT).
 * Invite token is used only in the URL path — never in Stripe metadata.
 */
export function buildMembershipCheckoutRedirectUrls(options: {
  siteUrl: string;
  inviteToken: string;
}): { successUrl: string; cancelUrl: string } {
  const site = options.siteUrl.replace(/\/$/, "");
  const token = options.inviteToken.trim();
  if (!token) {
    throw new Error("Invite token required for checkout redirects");
  }
  const base = `${site}/invite/${encodeURIComponent(token)}`;
  return {
    successUrl: `${base}?checkout=success`,
    cancelUrl: `${base}?checkout=cancel`,
  };
}

/**
 * Stripe Idempotency-Key for Checkout Session create.
 *
 * A stable key of only profile+interval+price traps users who cancel Checkout and
 * retry — Stripe replays the abandoned session for ~24h. Pass a fresh `attemptKey`
 * (random UUID) on each intentional checkout start. Without attemptKey, a short
 * time bucket only reduces accidental double-submits.
 */
export const MEMBERSHIP_CHECKOUT_IDEMPOTENCY_WINDOW_MS = 30_000;

export function buildMembershipCheckoutIdempotencyKey(options: {
  memberProfileId: string;
  interval: MembershipCheckoutInterval;
  priceId: string;
  /** Fresh per intentional Checkout start (cancel → retry must pass a new value). */
  attemptKey?: string;
  nowMs?: number;
}): string {
  const base = `elitetee-checkout:${options.memberProfileId}:${options.interval}:${options.priceId}`;
  const attempt = options.attemptKey?.trim();
  if (attempt) {
    return `${base}:attempt:${attempt}`;
  }
  const bucket = Math.floor((options.nowMs ?? Date.now()) / MEMBERSHIP_CHECKOUT_IDEMPOTENCY_WINDOW_MS);
  return `${base}:t${bucket}`;
}

/**
 * Auth binding: checkout caller email must match the approved application email.
 * Optionally reject when the profile is already linked to a different auth user.
 */
export function assertMembershipCheckoutCallerBinding(options: {
  authenticatedUserId: string | null | undefined;
  authenticatedEmail: string | null | undefined;
  applicationEmail: string | null | undefined;
  profileUserId?: string | null;
}): { ok: true; email: string } | { ok: false; code: "unauthenticated" | "email_mismatch" | "user_mismatch"; error: string } {
  const userId = options.authenticatedUserId?.trim() ?? "";
  const authEmail = (options.authenticatedEmail ?? "").trim().toLowerCase();
  const appEmail = (options.applicationEmail ?? "").trim().toLowerCase();

  if (!userId || !authEmail) {
    return { ok: false, code: "unauthenticated", error: "Authentication required" };
  }

  if (!appEmail || authEmail !== appEmail) {
    return {
      ok: false,
      code: "email_mismatch",
      error: "Authenticated email does not match this membership application",
    };
  }

  const profileUserId = options.profileUserId?.trim() ?? "";
  if (profileUserId && profileUserId !== userId) {
    return {
      ok: false,
      code: "user_mismatch",
      error: "Membership profile is linked to a different account",
    };
  }

  return { ok: true, email: authEmail };
}

export type CreateMembershipCheckoutResult =
  | { ok: true; url: string; sessionId?: string }
  | { ok: false; error: string; code?: string };

/**
 * Client helper — invokes the sandbox Edge Function. Body is interval-only.
 */
export async function createMembershipCheckoutSession(
  interval: MembershipCheckoutInterval,
): Promise<CreateMembershipCheckoutResult> {
  if (!supabase) {
    return { ok: false, error: "Supabase is not configured.", code: "config" };
  }

  const { data, error } = await supabase.functions.invoke("create-membership-checkout", {
    body: { interval },
  });

  if (error) {
    return { ok: false, error: error.message ?? "Checkout request failed", code: "invoke" };
  }

  const row = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  const url = typeof row?.url === "string" ? row.url.trim() : "";
  if (!url) {
    const message =
      typeof row?.error === "string" ? row.error : "Checkout session URL missing";
    const code = typeof row?.code === "string" ? row.code : "checkout";
    return { ok: false, error: message, code };
  }

  return {
    ok: true,
    url,
    sessionId: typeof row?.sessionId === "string" ? row.sessionId : undefined,
  };
}
