/**
 * Stripe webhook signature verification (Deno Edge).
 * Uses Stripe's constructEventAsync with the raw body + Stripe-Signature header.
 * API version pinned to the EliteTee sandbox/production webhook destination version.
 */
import Stripe from "npm:stripe@22.6.2";

export const ELITETEE_STRIPE_API_VERSION = "2026-08-26.dahlia";

export function getStripeClient(secretKey: string) {
  return new Stripe(secretKey, {
    apiVersion: ELITETEE_STRIPE_API_VERSION,
    httpClient: Stripe.createFetchHttpClient(),
  });
}

export async function constructStripeEvent(options: {
  stripe: Stripe;
  rawBody: string;
  signatureHeader: string | null;
  webhookSecret: string;
}): Promise<Stripe.Event> {
  const { stripe, rawBody, signatureHeader, webhookSecret } = options;
  if (!signatureHeader) {
    throw new Error("Missing Stripe-Signature header");
  }
  if (!webhookSecret) {
    throw new Error("Missing STRIPE_WEBHOOK_SECRET");
  }
  return await stripe.webhooks.constructEventAsync(rawBody, signatureHeader, webhookSecret);
}
