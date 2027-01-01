import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { getStripeClient } from "../_shared/stripe/verifyStripeEvent.ts";

/**
 * Sandbox Edge Function: create a Stripe Customer Portal session.
 * Authenticated members with a Stripe customer can manage payment method,
 * invoices, and cancellation. Does not grant portal entitlement.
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed", code: "method" }, 405);
  }

  try {
    const body = await req.clone().json();
    if (body && typeof body === "object") {
      const forbidden = [
        "customer",
        "customerId",
        "customer_id",
        "stripe_customer_id",
        "stripeCustomerId",
        "member_profile_id",
        "memberProfileId",
        "user_id",
        "userId",
      ];
      if (forbidden.some((key) => key in (body as Record<string, unknown>))) {
        return jsonResponse(
          { error: "Client cannot supply billing identifiers", code: "invalid_body" },
          400,
        );
      }
    }
  } catch {
    // Empty body is allowed; portal sessions are bound to the authenticated member.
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

  if (!serviceRoleKey) {
    return jsonResponse({ error: "Server misconfigured", code: "config" }, 500);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: profile, error: profileError } = await admin
    .from("member_profiles")
    .select("id, user_id, email")
    .eq("user_id", user.id)
    .maybeSingle();

  if (profileError || !profile) {
    return jsonResponse({ error: "Member profile not found", code: "no_profile" }, 404);
  }

  const authEmail = (user.email ?? "").trim().toLowerCase();
  const profileEmail = String(profile.email ?? "").trim().toLowerCase();
  if (!authEmail || authEmail !== profileEmail) {
    return jsonResponse({ error: "Authenticated email does not match this membership profile", code: "email_mismatch" }, 403);
  }

  const { data: billing, error: billingError } = await admin
    .from("membership_billing")
    .select("stripe_customer_id, billing_source")
    .eq("member_profile_id", profile.id)
    .maybeSingle();

  if (billingError) {
    return jsonResponse({ error: "Failed to load membership billing", code: "lookup" }, 500);
  }

  const customerId = String(billing?.stripe_customer_id ?? "").trim();
  if (!customerId) {
    return jsonResponse(
      { error: "No Stripe customer is linked to this membership yet", code: "no_customer" },
      409,
    );
  }

  try {
    const stripe = getStripeClient(requireEnv("STRIPE_SECRET_KEY"));
    const session = await stripe.billingPortal.sessions.create({
      customer: customerId,
      return_url: `${siteUrlFromEnv()}/member-portal`,
    });
    if (!session.url) {
      return jsonResponse({ error: "Stripe portal URL missing", code: "stripe" }, 502);
    }
    return jsonResponse({ url: session.url });
  } catch (err) {
    console.error("[create-membership-portal] Stripe portal session failed", err);
    return jsonResponse(
      {
        error: err instanceof Error ? err.message : "Failed to create billing portal session",
        code: "stripe",
      },
      502,
    );
  }
});
