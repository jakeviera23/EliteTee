import { describe, expect, it } from "vitest";
import { isMembershipEntitled } from "./membershipEntitlement";

describe("isMembershipEntitled", () => {
  const nowMs = Date.parse("2026-09-14T12:00:00.000Z");

  it("returns false for missing billing", () => {
    expect(isMembershipEntitled(null)).toBe(false);
    expect(isMembershipEntitled(undefined)).toBe(false);
  });

  it("grandfathers existing members regardless of stripe status", () => {
    expect(
      isMembershipEntitled({
        billing_source: "grandfathered",
        stripe_subscription_status: null,
        nowMs,
      }),
    ).toBe(true);
    expect(
      isMembershipEntitled({
        billing_source: "grandfathered",
        stripe_subscription_status: "canceled",
        nowMs,
      }),
    ).toBe(true);
  });

  it("entitles comped memberships until optional expiry", () => {
    expect(
      isMembershipEntitled({
        billing_source: "comped",
        stripe_subscription_status: null,
        comped_expires_at: null,
        nowMs,
      }),
    ).toBe(true);
    expect(
      isMembershipEntitled({
        billing_source: "comped",
        stripe_subscription_status: null,
        comped_expires_at: "2026-09-15T00:00:00.000Z",
        nowMs,
      }),
    ).toBe(true);
    expect(
      isMembershipEntitled({
        billing_source: "comped",
        stripe_subscription_status: null,
        comped_expires_at: "2026-09-13T00:00:00.000Z",
        nowMs,
      }),
    ).toBe(false);
  });

  it("entitles stripe only for active and trialing (no past_due grace)", () => {
    expect(
      isMembershipEntitled({
        billing_source: "stripe",
        stripe_subscription_status: "active",
        nowMs,
      }),
    ).toBe(true);
    expect(
      isMembershipEntitled({
        billing_source: "stripe",
        stripe_subscription_status: "trialing",
        nowMs,
      }),
    ).toBe(true);
    expect(
      isMembershipEntitled({
        billing_source: "stripe",
        stripe_subscription_status: "past_due",
        nowMs,
      }),
    ).toBe(false);
    expect(
      isMembershipEntitled({
        billing_source: "stripe",
        stripe_subscription_status: "canceled",
        nowMs,
      }),
    ).toBe(false);
    expect(
      isMembershipEntitled({
        billing_source: "stripe",
        stripe_subscription_status: null,
        nowMs,
      }),
    ).toBe(false);
  });
});
