-- Rollback for 083_public_launch_application_security.sql
-- Restores the pre-launch application policies and anonymous grants observed on production.
-- Does not drop application rows. Drops only the new telemetry tables.

drop trigger if exists membership_applications_sanitize_public_insert
  on public.membership_applications;
drop function if exists public.sanitize_public_membership_application_insert();

drop index if exists public.membership_applications_one_pending_per_email;

drop policy if exists "Admins can read membership applications" on public.membership_applications;
create policy "Admins can read membership applications"
  on public.membership_applications
  for select
  to authenticated
  using (
    lower(auth.jwt() ->> 'email') in (
      lower('jakeviera23@gmail.com')
    )
  );

drop policy if exists "Admins can update membership applications" on public.membership_applications;
create policy "Admins can update membership applications"
  on public.membership_applications
  for update
  to authenticated
  using (
    lower(auth.jwt() ->> 'email') in (
      lower('jakeviera23@gmail.com')
    )
  )
  with check (
    lower(auth.jwt() ->> 'email') in (
      lower('jakeviera23@gmail.com')
    )
  );

drop trigger if exists public_site_events_sanitize_insert on public.public_site_events;
drop trigger if exists client_error_events_sanitize_insert on public.client_error_events;
drop function if exists public.sanitize_public_telemetry_insert();
drop table if exists public.public_site_events;
drop table if exists public.client_error_events;

-- Production previously granted anon full table DML. Restore that posture only if rolling back.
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
    execute format(
      'grant select, insert, update, delete, truncate, references, trigger on table public.%I to anon',
      table_name
    );
  end loop;
end $$;

grant select, insert, update, delete on table public.membership_applications to authenticated;
