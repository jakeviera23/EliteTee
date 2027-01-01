/**
 * Paid membership enforcement stays off until Apple payment compliance
 * is resolved and production launch is explicitly approved.
 *
 * Sandbox billing E2E still covers Stripe Checkout, webhooks, and the SQL
 * payment gate by creating applications with billing_required = true.
 * New production approvals must keep billing_required = false so invite
 * completion remains the current free onboarding path.
 */
// Explicit kill switch. Keep false until a later, separately approved paid launch.
export const MEMBERSHIP_PAID_ENFORCEMENT_ENABLED = false;

export function isMembershipPaidEnforcementEnabled(): boolean {
  return MEMBERSHIP_PAID_ENFORCEMENT_ENABLED;
}
