/**
 * Stripe webhook signature verification (Deno Edge).
 * Uses Stripe's constructEventAsync with the raw body + Stripe-Signature header.
 */
import Stripe from "npm:stripe@17.7.0";

export function getStripeClient(secretKey: string) {
  return new Stripe(secretKey, {
    // Webhook signature verification does not require a pinned API version.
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
