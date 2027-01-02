-- Migration 083: free public-launch application security and first-party telemetry.
-- Do not apply to production until sandbox verification and explicit approval.
-- Safe to rerun. Does not change membership billing, Stripe, or paid enforcement.
-- Production already has billing_required; this migration keeps public inserts on the free path.
-- This is the canonical application-security migration. Later billing work must not
-- replace this sanitizer or set public inserts to billing_required=true.

-- ---------------------------------------------------------------------------
-- 1. Sanitize public application inserts and reject duplicates / bursts
-- ---------------------------------------------------------------------------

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
  -- SECURITY DEFINER makes current_user the function owner, so inspect the JWT role.
  -- SQL maintenance and service-role seed paths keep their current write access.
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

  -- Production invite activation stays free while billing_required is false.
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

create unique index if not exists membership_applications_one_pending_per_email
  on public.membership_applications (lower(email))
  where status = 'pending_review';

-- ---------------------------------------------------------------------------
-- 2. Replace hardcoded application admin policies with the allowlist helper
-- ---------------------------------------------------------------------------

drop policy if exists "Admins can read membership applications" on public.membership_applications;
create policy "Admins can read membership applications"
  on public.membership_applications
  for select
  to authenticated
  using (public.current_user_is_admin());

drop policy if exists "Admins can update membership applications" on public.membership_applications;
create policy "Admins can update membership applications"
  on public.membership_applications
  for update
  to authenticated
  using (public.current_user_is_admin())
  with check (public.current_user_is_admin());

-- ---------------------------------------------------------------------------
-- 3. First-party, cookieless launch telemetry
-- ---------------------------------------------------------------------------

create table if not exists public.public_site_events (
  id uuid primary key default gen_random_uuid(),
  event_name text not null,
  path text not null,
  referrer_host text,
  created_at timestamptz not null default now(),
  constraint public_site_events_name_check
    check (event_name in (
      'page_view',
      'apply_start',
      'apply_submit',
      'invite_open',
      'account_created',
      'portal_entered'
    )),
  constraint public_site_events_path_check
    check (char_length(path) between 1 and 120),
  constraint public_site_events_referrer_check
    check (referrer_host is null or char_length(referrer_host) <= 120)
);

create index if not exists public_site_events_created_idx
  on public.public_site_events (created_at desc);

create index if not exists public_site_events_name_idx
  on public.public_site_events (event_name, created_at desc);

alter table public.public_site_events enable row level security;

drop policy if exists "Anyone can insert public site events" on public.public_site_events;
create policy "Anyone can insert public site events"
  on public.public_site_events
  for insert
  to anon, authenticated
  with check (true);

drop policy if exists "Admins can read public site events" on public.public_site_events;
create policy "Admins can read public site events"
  on public.public_site_events
  for select
  to authenticated
  using (public.current_user_is_admin());

create table if not exists public.client_error_events (
  id uuid primary key default gen_random_uuid(),
  message text not null,
  path text,
  created_at timestamptz not null default now(),
  constraint client_error_events_message_check
    check (char_length(message) between 1 and 300),
  constraint client_error_events_path_check
    check (path is null or char_length(path) <= 120)
);

create index if not exists client_error_events_created_idx
  on public.client_error_events (created_at desc);

alter table public.client_error_events enable row level security;

drop policy if exists "Anyone can insert client error events" on public.client_error_events;
create policy "Anyone can insert client error events"
  on public.client_error_events
  for insert
  to anon, authenticated
  with check (true);

drop policy if exists "Admins can read client error events" on public.client_error_events;
create policy "Admins can read client error events"
  on public.client_error_events
  for select
  to authenticated
  using (public.current_user_is_admin());

create or replace function public.sanitize_public_telemetry_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  recent_count integer;
  caller_role text;
begin
  -- SECURITY DEFINER makes current_user the function owner, so inspect the JWT role.
  caller_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(auth.jwt() ->> 'role', ''),
    ''
  );
  if caller_role not in ('anon', 'authenticated') then
    return new;
  end if;

  if tg_table_name = 'public_site_events' then
    select count(*)
      into recent_count
    from public.public_site_events
    where created_at > now() - interval '1 minute';
    if recent_count >= 120 then
      raise exception 'Too many analytics events.';
    end if;
  elsif tg_table_name = 'client_error_events' then
    new.message := left(regexp_replace(new.message, '[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}', '[redacted]', 'gi'), 300);
    select count(*)
      into recent_count
    from public.client_error_events
    where created_at > now() - interval '1 minute';
    if recent_count >= 40 then
      raise exception 'Too many error events.';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.sanitize_public_telemetry_insert() from public;

drop trigger if exists public_site_events_sanitize_insert on public.public_site_events;
create trigger public_site_events_sanitize_insert
  before insert on public.public_site_events
  for each row
  execute function public.sanitize_public_telemetry_insert();

drop trigger if exists client_error_events_sanitize_insert on public.client_error_events;
create trigger client_error_events_sanitize_insert
  before insert on public.client_error_events
  for each row
  execute function public.sanitize_public_telemetry_insert();

-- ---------------------------------------------------------------------------
-- 4. Restrict anonymous table grants to the minimum public launch surface
-- ---------------------------------------------------------------------------

do $$
declare
  table_name text;
begin
  for table_name in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'r'
  loop
    execute format('revoke all on table public.%I from anon', table_name);
  end loop;
end $$;

grant insert on table public.membership_applications to anon, authenticated;
grant select, update on table public.membership_applications to authenticated;
revoke delete, truncate on table public.membership_applications from authenticated;

grant insert on table public.public_site_events to anon, authenticated;
grant select on table public.public_site_events to authenticated;
grant insert on table public.client_error_events to anon, authenticated;
grant select on table public.client_error_events to authenticated;

-- Keep paid onboarding off. Public inserts are also forced to billing_required=false above.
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

-- Preserve authenticated member access used by web and iOS. Do not restore anon grants.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'private_messages',
    'introduction_requests',
    'member_referral_codes',
    'private_message_attachments',
    'member_profiles',
    'member_feed_posts',
    'golf_courses',
    'feed_post_likes',
    'feed_post_comments',
    'feed_post_saves',
    'member_blocks',
    'member_terms_acceptances',
    'users'
  ]
  loop
    if exists (
      select 1
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relkind = 'r'
        and c.relname = table_name
    ) then
      execute format(
        'grant select, insert, update, delete on table public.%I to authenticated',
        table_name
      );
    end if;
  end loop;
end $$;
