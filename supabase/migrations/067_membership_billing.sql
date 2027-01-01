-- Migration 067: membership billing foundation + founding transition cohort (V1).
-- DO NOT apply to production until sandbox E2E passes and Jake explicitly approves.
--
-- Intent:
--   * Existing portal members → pricing_tier = founding, billing_required = true
--   * They are NOT auto grandfathered/comped (those are admin-only free exceptions)
--   * transition_deadline stays NULL until production launch sets rollout+14 days
--   * This migration NEVER updates member_profiles.portal_access_enabled
--   * No revoke cron/job is created here
--
-- Safe to rerun: IF NOT EXISTS / ON CONFLICT DO NOTHING / DROP POLICY IF EXISTS.

-- ---------------------------------------------------------------------------
-- 1. membership_applications: forward-looking payment flags (new approvals later)
-- ---------------------------------------------------------------------------

alter table public.membership_applications
  add column if not exists billing_required boolean;

alter table public.membership_applications
  add column if not exists pricing_tier text;

-- Existing application rows: leave billing_required false until an admin/approval path
-- sets standard+required for NEW approvals post-rollout. Portal cohort entitlement is
-- owned by membership_billing, not this column.
update public.membership_applications
set billing_required = coalesce(billing_required, false)
where billing_required is null;

alter table public.membership_applications
  alter column billing_required set default true;

alter table public.membership_applications
  alter column billing_required set not null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'membership_applications_pricing_tier_check'
  ) then
    alter table public.membership_applications
      add constraint membership_applications_pricing_tier_check
      check (pricing_tier is null or pricing_tier in ('founding', 'standard'));
  end if;
end $$;

comment on column public.membership_applications.billing_required is
  'When true, activation requires Stripe entitlement or admin free exception. Default true for new rows.';

comment on column public.membership_applications.pricing_tier is
  'founding | standard. New post-rollout approvals use standard. Null allowed on legacy rows.';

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

  -- none = unpaid cohort/applicant; stripe = paid; grandfathered/comped = admin free only
  billing_source text not null default 'none'
    check (billing_source in ('none', 'stripe', 'grandfathered', 'comped')),

  pricing_tier text not null
    check (pricing_tier in ('founding', 'standard')),

  billing_required boolean not null default true,

  -- NULL until production launch sets (rollout_date + 14 days). NULL must NOT revoke access.
  transition_deadline timestamptz null,

  -- Raw Stripe Subscription.status when billing_source = stripe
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
    ),
  constraint membership_billing_grandfathered_is_free_check
    check (
      billing_source <> 'grandfathered'
      or billing_required = false
    )
);

create index if not exists membership_billing_user_id_idx
  on public.membership_billing (user_id)
  where user_id is not null;

create index if not exists membership_billing_application_id_idx
  on public.membership_billing (membership_application_id)
  where membership_application_id is not null;

create index if not exists membership_billing_tier_source_idx
  on public.membership_billing (pricing_tier, billing_source);

create index if not exists membership_billing_transition_deadline_idx
  on public.membership_billing (transition_deadline)
  where transition_deadline is not null;

comment on table public.membership_billing is
  'EliteTee membership entitlement. Founding cohort pays during a launch-set 14-day window; admin free exceptions only via grandfathered/comped.';

comment on column public.membership_billing.billing_source is
  'none=unpaid, stripe=paid subscription, grandfathered/comped=explicit admin free only.';

comment on column public.membership_billing.pricing_tier is
  'founding ($29/$299) for rollout portal cohort; standard ($49/$499) for new approvals.';

comment on column public.membership_billing.transition_deadline is
  'Founding pay window end. Set at production launch to rollout+14 days. NULL = transition not started; does not revoke access.';

comment on column public.membership_billing.stripe_subscription_status is
  'Raw Stripe Subscription.status. Entitlement for stripe source is active|trialing only (no past_due grace).';

alter table public.membership_billing enable row level security;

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
-- Inserts/updates/deletes: service role / SECURITY DEFINER only (no grants to authenticated).

-- ---------------------------------------------------------------------------
-- 3. Founding cohort backfill (SAFE: never touches portal_access_enabled)
-- ---------------------------------------------------------------------------
-- Existing portal members become founding + billing_required, billing_source=none.
-- transition_deadline intentionally left NULL until launch ops sets rollout+14d.
-- This does NOT grant billing_source grandfathered/comped.

insert into public.membership_billing (
  member_profile_id,
  membership_application_id,
  user_id,
  billing_source,
  pricing_tier,
  billing_required,
  transition_deadline,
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
  'none',
  'founding',
  true,
  null,
  null,
  now(),
  now()
from public.member_profiles mp
where mp.portal_access_enabled = true
on conflict (member_profile_id) do nothing;

-- Explicitly do not modify portal access:
-- (no UPDATE on public.member_profiles.portal_access_enabled in this migration)
