-- Migration 069: invite-completion RPC payment gate.
-- DO NOT apply to production until sandbox E2E passes and Jake explicitly approves.
--
-- Changes:
--   * complete_membership_invite may set portal_access_enabled = true only when
--     is_membership_entitled(profile_id) OR application.billing_required = false
--     (legacy / server-side waived applications from migration 067).
--   * complete_pending_membership_invite_for_user follows the same gate.
--   * Not entitled + billing_required → clear payment_required state; invite is
--     NOT redeemed / NOT invalidated (no invite_redeemed_at write).
--
-- Does NOT:
--   * bulk-update member_profiles.portal_access_enabled
--   * create revoke cron/jobs
--   * accept client-controlled overrides / price IDs
--   * set founding transition_deadline

-- ---------------------------------------------------------------------------
-- 1. Shared activation gate (mirrors src/lib/membershipInviteActivation.ts)
-- ---------------------------------------------------------------------------

create or replace function public.membership_invite_may_enable_portal(
  p_member_profile_id uuid,
  p_billing_required boolean
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
set row_security = off
as $$
begin
  -- Entitled via admin free, Stripe active/trialing, or founding transition window.
  if public.is_membership_entitled(p_member_profile_id) then
    return true;
  end if;

  -- Legacy / explicit server waiver: pre-rollout applications keep billing_required=false.
  -- Not a client override — column is owned by admin/approval paths + migration 067.
  if coalesce(p_billing_required, true) = false then
    return true;
  end if;

  return false;
end;
$$;

comment on function public.membership_invite_may_enable_portal(uuid, boolean) is
  'Whether invite completion may set portal_access_enabled. Entitled OR billing_required=false.';

revoke all on function public.membership_invite_may_enable_portal(uuid, boolean) from public;
grant execute on function public.membership_invite_may_enable_portal(uuid, boolean) to authenticated;
grant execute on function public.membership_invite_may_enable_portal(uuid, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Shared finish helper: entitlement gate then link + redeem (or soft-fail)
-- ---------------------------------------------------------------------------

create or replace function public._finish_membership_invite_activation(
  p_application_id uuid,
  p_auth_user_id uuid,
  p_auth_email text
)
returns json
language plpgsql
security definer
set search_path = public
set row_security = off
as $$
declare
  v_app public.membership_applications%rowtype;
  v_profile_id uuid;
  v_email text;
begin
  if p_application_id is null or p_auth_user_id is null then
    raise exception 'Application and auth user are required';
  end if;

  v_email := lower(trim(coalesce(p_auth_email, '')));
  if v_email = '' then
    raise exception 'Authenticated email is required';
  end if;

  select *
  into v_app
  from public.membership_applications
  where id = p_application_id
    and status = 'approved'
  for update;

  if not found then
    raise exception 'Approved application not found';
  end if;

  if lower(trim(v_app.email)) <> v_email then
    raise exception 'Email does not match this invitation';
  end if;

  -- Idempotent: already redeemed by this auth user.
  if v_app.invite_redeemed_at is not null
     and v_app.invitation_user_id = p_auth_user_id then
    return json_build_object(
      'ok', true,
      'member_profile_id', v_app.member_profile_id,
      'portal_access_enabled', true,
      'already_redeemed', true,
      'completed', true
    );
  end if;

  if v_app.invite_redeemed_at is not null then
    raise exception 'Invite is invalid or already used';
  end if;

  if v_app.invitation_user_id is not null
     and v_app.invitation_user_id <> p_auth_user_id then
    raise exception 'Application is already linked to a different auth user';
  end if;

  v_profile_id := v_app.member_profile_id;

  -- Payment gate BEFORE any redeem / portal writes.
  if not public.membership_invite_may_enable_portal(
    v_profile_id,
    v_app.billing_required
  ) then
    return json_build_object(
      'ok', false,
      'completed', false,
      'reason', 'payment_required',
      'payment_required', true,
      'portal_access_enabled', false,
      'member_profile_id', v_profile_id
    );
  end if;

  insert into public.users (id, email)
  values (p_auth_user_id, v_email)
  on conflict (id) do update
    set email = excluded.email;

  if v_profile_id is null then
    insert into public.member_profiles (
      full_name,
      email,
      primary_club,
      additional_clubs,
      based_in,
      regions,
      industry,
      golf_interests,
      business_interests,
      current_request,
      traveling_to,
      membership_status,
      is_verified,
      founding_member_number,
      portal_access_enabled,
      user_id
    )
    values (
      v_app.full_name,
      lower(trim(v_app.email)),
      v_app.home_club,
      '{}',
      v_app.location,
      case
        when v_app.location is not null and v_app.location <> '' then array[v_app.location]
        else '{}'
      end,
      'Not specified',
      case
        when v_app.golf_love is not null and v_app.golf_love <> '' then array[v_app.golf_love]
        else '{}'
      end,
      '{}',
      v_app.why_join,
      '',
      'Founding Member',
      true,
      v_app.founding_member_number,
      true,
      p_auth_user_id
    )
    returning id into v_profile_id;
  else
    if exists (
      select 1
      from public.member_profiles mp
      where mp.user_id = p_auth_user_id
        and mp.id <> v_profile_id
    ) then
      raise exception 'Auth user is already linked to another member profile';
    end if;

    update public.member_profiles
    set
      user_id = p_auth_user_id,
      portal_access_enabled = true,
      updated_at = now()
    where id = v_profile_id;
  end if;

  update public.membership_applications
  set
    invite_redeemed_at = coalesce(invite_redeemed_at, now()),
    invitation_user_id = p_auth_user_id,
    member_profile_id = coalesce(member_profile_id, v_profile_id),
    updated_at = now()
  where id = v_app.id;

  return json_build_object(
    'ok', true,
    'completed', true,
    'member_profile_id', v_profile_id,
    'portal_access_enabled', true
  );
end;
$$;

revoke all on function public._finish_membership_invite_activation(uuid, uuid, text) from public;

-- ---------------------------------------------------------------------------
-- 3. complete_membership_invite — preserve validation; gate portal via helper
-- ---------------------------------------------------------------------------

create or replace function public.complete_membership_invite(p_token text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_email text;
  v_app public.membership_applications%rowtype;
  v_result json;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  v_email := lower(trim(auth.jwt() ->> 'email'));
  if v_email is null or v_email = '' then
    raise exception 'Authenticated email is required';
  end if;

  if p_token is null or length(trim(p_token)) < 32 then
    raise exception 'Invalid invite token';
  end if;

  select *
  into v_app
  from public.membership_applications
  where invite_token = trim(p_token)
    and status = 'approved'
  for update;

  if not found then
    raise exception 'Invite is invalid or already used';
  end if;

  if v_app.invite_redeemed_at is not null and v_app.invitation_user_id = v_uid then
    return json_build_object(
      'member_profile_id', v_app.member_profile_id,
      'portal_access_enabled', true,
      'already_redeemed', true
    );
  end if;

  if v_app.invite_redeemed_at is not null then
    raise exception 'Invite is invalid or already used';
  end if;

  if v_app.invite_token_created_at is not null
     and v_app.invite_token_created_at < now() - interval '30 days' then
    raise exception 'Invite has expired';
  end if;

  if lower(trim(v_app.email)) <> v_email then
    raise exception 'Email does not match this invitation';
  end if;

  v_result := public._finish_membership_invite_activation(v_app.id, v_uid, v_email);

  -- Surface payment-required as a clear RPC error without consuming the invite.
  -- Soft JSON from helper is preserved for callers that inspect data; raising keeps
  -- PostgREST error.message detectable by existing client mappers.
  if coalesce((v_result ->> 'payment_required')::boolean, false) then
    raise exception 'Payment required'
      using errcode = 'P0001',
            detail = 'payment_required',
            hint = 'Complete membership checkout before activating portal access';
  end if;

  if coalesce((v_result ->> 'already_redeemed')::boolean, false) then
    return json_build_object(
      'member_profile_id', nullif(v_result ->> 'member_profile_id', '')::uuid,
      'portal_access_enabled', true,
      'already_redeemed', true
    );
  end if;

  return json_build_object(
    'member_profile_id', nullif(v_result ->> 'member_profile_id', '')::uuid,
    'portal_access_enabled', true
  );
end;
$$;

revoke all on function public.complete_membership_invite(text) from public;
grant execute on function public.complete_membership_invite(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. complete_pending_membership_invite_for_user — same gate, soft payment state
-- ---------------------------------------------------------------------------

create or replace function public.complete_pending_membership_invite_for_user()
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_email text;
  v_app public.membership_applications%rowtype;
  v_result json;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  v_email := lower(trim(auth.jwt() ->> 'email'));
  if v_email is null or v_email = '' then
    raise exception 'Authenticated email is required';
  end if;

  if public.current_user_has_portal_access() then
    return json_build_object(
      'completed', true,
      'already_active', true
    );
  end if;

  select *
  into v_app
  from public.membership_applications
  where status = 'approved'
    and lower(trim(email)) = v_email
    and member_profile_id is not null
  order by reviewed_at desc nulls last, created_at desc
  limit 1;

  if not found then
    return json_build_object(
      'completed', false,
      'reason', 'no_approved_application'
    );
  end if;

  if v_app.invite_redeemed_at is not null and v_app.invitation_user_id = v_uid then
    return json_build_object(
      'completed', true,
      'already_redeemed', true,
      'member_profile_id', v_app.member_profile_id
    );
  end if;

  if v_app.invite_redeemed_at is not null
     and v_app.invitation_user_id is not null
     and v_app.invitation_user_id <> v_uid then
    return json_build_object(
      'completed', false,
      'reason', 'linked_to_other_user'
    );
  end if;

  if v_app.invite_token_created_at is not null
     and v_app.invite_token_created_at < now() - interval '30 days'
     and v_app.invite_redeemed_at is null then
    return json_build_object(
      'completed', false,
      'reason', 'invite_expired'
    );
  end if;

  v_result := public._finish_membership_invite_activation(v_app.id, v_uid, v_email);

  if coalesce((v_result ->> 'payment_required')::boolean, false) then
    return json_build_object(
      'completed', false,
      'reason', 'payment_required',
      'payment_required', true,
      'portal_access_enabled', false,
      'member_profile_id', nullif(v_result ->> 'member_profile_id', '')::uuid
    );
  end if;

  return json_build_object(
    'completed', true,
    'member_profile_id', nullif(v_result ->> 'member_profile_id', '')::uuid,
    'portal_access_enabled', true,
    'already_redeemed', coalesce((v_result ->> 'already_redeemed')::boolean, false)
  );
end;
$$;

revoke all on function public.complete_pending_membership_invite_for_user() from public;
grant execute on function public.complete_pending_membership_invite_for_user() to authenticated;
