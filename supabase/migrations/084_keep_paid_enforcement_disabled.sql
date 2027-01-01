-- Migration 084: keep paid membership enforcement disabled after launch security 083.
-- Do not apply to production until sandbox verification and explicit approval.
-- Safe to rerun. Does not activate Stripe, webhooks, or paid onboarding.
--
-- Canonical application security lives in 083_public_launch_application_security.sql.
-- This follow-up exists so a later billing deploy cannot restore the old 083
-- sanitizer that set billing_required=true on public inserts.

-- Reassert the launch sanitizer. Public inserts stay on the free path.
create or replace function public.sanitize_public_membership_application_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  recent_count integer;
  patched jsonb;
  caller_role text;
begin
  caller_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(auth.jwt() ->> 'role', ''),
    ''
  );
  if caller_role not in ('anon', 'authenticated') then
    return new;
  end if;

  new.full_name := trim(new.full_name);
  new.email := lower(trim(new.email));
  new.location := trim(new.location);
  new.home_club := trim(new.home_club);
  new.handicap := nullif(trim(coalesce(new.handicap, '')), '');
  new.instagram := nullif(trim(coalesce(new.instagram, '')), '');
  new.golf_love := trim(new.golf_love);
  new.why_join := trim(new.why_join);
  new.status := 'pending_review';
  new.reviewed_at := null;
  new.reviewed_by_email := null;
  new.decline_reason := null;
  new.member_profile_id := null;
  new.founding_member_number := null;
  new.invitation_user_id := null;
  new.invitation_email_draft := null;
  new.invitation_link := null;
  new.invite_token := null;
  new.invite_token_created_at := null;
  new.invite_redeemed_at := null;

  patched := to_jsonb(new);
  if patched ? 'billing_required' then
    patched := patched || jsonb_build_object('billing_required', false);
  end if;
  if patched ? 'pricing_tier' then
    patched := patched || jsonb_build_object('pricing_tier', null);
  end if;
  new := jsonb_populate_record(new, patched);

  if new.email is null or new.email = '' or position('@' in new.email) < 2 then
    raise exception 'Enter a valid email address.';
  end if;

  if char_length(new.full_name) > 120
     or char_length(new.email) > 254
     or char_length(new.location) > 120
     or char_length(new.home_club) > 160
     or char_length(coalesce(new.handicap, '')) > 10
     or char_length(coalesce(new.instagram, '')) > 60
     or char_length(new.golf_love) > 2000
     or char_length(new.why_join) > 2000 then
    raise exception 'One or more application fields are too long.';
  end if;

  if exists (
    select 1
    from public.membership_applications existing
    where lower(existing.email) = new.email
      and existing.status = 'pending_review'
  ) then
    raise exception 'An application for this email is already pending review.';
  end if;

  select count(*)
    into recent_count
  from public.membership_applications existing
  where lower(existing.email) = new.email
    and existing.applied_at > now() - interval '24 hours';

  if recent_count >= 3 then
    raise exception 'Too many applications were submitted for this email. Try again later.';
  end if;

  return new;
end;
$$;

revoke all on function public.sanitize_public_membership_application_insert() from public;

drop trigger if exists membership_applications_sanitize_public_insert
  on public.membership_applications;

create trigger membership_applications_sanitize_public_insert
  before insert on public.membership_applications
  for each row
  execute function public.sanitize_public_membership_application_insert();

-- Paid enforcement remains an explicit later decision. Default stays off.
do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'membership_applications'
      and column_name = 'billing_required'
  ) then
    execute 'alter table public.membership_applications alter column billing_required set default false';
  end if;
end $$;

comment on column public.membership_applications.billing_required is
  'When true, activation requires entitlement or an admin free exception. Default false until paid enforcement is explicitly enabled.';
