/**
 * Mirrors SQL public.membership_invite_may_enable_portal.
 * Invite completion may enable portal only when entitled, or when the
 * application row has billing_required = false (legacy / server waiver).
 */
export function membershipInviteMayEnablePortal(input: {
  entitled: boolean;
  billingRequired: boolean;
}): boolean {
  if (input.entitled) return true;
  if (!input.billingRequired) return true;
  return false;
}

export const INVITE_PAYMENT_REQUIRED_REASON = "payment_required" as const;

export function isInvitePaymentRequiredResult(data: unknown): boolean {
  if (!data || typeof data !== "object") return false;
  const row = data as Record<string, unknown>;
  if (row.payment_required === true) return true;
  if (String(row.reason ?? "").toLowerCase() === INVITE_PAYMENT_REQUIRED_REASON) {
    return true;
  }
  return false;
}

export function isInvitePaymentRequiredError(error: { message?: string } | null | undefined): boolean {
  const raw = error?.message?.toLowerCase() ?? "";
  return raw.includes("payment required") || raw.includes("payment_required");
}
