/**
 * Invitation copy is keyed by server-owned pricing_tier.
 * New approvals are standard even when a founding_member_number is still assigned,
 * so the member number must not decide founding vs standard labeling.
 */

export type InvitationPricingTier = "founding" | "standard";

export type InvitationCopyInput = {
  pricingTier?: InvitationPricingTier | null;
  billingRequired?: boolean | null;
};

export function isFoundingInvitation({
  pricingTier,
  billingRequired,
}: InvitationCopyInput): boolean {
  if (pricingTier === "founding") return true;
  if (pricingTier === "standard") return false;
  // Legacy pre-billing applications have a null pricing_tier and billing_required=false.
  // New post-rollout rows default billing_required=true.
  return billingRequired !== true;
}

export function invitationEyebrow(input: InvitationCopyInput): string {
  return isFoundingInvitation(input) ? "Founding Member Invitation" : "Membership Invitation";
}

export function invitationApprovalLead(
  input: InvitationCopyInput & { foundingMemberNumber?: string | null },
): { before: string; highlight: string; after: string } {
  if (isFoundingInvitation(input)) {
    return {
      before: "You've been approved as ",
      highlight: input.foundingMemberNumber?.trim() || "a founding member",
      after: ". Create your private login to enter the EliteTee member portal.",
    };
  }

  return {
    before: "You've been approved as ",
    highlight: "an EliteTee member",
    after: ". Create your private login to enter the EliteTee member portal.",
  };
}

export function storedInvitationDraftNeedsRebuild(
  draft: string,
  input: InvitationCopyInput,
): boolean {
  if (!isFoundingInvitation(input) && /founding member/i.test(draft)) {
    return true;
  }

  // While paid enforcement is off, standard invites must not ask members to choose a plan.
  return /choose your membership plan/i.test(draft);
}
