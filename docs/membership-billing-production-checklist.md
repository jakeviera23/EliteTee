# EliteTee membership billing — production deployment checklist

Internal only. Do not enable live charges or the production Stripe webhook until Jake explicitly approves.

## Current safety posture

- Production webhook destination exists and must remain **disabled**.
- Production Edge Functions do not currently include `stripe-membership-webhook`, `create-membership-checkout`, or `create-membership-portal`.
- Production `membership_billing` rows are founding / `billing_source=none` with `transition_deadline` unset, which keeps existing members entitled.
- Integration work is on `integrate/membership-billing-v1` against sandbox `zbjcdegqqtbgrnfbwbmf` and Stripe **test** keys only.
- `MEMBERSHIP_PAID_ENFORCEMENT_ENABLED` remains **false**. New approvals keep `billing_required=false` so invite completion stays free until Apple payment compliance and launch approval.
- Canonical application security is `083_public_launch_application_security.sql`. Do not restore `083_membership_application_insert_hardening.sql`; that file set public inserts to `billing_required=true`.
- `084_keep_paid_enforcement_disabled.sql` reasserts the launch sanitizer and keeps the `billing_required` default false.
- Sandbox catalog is now **$40/month**. Founding annual remains **$299/year**. Standard annual is **$400/year** so it stays below 12 × $40.
- Production already records billing migrations `067`–`071`. Do not reapply them. `073` and `074` are not in production history. Sandbox has the `073`/`074` SQL live, but those versions are missing from sandbox `schema_migrations`; do not rewrite history to hide that.

## Required production environment variables

Set these only on production project `nbacvtscjhdvwggbecbz` after approval. Never commit values.

| Name | Purpose |
| --- | --- |
| `STRIPE_SECRET_KEY` | Live secret or restricted key (`sk_live_` / `rk_live_`) |
| `STRIPE_WEBHOOK_SECRET` | Signing secret for the production webhook destination |
| `STRIPE_PRICE_FOUNDING_MONTHLY` | Live founding monthly Price ID (`$40`) |
| `STRIPE_PRICE_FOUNDING_YEARLY` | Live founding yearly Price ID (`$299`) |
| `STRIPE_PRICE_STANDARD_MONTHLY` | Live standard monthly Price ID (`$40`) |
| `STRIPE_PRICE_STANDARD_YEARLY` | Live standard yearly Price ID (`$400`) |
| `SITE_URL` | `https://www.elitetee.club` |
| `SUPABASE_URL` / `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` | Auto-provided on hosted Edge Functions |

Webhook handler pins Stripe API version `2026-08-26.dahlia`. The production destination must use that same version before activation.

## Pre-deploy checks

1. Confirm production webhook destination is still disabled.
2. Confirm no `sk_live_` key is present in sandbox env files.
3. Confirm catalog amounts and live Price amounts match the approved offer: founding `$40/month` `$299/year`, standard `$40/month` `$400/year`.
4. Confirm founding `transition_deadline` remains null until a deliberate launch decision. Existing founding members must stay entitled and must not be charged by deploy alone.
5. Apply sandbox-proven SQL, including `073_own_membership_billing_summary.sql` and `074_invite_preview_pricing_tier.sql`, only after approval.
6. Confirm Apple review: iOS must not present Stripe Checkout, a purchase CTA, or an external payment link for digital membership unless Apple has approved that path. Current iOS invite setup opens the web membership flow; paid gating of iOS access remains a Guideline 3.1.1 blocker.
7. Create a live Customer Portal configuration before enabling member self-service. Confirm cancel, payment-method update, and invoice history are enabled.
8. If charging US/EU members, complete Stripe Tax registration before enabling `automatic_tax`. Current test Prices have `tax_behavior=unspecified` and the Product has no tax code.
9. Confirm members can open Customer Portal only for their own Stripe customer, and that billing summary RPCs never return Stripe IDs.

## Deploy sequence (only after approval)

1. Merge billing branch only after review. Do not merge as part of sandbox prep.
2. Apply remaining billing SQL to production, including `073_own_membership_billing_summary.sql` and `074_invite_preview_pricing_tier.sql` if not already present.
3. Create live Prices for the approved catalog. Do not reuse sandbox Price IDs.
4. Set production Edge secrets listed above.
5. Deploy:
   - `stripe-membership-webhook` with JWT verification **off**
   - `create-membership-checkout` with JWT verification **on**
   - `create-membership-portal` with JWT verification **on**
6. Point the production webhook at `https://nbacvtscjhdvwggbecbz.supabase.co/functions/v1/stripe-membership-webhook`.
7. Subscribe only to:
   - `checkout.session.completed`
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.paid`
   - `invoice.payment_failed`
8. Keep the destination disabled until a signed test delivery is ready.
9. Enable the destination, send a Stripe test event if available in live Workbench, then run one live Checkout with a real card only after Jake approves charges.
10. After launch, set founding `transition_deadline` only as a deliberate ops step. Do not bulk-disable `portal_access_enabled`.

## Rollback

1. Disable the production Stripe webhook destination immediately.
2. Redeploy the previous Edge Function versions, or delete the billing functions if they were newly introduced.
3. Leave `membership_billing.transition_deadline` null so founding members keep access.
4. Do not bulk-disable `portal_access_enabled`.
5. If a live charge must be reversed, refund in the Stripe Dashboard and confirm the webhook recorded `canceled` / non-entitled status.
6. Rotate `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` if either value was exposed.

## Out of scope until approval

- Merging to `main`
- Production deploys
- Production data changes
- Enabling live charges
- Enabling the production webhook destination
- Changing iOS to sell membership through Stripe Checkout

## Remaining Apple / iOS blockers

- Guideline 3.1.1: digital membership unlocked in the iOS app generally must use In-App Purchase. Opening web Checkout from the iOS app to buy membership is not an approved substitute unless a current exception applies.
- Guideline 3.1.3: reader / multiplatform exceptions are narrow and do not automatically cover a social membership network.
- The iOS app currently has no StoreKit products and no Stripe Checkout UI. Invite setup opens the EliteTee website. If that website requires payment before the member can use the iOS app, App Review can treat the app as selling digital access outside IAP.
- Founding members currently keep iOS access because `transition_deadline` is null. Setting a deadline and requiring web payment would create the paid-gating problem.
- Do not add a “Subscribe” or “Manage billing” purchase button in the iOS app until the payment path is decided.
