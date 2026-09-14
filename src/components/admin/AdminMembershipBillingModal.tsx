import { FormEvent, useState } from "react";
import type { AdminMemberRow } from "../../lib/memberProfiles";
import {
  describeAdminBillingStatus,
  type AdminMembershipBillingRow,
  validateAdminCompReason,
} from "../../lib/membershipAdminBilling";

export type AdminMembershipFreeAction = "comp" | "grandfather";

type AdminMembershipBillingModalProps = {
  member: AdminMemberRow;
  billing: AdminMembershipBillingRow | null;
  action: AdminMembershipFreeAction;
  isSubmitting: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onSubmitComp: (input: { reason: string; expiresAt: string | null }) => void;
  onSubmitGrandfather: (input: { reason: string | null }) => void;
};

export function AdminMembershipBillingModal({
  member,
  billing,
  action,
  isSubmitting,
  errorMessage,
  onClose,
  onSubmitComp,
  onSubmitGrandfather,
}: AdminMembershipBillingModalProps) {
  const [reason, setReason] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const status = describeAdminBillingStatus(billing);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setLocalError(null);

    if (action === "comp") {
      const validated = validateAdminCompReason(reason);
      if (!validated.ok) {
        setLocalError(validated.error);
        return;
      }
      onSubmitComp({
        reason: validated.reason,
        expiresAt: expiresAt.trim() ? new Date(expiresAt).toISOString() : null,
      });
      return;
    }

    onSubmitGrandfather({ reason: reason.trim() || null });
  }

  return (
    <div className="et-admin-modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="et-admin-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-billing-modal-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="et-admin-modal-head">
          <h3 id="admin-billing-modal-title">
            {action === "comp" ? "Comp membership" : "Grandfather membership"}
          </h3>
          <button type="button" className="et-btn et-btn--secondary" onClick={onClose}>
            Close
          </button>
        </header>

        <p className="et-admin-modal-lead">
          {member.full_name} · {member.email}
        </p>
        <p className="et-admin-member-card-meta">Current status: {status.label}</p>

        <form className="et-admin-stack" onSubmit={handleSubmit}>
          <label className="et-admin-field et-admin-field--full">
            <span>{action === "comp" ? "Reason (required)" : "Note (optional)"}</span>
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={3}
              required={action === "comp"}
              placeholder={
                action === "comp"
                  ? "Why is this membership being comped?"
                  : "Optional note for the audit log"
              }
            />
          </label>

          {action === "comp" ? (
            <label className="et-admin-field">
              <span>Expires (optional)</span>
              <input
                type="datetime-local"
                value={expiresAt}
                onChange={(event) => setExpiresAt(event.target.value)}
              />
            </label>
          ) : (
            <p className="et-admin-member-card-meta">
              Grandfathered members remain free indefinitely until an admin changes billing later.
            </p>
          )}

          {localError || errorMessage ? (
            <p className="et-admin-alert et-admin-alert--error" role="alert">
              {localError || errorMessage}
            </p>
          ) : null}

          <div className="et-admin-member-card-actions">
            <button type="button" className="et-btn et-btn--secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="et-btn et-btn--forest" disabled={isSubmitting}>
              {isSubmitting
                ? "Saving…"
                : action === "comp"
                  ? "Save comp"
                  : "Save grandfather"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
