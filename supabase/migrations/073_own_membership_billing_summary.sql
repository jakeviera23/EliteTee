-- Migration 073: authenticated member billing summary for the member portal.
-- DO NOT apply to production until sandbox E2E passes and Jake explicitly approves.
--
-- Returns the signed-in member's own billing status. Never returns Stripe IDs.
-- Lookup is bound to member_profiles.user_id = auth.uid(), so members cannot
-- read another member's billing even if membership_billing.user_id is unset.

create or replace function public.get_own_membership_billing_summary()
returns json
language plpgsql
security definer
set search_path = public
set row_security = off
as $$
declare
  v_uid uuid;
  v_profile public.member_profiles%rowtype;
  v_billing public.membership_billing%rowtype;
  v_has_billing boolean;
  v_entitled boolean;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select *
  into v_profile
  from public.member_profiles
  where user_id = v_uid
  limit 1;

  if not found then
    return json_build_object(
      'ok', false,
      'reason', 'no_profile'
    );
  end if;

  select *
  into v_billing
  from public.membership_billing
  where member_profile_id = v_profile.id;

  v_has_billing := found;
  v_entitled := public.is_membership_entitled(v_profile.id);

  if v_has_billing and v_billing.user_id is null then
    update public.membership_billing
    set user_id = v_uid,
        updated_at = now()
    where member_profile_id = v_profile.id
      and user_id is null;
  end if;

  return json_build_object(
    'ok', true,
    'member_profile_id', v_profile.id,
    'pricing_tier', case when v_has_billing then v_billing.pricing_tier else null end,
    'billing_source', case when v_has_billing then v_billing.billing_source else null end,
    'billing_required', case when v_has_billing then v_billing.billing_required else true end,
    'entitled', v_entitled,
    'transition_deadline', case when v_has_billing then v_billing.transition_deadline else null end,
    'stripe_subscription_status', case when v_has_billing then v_billing.stripe_subscription_status else null end,
    'current_period_end', case when v_has_billing then v_billing.current_period_end else null end,
    'cancel_at_period_end', case when v_has_billing then v_billing.cancel_at_period_end else false end,
    'has_stripe_customer', case
      when v_has_billing then nullif(trim(coalesce(v_billing.stripe_customer_id, '')), '') is not null
      else false
    end,
    'payment_required', (not v_entitled and coalesce(case when v_has_billing then v_billing.billing_required else true end, true))
  );
end;
$$;

comment on function public.get_own_membership_billing_summary() is
  'Signed-in member billing summary. No Stripe IDs. Bound to auth.uid().';

revoke all on function public.get_own_membership_billing_summary() from public;
grant execute on function public.get_own_membership_billing_summary() to authenticated;
