/**
 * Orchestration helpers for invite-flow payment wall vs activation.
 */

import type { InviteActivationResult } from "./inviteCompletion";
import type { MembershipCheckoutPlanContext } from "./membershipCheckoutReturn";

export const CHECKOUT_CANCELED_MESSAGE =
  "Checkout was canceled before payment completed. Choose a plan to try again.";

export const CHECKOUT_CONFIRMING_MESSAGE = "Confirming your membership…";

export const CHECKOUT_PENDING_CONFIRMATION_MESSAGE =
  "Payment is still confirming. This can take a moment after Checkout. Refresh to check again, or contact membership@elitetee.club if it does not clear.";

/**
 * Show plan selection only when activation needs payment and the member is not entitled.
 * Entitled / comped / already-active members skip the payment wall.
 */
export function shouldShowMembershipPlanSelection(input: {
  activation: InviteActivationResult | null;
  planContext: MembershipCheckoutPlanContext | null;
}): boolean {
  if (input.activation?.ok) return false;
  if (input.planContext?.entitled === true) return false;
  if (input.activation?.reason === "payment_required") return true;
  if (input.planContext?.payment_required === true) return true;
  return false;
}

export type InvitePaymentUiPhase =
  | "idle"
  | "plan"
  | "confirming"
  | "checkout_pending"
  | "activation";

export function invitePaymentUiPhaseFromCheckoutReturn(
  checkoutReturn: "success" | "cancel" | "none",
  showPlan: boolean,
): InvitePaymentUiPhase {
  if (checkoutReturn === "success") return "confirming";
  if (showPlan) return "plan";
  return "idle";
}
