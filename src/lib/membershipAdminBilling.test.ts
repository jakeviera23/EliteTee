import { describe, expect, it } from "vitest";
import {
  describeAdminBillingStatus,
  standardApprovalBillingDefaults,
  validateAdminCompReason,
} from "./membershipAdminBilling";

describe("standardApprovalBillingDefaults", () => {
  it("initializes new approvals as standard unpaid billing_required", () => {
    expect(standardApprovalBillingDefaults()).toEqual({
      pricing_tier: "standard",
      billing_required: true,
      billing_source: "none",
    });
  });
});

describe("describeAdminBillingStatus", () => {
  it("distinguishes paid, free, and unpaid statuses clearly", () => {
    expect(
      describeAdminBillingStatus({
        billing_source: "stripe",
        pricing_tier: "standard",
        stripe_subscription_status: "active",
      }),
    ).toEqual({ kind: "standard_paid", label: "Standard paid" });

    expect(
      describeAdminBillingStatus({
        billing_source: "stripe",
        pricing_tier: "founding",
        stripe_subscription_status: "trialing",
      }),
    ).toEqual({ kind: "founding_paid", label: "Founding paid" });

    expect(
      describeAdminBillingStatus({
        billing_source: "comped",
        pricing_tier: "standard",
        stripe_subscription_status: null,
      }),
    ).toEqual({ kind: "comped", label: "Comped" });

    expect(
      describeAdminBillingStatus({
        billing_source: "grandfathered",
        pricing_tier: "founding",
        stripe_subscription_status: null,
      }),
    ).toEqual({ kind: "grandfathered", label: "Grandfathered" });

    expect(
      describeAdminBillingStatus({
        billing_source: "none",
        pricing_tier: "standard",
        stripe_subscription_status: null,
      }).label,
    ).toContain("payment required");

    expect(
      describeAdminBillingStatus({
        billing_source: "none",
        pricing_tier: "founding",
        stripe_subscription_status: null,
      }).kind,
    ).toBe("founding_unpaid");
  });
});

describe("validateAdminCompReason", () => {
  it("requires a non-trivial comp reason", () => {
    expect(validateAdminCompReason("")).toMatchObject({ ok: false });
    expect(validateAdminCompReason("ab")).toMatchObject({ ok: false });
    expect(validateAdminCompReason("Board guest")).toEqual({
      ok: true,
      reason: "Board guest",
    });
  });
});
