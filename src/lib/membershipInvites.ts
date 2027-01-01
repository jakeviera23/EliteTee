import type { MembershipApplicationRecord } from "../types/membershipApplication";
import { getPublicSiteUrl } from "./siteUrl";
import { supabase } from "./supabase";

export type MembershipInvitePreview = {
  full_name: string;
  email: string;
  founding_member_number: string | null;
  member_profile_id: string | null;
  status: string;
  location: string | null;
  home_club: string | null;
  handicap: string | null;
  instagram: string | null;
  pricing_tier: "founding" | "standard" | null;
  billing_required: boolean | null;
};

const INVITE_TOKEN_BYTES = 32;

export function generateInviteToken(): string {
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    const bytes = new Uint8Array(INVITE_TOKEN_BYTES);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}${Math.random().toString(16).slice(2)}`;
}

export function buildInviteLink(token: string): string {
  return `${getPublicSiteUrl()}/invite/${token}`;
}

function normalizeInvitePreview(value: unknown): MembershipInvitePreview | null {
  if (!value || typeof value !== "object") return null;

  const row = value as Record<string, unknown>;
  const email = String(row.email ?? "").trim().toLowerCase();
  const fullName = String(row.full_name ?? "").trim();

  if (!email || !fullName) return null;

  return {
    full_name: fullName,
    email,
    founding_member_number: row.founding_member_number
      ? String(row.founding_member_number)
      : null,
    member_profile_id: row.member_profile_id ? String(row.member_profile_id) : null,
    status: String(row.status ?? ""),
    location: row.location ? String(row.location) : null,
    home_club: row.home_club ? String(row.home_club) : null,
    handicap: row.handicap ? String(row.handicap) : null,
    instagram: row.instagram ? String(row.instagram) : null,
    pricing_tier:
      row.pricing_tier === "founding" || row.pricing_tier === "standard"
        ? row.pricing_tier
        : null,
    billing_required:
      row.billing_required === true || row.billing_required === false
        ? Boolean(row.billing_required)
        : null,
  };
}

export function getApplicationInviteLink(
  application: Pick<MembershipApplicationRecord, "invite_token" | "invitation_link">,
): string | null {
  if (application.invite_token?.trim()) {
    return buildInviteLink(application.invite_token.trim());
  }

  const storedLink = application.invitation_link?.trim();
  if (storedLink && storedLink.includes("/invite/")) {
    return storedLink;
  }

  return null;
}

export async function copyInviteLinkToClipboard(link: string) {
  try {
    await navigator.clipboard.writeText(link);
    return { error: null };
  } catch {
    return { error: new Error("Clipboard is unavailable in this browser.") };
  }
}

export async function fetchMembershipInviteByToken(token: string) {
  if (!supabase) {
    return { data: null, error: new Error("Supabase is not configured.") };
  }

  const { data, error } = await supabase.rpc("get_membership_invite_by_token", {
    p_token: token.trim(),
  });

  if (error) {
    return { data: null, error };
  }

  const preview = normalizeInvitePreview(data);
  if (!preview) {
    return { data: null, error: null };
  }

  return { data: preview, error: null };
}

export async function completeMembershipInvite(token: string) {
  if (!supabase) {
    return { data: null, error: new Error("Supabase is not configured.") };
  }

  const { data, error } = await supabase.rpc("complete_membership_invite", {
    p_token: token.trim(),
  });

  if (error) {
    return { data: null, error };
  }

  return { data, error: null };
}

export async function completePendingMembershipInviteForUser() {
  if (!supabase) {
    return { data: null, error: new Error("Supabase is not configured.") };
  }

  const { data, error } = await supabase.rpc("complete_pending_membership_invite_for_user");

  if (error) {
    return { data: null, error };
  }

  return { data, error: null };
}
