import { describe, expect, it } from "vitest";
import {
  MEMBERSHIP_APPLICATION_DUPLICATE_MESSAGE,
  MEMBERSHIP_APPLICATION_GENERIC_ERROR_MESSAGE,
  MEMBERSHIP_APPLICATION_RATE_LIMIT_MESSAGE,
  membershipApplicationSubmitErrorMessage,
} from "./membershipApplicationErrors";

describe("membershipApplicationSubmitErrorMessage", () => {
  it("maps duplicate and rate-limit failures to applicant-safe copy", () => {
    expect(
      membershipApplicationSubmitErrorMessage({
        message: "An application for this email is already pending review.",
      }),
    ).toBe(MEMBERSHIP_APPLICATION_DUPLICATE_MESSAGE);
    expect(
      membershipApplicationSubmitErrorMessage({
        message: 'duplicate key value violates unique constraint "membership_applications_one_pending_per_email"',
      }),
    ).toBe(MEMBERSHIP_APPLICATION_DUPLICATE_MESSAGE);
    expect(
      membershipApplicationSubmitErrorMessage({
        message: "Too many applications were submitted for this email. Try again later.",
      }),
    ).toBe(MEMBERSHIP_APPLICATION_RATE_LIMIT_MESSAGE);
  });

  it("keeps unexpected failures generic", () => {
    expect(membershipApplicationSubmitErrorMessage({ message: "permission denied" })).toBe(
      MEMBERSHIP_APPLICATION_GENERIC_ERROR_MESSAGE,
    );
  });
});
