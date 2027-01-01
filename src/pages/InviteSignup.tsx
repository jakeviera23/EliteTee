import { FormEvent, useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { MembershipPlanSelection } from "../components/MembershipPlanSelection";
import {
  fetchMembershipInviteByToken,
  type MembershipInvitePreview,
} from "../lib/membershipInvites";
import {
  storePendingInviteToken,
} from "../lib/membershipInviteRedemption";
import { finishInviteActivationAfterAuth } from "../lib/inviteCompletion";
import {
  CHECKOUT_CANCELED_MESSAGE,
  CHECKOUT_CONFIRMING_MESSAGE,
  CHECKOUT_PENDING_CONFIRMATION_MESSAGE,
  shouldShowMembershipPlanSelection,
} from "../lib/inviteMembershipPaymentFlow";
import {
  createMembershipCheckoutSession,
  type MembershipCheckoutInterval,
} from "../lib/membershipCheckout";
import {
  fetchMembershipCheckoutPlanContext,
  parseCheckoutReturnParam,
  waitForCheckoutEntitlementThenActivate,
} from "../lib/membershipCheckoutReturn";
import { resolvePlanCatalogFromServerTier, type MembershipPlanCatalog } from "../lib/membershipPlanCatalog";
import {
  establishInviteSignupSession,
  INVITE_SIGNUP_SIGN_IN_TO_FINISH_LEAD,
  INVITE_SIGNUP_SIGN_IN_TO_FINISH_TITLE,
  resendInviteSignupVerification,
  signInInviteSession,
  toInviteSignupSignInUiState,
  toInviteSignupUiState,
  validateInviteSignupForm,
  type InviteSignupUiState,
} from "../lib/inviteSignupFlow";
import { getEmailRedirectTo } from "../lib/siteUrl";
import { isSupabaseConfigured, supabase } from "../lib/supabase";
import {
  inviteSignupSessionConflict,
  inviteSignupSessionConflictMessage,
} from "../lib/inviteSignupSession";
import {
  clearLegacySharedProfileExtras,
} from "../lib/portalProfileExtras";
import { fetchOwnMemberProfile, memberProfileToSelfUpdate, updateOwnMemberProfile } from "../lib/memberProfiles";
import { acceptCurrentTerms } from "../lib/termsAcceptance";
import {
  AGE_ATTESTATION_REQUIRED_MESSAGE,
  TERMS_ACCEPTANCE_REQUIRED_MESSAGE,
} from "../lib/termsOfUse";
import { AgeAttestationCheckbox } from "../components/AgeAttestationCheckbox";
import { TermsAcceptanceCheckbox } from "../components/TermsAcceptanceCheckbox";
import { invitationApprovalLead, invitationEyebrow } from "../lib/invitationCopy";
import "../inside-elitetee.css";

type InviteSurface =
  | { kind: "signup" }
  | { kind: "plan"; catalog: MembershipPlanCatalog }
  | { kind: "confirming" }
  | { kind: "checkout_pending"; catalog: MembershipPlanCatalog | null };

export function InviteSignup() {
  const navigate = useNavigate();
  const { token = "" } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const [invite, setInvite] = useState<MembershipInvitePreview | null>(null);
  const [isLoadingInvite, setIsLoadingInvite] = useState(true);
  const [inviteInvalid, setInviteInvalid] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitInfo, setSubmitInfo] = useState<string | null>(null);
  const [uiState, setUiState] = useState<InviteSignupUiState>({ kind: "form" });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [activeSessionEmail, setActiveSessionEmail] = useState<string | null>(null);
  const [isSigningOutSession, setIsSigningOutSession] = useState(false);
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [confirmedAge, setConfirmedAge] = useState(false);
  const [showTermsError, setShowTermsError] = useState(false);
  const [showAgeError, setShowAgeError] = useState(false);
  const [surface, setSurface] = useState<InviteSurface>({ kind: "signup" });
  const [planCanceledMessage, setPlanCanceledMessage] = useState<string | null>(null);
  const [checkoutInterval, setCheckoutInterval] = useState<MembershipCheckoutInterval | null>(
    null,
  );
  const [isStartingCheckout, setIsStartingCheckout] = useState(false);

  const sessionConflict =
    invite && activeSessionEmail
      ? inviteSignupSessionConflict(activeSessionEmail, invite.email)
      : null;
  const inviteCopyInput = invite
    ? {
        pricingTier: invite.pricing_tier,
        billingRequired: invite.billing_required,
        foundingMemberNumber: invite.founding_member_number,
      }
    : null;
  const inviteLead = inviteCopyInput ? invitationApprovalLead(inviteCopyInput) : null;

  const enterPlanSelection = useCallback(async (options?: { canceled?: boolean }) => {
    const { data: planContext } = await fetchMembershipCheckoutPlanContext();
    const catalog = resolvePlanCatalogFromServerTier(planContext?.pricing_tier);
    if (!catalog) {
      setSubmitError(
        "We could not load membership plans for your account. Contact membership@elitetee.club.",
      );
      setSurface({ kind: "signup" });
      return;
    }
    setPlanCanceledMessage(options?.canceled ? CHECKOUT_CANCELED_MESSAGE : null);
    setSubmitError(null);
    setSurface({ kind: "plan", catalog });
  }, []);

  const finishActivatedMember = useCallback(
    async (normalizedEmail: string) => {
      clearLegacySharedProfileExtras();

      const {
        data: { user },
      } = await supabase!.auth.getUser();

      if (user?.id && invite?.handicap?.trim()) {
        const { data: profile } = await fetchOwnMemberProfile();
        if (profile) {
          await updateOwnMemberProfile({
            ...memberProfileToSelfUpdate(profile),
            handicap: invite.handicap.trim(),
          });
        }
      }

      if (import.meta.env.DEV) {
        console.info("[InviteSignup] invite redeemed for member profile", {
          email: normalizedEmail,
          foundingMemberNumber: invite?.founding_member_number,
        });
      }

      navigate("/member-portal", { replace: true });
    },
    [invite, navigate],
  );

  const handleActivationOutcome = useCallback(
    async (normalizedEmail: string) => {
      const activation = await finishInviteActivationAfterAuth({ inviteToken: token });
      if (activation.ok) {
        await finishActivatedMember(normalizedEmail);
        return true;
      }

      if (activation.reason === "payment_required") {
        await enterPlanSelection();
        return false;
      }

      setUiState({
        kind: "activation_recovery",
        message: activation.message,
      });
      setSubmitError(activation.message);
      setSurface({ kind: "signup" });
      return false;
    },
    [enterPlanSelection, finishActivatedMember, token],
  );

  useEffect(() => {
    let active = true;

    async function loadInvite() {
      setIsLoadingInvite(true);
      setInviteInvalid(false);

      if (!token.trim()) {
        if (active) {
          setInviteInvalid(true);
          setIsLoadingInvite(false);
        }
        return;
      }

      const { data, error } = await fetchMembershipInviteByToken(token);

      if (!active) return;

      if (error) {
        if (import.meta.env.DEV) {
          console.error("[InviteSignup] invite lookup failed", error);
        }
        setInviteInvalid(true);
        setIsLoadingInvite(false);
        return;
      }

      if (!data) {
        setInviteInvalid(true);
        setIsLoadingInvite(false);
        return;
      }

      setInvite(data);
      setEmail(data.email);
      setIsLoadingInvite(false);
    }

    void loadInvite();

    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;

    const authClient = supabase;
    let active = true;

    async function loadActiveSessionEmail() {
      const {
        data: { session },
      } = await authClient.auth.getSession();

      if (!active) return;
      setActiveSessionEmail(session?.user?.email?.trim() || null);
    }

    void loadActiveSessionEmail();

    const {
      data: { subscription },
    } = authClient.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      setActiveSessionEmail(session?.user?.email?.trim() || null);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase || !token.trim()) return;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event !== "SIGNED_IN" || !session?.user?.email || !invite) return;

      const sessionEmail = session.user.email.trim().toLowerCase();
      if (sessionEmail !== invite.email.trim().toLowerCase()) return;

      void handleActivationOutcome(sessionEmail);
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [handleActivationOutcome, invite, token]);

  useEffect(() => {
    let active = true;

    async function redeemInviteForExistingSession() {
      if (!invite || !token.trim() || !isSupabaseConfigured || !supabase) return;

      const checkoutReturn = parseCheckoutReturnParam(searchParams);
      if (checkoutReturn !== "none") {
        // Dedicated checkout-return effect owns this path.
        return;
      }

      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!active || !session?.user?.email) return;

      const sessionEmail = session.user.email.trim().toLowerCase();
      if (sessionEmail !== invite.email.trim().toLowerCase()) return;

      const activation = await finishInviteActivationAfterAuth({ inviteToken: token });
      if (!active) return;

      if (activation.ok) {
        clearLegacySharedProfileExtras();
        navigate("/member-portal", { replace: true });
        return;
      }

      if (
        shouldShowMembershipPlanSelection({
          activation,
          planContext: null,
        })
      ) {
        await enterPlanSelection();
        return;
      }

      if (activation.redemption?.error && import.meta.env.DEV) {
        console.error("[InviteSignup] invite redemption failed", activation.redemption.error);
      }
    }

    void redeemInviteForExistingSession();

    return () => {
      active = false;
    };
  }, [enterPlanSelection, invite, navigate, searchParams, token]);

  useEffect(() => {
    let active = true;

    async function handleCheckoutReturn() {
      if (!invite || !token.trim() || !isSupabaseConfigured || !supabase) return;

      const checkoutReturn = parseCheckoutReturnParam(searchParams);
      if (checkoutReturn === "none") return;

      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!active || !session?.user?.email) return;

      const sessionEmail = session.user.email.trim().toLowerCase();
      if (sessionEmail !== invite.email.trim().toLowerCase()) return;

      // Clear the UX-only query param so refresh does not re-enter the same branch forever.
      setSearchParams({}, { replace: true });

      if (checkoutReturn === "cancel") {
        await enterPlanSelection({ canceled: true });
        return;
      }

      // checkout=success — never grant access from the query param; poll server entitlement.
      setSurface({ kind: "confirming" });
      setSubmitInfo(CHECKOUT_CONFIRMING_MESSAGE);
      setSubmitError(null);

      const result = await waitForCheckoutEntitlementThenActivate({
        inviteToken: token,
      });
      if (!active) return;

      if (result.status === "activated") {
        await finishActivatedMember(sessionEmail);
        return;
      }

      if (result.status === "failed") {
        setSubmitError(result.message);
        await enterPlanSelection();
        return;
      }

      const { data: planContext } = await fetchMembershipCheckoutPlanContext();
      const catalog = resolvePlanCatalogFromServerTier(planContext?.pricing_tier);
      setSurface({ kind: "checkout_pending", catalog });
      setSubmitInfo(CHECKOUT_PENDING_CONFIRMATION_MESSAGE);
    }

    void handleCheckoutReturn();

    return () => {
      active = false;
    };
  }, [
    enterPlanSelection,
    finishActivatedMember,
    invite,
    searchParams,
    setSearchParams,
    token,
  ]);

  async function handleSignOutAndContinue() {
    if (!supabase || isSigningOutSession) return;

    setSubmitError(null);
    setSubmitInfo(null);
    setIsSigningOutSession(true);

    try {
      await supabase.auth.signOut();
      setActiveSessionEmail(null);
    } catch {
      setSubmitError("We couldn't sign you out. Please try again.");
    } finally {
      setIsSigningOutSession(false);
    }
  }

  async function handleResendVerification() {
    if (!invite || !supabase || isResending) return;

    setSubmitError(null);
    setSubmitInfo(null);
    setIsResending(true);

    try {
      const result = await resendInviteSignupVerification(supabase.auth, invite.email, {
        emailRedirectTo: getEmailRedirectTo(),
      });
      if (result.ok) {
        setSubmitInfo(result.message);
      } else {
        setSubmitError(result.message);
      }
    } finally {
      setIsResending(false);
    }
  }

  async function completeInviteAfterSession(normalizedEmail: string) {
    const termsResult = await acceptCurrentTerms("web");
    if (!termsResult.ok) {
      setSubmitError(
        "Your account session started, but we could not save your Terms agreement. Please try again.",
      );
      return false;
    }

    return handleActivationOutcome(normalizedEmail);
  }

  async function handleSelectPlanInterval(interval: MembershipCheckoutInterval) {
    setSubmitError(null);
    setPlanCanceledMessage(null);
    setIsStartingCheckout(true);
    setCheckoutInterval(interval);
    storePendingInviteToken(token);

    try {
      const result = await createMembershipCheckoutSession(interval);
      if (!result.ok || !result.url) {
        setSubmitError(result.ok === false ? result.error : "Checkout could not be started.");
        return;
      }
      window.location.assign(result.url);
    } catch {
      setSubmitError("Checkout could not be started. Please try again in a moment.");
    } finally {
      setIsStartingCheckout(false);
      setCheckoutInterval(null);
    }
  }

  async function handleRetryCheckoutConfirmation() {
    if (!invite) return;
    setSurface({ kind: "confirming" });
    setSubmitInfo(CHECKOUT_CONFIRMING_MESSAGE);
    setSubmitError(null);

    const result = await waitForCheckoutEntitlementThenActivate({ inviteToken: token });
    if (result.status === "activated") {
      await finishActivatedMember(invite.email.trim().toLowerCase());
      return;
    }
    if (result.status === "failed") {
      setSubmitError(result.message);
      await enterPlanSelection();
      return;
    }

    const { data: planContext } = await fetchMembershipCheckoutPlanContext();
    const catalog = resolvePlanCatalogFromServerTier(planContext?.pricing_tier);
    setSurface({ kind: "checkout_pending", catalog });
    setSubmitInfo(CHECKOUT_PENDING_CONFIRMATION_MESSAGE);
  }

  async function handleSignInToFinish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);
    setSubmitInfo(null);

    if (!confirmedAge) {
      setShowAgeError(true);
      setSubmitError(AGE_ATTESTATION_REQUIRED_MESSAGE);
      return;
    }

    if (!agreedToTerms) {
      setShowTermsError(true);
      setSubmitError(TERMS_ACCEPTANCE_REQUIRED_MESSAGE);
      return;
    }

    if (!invite || !isSupabaseConfigured || !supabase) {
      setSubmitError("Account setup is temporarily unavailable. Please try again later.");
      return;
    }

    if (sessionConflict) {
      setSubmitError(
        inviteSignupSessionConflictMessage(
          sessionConflict.signedInEmail,
          sessionConflict.inviteEmail,
        ),
      );
      return;
    }

    if (password.length < 8) {
      setSubmitError("Password must be at least 8 characters.");
      return;
    }

    setIsSubmitting(true);
    storePendingInviteToken(token);

    try {
      const authResult = await signInInviteSession(
        supabase.auth,
        invite.email.trim().toLowerCase(),
        password,
      );

      if (authResult.status !== "session") {
        setSubmitError(authResult.message);
        return;
      }

      await completeInviteAfterSession(invite.email.trim().toLowerCase());
    } catch {
      setSubmitError("We couldn't finish setting up your account. Please try again in a moment.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);
    setSubmitInfo(null);

    if (!invite || uiState.kind !== "form") return;

    if (!confirmedAge) {
      setShowAgeError(true);
      setSubmitError(AGE_ATTESTATION_REQUIRED_MESSAGE);
      return;
    }

    if (!agreedToTerms) {
      setShowTermsError(true);
      setSubmitError(TERMS_ACCEPTANCE_REQUIRED_MESSAGE);
      return;
    }

    if (sessionConflict) {
      setSubmitError(
        inviteSignupSessionConflictMessage(
          sessionConflict.signedInEmail,
          sessionConflict.inviteEmail,
        ),
      );
      return;
    }

    if (!isSupabaseConfigured || !supabase) {
      setSubmitError("Account setup is temporarily unavailable. Please try again later.");
      return;
    }

    const validation = validateInviteSignupForm({
      email,
      inviteEmail: invite.email,
      password,
      confirmPassword,
    });

    if (!validation.ok) {
      setSubmitError(validation.message);
      return;
    }

    setIsSubmitting(true);
    storePendingInviteToken(token);

    try {
      const authResult = await establishInviteSignupSession(
        supabase.auth,
        validation.normalizedEmail,
        password,
        { emailRedirectTo: getEmailRedirectTo() },
      );

      if (authResult.status === "session") {
        const finished = await completeInviteAfterSession(validation.normalizedEmail);
        if (!finished) return;
        return;
      }

      if (authResult.status === "pending_verification") {
        setUiState(toInviteSignupUiState(authResult));
        setSubmitInfo(authResult.message);
        return;
      }

      if (authResult.status === "account_exists") {
        setUiState(toInviteSignupUiState(authResult));
        setSubmitInfo(authResult.message);
        setPassword("");
        setConfirmPassword("");
        return;
      }

      setSubmitError(authResult.message);
    } catch {
      setSubmitError("We couldn't finish setting up your account. Please try again in a moment.");
    } finally {
      setIsSubmitting(false);
    }
  }

  const showPendingVerification = uiState.kind === "pending_verification";
  const showSignInToFinish =
    uiState.kind === "sign_in_to_finish" || uiState.kind === "activation_recovery";
  const showFollowUpActions = showPendingVerification;

  return (
    <div className="inside-page invite-page">
      <header className="inside-topnav">
        <div className="inside-topnav-inner">
          <Link to="/" className="inside-logo" aria-label="EliteTee home">
            <span className="inside-logo-mark" aria-hidden="true" />
            <span>EliteTee</span>
          </Link>
        </div>
      </header>

      <main className="invite-main">
        <section
          className={`invite-card${surface.kind === "plan" || surface.kind === "checkout_pending" ? " invite-card--plan" : ""}`}
          aria-labelledby="invite-heading"
        >
          {isLoadingInvite ? (
            <p className="invite-status">Loading your invitation...</p>
          ) : inviteInvalid || !invite ? (
            <>
              <h1 id="invite-heading">Invitation unavailable</h1>
              <p className="invite-lead">This invite link is invalid or expired.</p>
              <p className="invite-note">
                If you believe this is a mistake, contact{" "}
                <a href="mailto:membership@elitetee.club">membership@elitetee.club</a>.
              </p>
              <Link to="/login" className="portal-btn portal-btn--outline invite-back-link">
                Back to sign in
              </Link>
            </>
          ) : surface.kind === "confirming" ? (
            <>
              <p className="invite-eyebrow">EliteTee Membership</p>
              <h1 id="invite-heading">Confirming your membership…</h1>
              <p className="invite-lead">
                Thanks, {invite.full_name}. We are confirming your payment with EliteTee — this
                does not unlock access from the browser return alone.
              </p>
              {submitInfo ? (
                <p className="invite-info" role="status">
                  {submitInfo}
                </p>
              ) : null}
              {submitError ? (
                <p className="invite-error" role="alert">
                  {submitError}
                </p>
              ) : null}
            </>
          ) : surface.kind === "checkout_pending" ? (
            <>
              <p className="invite-eyebrow">EliteTee Membership</p>
              <h1 id="invite-heading">Almost there</h1>
              <p className="invite-lead">{CHECKOUT_PENDING_CONFIRMATION_MESSAGE}</p>
              {submitError ? (
                <p className="invite-error" role="alert">
                  {submitError}
                </p>
              ) : null}
              <div className="invite-actions" style={{ marginTop: "1.25rem" }}>
                <button
                  type="button"
                  className="inside-btn inside-btn--gold invite-submit"
                  onClick={() => void handleRetryCheckoutConfirmation()}
                >
                  Check membership status
                </button>
                {surface.catalog ? (
                  <button
                    type="button"
                    className="inside-btn inside-btn--outline invite-action-button"
                    onClick={() => {
                      setSurface({ kind: "plan", catalog: surface.catalog! });
                      setPlanCanceledMessage(null);
                    }}
                  >
                    Back to plans
                  </button>
                ) : null}
              </div>
            </>
          ) : surface.kind === "plan" ? (
            <MembershipPlanSelection
              catalog={surface.catalog}
              canceledMessage={planCanceledMessage}
              errorMessage={submitError}
              isSubmitting={isStartingCheckout}
              submittingInterval={checkoutInterval}
              onSelectInterval={(interval) => void handleSelectPlanInterval(interval)}
            />
          ) : (
            <>
              <p className="invite-eyebrow">
                {inviteCopyInput ? invitationEyebrow(inviteCopyInput) : "Membership Invitation"}
              </p>
              <h1 id="invite-heading">Welcome, {invite.full_name}</h1>
              <p className="invite-lead">
                {inviteLead?.before}
                <strong>{inviteLead?.highlight}</strong>
                {inviteLead?.after}
              </p>

              {showFollowUpActions ? (
                <div className="invite-followup">
                  {submitInfo ? (
                    <p className="invite-info" role="status">
                      {submitInfo}
                    </p>
                  ) : null}

                  {submitError ? (
                    <p className="invite-error" role="alert">
                      {submitError}
                    </p>
                  ) : null}

                  <div className="invite-actions">
                    <button
                      type="button"
                      className="portal-btn portal-btn--gold invite-action-button"
                      onClick={() => {
                        setUiState(toInviteSignupSignInUiState());
                        setSubmitInfo(null);
                        setSubmitError(null);
                        setPassword("");
                      }}
                    >
                      {INVITE_SIGNUP_SIGN_IN_TO_FINISH_TITLE}
                    </button>

                    {uiState.kind === "pending_verification" && uiState.canResend ? (
                      <button
                        type="button"
                        className="portal-btn portal-btn--outline invite-action-button"
                        onClick={() => void handleResendVerification()}
                        disabled={isResending}
                      >
                        {isResending ? "Sending verification email..." : "Resend verification email"}
                      </button>
                    ) : null}
                  </div>

                  <p className="invite-note">
                    Do not create another account with the same email. The confirmation link opens
                    EliteTee and finishes your invitation. If that link has expired, sign in with the
                    password you just created.
                  </p>
                </div>
              ) : showSignInToFinish ? (
                <div className="invite-followup">
                  <h2 className="invite-access-title">{INVITE_SIGNUP_SIGN_IN_TO_FINISH_TITLE}</h2>
                  <p className="invite-lead">{INVITE_SIGNUP_SIGN_IN_TO_FINISH_LEAD}</p>

                  {submitInfo ? (
                    <p className="invite-info" role="status">
                      {submitInfo}
                    </p>
                  ) : null}

                  <form className="invite-form" onSubmit={handleSignInToFinish}>
                    <label className="invite-field">
                      <span>Email</span>
                      <input type="email" value={email} autoComplete="email" required readOnly />
                    </label>

                    <label className="invite-field">
                      <span>Password</span>
                      <input
                        type="password"
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        autoComplete="current-password"
                        minLength={8}
                        required
                      />
                    </label>

                    <AgeAttestationCheckbox
                      id="invite-signin-age"
                      checked={confirmedAge}
                      disabled={isSubmitting}
                      showError={showAgeError && !confirmedAge}
                      onChange={(next) => {
                        setConfirmedAge(next);
                        if (next) setShowAgeError(false);
                      }}
                    />

                    <TermsAcceptanceCheckbox
                      id="invite-signin-terms"
                      checked={agreedToTerms}
                      disabled={isSubmitting}
                      showError={showTermsError && !agreedToTerms}
                      onChange={(next) => {
                        setAgreedToTerms(next);
                        if (next) setShowTermsError(false);
                      }}
                    />

                    {submitError ? (
                      <p className="invite-error" role="alert">
                        {submitError}
                      </p>
                    ) : null}

                    <button
                      type="submit"
                      className="portal-btn portal-btn--gold invite-submit"
                      disabled={isSubmitting || !agreedToTerms || !confirmedAge}
                    >
                      {isSubmitting ? "Finishing setup..." : INVITE_SIGNUP_SIGN_IN_TO_FINISH_TITLE}
                    </button>
                  </form>

                  <div className="invite-actions">
                    <Link to="/login" className="portal-btn portal-btn--outline invite-action-link">
                      Reset password / sign in
                    </Link>
                    <a
                      href="mailto:membership@elitetee.club"
                      className="portal-btn portal-btn--outline invite-action-link"
                    >
                      Contact membership
                    </a>
                  </div>

                  <p className="invite-note">
                    Do not create another account with the same email. If you forgot your password,
                    use reset password, then return to this invitation link.
                  </p>
                </div>
              ) : sessionConflict ? (
                <div className="invite-followup">
                  <p className="invite-info" role="status">
                    {inviteSignupSessionConflictMessage(
                      sessionConflict.signedInEmail,
                      sessionConflict.inviteEmail,
                    )}
                  </p>

                  {submitError ? (
                    <p className="invite-error" role="alert">
                      {submitError}
                    </p>
                  ) : null}

                  <div className="invite-actions">
                    <button
                      type="button"
                      className="portal-btn portal-btn--gold invite-action-button"
                      onClick={() => void handleSignOutAndContinue()}
                      disabled={isSigningOutSession}
                    >
                      {isSigningOutSession ? "Signing out..." : "Sign out and continue"}
                    </button>
                  </div>

                  <p className="invite-note">
                    This private invite is for {invite.email}. Sign out of your current EliteTee
                    account first, then create the invited member login here.
                  </p>
                </div>
              ) : (
                <form className="invite-form" onSubmit={handleSubmit}>
                  <label className="invite-field">
                    <span>Email</span>
                    <input
                      type="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      autoComplete="email"
                      required
                      readOnly
                    />
                  </label>

                  <label className="invite-field">
                    <span>Password</span>
                    <input
                      type="password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      autoComplete="new-password"
                      minLength={8}
                      required
                    />
                  </label>

                  <label className="invite-field">
                    <span>Confirm password</span>
                    <input
                      type="password"
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      autoComplete="new-password"
                      minLength={8}
                      required
                    />
                  </label>

                  <AgeAttestationCheckbox
                    id="invite-create-age"
                    checked={confirmedAge}
                    disabled={isSubmitting}
                    showError={showAgeError && !confirmedAge}
                    onChange={(next) => {
                      setConfirmedAge(next);
                      if (next) setShowAgeError(false);
                    }}
                  />

                  <TermsAcceptanceCheckbox
                    id="invite-create-terms"
                    checked={agreedToTerms}
                    disabled={isSubmitting}
                    showError={showTermsError && !agreedToTerms}
                    onChange={(next) => {
                      setAgreedToTerms(next);
                      if (next) setShowTermsError(false);
                    }}
                  />

                  {submitError ? (
                    <p className="invite-error" role="alert">
                      {submitError}
                    </p>
                  ) : null}

                  {submitInfo ? (
                    <p className="invite-info" role="status">
                      {submitInfo}
                    </p>
                  ) : null}

                  <button
                    type="submit"
                    className="portal-btn portal-btn--gold invite-submit"
                    disabled={isSubmitting || !agreedToTerms || !confirmedAge}
                  >
                    {isSubmitting ? "Creating account..." : "Create account"}
                  </button>

                  <p className="invite-note invite-note--center">
                    Already have an EliteTee account for this email?{" "}
                    <button
                      type="button"
                      className="invite-inline-link"
                      onClick={() => {
                        setUiState(toInviteSignupSignInUiState());
                        setSubmitInfo(null);
                        setSubmitError(null);
                        setPassword("");
                        setConfirmPassword("");
                      }}
                    >
                      Sign in to finish setup
                    </button>
                    .
                  </p>
                </form>
              )}

              <p className="invite-note">
                This private link is for {invite.email} only. Do not share it publicly.
              </p>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
