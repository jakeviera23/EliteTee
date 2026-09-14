import type { MembershipCheckoutInterval } from "../lib/membershipCheckout";
import type { MembershipPlanCatalog } from "../lib/membershipPlanCatalog";

type MembershipPlanSelectionProps = {
  catalog: MembershipPlanCatalog;
  canceledMessage?: string | null;
  errorMessage?: string | null;
  isSubmitting?: boolean;
  submittingInterval?: MembershipCheckoutInterval | null;
  onSelectInterval: (interval: MembershipCheckoutInterval) => void;
};

export function MembershipPlanSelection({
  catalog,
  canceledMessage,
  errorMessage,
  isSubmitting = false,
  submittingInterval = null,
  onSelectInterval,
}: MembershipPlanSelectionProps) {
  return (
    <div className="invite-plan" aria-labelledby="invite-plan-heading">
      {catalog.foundingLabel ? (
        <p className="invite-eyebrow">{catalog.foundingLabel}</p>
      ) : (
        <p className="invite-eyebrow">Membership</p>
      )}

      <h1 id="invite-plan-heading">{catalog.headline}</h1>
      <p className="invite-lead">{catalog.lead}</p>

      {catalog.foundingNote ? (
        <p className="invite-plan-founding-note">{catalog.foundingNote}</p>
      ) : null}

      {canceledMessage ? (
        <p className="invite-info" role="status">
          {canceledMessage}
        </p>
      ) : null}

      {errorMessage ? (
        <p className="invite-error" role="alert">
          {errorMessage}
        </p>
      ) : null}

      <div className="invite-plan-options">
        {catalog.options.map((option) => {
          const busy = isSubmitting && submittingInterval === option.interval;
          return (
            <div key={option.interval} className="invite-plan-option">
              <div className="invite-plan-option-copy">
                <h2 className="invite-access-title">{option.label}</h2>
                <p className="invite-plan-price">{option.priceLabel}</p>
                {option.annualSavingsLabel ? (
                  <p className="invite-plan-savings">{option.annualSavingsLabel}</p>
                ) : null}
              </div>
              <button
                type="button"
                className="inside-btn inside-btn--gold invite-submit"
                disabled={isSubmitting}
                onClick={() => onSelectInterval(option.interval)}
              >
                {busy ? "Redirecting to Checkout…" : `Continue with ${option.label.toLowerCase()}`}
              </button>
            </div>
          );
        })}
      </div>

      <p className="invite-note invite-plan-disclaimer">{catalog.disclaimer}</p>
    </div>
  );
}
