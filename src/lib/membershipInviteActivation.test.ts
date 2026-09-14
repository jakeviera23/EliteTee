import { describe, expect, it } from "vitest";
import {
  isInvitePaymentRequiredError,
  isInvitePaymentRequiredResult,
  membershipInviteMayEnablePortal,
} from "./membershipInviteActivation";

describe("membershipInviteMayEnablePortal", () => {
  it("allows when entitled regardless of billing_required", () => {
    expect(
      membershipInviteMayEnablePortal({ entitled: true, billingRequired: true }),
    ).toBe(true);
    expect(
      membershipInviteMayEnablePortal({ entitled: true, billingRequired: false }),
    ).toBe(true);
  });

  it("allows legacy/waived applications when not entitled", () => {
    expect(
      membershipInviteMayEnablePortal({ entitled: false, billingRequired: false }),
    ).toBe(true);
  });

  it("blocks unpaid standard (billing required + not entitled)", () => {
    expect(
      membershipInviteMayEnablePortal({ entitled: false, billingRequired: true }),
    ).toBe(false);
  });
});

describe("payment-required detection", () => {
  it("detects soft JSON payment_required state", () => {
    expect(
      isInvitePaymentRequiredResult({
        completed: false,
        reason: "payment_required",
        payment_required: true,
        portal_access_enabled: false,
      }),
    ).toBe(true);
    expect(
      isInvitePaymentRequiredResult({
        completed: false,
        reason: "no_approved_application",
      }),
    ).toBe(false);
  });

  it("detects Payment required RPC errors", () => {
    expect(isInvitePaymentRequiredError({ message: "Payment required" })).toBe(true);
    expect(isInvitePaymentRequiredError({ message: "Invite has expired" })).toBe(false);
  });
});
