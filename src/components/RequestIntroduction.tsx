import { useState, type FormEvent } from "react";
import { publicEarlyStageCopy } from "../data/content";
import { submitMembershipApplication } from "../lib/membershipApplications";
import { membershipApplicationSubmitErrorMessage } from "../lib/membershipApplicationErrors";
import { trackPublicSiteEvent } from "../lib/publicLaunchTelemetry";
import {
  AGE_ATTESTATION_REQUIRED_MESSAGE,
  TERMS_ACCEPTANCE_REQUIRED_MESSAGE,
} from "../lib/termsOfUse";
import { AgeAttestationCheckbox } from "./AgeAttestationCheckbox";
import { TermsAcceptanceCheckbox } from "./TermsAcceptanceCheckbox";

const FORMSPREE_ENDPOINT = "https://formspree.io/f/xvzyndnb";

const PLACEHOLDER_ENDPOINT = /YOUR_FORM_ID|YOUR_REAL_FORM_ID/i.test(
  FORMSPREE_ENDPOINT,
);

const SUCCESS_MESSAGE =
  "We received your application. We’ll review it and email you about next steps.";

export function RequestIntroduction() {
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [confirmedAge, setConfirmedAge] = useState(false);
  const [showTermsError, setShowTermsError] = useState(false);
  const [showAgeError, setShowAgeError] = useState(false);
  const [applyStarted, setApplyStarted] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!confirmedAge) {
      setShowAgeError(true);
      setError(AGE_ATTESTATION_REQUIRED_MESSAGE);
      return;
    }

    if (!agreedToTerms) {
      setShowTermsError(true);
      setError(TERMS_ACCEPTANCE_REQUIRED_MESSAGE);
      return;
    }

    const form = event.currentTarget;
    const formData = new FormData(form);
    const honeypot = String(formData.get("companyWebsite") ?? "").trim();
    if (honeypot) {
      setSubmitted(true);
      return;
    }

    const application = {
      full_name: String(formData.get("fullName") ?? "").trim(),
      email: String(formData.get("email") ?? "").trim(),
      location: String(formData.get("location") ?? "").trim(),
      home_club: String(formData.get("homeClub") ?? "").trim(),
      handicap: String(formData.get("handicap") ?? "").trim(),
      instagram: String(formData.get("instagram") ?? "").trim(),
      golf_love: String(formData.get("golfLove") ?? "").trim(),
      why_join: String(formData.get("whyJoin") ?? "").trim(),
    };

    if (![application.full_name, application.email, application.location, application.home_club,
      application.golf_love, application.why_join].every(Boolean)) {
      setError("Please complete each required field. Spaces alone don’t count.");
      return;
    }

    setSubmitting(true);

    try {
      const { error: supabaseError } = await submitMembershipApplication(application);

      if (supabaseError) {
        setError(membershipApplicationSubmitErrorMessage(supabaseError));
        return;
      }

      void trackPublicSiteEvent("apply_submit");

      if (!PLACEHOLDER_ENDPOINT) {
        try {
          await fetch(FORMSPREE_ENDPOINT, {
            method: "POST",
            body: formData,
            headers: { Accept: "application/json" },
          });
        } catch {
          // Supabase save succeeded; Formspree notification is optional.
        }
      }

      setSubmitted(true);
    } catch {
      setError(
        "Unable to send your application. Please check your connection and try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      id="apply"
      className="section section--request section--compact"
      aria-labelledby="request-heading"
    >
      <div className="layout request-layout request-layout--membership">
        <header className="section-intro request-intro request-intro--membership">
          <span className="request-logo-mark" aria-hidden="true" />
          <h2 id="request-heading">Request Membership</h2>
          <p className="section-lead request-lead">
            Tell us about your usual game or a trip you’re planning.
          </p>
          <p className="club-dues"><strong>$40</strong> USD per month after approval</p>
          <p className="section-note request-access-note">
            Applying is free and does not start a subscription.{" "}
            {publicEarlyStageCopy.approvedAccessChannels}
          </p>
        </header>

        <div className="request-panel">
          {submitted ? (
            <div className="request-success" role="status" aria-live="polite">
              <p className="request-success-body">{SUCCESS_MESSAGE}</p>
            </div>
          ) : (
            <form
              className="request-form request-form--application"
              onSubmit={handleSubmit}
              onFocus={() => {
                if (applyStarted) return;
                setApplyStarted(true);
                void trackPublicSiteEvent("apply_start");
              }}
            >
              <div className="request-form-honeypot" aria-hidden="true">
                <label>
                  <span>Company website</span>
                  <input type="text" name="companyWebsite" tabIndex={-1} autoComplete="off" />
                </label>
              </div>
              <label>
                <span>Full Name</span>
                <input type="text" name="fullName" autoComplete="name" required />
              </label>

              <label>
                <span>Email</span>
                <input type="email" name="email" autoComplete="email" required />
              </label>

              <label>
                <span>Location</span>
                <input type="text" name="location" autoComplete="address-level1" required />
              </label>

              <label>
                <span>Home Course / Where You Play Most</span>
                <input type="text" name="homeClub" autoComplete="organization" required />
              </label>

              <label>
                <span>Handicap (optional)</span>
                <input type="text" name="handicap" inputMode="decimal" />
              </label>

              <label>
                <span>Instagram (optional)</span>
                <input type="text" name="instagram" autoComplete="username" placeholder="@username" />
              </label>

              <label className="request-form-wide">
                <span>What do you love most about golf?</span>
                <textarea name="golfLove" rows={3} required />
              </label>

              <label className="request-form-wide">
                <span>Why do you want to join EliteTee?</span>
                <textarea name="whyJoin" placeholder="I’d love to find a fourth for Saturday mornings near…" rows={4} required />
              </label>

              <AgeAttestationCheckbox
                id="membership-apply-age"
                checked={confirmedAge}
                disabled={submitting}
                showError={showAgeError && !confirmedAge}
                onChange={(next) => {
                  setConfirmedAge(next);
                  if (next) {
                    setShowAgeError(false);
                    if (error === AGE_ATTESTATION_REQUIRED_MESSAGE) setError(null);
                  }
                }}
              />

              <TermsAcceptanceCheckbox
                id="membership-apply-terms"
                checked={agreedToTerms}
                disabled={submitting}
                showError={showTermsError && !agreedToTerms}
                onChange={(next) => {
                  setAgreedToTerms(next);
                  if (next) {
                    setShowTermsError(false);
                    if (error === TERMS_ACCEPTANCE_REQUIRED_MESSAGE) setError(null);
                  }
                }}
              />

              <div className="request-form-actions">
                <button
                  type="submit"
                  className="btn"
                  disabled={submitting || !agreedToTerms || !confirmedAge}
                >
                  {submitting ? "Submitting…" : "Request Membership"}
                </button>
                {error ? (
                  <p className="request-form-error" role="alert">
                    {error}
                  </p>
                ) : null}
              </div>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
