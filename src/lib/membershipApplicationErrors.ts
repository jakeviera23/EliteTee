export const MEMBERSHIP_APPLICATION_DUPLICATE_MESSAGE =
  "An application for this email is already pending review.";

export const MEMBERSHIP_APPLICATION_RATE_LIMIT_MESSAGE =
  "Too many applications were submitted for this email. Try again later.";

export const MEMBERSHIP_APPLICATION_GENERIC_ERROR_MESSAGE =
  "Unable to save your application right now. Please try again or email membership@elitetee.club.";

export function membershipApplicationSubmitErrorMessage(error: { message?: string } | null | undefined) {
  const message = error?.message?.toLowerCase() ?? "";
  if (
    message.includes("already pending review") ||
    message.includes("membership_applications_one_pending_per_email") ||
    message.includes("duplicate key")
  ) {
    return MEMBERSHIP_APPLICATION_DUPLICATE_MESSAGE;
  }
  if (message.includes("too many applications")) {
    return MEMBERSHIP_APPLICATION_RATE_LIMIT_MESSAGE;
  }
  return MEMBERSHIP_APPLICATION_GENERIC_ERROR_MESSAGE;
}
