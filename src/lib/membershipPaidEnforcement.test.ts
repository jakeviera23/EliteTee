import { describe, expect, it } from "vitest";
import {
  MEMBERSHIP_PAID_ENFORCEMENT_ENABLED,
  isMembershipPaidEnforcementEnabled,
} from "./membershipPaidEnforcement";

describe("membership paid enforcement", () => {
  it("stays disabled until Apple payment compliance and launch approval", () => {
    expect(MEMBERSHIP_PAID_ENFORCEMENT_ENABLED).toBe(false);
    expect(isMembershipPaidEnforcementEnabled()).toBe(false);
  });
});
