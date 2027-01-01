import { describe, expect, it, vi } from "vitest";
import { waitForCheckoutEntitlementThenActivate } from "./membershipCheckoutReturn";
import type { InviteActivationResult } from "./inviteCompletion";

function activation(
  partial: Partial<InviteActivationResult> & Pick<InviteActivationResult, "ok">,
): InviteActivationResult {
  if (partial.ok) {
    return {
      ok: true,
      reason: partial.reason === "already_active" ? "already_active" : "completed",
      redemption: null,
    };
  }
  return {
    ok: false,
    reason: partial.reason ?? "payment_required",
    message: partial.message ?? "payment required",
    redemption: null,
  };
}

describe("waitForCheckoutEntitlementThenActivate", () => {
  it("does not treat checkout success as access; waits for server entitlement then activates", async () => {
    const finishInviteActivationAfterAuth = vi
      .fn()
      .mockResolvedValueOnce(activation({ ok: false, reason: "payment_required" }))
      .mockResolvedValueOnce(activation({ ok: true, reason: "completed" }));

    const fetchMembershipCheckoutPlanContext = vi
      .fn()
      .mockResolvedValueOnce({
        data: { ok: true, entitled: false, payment_required: true, pricing_tier: "standard" },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { ok: true, entitled: true, payment_required: false, pricing_tier: "standard" },
        error: null,
      });

    const sleep = vi.fn(async () => undefined);

    const result = await waitForCheckoutEntitlementThenActivate(
      { inviteToken: "token-1", maxAttempts: 4, intervalMs: 1 },
      {
        finishInviteActivationAfterAuth,
        fetchMembershipCheckoutPlanContext,
        sleep,
      },
    );

    expect(result.status).toBe("activated");
    expect(finishInviteActivationAfterAuth).toHaveBeenCalled();
    expect(fetchMembershipCheckoutPlanContext).toHaveBeenCalled();
  });

  it("returns pending when entitlement never arrives so the user can retry", async () => {
    const finishInviteActivationAfterAuth = vi.fn(async () =>
      activation({ ok: false, reason: "payment_required" }),
    );
    const fetchMembershipCheckoutPlanContext = vi.fn(async () => ({
      data: { ok: true, entitled: false, payment_required: true, pricing_tier: "founding" },
      error: null,
    }));

    const result = await waitForCheckoutEntitlementThenActivate(
      { inviteToken: "token-1", maxAttempts: 2, intervalMs: 1 },
      {
        finishInviteActivationAfterAuth,
        fetchMembershipCheckoutPlanContext,
        sleep: async () => undefined,
      },
    );

    expect(result.status).toBe("pending");
  });
});
