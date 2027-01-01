import { describe, expect, it } from "vitest";
import {
  shouldShowMembershipPlanSelection,
  invitePaymentUiPhaseFromCheckoutReturn,
} from "./inviteMembershipPaymentFlow";
import type { InviteActivationResult } from "./inviteCompletion";

const paymentRequired: InviteActivationResult = {
  ok: false,
  reason: "payment_required",
  message: "pay",
  redemption: null,
};

const completed: InviteActivationResult = {
  ok: true,
  reason: "completed",
  redemption: null,
};

describe("shouldShowMembershipPlanSelection", () => {
  it("skips payment UI for entitled/comped/activated members", () => {
    expect(
      shouldShowMembershipPlanSelection({
        activation: completed,
        planContext: { ok: true, entitled: true, payment_required: false },
      }),
    ).toBe(false);

    expect(
      shouldShowMembershipPlanSelection({
        activation: paymentRequired,
        planContext: {
          ok: true,
          entitled: true,
          payment_required: false,
          billing_source: "comped",
        },
      }),
    ).toBe(false);
  });

  it("shows payment UI when activation reports payment_required and not entitled", () => {
    expect(
      shouldShowMembershipPlanSelection({
        activation: paymentRequired,
        planContext: {
          ok: true,
          entitled: false,
          payment_required: true,
          pricing_tier: "standard",
        },
      }),
    ).toBe(true);
  });
});

describe("invitePaymentUiPhaseFromCheckoutReturn", () => {
  it("routes canceled checkout back to plan selection", () => {
    expect(invitePaymentUiPhaseFromCheckoutReturn("cancel", true)).toBe("plan");
    expect(invitePaymentUiPhaseFromCheckoutReturn("success", true)).toBe("confirming");
  });
});
