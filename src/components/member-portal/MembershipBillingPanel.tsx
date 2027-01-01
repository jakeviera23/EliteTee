import { useCallback, useEffect, useState } from "react";
import { MembershipPlanSelection } from "../MembershipPlanSelection";
import {
  createMembershipCheckoutSession,
  type MembershipCheckoutInterval,
} from "../../lib/membershipCheckout";
import {
  createMembershipPortalSession,
  fetchOwnMembershipBillingSummary,
  membershipBillingStatusDetail,
  membershipBillingStatusLabel,
  type OwnMembershipBillingSummary,
} from "../../lib/membershipBillingPortal";
import { resolvePlanCatalogFromServerTier } from "../../lib/membershipPlanCatalog";
import { isMembershipPaidEnforcementEnabled } from "../../lib/membershipPaidEnforcement";

export function MembershipBillingPanel() {
  const [summary, setSummary] = useState<OwnMembershipBillingSummary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isOpeningPortal, setIsOpeningPortal] = useState(false);
  const [submittingInterval, setSubmittingInterval] = useState<MembershipCheckoutInterval | null>(
    null,
  );

  const loadSummary = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    const { data, error } = await fetchOwnMembershipBillingSummary();
    if (error || !data?.ok) {
      setSummary(null);
      setLoadError(error?.message ?? "Membership billing is unavailable right now.");
      setIsLoading(false);
      return;
    }
    setSummary(data);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  async function handleOpenPortal() {
    setActionError(null);
    setIsOpeningPortal(true);
    const result = await createMembershipPortalSession();
    if (!result.ok) {
      setActionError(result.error);
      setIsOpeningPortal(false);
      return;
    }
    window.location.assign(result.url);
  }

  async function handleSelectInterval(interval: MembershipCheckoutInterval) {
    setActionError(null);
    setSubmittingInterval(interval);
    const result = await createMembershipCheckoutSession(interval);
    if (!result.ok) {
      setActionError(result.error);
      setSubmittingInterval(null);
      return;
    }
    window.location.assign(result.url);
  }

  const catalog =
    summary?.payment_required === true
      ? resolvePlanCatalogFromServerTier(summary.pricing_tier)
      : null;

  if (!isMembershipPaidEnforcementEnabled()) {
    return null;
  }

  return (
    <section className="et-profile-section et-membership-billing" aria-labelledby="membership-billing-heading">
      <header className="et-profile-section-head">
        <h3 id="membership-billing-heading" className="et-profile-section-title">
          Membership billing
        </h3>
        <p className="et-profile-section-lead">
          View your plan, update a payment method, or cancel through Stripe.
        </p>
      </header>

      {isLoading ? <p className="et-profile-section-lead">Loading billing…</p> : null}

      {loadError ? (
        <p className="et-membership-billing-error" role="alert">
          {loadError}
        </p>
      ) : null}

      {summary ? (
        <>
          <dl className="et-membership-billing-status">
            <div>
              <dt>Status</dt>
              <dd>{membershipBillingStatusLabel(summary)}</dd>
            </div>
            {summary.pricing_tier ? (
              <div>
                <dt>Plan</dt>
                <dd>{summary.pricing_tier === "founding" ? "Founding member" : "Standard member"}</dd>
              </div>
            ) : null}
          </dl>
          <p className="et-profile-section-lead">{membershipBillingStatusDetail(summary)}</p>

          {summary.has_stripe_customer ? (
            <button
              type="button"
              className="et-btn et-btn--forest"
              onClick={() => void handleOpenPortal()}
              disabled={isOpeningPortal}
            >
              {isOpeningPortal ? "Opening billing portal…" : "Manage billing"}
            </button>
          ) : null}

          {catalog ? (
            <MembershipPlanSelection
              catalog={catalog}
              errorMessage={actionError}
              isSubmitting={submittingInterval !== null}
              submittingInterval={submittingInterval}
              onSelectInterval={(interval) => void handleSelectInterval(interval)}
            />
          ) : null}
        </>
      ) : null}

      {actionError && !catalog ? (
        <p className="et-membership-billing-error" role="alert">
          {actionError}
        </p>
      ) : null}
    </section>
  );
}
