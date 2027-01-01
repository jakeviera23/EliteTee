import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  isHandledMembershipStripeEvent,
  snapshotFromCheckoutSession,
  snapshotFromInvoice,
  snapshotFromStripeSubscription,
} from "../_shared/stripe/membershipStripeSync.ts";
import { constructStripeEvent, getStripeClient } from "../_shared/stripe/verifyStripeEvent.ts";

/**
 * Sandbox/test Stripe webhook foundation for EliteTee membership billing.
 * - Verifies Stripe-Signature (mandatory)
 * - Idempotent via claim_stripe_webhook_event(event.id)
 * - Mirrors raw subscription status onto membership_billing
 * - Does NOT bulk-change portal_access_enabled
 * - Does NOT accept client-supplied price IDs (Checkout is Stage 4)
 *
 * Secrets (Edge Function / sandbox only until Jake approves production):
 *   STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET
 *   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (auto-provided on hosted Functions)
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, stripe-signature",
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

async function applySnapshot(
  // deno-lint-ignore no-explicit-any
  admin: any,
  snapshot: {
    memberProfileId: string | null;
    stripeCustomerId: string | null;
    stripeSubscriptionId: string | null;
    stripeSubscriptionStatus: string | null;
    stripePriceId?: string | null;
    stripeProductId?: string | null;
    currentPeriodEnd?: string | null;
    cancelAtPeriodEnd?: boolean;
  },
  eventId: string,
) {
  const { data, error } = await admin.rpc("apply_stripe_subscription_snapshot", {
    p_member_profile_id: snapshot.memberProfileId,
    p_stripe_customer_id: snapshot.stripeCustomerId,
    p_stripe_subscription_id: snapshot.stripeSubscriptionId,
    p_stripe_subscription_status: snapshot.stripeSubscriptionStatus,
    p_stripe_price_id: snapshot.stripePriceId ?? null,
    p_stripe_product_id: snapshot.stripeProductId ?? null,
    p_current_period_end: snapshot.currentPeriodEnd ?? null,
    p_cancel_at_period_end: snapshot.cancelAtPeriodEnd ?? false,
    p_event_id: eventId,
  });

  if (error) {
    throw new Error(error.message ?? "apply_stripe_subscription_snapshot failed");
  }
  return data;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const stripeSecret = requireEnv("STRIPE_SECRET_KEY");
    const webhookSecret = requireEnv("STRIPE_WEBHOOK_SECRET");
    const supabaseUrl = requireEnv("SUPABASE_URL");
    const serviceRoleKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");

    const rawBody = await req.text();
    const signature = req.headers.get("stripe-signature");
    const stripe = getStripeClient(stripeSecret);
    const event = await constructStripeEvent({
      stripe,
      rawBody,
      signatureHeader: signature,
      webhookSecret,
    });

    const usingTestKey = stripeSecret.startsWith("sk_test_");
    if (usingTestKey && event.livemode) {
      return jsonResponse({ error: "Live-mode events are rejected in sandbox" }, 400);
    }
    if (!usingTestKey && !event.livemode) {
      return jsonResponse({ error: "Test-mode events are rejected in live mode" }, 400);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: claimed, error: claimError } = await admin.rpc("claim_stripe_webhook_event", {
      p_event_id: event.id,
      p_event_type: event.type,
      p_livemode: Boolean(event.livemode),
      p_payload: event,
    });

    if (claimError) {
      console.error("[stripe-membership-webhook] claim failed", claimError.message);
      return jsonResponse({ error: "Idempotency claim failed" }, 500);
    }

    if (claimed === false) {
      return jsonResponse({ ok: true, duplicate: true, eventId: event.id });
    }

    if (!isHandledMembershipStripeEvent(event.type)) {
      return jsonResponse({ ok: true, ignored: true, type: event.type });
    }

    if (
      event.type === "customer.subscription.created" ||
      event.type === "customer.subscription.updated" ||
      event.type === "customer.subscription.deleted"
    ) {
      const payloadSnapshot = snapshotFromStripeSubscription(event.data.object);
      if (!payloadSnapshot?.stripeSubscriptionId) {
        return jsonResponse({ ok: true, skipped: "incomplete_subscription_payload" });
      }

      // Prefer the live Stripe object so out-of-order deliveries cannot overwrite newer state.
      let snapshot = payloadSnapshot;
      try {
        const live = await stripe.subscriptions.retrieve(payloadSnapshot.stripeSubscriptionId);
        snapshot = snapshotFromStripeSubscription(live) ?? payloadSnapshot;
      } catch (error) {
        if (event.type !== "customer.subscription.deleted") {
          console.warn(
            "[stripe-membership-webhook] subscription retrieve failed; using event payload",
            error instanceof Error ? error.message : error,
          );
        }
      }

      if (!snapshot?.stripeSubscriptionId || !snapshot.stripeSubscriptionStatus) {
        return jsonResponse({ ok: true, skipped: "incomplete_subscription_payload" });
      }
      try {
        await applySnapshot(admin, snapshot, event.id);
      } catch (error) {
        // Unresolvable rows (no metadata / no prior billing) — acknowledge to avoid Stripe retries storms.
        console.warn(
          "[stripe-membership-webhook] subscription snapshot skipped",
          error instanceof Error ? error.message : error,
        );
        return jsonResponse({ ok: true, skipped: "unresolved_billing_row" });
      }
      return jsonResponse({ ok: true, applied: "subscription", eventId: event.id });
    }

    if (event.type === "checkout.session.completed") {
      const session = event.data.object as { mode?: string; payment_status?: string };
      if (session.mode && session.mode !== "subscription") {
        return jsonResponse({ ok: true, ignored: true, reason: "non_subscription_checkout" });
      }
      if (session.payment_status === "unpaid") {
        return jsonResponse({ ok: true, skipped: "checkout_unpaid" });
      }
      const checkout = snapshotFromCheckoutSession(event.data.object);
      if (!checkout.stripeSubscriptionId) {
        return jsonResponse({ ok: true, skipped: "checkout_without_subscription" });
      }

      // Prefer full subscription object from Stripe API for raw status + price.
      const subscription = await stripe.subscriptions.retrieve(checkout.stripeSubscriptionId);
      const snapshot = snapshotFromStripeSubscription(
        subscription,
        checkout.memberProfileId,
      );
      if (!snapshot) {
        return jsonResponse({ ok: true, skipped: "checkout_subscription_unmapable" });
      }
      try {
        await applySnapshot(admin, snapshot, event.id);
      } catch (error) {
        console.warn(
          "[stripe-membership-webhook] checkout snapshot skipped",
          error instanceof Error ? error.message : error,
        );
        return jsonResponse({ ok: true, skipped: "unresolved_billing_row" });
      }
      return jsonResponse({ ok: true, applied: "checkout.session.completed", eventId: event.id });
    }

    if (event.type === "invoice.paid" || event.type === "invoice.payment_failed") {
      const invoiceIds = snapshotFromInvoice(event.data.object);
      if (!invoiceIds.stripeSubscriptionId) {
        return jsonResponse({ ok: true, skipped: "invoice_without_subscription" });
      }
      const subscription = await stripe.subscriptions.retrieve(invoiceIds.stripeSubscriptionId);
      const snapshot = snapshotFromStripeSubscription(subscription);
      if (!snapshot) {
        return jsonResponse({ ok: true, skipped: "invoice_subscription_unmapable" });
      }
      try {
        await applySnapshot(admin, snapshot, event.id);
      } catch (error) {
        console.warn(
          "[stripe-membership-webhook] invoice snapshot skipped",
          error instanceof Error ? error.message : error,
        );
        return jsonResponse({ ok: true, skipped: "unresolved_billing_row" });
      }
      return jsonResponse({
        ok: true,
        applied: event.type,
        eventId: event.id,
      });
    }

    return jsonResponse({ ok: true, ignored: true, type: event.type });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Webhook error";
    const isSignature =
      message.toLowerCase().includes("signature") ||
      message.toLowerCase().includes("stripe-signature") ||
      message.toLowerCase().includes("no signatures");
    console.error("[stripe-membership-webhook]", message);
    return jsonResponse({ error: message }, isSignature ? 400 : 500);
  }
});
