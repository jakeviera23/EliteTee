# EliteTee production readiness audit

Internal only. This audit did not merge to `main`, deploy production, modify production data, create live subscriptions, activate webhooks, or enable paid enforcement.

## Sandbox safety verification

The earlier REST probe of `member_blocks` and `content_reports` failed because `service_role` does not have table DML grants on those tables. Access is through security-definer RPCs. That was a verification-method failure, not missing safety schema.

`node scripts/qa-guideline12-sandbox.mjs` passed **28/28**:

- Terms acceptance
- Report post, comment, profile, and message
- Duplicate and invalid reports rejected
- Direct inserts blocked
- Block, feed exclusion, profile hide, messaging block, AI exclusion, unblock
- Admin moderation hide, suspend, audit log, restore

## Sandbox migration history

History was not rewritten.

| Version | History | Schema | Action taken |
| --- | --- | --- | --- |
| `073` | Missing | SQL present | Left unchanged |
| `074` | Missing | SQL present | Left unchanged |
| `078` | Missing | Pair-wide index present after earlier sandbox apply | Left history unchanged |
| `079`–`081` | Present | Safety tables present | None |
| `082` | Missing | `service_role` grants already present | Left unchanged |
| `083` | Missing | Canonical launch security SQL is live: sanitizer, duplicate guard, anon lockdown, telemetry | History left unchanged |
| `084` | Missing | Paid enforcement remains disabled; sanitizer reasserted | Not applied as a recorded migration |

`073` and `074` were not reapplied. A later `supabase db push` would still see missing versions as pending because history was left honest.

## Production website, non-destructive

Checked `https://www.elitetee.club`, `/terms`, `/privacy`, `/login`, and `/#apply` on desktop and a 390px mobile viewport.

- Public copy says `$40 USD per month after approval`
- Applying is free and does not start a subscription
- Application form requires age and Terms
- Login requires Terms and offers password recovery
- No production application, login, or recovery email was submitted

Production read-only schema:

- History includes `067`–`072` and `079`–`082`
- `073` and `074` SQL are absent
- `078` history is absent, but `introduction_requests_one_pending_per_pair` is present
- Safety tables exist
- 61 applications, 0 pending, 0 duplicate pending emails
- Application admin policies still hardcode one admin email
- `anon` has broad table DML on `membership_applications`; RLS currently limits public access to insert

## Onboarding review

- Application: public insert, pending review, optional Formspree notify
- Approval: paid enforcement off, so new approvals keep `billing_required=false`
- Invitation emails: standard invites no longer ask members to choose a plan while enforcement is off
- Stored drafts that still say “Choose your membership plan” are rebuilt
- Account creation: invite page keeps Terms and age attestation
- Login and password recovery exist on web and iOS
- iOS invite setup still opens the website; no StoreKit yet

## Analytics and monitoring

The web app has no analytics, conversion pixels, or error-monitoring SDK. Errors are mostly `console.error`. Production HTML has no analytics tags. For a public marketing launch the missing pieces are:

- Privacy-compliant page and apply-funnel analytics
- Conversion events: apply start, apply submit, invite open, account created, portal entered
- Client and Edge Function error monitoring
- Uptime checks for web, Supabase, and invite links
- Admin alerts already exist for safety reports; they do not cover application or auth failures

## Launch risks

- Production public application insert still has no captcha, duplicate-pending guard, or sanitizer until `083` is approved
- Sandbox was missing `anon` INSERT on `membership_applications`; `083` restored that grant on sandbox only
- Production `anon` table grants on applications are broader than insert
- Admin application policies still hardcode one email on production
- `service_role` cannot REST-select `member_blocks` or `content_reports`; tools must use RPCs or SQL
- Production is missing billing `073`/`074`
- Apple IAP is unimplemented
- Paid enforcement must stay off until StoreKit or another approved Apple path exists
- No CSP header on the production site
