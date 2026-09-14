import { describe, expect, it } from "vitest";
import {
  MEMBERSHIP_CATALOG_DISPLAY_USD,
  assertMembershipCheckoutCallerBinding,
  buildMembershipCheckoutIdempotencyKey,
  buildMembershipCheckoutMetadata,
  buildMembershipCheckoutRedirectUrls,
  evaluateMembershipCheckoutEligibility,
  parseMembershipCheckoutRequest,
  resolveMembershipCheckoutPriceId,
} from "./membershipCheckout";

/** Sandbox Price IDs used in tests — stand in for the four catalog prices. */
const SANDBOX_PRICES = {
  foundingMonthly: "price_sandbox_founding_monthly_29",
  foundingYearly: "price_sandbox_founding_yearly_299",
  standardMonthly: "price_sandbox_standard_monthly_49",
  standardYearly: "price_sandbox_standard_yearly_499",
} as const;

describe("resolveMembershipCheckoutPriceId", () => {
  it("maps founding monthly to the $29 sandbox price", () => {
    expect(MEMBERSHIP_CATALOG_DISPLAY_USD.founding_month).toBe(29);
    expect(
      resolveMembershipCheckoutPriceId({
        pricingTier: "founding",
        interval: "month",
        prices: SANDBOX_PRICES,
      }),
    ).toBe(SANDBOX_PRICES.foundingMonthly);
  });

  it("maps founding annual to the $299 sandbox price", () => {
    expect(MEMBERSHIP_CATALOG_DISPLAY_USD.founding_year).toBe(299);
    expect(
      resolveMembershipCheckoutPriceId({
        pricingTier: "founding",
        interval: "year",
        prices: SANDBOX_PRICES,
      }),
    ).toBe(SANDBOX_PRICES.foundingYearly);
  });

  it("maps standard monthly to the $49 sandbox price", () => {
    expect(MEMBERSHIP_CATALOG_DISPLAY_USD.standard_month).toBe(49);
    expect(
      resolveMembershipCheckoutPriceId({
        pricingTier: "standard",
        interval: "month",
        prices: SANDBOX_PRICES,
      }),
    ).toBe(SANDBOX_PRICES.standardMonthly);
  });

  it("maps standard annual to the $499 sandbox price", () => {
    expect(MEMBERSHIP_CATALOG_DISPLAY_USD.standard_year).toBe(499);
    expect(
      resolveMembershipCheckoutPriceId({
        pricingTier: "standard",
        interval: "year",
        prices: SANDBOX_PRICES,
      }),
    ).toBe(SANDBOX_PRICES.standardYearly);
  });

  it("never lets founding tier resolve to a standard price", () => {
    const foundingMonth = resolveMembershipCheckoutPriceId({
      pricingTier: "founding",
      interval: "month",
      prices: SANDBOX_PRICES,
    });
    expect(foundingMonth).not.toBe(SANDBOX_PRICES.standardMonthly);
    expect(foundingMonth).not.toBe(SANDBOX_PRICES.standardYearly);
  });
});

describe("parseMembershipCheckoutRequest", () => {
  it("accepts interval-only bodies", () => {
    expect(parseMembershipCheckoutRequest({ interval: "month" })).toEqual({
      ok: true,
      interval: "month",
    });
    expect(parseMembershipCheckoutRequest({ interval: "year" })).toEqual({
      ok: true,
      interval: "year",
    });
  });

  it("rejects client-supplied arbitrary price IDs", () => {
    expect(
      parseMembershipCheckoutRequest({
        interval: "month",
        priceId: "price_attacker_owned",
      }),
    ).toEqual({
      ok: false,
      error: "Client must not supply Stripe price IDs, tiers, or amounts",
    });

    expect(
      parseMembershipCheckoutRequest({
        interval: "year",
        stripe_price_id: SANDBOX_PRICES.standardMonthly,
        pricing_tier: "founding",
      }),
    ).toMatchObject({ ok: false });
  });
});

