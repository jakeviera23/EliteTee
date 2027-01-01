-- Migration 071: approve-time standard billing + admin comp/grandfather controls.
-- DO NOT apply to production until sandbox E2E passes and Jake explicitly approves.
--
-- Adds:
--   * Audit columns for grandfather (and comped_at)
--   * admin_ensure_standard_billing_on_approval — new post-rollout approvals
--   * admin_set_membership_comped — reason required; optional expiry
--   * admin_set_membership_grandfathered — free indefinitely until manually changed
--
-- Does NOT:
--   * bulk-change portal_access_enabled
--   * set founding transition_deadline
--   * enable revoke cron
--   * convert existing founding cohort to standard

-- ---------------------------------------------------------------------------
-- 1. Audit columns
-- ---------------------------------------------------------------------------

alter table public.membership_billing
  add column if not exists comped_at timestamptz null;

alter table public.membership_billing
  add column if not exists grandfathered_by_email text null;

alter table public.membership_billing
  add column if not exists grandfathered_reason text null;

alter table public.membership_billing
  add column if not exists grandfathered_at timestamptz null;

comment on column public.membership_billing.comped_at is
  'When admin set billing_source=comped.';
comment on column public.membership_billing.grandfathered_by_email is
  'Admin email that set billing_source=grandfathered.';
comment on column public.membership_billing.grandfathered_reason is
  'Optional admin note for grandfather action.';
comment on column public.membership_billing.grandfathered_at is
  'When admin set billing_source=grandfathered.';

-- ---------------------------------------------------------------------------
-- 2. Approve-time: standard unpaid billing for new approvals
-- ---------------------------------------------------------------------------

create or replace function public.admin_ensure_standard_billing_on_approval(
  p_application_id uuid,
  p_member_profile_id uuid
)
returns json
language plpgsql
security definer
set search_path = public
set row_security = off
as $$
declare
  v_app public.membership_applications%rowtype;
  v_billing public.membership_billing%rowtype;
  v_admin_email text;
begin
  if not public.current_user_is_admin() then
    raise exception 'Admin access is required.';
  end if;

  if p_application_id is null or p_member_profile_id is null then
    raise exception 'Application and member profile are required.';
  end if;

  v_admin_email := lower(trim(coalesce(auth.jwt() ->> 'email', '')));

  select *
  into v_app
  from public.membership_applications
  where id = p_application_id
  for update;

  if not found then
    raise exception 'Application not found.';
  end if;

  if v_app.member_profile_id is not null
     and v_app.member_profile_id <> p_member_profile_id then
    raise exception 'Application is linked to a different member profile.';
  end if;

  if not exists (
    select 1 from public.member_profiles mp where mp.id = p_member_profile_id
  ) then
    raise exception 'Member profile not found.';
  end if;

  -- Do not overwrite an existing founding / free / stripe row created earlier.
  select *
  into v_billing
  from public.membership_billing
  where member_profile_id = p_member_profile_id
  for update;

  if found then
    -- Keep founding cohort and any admin-free / stripe state intact.
    update public.membership_applications
    set
      member_profile_id = coalesce(member_profile_id, p_member_profile_id),
      pricing_tier = coalesce(pricing_tier, v_billing.pricing_tier),
      billing_required = coalesce(billing_required, v_billing.billing_required),
      updated_at = now()
    where id = p_application_id;

    return json_build_object(
      'ok', true,
      'created', false,
      'member_profile_id', p_member_profile_id,
      'pricing_tier', v_billing.pricing_tier,
      'billing_source', v_billing.billing_source,
      'billing_required', v_billing.billing_required
    );
  end if;

  insert into public.membership_billing (
    member_profile_id,
    membership_application_id,
    user_id,
    billing_source,
    pricing_tier,
    billing_required,
    transition_deadline,
    created_at,
    updated_at
  )
  values (
    p_member_profile_id,
    p_application_id,
    null,
    'none',
    'standard',
    true,
    null,
    now(),
    now()
  )
  returning * into v_billing;

  update public.membership_applications
  set
    member_profile_id = coalesce(member_profile_id, p_member_profile_id),
    pricing_tier = 'standard',
    billing_required = true,
    updated_at = now()
  where id = p_application_id;

  return json_build_object(
    'ok', true,
    'created', true,
    'member_profile_id', p_member_profile_id,
    'pricing_tier', v_billing.pricing_tier,
    'billing_source', v_billing.billing_source,
    'billing_required', v_billing.billing_required,
    'initialized_by_email', nullif(v_admin_email, '')
  );
end;
$$;

comment on function public.admin_ensure_standard_billing_on_approval(uuid, uuid) is
  'Admin-only. Creates standard unpaid billing for new approvals; never overwrites founding/free/stripe rows.';

