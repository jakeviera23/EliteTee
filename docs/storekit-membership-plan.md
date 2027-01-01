# EliteTee StoreKit plan — $40 monthly membership

Internal only. Do not implement StoreKit, create App Store products, or enable paid enforcement until Jake explicitly approves.

## Why StoreKit is required

EliteTee membership unlocks digital community features in the iOS app. Apple Guideline 3.1.1 generally requires In-App Purchase for that access. Opening Stripe Checkout from the iOS app is not an approved substitute unless a current exception applies.

Current state:

- iOS has no StoreKit products and no Stripe Checkout UI.
- Invite setup opens the EliteTee website.
- Paid enforcement remains off (`MEMBERSHIP_PAID_ENFORCEMENT_ENABLED = false`).
- Founding members stay entitled while `transition_deadline` is null.
- Web catalog remains founding `$40/month` `$299/year`, standard `$40/month` `$400/year`.

## Product configuration

Create one auto-renewable subscription group in App Store Connect.

| Product | Price | Use |
| --- | --- | --- |
| `club.elitetee.membership.standard.monthly` | $40 / month | Default paid membership after approval |
| Optional later: founding monthly | $40 / month | Only if founding members must pay through Apple |
| Optional later: annual products | $299 / $400 | Only after monthly IAP is approved |

Do not create live products until sandbox StoreKit testing is ready. Keep Stripe Prices as the web catalog. Apple and Stripe prices must stay aligned at $40 monthly.

## Client flow

1. Member signs in on iOS and accepts current Terms.
2. If the member is already entitled (founding window, comp, grandfather, active Stripe, or active Apple), open the portal.
3. If paid enforcement is on and the member is not entitled, show a StoreKit paywall. Do not open Stripe Checkout from iOS.
4. Purchase with StoreKit 2 `Product.purchase()`.
5. Send the signed transaction JWS to a new Supabase Edge Function. Never trust a client-only “purchased” flag.
6. After server verification, refresh entitlement and open the portal.
7. Provide Restore Purchases and a Manage Subscription link to Apple’s subscription management sheet.

Web members continue to use Stripe Checkout. iOS members use StoreKit. A member who paid on the web remains entitled in the app without a second Apple charge.

## Server synchronization

Supabase remains the source of truth for portal access.

`membership_billing` needs Apple fields, added only after approval:

- `billing_source` includes `apple`
- `apple_original_transaction_id`
- `apple_product_id`
- `apple_expires_at`
- `apple_environment` (`sandbox` | `production`)

Entitlement rule:

- entitled if grandfathered, unexpired comp, active/trialing Stripe, active Apple subscription, or founding window
- not entitled if Apple subscription is expired, revoked, or refunded, unless another free or Stripe entitlement applies

New Edge Functions, JWT on except the Apple notification endpoint:

- `verify-apple-membership-transaction` — verifies StoreKit 2 JWS with Apple’s keys, binds `originalTransactionId` to the signed-in member, writes billing snapshot
- `apple-membership-notifications` — App Store Server Notifications V2, JWT off, verifies signed payloads

Handle at least:

- `SUBSCRIBED`, `DID_RENEW`, `DID_CHANGE_RENEWAL_STATUS`
- `EXPIRED`, `GRACE_PERIOD_EXPIRED`
- `REFUND`, `REVOKE`
- `TEST`

Use App Store Server API to reconcile if a notification is missed.

## Cross-provider rules

| Existing state | iOS action | Result |
| --- | --- | --- |
| Active Stripe web subscription | Do not start StoreKit purchase | Keep Stripe entitlement |
| Active Apple subscription | Do not start Stripe Checkout | Keep Apple entitlement |
| Founding, deadline null | No purchase required | Keep current free access |
| Comp or grandfathered | No purchase required | Keep free access |
| Unpaid standard, enforcement on | StoreKit on iOS, Stripe on web | One active paid source |

If both Apple and Stripe become active, keep access, alert admin, and cancel or refund the duplicate through the original store. Do not silently drop either record.

## Sync with current Stripe and Supabase

- Keep Stripe webhooks for web Checkout, renewals, failures, and cancellations.
- Add Apple as a second writer to the same `membership_billing` row.
- `is_membership_entitled()` must treat active Apple the same as active Stripe.
- Invite completion stays server-gated. iOS must not grant portal access from a local purchase result alone.
- Customer Portal remains web-only for Stripe customers. Apple subscribers manage cancellation in iOS Settings.

## Testing sequence

1. StoreKit Configuration file in Xcode, no App Store Connect dependency.
2. Sandbox Apple ID purchases, restore, cancel, expire, and refund.
3. App Store Server Notifications sandbox endpoint on the billing sandbox only.
4. Confirm web Stripe members keep iOS access without buying again.
5. Confirm unpaid iOS members cannot bypass the paywall after enforcement is enabled.
6. App Review notes: founding members currently have free access; paid iOS access uses IAP.

## Launch gates

Do not enable paid enforcement until all of these are true:

- StoreKit products approved
- Server verification and notifications working in sandbox
- Restore Purchases works
- Duplicate Apple/Stripe handling is defined
- Terms and paywall disclose $40 monthly renewal and cancellation
- Jake approves production Apple keys, notification URL, and enforcement

Until then, keep iOS invite setup on the current free web onboarding path.
