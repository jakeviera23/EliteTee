import { adminCopy } from "../../data/adminCopy";
import { describeMemberOperationalState } from "../../lib/adminDashboard";
import {
  findApprovedApplicationForMember,
  memberHasRecoverableInvite,
} from "../../lib/adminMemberInvites";
import {
  describeAdminBillingStatus,
  type AdminMembershipBillingRow,
} from "../../lib/membershipAdminBilling";
import type { AdminMemberRow } from "../../lib/memberProfiles";
import type { MembershipApplicationRecord } from "../../types/membershipApplication";

type AdminMemberDirectoryProps = {
  members: AdminMemberRow[];
  approvedApplications: MembershipApplicationRecord[];
  billingByProfileId: Record<string, AdminMembershipBillingRow>;
  isLoading: boolean;
  search: string;
  filter: "all" | "portal" | "awaiting" | "unverified";
  billingActionPendingId: string | null;
  onSearchChange: (value: string) => void;
  onFilterChange: (value: "all" | "portal" | "awaiting" | "unverified") => void;
  onCopyInviteLink?: (application: MembershipApplicationRecord) => void;
  onCopyInvitationEmail?: (application: MembershipApplicationRecord) => void;
  onViewInvitation?: (application: MembershipApplicationRecord) => void;
  onCompMembership: (member: AdminMemberRow) => void;
  onGrandfatherMembership: (member: AdminMemberRow) => void;
};

function formatAdminDate(value: string) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function billingBadgeClass(kind: string) {
  if (kind === "comped" || kind === "grandfathered") return " et-admin-badge--gold";
  if (kind === "standard_paid" || kind === "founding_paid") return " et-admin-badge--forest";
  return " et-admin-badge--burgundy";
}

export function AdminMemberDirectory({
  members,
  approvedApplications,
  billingByProfileId,
  isLoading,
  search,
  filter,
  billingActionPendingId,
  onSearchChange,
  onFilterChange,
  onCopyInviteLink,
  onCopyInvitationEmail,
  onViewInvitation,
  onCompMembership,
  onGrandfatherMembership,
}: AdminMemberDirectoryProps) {
  return (
    <section className="et-admin-section" aria-labelledby="admin-member-directory-heading">
      <header className="et-admin-section-head">
        <h2 id="admin-member-directory-heading">{adminCopy.members.directoryTitle}</h2>
        <p>{adminCopy.members.directoryLead}</p>
      </header>

      <div className="et-admin-toolbar">
        <label className="et-admin-search">
          <span className="et-admin-visually-hidden">Search members</span>
          <input
            type="search"
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={adminCopy.members.searchPlaceholder}
          />
        </label>
        <label className="et-admin-filter">
          <span className="et-admin-visually-hidden">Filter members</span>
          <select value={filter} onChange={(event) => onFilterChange(event.target.value as typeof filter)}>
            <option value="all">{adminCopy.members.filterAll}</option>
            <option value="portal">{adminCopy.members.filterPortal}</option>
            <option value="awaiting">{adminCopy.members.filterAwaiting}</option>
            <option value="unverified">{adminCopy.members.filterUnverified}</option>
          </select>
        </label>
      </div>

      {isLoading ? (
        <p className="et-admin-empty">{adminCopy.loading}</p>
      ) : members.length === 0 ? (
        <div className="et-admin-empty-card">
          <p className="et-admin-empty-title">{adminCopy.members.emptyTitle}</p>
          <p>{adminCopy.members.emptyCopy}</p>
        </div>
      ) : (
        <div className="et-admin-member-list">
          {members.map((member) => {
            const operational = describeMemberOperationalState(member);
            const application = findApprovedApplicationForMember(member, approvedApplications);
            const recoverableInvite = memberHasRecoverableInvite(member, application);
            const billing = billingByProfileId[member.id] ?? null;
            const billingStatus = describeAdminBillingStatus(billing);
            const billingBusy = billingActionPendingId === member.id;

            return (
              <article key={member.id} className="et-admin-member-card">
                <header className="et-admin-member-card-head">
                  <div>
                    <h3 className="et-admin-member-card-name">{member.full_name || "—"}</h3>
                    <p className="et-admin-member-card-meta">
                      {member.primary_club || "Club not shared"} · {member.based_in || "Location not shared"}
                    </p>
                  </div>
                  <div className="et-admin-member-card-badges">
                    <span
                      className={`et-admin-badge${
                        operational.state === "active"
                          ? " et-admin-badge--forest"
                          : operational.state === "unverified"
                            ? " et-admin-badge--burgundy"
                            : " et-admin-badge--gold"
                      }`}
                    >
                      {operational.label}
                    </span>
                    <span className={`et-admin-badge${billingBadgeClass(billingStatus.kind)}`}>
                      {billingStatus.label}
                    </span>
                  </div>
                </header>

                <dl className="et-admin-member-card-stats">
                  <div>
                    <dt>Status</dt>
                    <dd>{member.membership_status || "—"}</dd>
                  </div>
                  <div>
                    <dt>FM #</dt>
                    <dd>{member.founding_member_number || "—"}</dd>
                  </div>
                  <div>
                    <dt>Created</dt>
                    <dd>{formatAdminDate(member.created_at)}</dd>
                  </div>
                  <div>
                    <dt>Linked</dt>
                    <dd>{member.user_id ? "Yes" : "No"}</dd>
                  </div>
                </dl>

                <p className="et-admin-member-card-email">{member.email}</p>

                {billing?.billing_source === "comped" && billing.comped_reason ? (
                  <p className="et-admin-member-card-meta">
                    Comp reason: {billing.comped_reason}
                    {billing.comped_by_email ? ` · ${billing.comped_by_email}` : ""}
                    {billing.comped_expires_at
                      ? ` · expires ${formatAdminDate(billing.comped_expires_at)}`
                      : " · no expiry"}
                  </p>
                ) : null}

                {billing?.billing_source === "grandfathered" ? (
                  <p className="et-admin-member-card-meta">
                    Grandfathered
                    {billing.grandfathered_by_email ? ` by ${billing.grandfathered_by_email}` : ""}
                    {billing.grandfathered_reason ? ` · ${billing.grandfathered_reason}` : ""}
                  </p>
                ) : null}

                <div className="et-admin-member-card-actions">
                  <button
                    type="button"
                    className="et-btn et-btn--secondary"
                    disabled={billingBusy}
                    onClick={() => onCompMembership(member)}
                  >
                    Comp membership
                  </button>
                  <button
                    type="button"
                    className="et-btn et-btn--secondary"
                    disabled={billingBusy}
                    onClick={() => onGrandfatherMembership(member)}
                  >
                    Grandfather
                  </button>
                  {recoverableInvite && application ? (
                    <>
                      {onViewInvitation ? (
                        <button
                          type="button"
                          className="et-btn et-btn--secondary"
                          onClick={() => onViewInvitation(application)}
                        >
                          {adminCopy.members.viewInvitation}
                        </button>
                      ) : null}
                      {onCopyInviteLink ? (
                        <button
                          type="button"
                          className="et-btn et-btn--forest"
                          onClick={() => onCopyInviteLink(application)}
                        >
                          {adminCopy.members.copyInviteLink}
                        </button>
                      ) : null}
                      {onCopyInvitationEmail ? (
                        <button
                          type="button"
                          className="et-btn et-btn--secondary"
                          onClick={() => onCopyInvitationEmail(application)}
                        >
                          {adminCopy.members.copyInvitationEmail}
                        </button>
                      ) : null}
                    </>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
