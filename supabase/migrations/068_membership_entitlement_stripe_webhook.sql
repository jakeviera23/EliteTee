-- Migration 068: membership entitlement helper + Stripe webhook idempotency foundation.
-- DO NOT apply to production until sandbox E2E passes and Jake explicitly approves.
--
-- Adds:
--   * is_membership_entitled(member_profile_id) — derives access from membership_billing
--   * stripe_webhook_events — idempotent Stripe event receipt log
--   * apply_stripe_subscription_snapshot(...) — service-role webhook writer (no portal bulk changes)
--
-- Does NOT:
--   * create revoke cron/jobs
--   * bulk-update member_profiles.portal_access_enabled
--   * set founding transition_deadline

-- ---------------------------------------------------------------------------
-- 1. Entitlement helper (mirrors src/lib/membershipEntitlement.ts)
-- ---------------------------------------------------------------------------

create or replace function public.is_membership_entitled(p_member_profile_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
set row_security = off
as $$
declare
  r public.membership_billing%rowtype;
  v_status text;
begin
  if p_member_profile_id is null then
    return false;
  end if;

  select *
  into r
  from public.membership_billing
  where member_profile_id = p_member_profile_id;

  if not found then
    return false;
  end if;

  if r.billing_source = 'grandfathered' then
    return true;
  end if;

  if r.billing_source = 'comped' then
    if r.comped_expires_at is null or r.comped_expires_at > now() then
      return true;
    end if;
    return false;
  end if;

  v_status := lower(trim(coalesce(r.stripe_subscription_status, '')));
  if r.billing_source = 'stripe' and v_status in ('active', 'trialing') then
    return true;
  end if;

  -- Founding transition window (no past_due grace). NULL deadline = pre-launch, stay entitled.
  if r.pricing_tier = 'founding'
     and (r.transition_deadline is null or r.transition_deadline > now()) then
    return true;
  end if;

  return false;
end;
$$;

comment on function public.is_membership_entitled(uuid) is
  'Server-side membership entitlement. Admin free, Stripe active/trialing, or founding transition window.';

revoke all on function public.is_membership_entitled(uuid) from public;
grant execute on function public.is_membership_entitled(uuid) to authenticated;
grant execute on function public.is_membership_entitled(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Stripe webhook event idempotency log
-- ---------------------------------------------------------------------------

create table if not exists public.stripe_webhook_events (
  event_id text primary key,
  event_type text not null,
  livemode boolean not null default false,
  processed_at timestamptz not null default now(),
  payload jsonb null
);

comment on table public.stripe_webhook_events is
  'Idempotency log for Stripe webhook events. Insert-once by event_id before side effects.';

alter table public.stripe_webhook_events enable row level security;

-- No policies for anon/authenticated: only service_role (bypasses RLS) writes/reads.
revoke all on table public.stripe_webhook_events from public;
revoke all on table public.stripe_webhook_events from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Claim Stripe event (returns true if this invocation should process it)
-- ---------------------------------------------------------------------------

create or replace function public.claim_stripe_webhook_event(
  p_event_id text,
  p_event_type text,
  p_livemode boolean default false,
  p_payload jsonb default null
)
returns boolean
language plpgsql
security definer
set search_path = public
set row_security = off
as $$
begin
  if p_event_id is null or length(trim(p_event_id)) = 0 then
    raise exception 'event_id required';
  end if;

  begin
    insert into public.stripe_webhook_events (event_id, event_type, livemode, payload)
    values (trim(p_event_id), coalesce(p_event_type, 'unknown'), coalesce(p_livemode, false), p_payload);
    return true;
  exception
    when unique_violation then
      return false;
  end;
end;
$$;

revoke all on function public.claim_stripe_webhook_event(text, text, boolean, jsonb) from public;
grant execute on function public.claim_stripe_webhook_event(text, text, boolean, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Apply Stripe subscription snapshot to membership_billing (no portal writes)
-- ---------------------------------------------------------------------------

create or replace function public.apply_stripe_subscription_snapshot(
  p_member_profile_id uuid,
  p_stripe_customer_id text,
  p_stripe_subscription_id text,
  p_stripe_subscription_status text,
  p_stripe_price_id text default null,
  p_stripe_product_id text default null,
  p_current_period_end timestamptz default null,
  p_cancel_at_period_end boolean default false,
  p_event_id text default null
)
returns public.membership_billing
language plpgsql
security definer
set search_path = public
set row_security = off
as $$
declare
  v_profile_id uuid;
  v_row public.membership_billing%rowtype;
begin
  -- Resolve profile: explicit id, else existing billing row by customer/subscription.
  v_profile_id := p_member_profile_id;

  if v_profile_id is null and p_stripe_subscription_id is not null then
    select member_profile_id into v_profile_id
    from public.membership_billing
    where stripe_subscription_id = p_stripe_subscription_id
    limit 1;
  end if;

  if v_profile_id is null and p_stripe_customer_id is not null then
    select member_profile_id into v_profile_id
    from public.membership_billing
    where stripe_customer_id = p_stripe_customer_id
    limit 1;
  end if;

  if v_profile_id is null then
    raise exception 'Unable to resolve membership_billing row for Stripe snapshot';
  end if;

  -- Never invent admin-free sources from Stripe. Only flip unpaid/stripe rows to stripe.
  update public.membership_billing
  set
    billing_source = case
      when billing_source in ('grandfathered', 'comped') then billing_source
      else 'stripe'
    end,
    stripe_customer_id = coalesce(nullif(trim(p_stripe_customer_id), ''), stripe_customer_id),
    stripe_subscription_id = coalesce(nullif(trim(p_stripe_subscription_id), ''), stripe_subscription_id),
    stripe_subscription_status = nullif(trim(p_stripe_subscription_status), ''),
    stripe_price_id = coalesce(nullif(trim(p_stripe_price_id), ''), stripe_price_id),
    stripe_product_id = coalesce(nullif(trim(p_stripe_product_id), ''), stripe_product_id),
    current_period_end = coalesce(p_current_period_end, current_period_end),
    cancel_at_period_end = coalesce(p_cancel_at_period_end, cancel_at_period_end),
    last_stripe_event_id = coalesce(nullif(trim(p_event_id), ''), last_stripe_event_id),
    user_id = coalesce(user_id, (
      select mp.user_id from public.member_profiles mp where mp.id = v_profile_id
    )),
    updated_at = now()
  where member_profile_id = v_profile_id
  returning * into v_row;

  if not found then
    raise exception 'membership_billing row not found for profile %', v_profile_id;
  end if;

  -- Intentionally does not update member_profiles.portal_access_enabled.
  return v_row;
end;
$$;

comment on function public.apply_stripe_subscription_snapshot is
  'Webhook writer: stores raw Stripe subscription fields on membership_billing. Does not change portal_access_enabled.';

revoke all on function public.apply_stripe_subscription_snapshot(
  uuid, text, text, text, text, text, timestamptz, boolean, text
) from public;
grant execute on function public.apply_stripe_subscription_snapshot(
  uuid, text, text, text, text, text, timestamptz, boolean, text
) to service_role;
