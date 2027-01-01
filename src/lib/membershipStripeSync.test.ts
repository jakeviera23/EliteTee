import { describe, expect, it } from "vitest";
import {
  isHandledMembershipStripeEvent,
  MEMBERSHIP_STRIPE_WEBHOOK_EVENTS,
  snapshotFromCheckoutSession,
  snapshotFromInvoice,
  snapshotFromStripeSubscription,
} from "./membershipStripeSync";

describe("membershipStripeSync", () => {
  it("lists the Stage 2 webhook events", () => {
    expect(MEMBERSHIP_STRIPE_WEBHOOK_EVENTS).toContain("customer.subscription.updated");
    expect(isHandledMembershipStripeEvent("customer.subscription.deleted")).toBe(true);
    expect(isHandledMembershipStripeEvent("charge.succeeded")).toBe(false);
  });

  it("maps subscription objects including metadata profile id and raw status", () => {
    const snapshot = snapshotFromStripeSubscription({
      id: "sub_123",
      status: "active",
      customer: "cus_123",
      cancel_at_period_end: false,
      current_period_end: 1_800_000_000,
      metadata: { elitetee_member_profile_id: "profile-1" },
      items: {
        data: [{ price: { id: "price_founding_month", product: "prod_elitetee" } }],
      },
    });

    expect(snapshot).toMatchObject({
      memberProfileId: "profile-1",
      stripeCustomerId: "cus_123",
      stripeSubscriptionId: "sub_123",
      stripeSubscriptionStatus: "active",
      stripePriceId: "price_founding_month",
      stripeProductId: "prod_elitetee",
      cancelAtPeriodEnd: false,
    });
    expect(snapshot?.currentPeriodEnd).toBe(new Date(1_800_000_000 * 1000).toISOString());
  });

  it("maps checkout.session.completed identifiers from metadata", () => {
    expect(
      snapshotFromCheckoutSession({
        customer: "cus_abc",
        subscription: "sub_abc",
        metadata: { elitetee_member_profile_id: "profile-9" },
      }),
    ).toEqual({
      memberProfileId: "profile-9",
      stripeCustomerId: "cus_abc",
      stripeSubscriptionId: "sub_abc",
    });
  });

  it("maps invoice customer/subscription ids from the pre-Basil shape", () => {
    expect(
      snapshotFromInvoice({
        customer: "cus_inv",
        subscription: "sub_inv",
      }),
    ).toEqual({
      stripeCustomerId: "cus_inv",
      stripeSubscriptionId: "sub_inv",
    });
  });

  it("maps Dahlia invoice subscription ids from parent.subscription_details", () => {
    expect(
      snapshotFromInvoice({
        customer: "cus_dahlia",
        parent: {
          type: "subscription_details",
          subscription_details: { subscription: "sub_dahlia" },
        },
      }),
    ).toEqual({
      stripeCustomerId: "cus_dahlia",
      stripeSubscriptionId: "sub_dahlia",
    });
  });

  it("maps Dahlia renewal dates from subscription items", () => {
    const snapshot = snapshotFromStripeSubscription({
      id: "sub_dahlia",
      status: "active",
      customer: "cus_dahlia",
      cancel_at_period_end: true,
      items: {
        data: [
          {
            current_period_end: 1_900_000_000,
            price: { id: "price_standard_month", product: "prod_elitetee" },
          },
        ],
      },
    });

    expect(snapshot?.currentPeriodEnd).toBe(new Date(1_900_000_000 * 1000).toISOString());
    expect(snapshot?.cancelAtPeriodEnd).toBe(true);
  });
});
