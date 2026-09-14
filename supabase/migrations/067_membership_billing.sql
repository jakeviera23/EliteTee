-- Migration 067: membership billing foundation (Stripe subscriptions V1).
-- DO NOT apply to production until sandbox E2E passes and Jake explicitly approves.
--
-- Adds:
--   * membership_billing (Stripe / grandfathered / comped entitlement rows)
--   * membership_applications.billing_required (forward-looking; existing rows = false)
--   * Grandfather backfill for profiles that already have portal access
--
-- Safe to rerun: IF NOT EXISTS / ON CONFLICT DO NOTHING / DROP POLICY IF EXISTS.

-- ---------------------------------------------------------------------------
-- 1. Applications: payment required only for newly approved applicants after rollout
-- ---------------------------------------------------------------------------

alter table public.membership_applications
  add column if not exists billing_required boolean;

-- Existing applications (any status) do not retroactively require payment.
update public.membership_applications
set billing_required = false
where billing_required is null;

alter table public.membership_applications
  alter column billing_required set default true;

alter table public.membership_applications
  alter column billing_required set not null;

comment on column public.membership_applications.billing_required is
  'When true, invite activation requires Stripe entitlement or admin comp. Existing pre-rollout rows are false.';

-- ---------------------------------------------------------------------------
-- 2. membership_billing
-- ---------------------------------------------------------------------------

create table if not exists public.membership_billing (
  id uuid primary key default gen_random_uuid(),
  member_profile_id uuid not null unique
    references public.member_profiles (id) on delete cascade,
  membership_application_id uuid null
    references public.membership_applications (id) on delete set null,
  user_id uuid null
    references auth.users (id) on delete set null,
  -- stripe | grandfathered | comped
  billing_source text not null
    check (billing_source in ('stripe', 'grandfathered', 'comped')),
  -- Raw Stripe subscription.status when billing_source = stripe; null otherwise.
  stripe_subscription_status text null,
  stripe_customer_id text null,
  stripe_subscription_id text null,
  stripe_price_id text null,
  stripe_product_id text null,
  current_period_end timestamptz null,
  cancel_at_period_end boolean not null default false,
  comped_by_email text null,
  comped_reason text null,
  comped_expires_at timestamptz null,
  last_stripe_event_id text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint membership_billing_stripe_customer_unique unique (stripe_customer_id),
  constraint membership_billing_stripe_subscription_unique unique (stripe_subscription_id),
  constraint membership_billing_comped_reason_check
    check (
      billing_source <> 'comped'
      or (comped_reason is not null and length(trim(comped_reason)) > 0)
    )
);

create index if not exists membership_billing_user_id_idx
  on public.membership_billing (user_id)
  where user_id is not null;

create index if not exists membership_billing_application_id_idx
  on public.membership_billing (membership_application_id)
  where membership_application_id is not null;

create index if not exists membership_billing_stripe_status_idx
  on public.membership_billing (billing_source, stripe_subscription_status);

comment on table public.membership_billing is
  'EliteTee membership entitlement. Stripe webhooks own stripe_* fields; portal access is derived server-side.';

comment on column public.membership_billing.stripe_subscription_status is
  'Raw Stripe Subscription.status. Entitlement is derived (active/trialing only for stripe). No past_due grace in V1.';

alter table public.membership_billing enable row level security;

-- No anon access. Members may read their own row. Writes are service-role / SECURITY DEFINER only.
drop policy if exists "Members can read own membership billing"
  on public.membership_billing;
drop policy if exists "Admins can read membership billing"
  on public.membership_billing;

create policy "Members can read own membership billing"
  on public.membership_billing
  for select
  to authenticated
  using (user_id is not null and user_id = auth.uid());

create policy "Admins can read membership billing"
  on public.membership_billing
  for select
  to authenticated
  using (public.current_user_is_admin());

revoke all on table public.membership_billing from public;
grant select on table public.membership_billing to authenticated;
-- Inserts/updates/deletes: service role only (no grants to authenticated/anon).

-- ---------------------------------------------------------------------------
-- 3. Grandfather existing portal members (no disruption)
-- ---------------------------------------------------------------------------

insert into public.membership_billing (
  member_profile_id,
  membership_application_id,
  user_id,
  billing_source,
  stripe_subscription_status,
  created_at,
  updated_at
)
select
  mp.id,
  (
    select ma.id
    from public.membership_applications ma
    where ma.member_profile_id = mp.id
    order by ma.reviewed_at desc nulls last, ma.updated_at desc
    limit 1
  ),
  mp.user_id,
  'grandfathered',
  null,
  now(),
  now()
from public.member_profiles mp
where mp.portal_access_enabled = true
on conflict (member_profile_id) do nothing;
