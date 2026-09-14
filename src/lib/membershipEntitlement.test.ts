import { describe, expect, it } from "vitest";
import { isMembershipEntitled } from "./membershipEntitlement";
import { FOUNDING_TRANSITION_DAYS } from "../types/membershipBilling";

describe("FOUNDING_TRANSITION_DAYS", () => {
  it("is 14 days from eventual production rollout (not hardcoded to a calendar date)", () => {
    expect(FOUNDING_TRANSITION_DAYS).toBe(14);
  });
});

describe("isMembershipEntitled", () => {
  const nowMs = Date.parse("2026-09-14T12:00:00.000Z");

  it("returns false for missing billing", () => {
    expect(isMembershipEntitled(null)).toBe(false);
    expect(isMembershipEntitled(undefined)).toBe(false);
  });

  it("entitles explicit admin grandfathered only", () => {
    expect(
      isMembershipEntitled({
        billing_source: "grandfathered",
        pricing_tier: "founding",
        stripe_subscription_status: null,
        transition_deadline: "2026-01-01T00:00:00.000Z",
        nowMs,
      }),
    ).toBe(true);
  });

  it("entitles comped memberships until optional expiry", () => {
    expect(
      isMembershipEntitled({
        billing_source: "comped",
        pricing_tier: "standard",
        stripe_subscription_status: null,
        comped_expires_at: null,
        nowMs,
      }),
    ).toBe(true);
    expect(
      isMembershipEntitled({
        billing_source: "comped",
        pricing_tier: "standard",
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
        pricing_tier: "founding",
        stripe_subscription_status: "active",
        nowMs,
      }),
    ).toBe(true);
    expect(
      isMembershipEntitled({
        billing_source: "stripe",
        pricing_tier: "standard",
        stripe_subscription_status: "trialing",
        nowMs,
      }),
    ).toBe(true);
    expect(
      isMembershipEntitled({
        billing_source: "stripe",
        pricing_tier: "founding",
        stripe_subscription_status: "past_due",
        transition_deadline: "2026-01-01T00:00:00.000Z",
        nowMs,
      }),
    ).toBe(false);
  });

  it("keeps unpaid founding members entitled when transition_deadline is null (pre-launch)", () => {
    expect(
      isMembershipEntitled({
        billing_source: "none",
        pricing_tier: "founding",
        stripe_subscription_status: null,
        transition_deadline: null,
        nowMs,
      }),
    ).toBe(true);
  });

  it("keeps unpaid founding members entitled before the deadline", () => {
    expect(
      isMembershipEntitled({
        billing_source: "none",
        pricing_tier: "founding",
        stripe_subscription_status: null,
        transition_deadline: "2026-09-28T12:00:00.000Z",
        nowMs,
      }),
    ).toBe(true);
  });

  it("does not entitle unpaid founding members after the deadline", () => {
    expect(
      isMembershipEntitled({
        billing_source: "none",
        pricing_tier: "founding",
        stripe_subscription_status: null,
        transition_deadline: "2026-09-01T00:00:00.000Z",
        nowMs,
      }),
    ).toBe(false);
  });

  it("does not entitle unpaid standard members (no founding transition)", () => {
    expect(
      isMembershipEntitled({
        billing_source: "none",
        pricing_tier: "standard",
        stripe_subscription_status: null,
        transition_deadline: null,
        nowMs,
      }),
    ).toBe(false);
  });
});
