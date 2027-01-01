import { describe, expect, it } from "vitest";
import { buildInvitationEmailDraft } from "./invitationEmail";
import {
  invitationApprovalLead,
  invitationEyebrow,
  isFoundingInvitation,
  storedInvitationDraftNeedsRebuild,
} from "./invitationCopy";

describe("invitation copy tier labeling", () => {
  it("treats standard pricing as a standard invitation even with a founding number", () => {
    expect(
      isFoundingInvitation({ pricingTier: "standard", billingRequired: true }),
    ).toBe(false);
    expect(invitationEyebrow({ pricingTier: "standard" })).toBe("Membership Invitation");
    expect(
      invitationApprovalLead({
        pricingTier: "standard",
        foundingMemberNumber: "FM-014",
      }).highlight,
    ).toBe("an EliteTee member");
  });

  it("keeps founding invitation copy for founding pricing", () => {
    expect(isFoundingInvitation({ pricingTier: "founding" })).toBe(true);
    expect(invitationEyebrow({ pricingTier: "founding" })).toBe(
      "Founding Member Invitation",
    );
    expect(
      invitationApprovalLead({
        pricingTier: "founding",
        foundingMemberNumber: "FM-001",
      }).highlight,
    ).toBe("FM-001");
  });

  it("treats legacy null-tier rows as founding only when billing is not required", () => {
    expect(isFoundingInvitation({ pricingTier: null, billingRequired: false })).toBe(
      true,
    );
    expect(isFoundingInvitation({ pricingTier: null, billingRequired: true })).toBe(
      false,
    );
  });

  it("writes standard invitation email without founding-member labels", () => {
    const draft = buildInvitationEmailDraft({
      fullName: "Jordan Lee",
      email: "jordan@example.com",
      foundingMemberNumber: "FM-014",
      invitationLink: "https://www.elitetee.club/invite/abc123",
      pricingTier: "standard",
      billingRequired: true,
    });

    expect(draft).toContain("Membership Invitation");
    expect(draft).toContain("https://www.elitetee.club/invite/abc123");
    expect(draft).not.toMatch(/Founding Member/i);
    expect(draft).not.toContain("FM-014");
    expect(draft).not.toContain("Choose your membership plan");
  });

  it("keeps founding invitation email copy for founding members", () => {
    const draft = buildInvitationEmailDraft({
      fullName: "Jordan Lee",
      email: "jordan@example.com",
      foundingMemberNumber: "FM-001",
      invitationLink: "https://www.elitetee.club/invite/abc123",
      pricingTier: "founding",
    });

    expect(draft).toContain("Founding Member FM-001");
    expect(draft).toContain("founding member invite");
  });

  it("rebuilds a stored founding draft for a standard invitation", () => {
    expect(
      storedInvitationDraftNeedsRebuild(
        "You are Founding Member FM-014.",
        { pricingTier: "standard", billingRequired: true },
      ),
    ).toBe(true);
    expect(
      storedInvitationDraftNeedsRebuild("Stored draft", {
        pricingTier: "founding",
      }),
    ).toBe(false);
  });

  it("rebuilds stored drafts that still ask members to choose a plan", () => {
    expect(
      storedInvitationDraftNeedsRebuild(
        "2. Choose your membership plan",
        { pricingTier: "standard", billingRequired: true },
      ),
    ).toBe(true);
  });
});
