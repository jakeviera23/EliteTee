import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  assertMembershipCheckoutCallerBinding,
  buildMembershipCheckoutIdempotencyKey,
  buildMembershipCheckoutMetadata,
  buildMembershipCheckoutRedirectUrls,
  evaluateMembershipCheckoutEligibility,
  parseMembershipCheckoutRequest,
  readMembershipCheckoutPriceMapFromEnv,
  resolveMembershipCheckoutPriceId,
  type MembershipPricingTier,
} from "../_shared/stripe/membershipCheckout.ts";
import { getStripeClient } from "../_shared/stripe/verifyStripeEvent.ts";

/**
 * Sandbox Edge Function: create Stripe Checkout Session for EliteTee membership.
 *
 * Client body (only):
 *   { "interval": "month" | "year" }
 *
 * Server selects Price ID from membership_billing.pricing_tier + env:
 *   STRIPE_PRICE_FOUNDING_MONTHLY / YEARLY
 *   STRIPE_PRICE_STANDARD_MONTHLY / YEARLY
 *
 * Secrets / config (sandbox only until Jake approves production):
 *   STRIPE_SECRET_KEY
 *   STRIPE_PRICE_FOUNDING_MONTHLY
 *   STRIPE_PRICE_FOUNDING_YEARLY
 *   STRIPE_PRICE_STANDARD_MONTHLY
 *   STRIPE_PRICE_STANDARD_YEARLY
 *   SITE_URL (or VITE_SITE_URL) — public web origin for invite redirects
 *   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
 *
 * Does NOT:
 *   - accept client price IDs / tiers / amounts
 *   - put invite tokens in Stripe metadata
 *   - grant portal entitlement (webhook remains SoT)
 *   - deploy to live-mode production
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

function requireEnv(name: string) {
  const value = Deno.env.get(name)?.trim() ?? "";
  if (!value) throw new Error(`Missing env ${name}`);
  return value;
}

function siteUrlFromEnv(): string {
  const site =
    Deno.env.get("SITE_URL")?.trim() ||
    Deno.env.get("VITE_SITE_URL")?.trim() ||
    Deno.env.get("PUBLIC_SITE_URL")?.trim() ||
    "";
  if (!site) throw new Error("Missing env SITE_URL (or VITE_SITE_URL)");
  return site.replace(/\/$/, "");
}

async function customerHasActiveOrTrialingSubscription(
  // deno-lint-ignore no-explicit-any
  stripe: any,
  customerId: string,
): Promise<boolean> {
  for (const status of ["active", "trialing"] as const) {
    const listed = await stripe.subscriptions.list({
      customer: customerId,
      status,
      limit: 1,
    });
    if (Array.isArray(listed?.data) && listed.data.length > 0) {
      return true;
    }
  }
  return false;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed", code: "method" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const authHeader = req.headers.get("Authorization");

  if (!supabaseUrl || !supabaseAnonKey || !authHeader) {
    return jsonResponse({ error: "Unauthorized", code: "unauthenticated" }, 401);
  }

  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
  });

  const {
    data: { user },
    error: userError,
  } = await userClient.auth.getUser();

  if (userError || !user) {
    return jsonResponse({ error: "Unauthorized", code: "unauthenticated" }, 401);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON body", code: "invalid_body" }, 400);
  }

  const parsed = parseMembershipCheckoutRequest(body);
  if (!parsed.ok) {
    return jsonResponse({ error: parsed.error, code: "invalid_body" }, 400);
  }

  if (!serviceRoleKey) {
    return jsonResponse({ error: "Server misconfigured", code: "config" }, 500);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const authEmail = (user.email ?? "").trim().toLowerCase();

  const { data: application, error: appError } = await admin
    .from("membership_applications")
    .select(
      "id, email, status, member_profile_id, invite_token, invite_redeemed_at, billing_required",
    )
    .eq("status", "approved")
    .ilike("email", authEmail)
    .not("member_profile_id", "is", null)
    .order("reviewed_at", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (appError) {
    console.error("[create-membership-checkout] application lookup failed", appError);
    return jsonResponse({ error: "Failed to load membership application", code: "lookup" }, 500);
  }

  if (!application?.member_profile_id) {
    return jsonResponse(
      { error: "No approved membership application found for this account", code: "no_application" },
      404,
    );
  }

  const { data: profile, error: profileError } = await admin
    .from("member_profiles")
    .select("id, email, user_id")
    .eq("id", application.member_profile_id)
    .maybeSingle();

  if (profileError || !profile) {
    return jsonResponse({ error: "Member profile not found", code: "no_profile" }, 404);
  }

  const binding = assertMembershipCheckoutCallerBinding({
    authenticatedUserId: user.id,
    authenticatedEmail: authEmail,
    applicationEmail: String(application.email ?? ""),
    profileUserId: profile.user_id,
  });

  if (!binding.ok) {
    const status = binding.code === "unauthenticated" ? 401 : 403;
    return jsonResponse({ error: binding.error, code: binding.code }, status);
  }

  const { data: billing, error: billingError } = await admin
    .from("membership_billing")
    .select(
      "member_profile_id, membership_application_id, billing_source, pricing_tier, billing_required, stripe_subscription_status, stripe_subscription_id, stripe_customer_id, comped_expires_at",
    )
    .eq("member_profile_id", application.member_profile_id)
    .maybeSingle();

  if (billingError) {
    console.error("[create-membership-checkout] billing lookup failed", billingError);
    return jsonResponse({ error: "Failed to load membership billing", code: "lookup" }, 500);
  }

  if (!billing) {
    return jsonResponse(
      {
        error: "Membership billing is not configured for this profile yet",
        code: "no_billing",
      },
      409,
    );
  }

  const pricingTier = String(billing.pricing_tier ?? "") as MembershipPricingTier;
  const eligibility = evaluateMembershipCheckoutEligibility({
    billing_source: billing.billing_source,
    pricing_tier: pricingTier,
    stripe_subscription_status: billing.stripe_subscription_status,
    stripe_subscription_id: billing.stripe_subscription_id,
    stripe_customer_id: billing.stripe_customer_id,
    comped_expires_at: billing.comped_expires_at,
  });

  if (!eligibility.allowed) {
    return jsonResponse(
      { error: eligibility.message, code: eligibility.code },
      409,
    );
  }

  const inviteToken = String(application.invite_token ?? "").trim();
  if (!inviteToken) {
    return jsonResponse(
      { error: "Invite token missing; cannot build checkout return URLs", code: "no_invite_token" },
      409,
    );
  }

  let priceMap;
  let priceId: string;
  let siteUrl: string;
  let stripeSecret: string;
  try {
    priceMap = readMembershipCheckoutPriceMapFromEnv();
    priceId = resolveMembershipCheckoutPriceId({
      pricingTier,
      interval: parsed.interval,
      prices: priceMap,
    });
    siteUrl = siteUrlFromEnv();
    stripeSecret = requireEnv("STRIPE_SECRET_KEY");
  } catch (err) {
    console.error("[create-membership-checkout] config error", err);
    return jsonResponse(
      {
        error: err instanceof Error ? err.message : "Checkout configuration error",
        code: "config",
      },
      500,
    );
  }

  const stripe = getStripeClient(stripeSecret);
  const customerId = String(billing.stripe_customer_id ?? "").trim() || null;

  if (customerId) {
    try {
      const hasSub = await customerHasActiveOrTrialingSubscription(stripe, customerId);
      if (hasSub) {
        return jsonResponse(
          {
            error: "An active membership subscription already exists",
            code: "subscription_active",
          },
          409,
        );
      }
    } catch (err) {
      console.error("[create-membership-checkout] subscription list failed", err);
      return jsonResponse({ error: "Unable to verify existing subscriptions", code: "stripe" }, 502);
    }
  }

  const metadata = buildMembershipCheckoutMetadata({
    applicationId: String(application.id),
    memberProfileId: String(application.member_profile_id),
    pricingTier,
    interval: parsed.interval,
  });

  const redirects = buildMembershipCheckoutRedirectUrls({
    siteUrl,
    inviteToken,
  });

  const idempotencyKey = buildMembershipCheckoutIdempotencyKey({
    memberProfileId: String(application.member_profile_id),
    interval: parsed.interval,
    priceId,
    // Fresh key per invoke so cancel → retry creates a usable new Checkout Session.
    attemptKey: crypto.randomUUID(),
  });

  try {
    const session = await stripe.checkout.sessions.create(
      {
        mode: "subscription",
        success_url: redirects.successUrl,
        cancel_url: redirects.cancelUrl,
        client_reference_id: String(application.id),
        line_items: [{ price: priceId, quantity: 1 }],
        metadata,
        subscription_data: {
          metadata,
        },
        integration_identifier: `elitetee_membership_${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`,
        ...(customerId
          ? { customer: customerId }
          : { customer_email: binding.email }),
      },
      { idempotencyKey },
    );

    if (!session.url) {
      return jsonResponse({ error: "Stripe Checkout URL missing", code: "stripe" }, 502);
    }

    return jsonResponse({
      url: session.url,
      sessionId: session.id,
      // UX hints only — entitlement still comes from webhook.
      pricingTier,
      interval: parsed.interval,
    });
  } catch (err) {
    console.error("[create-membership-checkout] Stripe session create failed", err);
    return jsonResponse(
      {
        error: err instanceof Error ? err.message : "Failed to create Checkout Session",
        code: "stripe",
      },
      502,
    );
  }
});