revoke all on function public.admin_ensure_standard_billing_on_approval(uuid, uuid) from public;
grant execute on function public.admin_ensure_standard_billing_on_approval(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Admin comp (reason required, optional expiry)
-- ---------------------------------------------------------------------------

create or replace function public.admin_set_membership_comped(
  p_member_profile_id uuid,
  p_reason text,
  p_expires_at timestamptz default null
)
returns json
language plpgsql
security definer
set search_path = public
set row_security = off
as $$
declare
  v_admin_email text;
  v_reason text;
  v_billing public.membership_billing%rowtype;
  v_tier text;
begin
  if not public.current_user_is_admin() then
    raise exception 'Admin access is required.';
  end if;

  if p_member_profile_id is null then
    raise exception 'Member profile is required.';
  end if;

  v_reason := trim(coalesce(p_reason, ''));
  if char_length(v_reason) < 3 then
    raise exception 'Comp reason is required.';
  end if;

  v_admin_email := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  if v_admin_email = '' then
    raise exception 'Authenticated admin email is required.';
  end if;

  if p_expires_at is not null and p_expires_at <= now() then
    raise exception 'Comp expiration must be in the future.';
  end if;

  if not exists (
    select 1 from public.member_profiles mp where mp.id = p_member_profile_id
  ) then
    raise exception 'Member profile not found.';
  end if;

  select *
  into v_billing
  from public.membership_billing
  where member_profile_id = p_member_profile_id
  for update;

  v_tier := coalesce(v_billing.pricing_tier, 'standard');
  if v_tier not in ('founding', 'standard') then
    v_tier := 'standard';
  end if;

  if found then
    update public.membership_billing
    set
      billing_source = 'comped',
      billing_required = false,
      pricing_tier = v_tier,
      comped_by_email = v_admin_email,
      comped_reason = v_reason,
      comped_expires_at = p_expires_at,
      comped_at = now(),
      grandfathered_by_email = null,
      grandfathered_reason = null,
      grandfathered_at = null,
      updated_at = now()
    where member_profile_id = p_member_profile_id
    returning * into v_billing;
  else
    insert into public.membership_billing (
      member_profile_id,
      billing_source,
      pricing_tier,
      billing_required,
      comped_by_email,
      comped_reason,
      comped_expires_at,
      comped_at,
      created_at,
      updated_at
    )
    values (
      p_member_profile_id,
      'comped',
      v_tier,
      false,
      v_admin_email,
      v_reason,
      p_expires_at,
      now(),
      now(),
      now()
    )
    returning * into v_billing;
  end if;

  update public.membership_applications
  set
    billing_required = false,
    pricing_tier = coalesce(pricing_tier, v_billing.pricing_tier),
    updated_at = now()
  where member_profile_id = p_member_profile_id;

  return json_build_object(
    'ok', true,
    'member_profile_id', p_member_profile_id,
    'billing_source', v_billing.billing_source,
    'pricing_tier', v_billing.pricing_tier,
    'billing_required', v_billing.billing_required,
    'comped_by_email', v_billing.comped_by_email,
    'comped_reason', v_billing.comped_reason,
    'comped_expires_at', v_billing.comped_expires_at,
    'comped_at', v_billing.comped_at
  );
end;
$$;

comment on function public.admin_set_membership_comped(uuid, text, timestamptz) is
  'Admin-only. Sets auditable comped membership; reason required.';

revoke all on function public.admin_set_membership_comped(uuid, text, timestamptz) from public;
grant execute on function public.admin_set_membership_comped(uuid, text, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Admin grandfather (indefinite until manually changed)
-- ---------------------------------------------------------------------------

create or replace function public.admin_set_membership_grandfathered(
  p_member_profile_id uuid,
  p_reason text default null
)
returns json
language plpgsql
security definer
set search_path = public
set row_security = off
as $$
declare
  v_admin_email text;
  v_reason text;
  v_billing public.membership_billing%rowtype;
  v_tier text;
begin
  if not public.current_user_is_admin() then
    raise exception 'Admin access is required.';
  end if;

  if p_member_profile_id is null then
    raise exception 'Member profile is required.';
  end if;

  v_admin_email := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  if v_admin_email = '' then
    raise exception 'Authenticated admin email is required.';
  end if;

  v_reason := nullif(trim(coalesce(p_reason, '')), '');

  if not exists (
    select 1 from public.member_profiles mp where mp.id = p_member_profile_id
  ) then
    raise exception 'Member profile not found.';
  end if;

  select *
  into v_billing
  from public.membership_billing
  where member_profile_id = p_member_profile_id
  for update;

  v_tier := coalesce(v_billing.pricing_tier, 'founding');
  if v_tier not in ('founding', 'standard') then
    v_tier := 'founding';
  end if;

  if found then
    update public.membership_billing
    set
      billing_source = 'grandfathered',
      billing_required = false,
      pricing_tier = v_tier,
      grandfathered_by_email = v_admin_email,
      grandfathered_reason = v_reason,
      grandfathered_at = now(),
      comped_by_email = null,
      comped_reason = null,
      comped_expires_at = null,
      comped_at = null,
      updated_at = now()
    where member_profile_id = p_member_profile_id
    returning * into v_billing;
  else
    insert into public.membership_billing (
      member_profile_id,
      billing_source,
      pricing_tier,
      billing_required,
      grandfathered_by_email,
      grandfathered_reason,
      grandfathered_at,
      created_at,
      updated_at
    )
    values (
      p_member_profile_id,
      'grandfathered',
      v_tier,
      false,
      v_admin_email,
      v_reason,
      now(),
      now(),
      now()
    )
    returning * into v_billing;
  end if;

  update public.membership_applications
  set
    billing_required = false,
    pricing_tier = coalesce(pricing_tier, v_billing.pricing_tier),
    updated_at = now()
  where member_profile_id = p_member_profile_id;

  return json_build_object(
    'ok', true,
    'member_profile_id', p_member_profile_id,
    'billing_source', v_billing.billing_source,
    'pricing_tier', v_billing.pricing_tier,
    'billing_required', v_billing.billing_required,
    'grandfathered_by_email', v_billing.grandfathered_by_email,
    'grandfathered_reason', v_billing.grandfathered_reason,
    'grandfathered_at', v_billing.grandfathered_at
  );
end;
$$;

comment on function public.admin_set_membership_grandfathered(uuid, text) is
  'Admin-only. Sets auditable indefinite grandfathered membership.';

revoke all on function public.admin_set_membership_grandfathered(uuid, text) from public;
grant execute on function public.admin_set_membership_grandfathered(uuid, text) to authenticated;
