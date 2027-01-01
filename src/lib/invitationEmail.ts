import {
  isFoundingInvitation,
  type InvitationCopyInput,
} from "./invitationCopy";
import { isMembershipPaidEnforcementEnabled } from "./membershipPaidEnforcement";

type InvitationEmailInput = InvitationCopyInput & {
  fullName: string;
  email: string;
  foundingMemberNumber: string;
  invitationLink: string;
};

export function buildInvitationEmailDraft({
  fullName,
  email,
  foundingMemberNumber,
  invitationLink,
  pricingTier,
  billingRequired,
}: InvitationEmailInput) {
  const firstName = fullName.trim().split(/\s+/)[0] || "there";
  const founding = isFoundingInvitation({ pricingTier, billingRequired });
  const paidEnforcement = isMembershipPaidEnforcementEnabled();

  if (founding) {
    return `Subject: Welcome to EliteTee — Founding Member ${foundingMemberNumber}

Hi ${firstName},

Welcome to EliteTee. Your membership application has been approved.

You are Founding Member ${foundingMemberNumber}.

Your EliteTee founding member invite is ready. Use this private link to create your account:
${invitationLink}

Once your account is active:
1. Complete your golfer profile
2. Introduce yourself in the Feed
3. Explore courses and connect with other founding members

You can use EliteTee on the web and the iPhone app during the private beta.

We're building something intentional — thank you for being among the first.

— Jake Viera
Founder, EliteTee

---
This invitation was generated for ${email}. Do not forward this link publicly.`;
  }

  return `Subject: Welcome to EliteTee — Membership Invitation

Hi ${firstName},

Welcome to EliteTee. Your membership application has been approved.

Your EliteTee membership invite is ready. Use this private link to create your account:
${invitationLink}

Once your account is active:
1. Complete your golfer profile
${paidEnforcement ? "2. Choose your membership plan\n3. Introduce yourself in the Feed\n4. Explore courses and connect with other members" : "2. Introduce yourself in the Feed\n3. Explore courses and connect with other members"}

We're building something intentional — thank you for joining.

— Jake Viera
Founder, EliteTee

---
This invitation was generated for ${email}. Do not forward this link publicly.`;
}
