-- Migration 083: harden public membership application inserts.
-- Do not apply to production until sandbox verification and explicit approval.
-- Safe to rerun.

create or replace function public.sanitize_public_membership_application_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  recent_count integer;
begin
  -- Service-role and SQL maintenance inserts keep the current billing/invite seed path.
  if coalesce(auth.role(), '') not in ('anon', 'authenticated') then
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
  new.pricing_tier := null;
  new.billing_required := true;

  if new.email is null or new.email = '' or position('@' in new.email) < 2 then
    raise exception 'Enter a valid email address.';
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

-- Public apply uses the anon/authenticated insert path. Sandbox was missing INSERT.
grant insert on table public.membership_applications to anon, authenticated;

drop trigger if exists membership_applications_sanitize_public_insert
  on public.membership_applications;

create trigger membership_applications_sanitize_public_insert
  before insert on public.membership_applications
  for each row
  execute function public.sanitize_public_membership_application_insert();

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
