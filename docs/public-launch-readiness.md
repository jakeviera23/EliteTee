# EliteTee free public launch readiness

Internal only. This branch is `fix/public-launch-readiness`, created from `origin/main`. It does not include membership billing UI, Stripe Checkout, StoreKit, or paid enforcement changes.

Do not merge or deploy without Jake's approval. Do not purchase analytics or monitoring services as part of this work.

## Migration structure

- `083_public_launch_application_security.sql` is the canonical application-security migration.
- The separate billing branch now uses that same 083 file. Its old `083_membership_application_insert_hardening.sql` was removed because it set public inserts to `billing_required=true`.
- Billing follow-up `084_keep_paid_enforcement_disabled.sql` reasserts the launch sanitizer and keeps `billing_required` default false. Paid enforcement stays off until an explicit later change.
- Production history is still through 082. Sandbox already has the launch 083 SQL live, but 083 is not recorded in sandbox `schema_migrations`. History was not rewritten.

## What this branch changes

- Public application inserts strip privileged fields and keep `billing_required=false` so invite activation stays free.
- A second pending application for the same email is rejected.
- The same email can submit at most 3 applications in 24 hours.
- Application admin policies use `current_user_is_admin()` instead of a hardcoded email.
- Anonymous table grants are reduced to insert-only on applications and first-party telemetry.
- The apply form includes a honeypot field and applicant-safe duplicate/rate-limit messages.
- First-party, cookieless conversion events and client error messages are stored in Supabase.
- Privacy Policy discloses those first-party events.

## Current production posture, read-only on January 1, 2027

- Production project `nbacvtscjhdvwggbecbz` has migrations through 082. 083 is not applied.
- `membership_applications.billing_required` defaults to `false`, so invite activation stays free.
- There are 0 pending applications and 0 duplicate pending emails.
- Application admin policies still hardcode one email. `current_user_is_admin()` and `admin_email_allowlist` already exist from 081, and the allowlist has 1 entry.
- `anon` currently has full table DML, including TRUNCATE, on nearly every public table. The only anon RLS policy is application INSERT.
- Invite preview RPC `get_membership_invite_by_token` is already executable by `anon`.

## Essential before the January 2 launch

1. Apply `supabase/migrations/083_public_launch_application_security.sql` to production after approval.
2. Deploy the web client from this branch after approval so honeypot, conversion events, and error reporting match the new tables.
3. Confirm a real admin can still read and approve applications after the policy change.
4. Confirm a newly approved member can activate for free.
5. Keep production `billing_required` default at `false` until a later paid-membership launch.

## Can wait until after launch

- Paid analytics products such as Umami Cloud or Plausible.
- Sentry or another hosted error monitor. The free Sentry Developer plan is the best later option: 5,000 errors/month, one user, Vite source maps.
- Cloudflare Web Analytics, which is free for page views but cannot count application conversions.
- Captcha or Turnstile. The database duplicate and rate limits cover the first launch wave.
- Membership billing, Stripe Checkout, StoreKit, and paid enforcement.
- Replacing the remaining client-side `VITE_ADMIN_EMAILS` UI gate. Database authorization for applications moves to the allowlist in 083; the browser gate is not the security boundary.

## Recommended later services, not purchased

| Need | Free option | Why it can wait |
| --- | --- | --- |
| Page views | Cloudflare Web Analytics | No custom conversion events |
| Conversion funnels | Umami Cloud Hobby, 100k events/month | First-party events already cover launch |
| Error monitoring | Sentry Developer | First-party error table covers launch |
| Self-hosted errors | GlitchTip | Needs hosting and an account |

## Sandbox verification already completed

Sandbox project `zbjcdegqqtbgrnfbwbmf` already had billing-branch schema differences, including `billing_required` defaulting to `true`. Launch 083 SQL and billing 084 SQL are live. History was not rewritten: sandbox `schema_migrations` still ends at 081 and does not record 073, 074, 078, 082, 083, or 084.

After reconciling 083 and restoring authenticated member grants:

- `scripts/qa-public-launch-sandbox.mjs`: 15 passed / 0 failed
- Legitimate apply succeeded
- Duplicate pending apply was rejected
- Privileged fields were stripped and `billing_required` stayed `false`
- Admin allowlist user could read and approve
- Invite preview worked
- Invite activation opened the portal for free
- Authenticated members can read messages, introductions, feed, courses, profiles, and blocks
- Password recovery completed on a controlled `@elitetee.club` QA account: reset email accepted, recovery token verified, password updated, and sign-in with the new password succeeded. The account was deleted afterward. Sandbox Auth rejects `.test` and `example.com` recovery emails as invalid.
- Unit tests: 99 files, 674 passed
- Typecheck passed
- Production build passed
- Mobile typecheck and 64 mobile tests passed
- Local apply form against sandbox accepted a legitimate application, stored `billing_required=false`, and recorded first-party `apply_start` / `apply_submit` events
- Privacy page on this branch shows the January 1, 2027 update and first-party event disclosure
- Login page still renders

## Production deployment plan

Do not run these steps until Jake approves. Do not merge this branch as part of preparation.

1. Confirm this branch is approved and `origin/main` is still `a8a91fe` or has no conflicting application/security changes.
2. Snapshot production `membership_applications` policies, triggers, and `anon` grants.
3. Confirm production still has 0 duplicate pending emails and `billing_required` default `false`.
4. Apply `supabase/migrations/083_public_launch_application_security.sql` to production project `nbacvtscjhdvwggbecbz` only. Do not apply billing migrations 073–078 as part of this launch.
5. Record 083 in production migration history if the apply path does not do that automatically.
6. Verify on production without creating a public marketing application unless Jake asks:
   - `anon` can insert a pending application and cannot select applications
   - duplicate pending insert is rejected
   - admin allowlist user can read and update applications
   - invite preview still works
   - `public_site_events` and `client_error_events` accept anon inserts and reject anon reads
   - a test invite can still activate with `billing_required=false`
7. Deploy the web app from this branch.
8. Smoke-check homepage, apply form, login, privacy page, and one invite preview. Do not create live subscriptions.

If a production verification insert is required, use a clearly marked internal email and delete that row after the check.

## Rollback plan

1. Redeploy the previous production web build.
2. Run `supabase/scripts/rollback_083_public_launch_application_security.sql` on production only if the schema change itself must be reversed.
3. Confirm applications can still be submitted and the current admin can still approve them.
4. Do not restore paid enforcement or billing UI as part of this rollback.
5. Rollback restores the previous hardcoded application admin policies and the previous broad `anon` table grants. Use it only to recover launch access, then re-harden.
