/**
 * Pure helpers for mapping Stripe webhook payloads → billing snapshot fields.
 * Edge Function mirrors this flow; keep client unable to supply arbitrary price IDs
 * for Checkout (Stage 4). Webhooks only mirror Stripe's chosen price on the subscription.
 */

export type StripeSubscriptionSnapshot = {
  memberProfileId: string | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  stripeSubscriptionStatus: string | null;
  stripePriceId: string | null;
  stripeProductId: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function unixToIso(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return new Date(value * 1000).toISOString();
}

function metadataProfileId(metadata: unknown): string | null {
  const meta = asRecord(metadata);
  if (!meta) return null;
  return (
    asString(meta.elitetee_member_profile_id) ??
    asString(meta.member_profile_id) ??
    null
  );
}

function idFromExpandable(value: unknown): string | null {
  if (typeof value === "string") return asString(value);
  return asString(asRecord(value)?.id);
}

function priceFromSubscriptionItem(subscription: Record<string, unknown>): {
  priceId: string | null;
  productId: string | null;
} {
  const items = asRecord(subscription.items);
  const data = items?.data;
  if (!Array.isArray(data) || data.length === 0) {
    return { priceId: null, productId: null };
  }
  const first = asRecord(data[0]);
  const price = asRecord(first?.price);
  if (!price) return { priceId: null, productId: null };
  const product = price.product;
  return {
    priceId: asString(price.id),
    productId: typeof product === "string" ? asString(product) : asString(asRecord(product)?.id),
  };
}

/**
 * Dahlia/Basil: billing periods live on subscription items.
 * Pre-Basil fallback: subscription.current_period_end.
 */
function currentPeriodEndFromSubscription(subscription: Record<string, unknown>): string | null {
  const items = asRecord(subscription.items);
  const data = items?.data;
  let latest: number | null = null;
  if (Array.isArray(data)) {
    for (const item of data) {
      const row = asRecord(item);
      const end = row?.current_period_end;
      if (typeof end === "number" && Number.isFinite(end)) {
        latest = latest == null ? end : Math.max(latest, end);
      }
    }
  }
  if (latest != null) return unixToIso(latest);
  return unixToIso(subscription.current_period_end);
}

/**
 * Dahlia/Basil: invoice.parent.subscription_details.subscription
 * Pre-Basil fallback: invoice.subscription
 */
function subscriptionIdFromInvoice(invoice: Record<string, unknown>): string | null {
  const parent = asRecord(invoice.parent);
  const parentType = asString(parent?.type);
  const details = asRecord(parent?.subscription_details);
  if (details && (parentType == null || parentType === "subscription_details")) {
    const fromParent = idFromExpandable(details.subscription);
    if (fromParent) return fromParent;
  }
  return idFromExpandable(invoice.subscription);
}

/** Map a Stripe Subscription object into our billing snapshot shape. */
export function snapshotFromStripeSubscription(
  subscription: unknown,
  fallbackProfileId?: string | null,
): StripeSubscriptionSnapshot | null {
  const sub = asRecord(subscription);
  if (!sub) return null;

  const { priceId, productId } = priceFromSubscriptionItem(sub);

  return {
    memberProfileId: metadataProfileId(sub.metadata) ?? fallbackProfileId ?? null,
    stripeCustomerId: idFromExpandable(sub.customer),
    stripeSubscriptionId: asString(sub.id),
    stripeSubscriptionStatus: asString(sub.status),
    stripePriceId: priceId,
    stripeProductId: productId,
    currentPeriodEnd: currentPeriodEndFromSubscription(sub),
    cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end),
  };
}

/** Map checkout.session.completed (subscription mode) metadata + ids. */
export function snapshotFromCheckoutSession(session: unknown): {
  memberProfileId: string | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
} {
  const row = asRecord(session);
  if (!row) {
    return { memberProfileId: null, stripeCustomerId: null, stripeSubscriptionId: null };
  }
  return {
    memberProfileId: metadataProfileId(row.metadata),
    stripeCustomerId: idFromExpandable(row.customer),
    stripeSubscriptionId: idFromExpandable(row.subscription),
  };
}

export function snapshotFromInvoice(invoice: unknown): {
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
} {
  const row = asRecord(invoice);
  if (!row) return { stripeCustomerId: null, stripeSubscriptionId: null };
  return {
    stripeCustomerId: idFromExpandable(row.customer),
    stripeSubscriptionId: subscriptionIdFromInvoice(row),
  };
}

/** Events Stage 2 webhook foundation handles. */
export const MEMBERSHIP_STRIPE_WEBHOOK_EVENTS = [
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
  "invoice.payment_failed",
] as const;

export type MembershipStripeWebhookEvent = (typeof MEMBERSHIP_STRIPE_WEBHOOK_EVENTS)[number];

export function isHandledMembershipStripeEvent(type: string): type is MembershipStripeWebhookEvent {
  return (MEMBERSHIP_STRIPE_WEBHOOK_EVENTS as readonly string[]).includes(type);
}