describe("evaluateMembershipCheckoutEligibility", () => {
  const nowMs = Date.parse("2026-09-14T12:00:00.000Z");

  it("blocks grandfathered and valid comped members from Checkout", () => {
    expect(
      evaluateMembershipCheckoutEligibility(
        {
          billing_source: "grandfathered",
          pricing_tier: "founding",
          stripe_subscription_status: null,
        },
        nowMs,
      ),
    ).toMatchObject({ allowed: false, code: "grandfathered" });

    expect(
      evaluateMembershipCheckoutEligibility(
        {
          billing_source: "comped",
          pricing_tier: "standard",
          stripe_subscription_status: null,
          comped_expires_at: null,
        },
        nowMs,
      ),
    ).toMatchObject({ allowed: false, code: "comped" });

    expect(
      evaluateMembershipCheckoutEligibility(
        {
          billing_source: "comped",
          pricing_tier: "standard",
          stripe_subscription_status: null,
          comped_expires_at: "2026-12-01T00:00:00.000Z",
        },
        nowMs,
      ),
    ).toMatchObject({ allowed: false, code: "comped" });
  });

  it("blocks active/trialing subscribers from creating a second subscription", () => {
    expect(
      evaluateMembershipCheckoutEligibility(
        {
          billing_source: "stripe",
          pricing_tier: "founding",
          stripe_subscription_status: "active",
          stripe_subscription_id: "sub_existing",
        },
        nowMs,
      ),
    ).toMatchObject({ allowed: false, code: "subscription_active" });

    expect(
      evaluateMembershipCheckoutEligibility(
        {
          billing_source: "stripe",
          pricing_tier: "standard",
          stripe_subscription_status: "trialing",
          stripe_subscription_id: "sub_trial",
        },
        nowMs,
      ),
    ).toMatchObject({ allowed: false, code: "subscription_active" });
  });

  it("allows unpaid founding and standard members to start Checkout", () => {
    expect(
      evaluateMembershipCheckoutEligibility(
        {
          billing_source: "none",
          pricing_tier: "founding",
          stripe_subscription_status: null,
        },
        nowMs,
      ),
    ).toEqual({ allowed: true });

    expect(
      evaluateMembershipCheckoutEligibility(
        {
          billing_source: "none",
          pricing_tier: "standard",
          stripe_subscription_status: null,
        },
        nowMs,
      ),
    ).toEqual({ allowed: true });
  });
});

describe("assertMembershipCheckoutCallerBinding", () => {
  it("rejects unauthenticated and wrong-email callers", () => {
    expect(
      assertMembershipCheckoutCallerBinding({
        authenticatedUserId: null,
        authenticatedEmail: null,
        applicationEmail: "member@elitetee.club",
      }),
    ).toMatchObject({ ok: false, code: "unauthenticated" });

    expect(
      assertMembershipCheckoutCallerBinding({
        authenticatedUserId: "user-1",
        authenticatedEmail: "other@example.com",
        applicationEmail: "member@elitetee.club",
      }),
    ).toMatchObject({ ok: false, code: "email_mismatch" });

    expect(
      assertMembershipCheckoutCallerBinding({
        authenticatedUserId: "user-1",
        authenticatedEmail: "member@elitetee.club",
        applicationEmail: "member@elitetee.club",
        profileUserId: null,
      }),
    ).toEqual({ ok: true, email: "member@elitetee.club" });
  });
});

describe("checkout metadata and redirects", () => {
  it("attaches identifying metadata without invite tokens", () => {
    const metadata = buildMembershipCheckoutMetadata({
      applicationId: "app-1",
      memberProfileId: "profile-1",
      pricingTier: "founding",
      interval: "month",
    });

    expect(metadata).toEqual({
      elitetee_application_id: "app-1",
      elitetee_member_profile_id: "profile-1",
      elitetee_pricing_tier: "founding",
      elitetee_interval: "month",
    });
    expect(JSON.stringify(metadata)).not.toMatch(/invite/i);
  });

  it("builds UX-only success/cancel invite URLs", () => {
    expect(
      buildMembershipCheckoutRedirectUrls({
        siteUrl: "https://www.elitetee.club",
        inviteToken: "abc123token",
      }),
    ).toEqual({
      successUrl: "https://www.elitetee.club/invite/abc123token?checkout=success",
      cancelUrl: "https://www.elitetee.club/invite/abc123token?checkout=cancel",
    });
  });

  it("builds distinct idempotency keys so cancel→retry is not trapped", () => {
    const shared = {
      memberProfileId: "profile-1",
      interval: "year" as const,
      priceId: SANDBOX_PRICES.standardYearly,
    };
    const first = buildMembershipCheckoutIdempotencyKey({
      ...shared,
      attemptKey: "attempt-a",
    });
    const second = buildMembershipCheckoutIdempotencyKey({
      ...shared,
      attemptKey: "attempt-b",
    });
    expect(first).not.toBe(second);
    expect(first).toContain("attempt:attempt-a");
    expect(
      buildMembershipCheckoutIdempotencyKey({
        ...shared,
        nowMs: 0,
      }),
    ).toBe(
      buildMembershipCheckoutIdempotencyKey({
        ...shared,
        nowMs: 10_000,
      }),
    );
    expect(
      buildMembershipCheckoutIdempotencyKey({
        ...shared,
        nowMs: 0,
      }),
    ).not.toBe(
      buildMembershipCheckoutIdempotencyKey({
        ...shared,
        nowMs: 30_000,
      }),
    );
  });
});
