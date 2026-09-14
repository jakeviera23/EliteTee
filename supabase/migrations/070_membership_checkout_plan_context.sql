-- Migration 070: authenticated checkout plan context for invite/onboarding UI.
-- DO NOT apply to production until sandbox E2E passes and Jake explicitly approves.
--
-- Returns server-owned pricing_tier / entitlement for the signed-in approved applicant.
-- Does NOT return Stripe Price IDs. Does NOT set transition_deadline. Does NOT revoke access.
-- Client must never invent Founding vs Standard from URL params.

create or replace function public.get_membership_checkout_plan_context()
returns json
language plpgsql
security definer
set search_path = public
set row_security = off
as $$
declare
  v_uid uuid;
  v_email text;
  v_app public.membership_applications%rowtype;
  v_billing public.membership_billing%rowtype;
  v_pricing_tier text;
  v_entitled boolean;
  v_billing_required boolean;
  v_has_billing boolean;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  v_email := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  if v_email = '' then
    raise exception 'Authenticated email is required';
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
      'ok', false,
      'reason', 'no_approved_application'
    );
  end if;

  select *
  into v_billing
  from public.membership_billing
  where member_profile_id = v_app.member_profile_id;

  v_has_billing := found;
  v_entitled := public.is_membership_entitled(v_app.member_profile_id);
  v_billing_required := coalesce(v_app.billing_required, true);

  v_pricing_tier := coalesce(
    case when v_has_billing then nullif(trim(v_billing.pricing_tier), '') else null end,
    nullif(trim(v_app.pricing_tier), ''),
    case when v_billing_required then 'standard' else null end
  );

  if v_pricing_tier is not null
     and v_pricing_tier not in ('founding', 'standard') then
    v_pricing_tier := 'standard';
  end if;

  return json_build_object(
    'ok', true,
    'application_id', v_app.id,
    'member_profile_id', v_app.member_profile_id,
    'pricing_tier', v_pricing_tier,
    'billing_required', v_billing_required,
    'entitled', v_entitled,
    'billing_source', case when v_has_billing then v_billing.billing_source else null end,
    'has_billing_row', v_has_billing,
    'stripe_subscription_status', case when v_has_billing then v_billing.stripe_subscription_status else null end,
    'payment_required', (not v_entitled and v_billing_required)
  );
end;
$$;

comment on function public.get_membership_checkout_plan_context() is
  'Authenticated invite/onboarding plan context. Server-owned tier; no Stripe price IDs.';

revoke all on function public.get_membership_checkout_plan_context() from public;
grant execute on function public.get_membership_checkout_plan_context() to authenticated;
