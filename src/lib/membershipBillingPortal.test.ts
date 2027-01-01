import { describe, expect, it } from "vitest";
import {
  membershipBillingStatusDetail,
  membershipBillingStatusLabel,
  parseOwnMembershipBillingSummary,
} from "./membershipBillingPortal";

describe("own membership billing summary", () => {
  it("parses a founding unpaid summary without Stripe IDs", () => {
    const summary = parseOwnMembershipBillingSummary({
      ok: true,
      pricing_tier: "founding",
      billing_source: "none",
      billing_required: true,
      entitled: true,
      transition_deadline: null,
      has_stripe_customer: false,
      payment_required: false,
      stripe_customer_id: "cus_should_be_ignored",
    });
    expect(summary?.pricing_tier).toBe("founding");
    expect(summary?.entitled).toBe(true);
    expect(summary?.has_stripe_customer).toBe(false);
    expect(JSON.stringify(summary)).not.toContain("cus_");
    expect(membershipBillingStatusLabel(summary!)).toBe("Founding member access");
    expect(membershipBillingStatusDetail(summary!)).toContain("will not be charged");
  });

  it("labels an active Stripe subscription and renewal date", () => {
    const summary = parseOwnMembershipBillingSummary({
      ok: true,
      pricing_tier: "standard",
      billing_source: "stripe",
      billing_required: true,
      entitled: true,
      stripe_subscription_status: "active",
      current_period_end: "2027-02-01T00:00:00.000Z",
      cancel_at_period_end: false,
      has_stripe_customer: true,
      payment_required: false,
    });
    expect(membershipBillingStatusLabel(summary!)).toBe("Active");
    expect(membershipBillingStatusDetail(summary!)).toContain("renews on");
  });

  it("rejects unknown billing sources rather than inventing access", () => {
    const summary = parseOwnMembershipBillingSummary({
      ok: true,
      billing_source: "admin",
      pricing_tier: "vip",
    });
    expect(summary?.billing_source).toBeNull();
    expect(summary?.pricing_tier).toBeNull();
  });
});
