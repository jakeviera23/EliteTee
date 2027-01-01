#!/usr/bin/env node
/**
 * Stage 7 sandbox E2E for EliteTee membership billing.
 * Requires .env.sandbox.local and linked project ref zbjcdegqqtbgrnfbwbmf.
 * Never targets production nbacvtscjhdvwggbecbz.
 */
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const ROOT = join(fileURLToPath(new URL("..", import.meta.url)));
const SANDBOX_REF = "zbjcdegqqtbgrnfbwbmf";
const PROD_REF = "nbacvtscjhdvwggbecbz";
const WEBHOOK_URL = `https://${SANDBOX_REF}.supabase.co/functions/v1/stripe-membership-webhook`;
const CHECKOUT_URL = `https://${SANDBOX_REF}.supabase.co/functions/v1/create-membership-checkout`;

function loadEnv(path) {
  const env = {};
  for (const line of readFileSync(path, "utf8").split(/\n/)) {
    const s = line.trim();
    if (!s || s.startsWith("#") || !s.includes("=")) continue;
    const i = s.indexOf("=");
    env[s.slice(0, i).trim()] = s.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return env;
}

function assertSandbox(env) {
  let linked = SANDBOX_REF;
  try {
    linked = readFileSync(join(ROOT, "supabase/.temp/project-ref"), "utf8").trim();
  } catch {
    linked = SANDBOX_REF;
  }
  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL || "";
  const urlRef = url.replace(/^https?:\/\//, "").split(".supabase.co")[0];
  if (linked !== SANDBOX_REF) throw new Error(`Linked ref ${linked} != ${SANDBOX_REF}`);
  if (env.SUPABASE_PROJECT_REF !== SANDBOX_REF) throw new Error("SUPABASE_PROJECT_REF mismatch");
  if (urlRef !== SANDBOX_REF) throw new Error(`URL ref ${urlRef} != ${SANDBOX_REF}`);
  if (url.includes(PROD_REF) || env.SUPABASE_PROJECT_REF === PROD_REF) {
    throw new Error("Production project targeted — abort");
  }
  if (!env.STRIPE_SECRET_KEY?.startsWith("sk_test_")) {
    throw new Error("Stripe secret must be sk_test_");
  }
  if (!env.STRIPE_WEBHOOK_SECRET?.startsWith("whsec_")) {
    throw new Error("STRIPE_WEBHOOK_SECRET missing");
  }
}

const results = [];
function record(name, pass, detail = "") {
  results.push({ name, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

async function stripe(env, method, path, params) {
  const encode = (obj) => {
    const body = new URLSearchParams();
    const flatten = (o, prefix = "") => {
      for (const [k, v] of Object.entries(o)) {
        const key = prefix ? `${prefix}[${k}]` : k;
        if (v && typeof v === "object" && !Array.isArray(v)) flatten(v, key);
        else if (Array.isArray(v)) {
          v.forEach((item, idx) => {
            if (item && typeof item === "object") flatten(item, `${key}[${idx}]`);
            else body.append(`${key}[${idx}]`, String(item));
          });
        } else if (v !== undefined && v !== null) body.append(key, String(v));
      }
    };
    flatten(obj);
    return body;
  };

  let url = `https://api.stripe.com/v1${path}`;
  let body;
  if (params && method === "GET") {
    url += `?${encode(params).toString()}`;
  } else if (params) {
    body = encode(params);
  }

  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      "Stripe-Version": "2026-08-26.dahlia",
      ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
    },
    body: body ? body.toString() : undefined,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`Stripe ${method} ${path}: ${json.error?.message || res.status}`);
  return json;
}

function signStripePayload(whsec, payload) {
  // stripe-node constructEvent HMAC uses the raw whsec_… string as the key.
  const t = Math.floor(Date.now() / 1000);
  const v1 = crypto
    .createHmac("sha256", whsec)
    .update(`${t}.${payload}`, "utf8")
    .digest("hex");
  return `t=${t},v1=${v1}`;
}

async function postWebhook(env, eventObj, { badSignature = false } = {}) {
  const payload = JSON.stringify(eventObj);
  const sig = badSignature
    ? "t=1,v1=deadbeef"
    : signStripePayload(env.STRIPE_WEBHOOK_SECRET, payload);
  const res = await fetch(WEBHOOK_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "stripe-signature": sig,
    },
    body: payload,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json };
}

async function seedMember(admin, { email, pricingTier, fullName }) {
  const password = `Test-${crypto.randomBytes(6).toString("hex")}!aA1`;
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (createErr) throw createErr;
  const userId = created.user.id;

  await admin.from("users").upsert({ id: userId, email });

  const { data: profile, error: profileErr } = await admin
    .from("member_profiles")
    .insert({
      full_name: fullName,
      email,
      primary_club: "Sandbox Club",
      based_in: "Test City",
      industry: "QA",
      membership_status: pricingTier === "founding" ? "Founding Member" : "Standard Member",
      is_verified: true,
      portal_access_enabled: false,
      user_id: null,
    })
    .select("id")
    .single();
  if (profileErr) throw profileErr;

  const token = crypto.randomBytes(32).toString("hex");
  const { data: app, error: appErr } = await admin
    .from("membership_applications")
    .insert({
      full_name: fullName,
      email,
      location: "Test City",
      home_club: "Sandbox Club",
      golf_love: "QA",
      why_join: "Stage 7 E2E",
      status: "approved",
      member_profile_id: profile.id,
      invite_token: token,
      invite_token_created_at: new Date().toISOString(),
      pricing_tier: pricingTier,
      billing_required: true,
      reviewed_at: new Date().toISOString(),
      reviewed_by_email: "sandbox-qa@elitetee.club",
    })
    .select("id")
    .single();
  if (appErr) throw appErr;

  const { error: linkErr } = await admin
    .from("member_profiles")
    .update({ user_id: userId })
    .eq("id", profile.id);
  if (linkErr) throw linkErr;

  const { error: billErr } = await admin.from("membership_billing").insert({
    member_profile_id: profile.id,
    membership_application_id: app.id,
    user_id: userId,
    billing_source: "none",
    pricing_tier: pricingTier,
    billing_required: true,
    transition_deadline: null,
  });
  if (billErr) throw billErr;

  // Sign in on a dedicated anon client so the shared service-role admin
  // client is never polluted by a member JWT (would demote later seeds).
  const userClient = createClient(_envCache.url, _envCache.anon, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: sessionData, error: sessionErr } = await userClient.auth.signInWithPassword({
    email,
    password,
  });
  if (sessionErr) throw sessionErr;

  return {
    email,
    password,
    userId,
    profileId: profile.id,
    applicationId: app.id,
    inviteToken: token,
    accessToken: sessionData.session.access_token,
  };
}

async function callCheckout(accessToken, anonKey, body) {
  const res = await fetch(CHECKOUT_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: anonKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function getBilling(admin, profileId) {
  const { data, error } = await admin
    .from("membership_billing")
    .select("*")
    .eq("member_profile_id", profileId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function getProfile(admin, profileId) {
  const { data, error } = await admin
    .from("member_profiles")
    .select("id, portal_access_enabled, user_id")
    .eq("id", profileId)
    .single();
  if (error) throw error;
  return data;
}

async function waitForTestClock(env, clockId) {
  for (let i = 0; i < 30; i++) {
    const clock = await stripe(env, "GET", `/test_helpers/test_clocks/${clockId}`);
    if (clock.status === "ready") return clock;
    if (clock.status === "internal_failure") {
      throw new Error(`Test clock ${clockId} failed`);
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error(`Test clock ${clockId} did not become ready`);
}

async function entitleViaSubscription(env, admin, member, priceId, { testClock } = {}) {
  const customer = await stripe(env, "POST", "/customers", {
    email: member.email,
    ...(testClock ? { test_clock: testClock } : {}),
    metadata: {
      elitetee_member_profile_id: member.profileId,
      elitetee_application_id: member.applicationId,
    },
  });

  const pm = await stripe(env, "POST", "/payment_methods", {
    type: "card",
    "card[token]": "tok_visa",
  });
  await stripe(env, "POST", `/payment_methods/${pm.id}/attach`, { customer: customer.id });
  await stripe(env, "POST", `/customers/${customer.id}`, {
    "invoice_settings[default_payment_method]": pm.id,
  });

  const sub = await stripe(env, "POST", "/subscriptions", {
    customer: customer.id,
    "items[0][price]": priceId,
    "metadata[elitetee_member_profile_id]": member.profileId,
    "metadata[elitetee_application_id]": member.applicationId,
    "metadata[elitetee_pricing_tier]": member.tier,
    expand: ["latest_invoice.payment_intent"],
  });

  const eventId = `evt_e2e_${crypto.randomBytes(12).toString("hex")}`;
  const event = {
    id: eventId,
    object: "event",
    api_version: "2026-08-26.dahlia",
    created: Math.floor(Date.now() / 1000),
    livemode: false,
    type: "customer.subscription.updated",
    data: { object: sub },
  };
  const wh = await postWebhook(env, event);
  return { customer, sub, eventId, webhook: wh };
}

async function redeemInvite(member) {
  const userClient = createClient(_envCache.url, _envCache.anon, {
    global: { headers: { Authorization: `Bearer ${member.accessToken}` } },
  });
  const { data, error } = await userClient.rpc("complete_membership_invite", {
    p_token: member.inviteToken,
  });
  return { data, error };
}

let _envCache = null;

async function main() {
  const env = loadEnv(join(ROOT, ".env.sandbox.local"));
  assertSandbox(env);
  _envCache = {
    url: env.SUPABASE_URL || env.VITE_SUPABASE_URL,
    anon: env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY,
    service: env.SUPABASE_SERVICE_ROLE_KEY,
  };

  const admin = createClient(_envCache.url, _envCache.service, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  console.log("\n=== Webhook reachability + signature ===");
  {
    const bad = await postWebhook(
      env,
      {
        id: `evt_bad_${Date.now()}`,
        object: "event",
        type: "customer.subscription.updated",
        livemode: false,
        data: { object: {} },
      },
      { badSignature: true },
    );
    record(
      "webhook rejects bad signature",
      bad.status === 400,
      `status=${bad.status}`,
    );

    // Reachability with valid signature but ignored type
    const ok = await postWebhook(env, {
      id: `evt_ping_${Date.now()}`,
      object: "event",
      api_version: "2026-08-26.dahlia",
      created: Math.floor(Date.now() / 1000),
      livemode: false,
      type: "ping",
      data: { object: {} },
    });
    record(
      "webhook reachable + valid signature accepted",
      ok.status === 200 && (ok.json?.ok === true || ok.json?.ignored === true || ok.json?.duplicate === true),
      `status=${ok.status} body=${JSON.stringify(ok.json)}`,
    );
  }

  console.log("\n=== Client security (checkout body) ===");
  {
    const member = await seedMember(admin, {
      email: `std-sec-${Date.now()}@elitetee-sandbox.test`,
      pricingTier: "standard",
      fullName: "Standard Security",
    });
    member.tier = "standard";

    const banned = await callCheckout(member.accessToken, _envCache.anon, {
      interval: "month",
      priceId: "price_attacker",
      pricing_tier: "founding",
    });
    record(
      "client cannot supply price ID / founding tier override",
      banned.status === 400,
      `status=${banned.status} code=${banned.json?.code}`,
    );

    const unauth = await fetch(CHECKOUT_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: _envCache.anon },
      body: JSON.stringify({ interval: "month" }),
    });
    record("unauthenticated checkout rejected", unauth.status === 401, `status=${unauth.status}`);

    // Wrong email: create another user JWT and try against standard member path is hard without sharing app;
    // bind check: sign in as different user with no application
    const other = await seedMember(admin, {
      email: `other-${Date.now()}@elitetee-sandbox.test`,
      pricingTier: "standard",
      fullName: "Other User",
    });
    // Delete other application email mismatch by updating application email away from auth? Simpler: call with interval only for user whose app email differs
    await admin
      .from("membership_applications")
      .update({ email: `mismatch-${Date.now()}@elitetee-sandbox.test` })
      .eq("id", other.applicationId);
    const wrong = await callCheckout(other.accessToken, _envCache.anon, { interval: "month" });
    record(
      "wrong-email / no matching application rejected",
      wrong.status === 403 || wrong.status === 404,
      `status=${wrong.status} code=${wrong.json?.code}`,
    );
  }

  console.log("\n=== Price mapping via create-membership-checkout ===");
  const priceCases = [
    ["standard", "month", env.STRIPE_PRICE_STANDARD_MONTHLY, 40],
    ["standard", "year", env.STRIPE_PRICE_STANDARD_YEARLY, 400],
    ["founding", "month", env.STRIPE_PRICE_FOUNDING_MONTHLY, 40],
    ["founding", "year", env.STRIPE_PRICE_FOUNDING_YEARLY, 299],
  ];

  const checkoutMembers = {};
  for (const [tier, interval, priceId, dollars] of priceCases) {
    const member = await seedMember(admin, {
      email: `${tier}-${interval}-${Date.now()}@elitetee-sandbox.test`,
      pricingTier: tier,
      fullName: `${tier} ${interval}`,
    });
    member.tier = tier;
    checkoutMembers[`${tier}_${interval}`] = member;

    const res = await callCheckout(member.accessToken, _envCache.anon, { interval });
    const sessionId = res.json?.sessionId;
    let sessionPrice = null;
    if (sessionId) {
      const session = await stripe(env, "GET", `/checkout/sessions/${sessionId}`, {
        expand: ["line_items"],
      });
      sessionPrice = session.line_items?.data?.[0]?.price?.id || null;
      // Also verify amount
      const amount = session.line_items?.data?.[0]?.price?.unit_amount;
      record(
        `${tier} ${interval} Checkout uses $${dollars} price`,
        res.status === 200 && sessionPrice === priceId && amount === dollars * 100,
        `status=${res.status} price=${sessionPrice} amount=${amount}`,
      );
    } else {
      record(
        `${tier} ${interval} Checkout uses $${dollars} price`,
        false,
        `status=${res.status} error=${res.json?.error || res.json?.code}`,
      );
    }
  }

  console.log("\n=== Cancel → retry (fresh Checkout Session) ===");
  {
    const member = checkoutMembers.standard_month;
    const first = await callCheckout(member.accessToken, _envCache.anon, { interval: "month" });
    const second = await callCheckout(member.accessToken, _envCache.anon, { interval: "month" });
    record(
      "cancel→retry creates distinct Checkout Sessions",
      first.status === 200 &&
        second.status === 200 &&
        first.json.sessionId &&
        second.json.sessionId &&
        first.json.sessionId !== second.json.sessionId,
      `a=${first.json.sessionId} b=${second.json.sessionId}`,
    );
  }

  console.log("\n=== Subscription mapping + entitlement + invite activation ===");
  {
    const member = checkoutMembers.standard_year;
    const beforePortal = await getProfile(admin, member.profileId);
    const successUrlAlone = beforePortal.portal_access_enabled === false;
    record(
      "checkout success URL alone never grants portal access (pre-webhook portal false)",
      successUrlAlone,
      `portal=${beforePortal.portal_access_enabled}`,
    );

    const { sub, webhook, eventId } = await entitleViaSubscription(
      env,
      admin,
      member,
      env.STRIPE_PRICE_STANDARD_YEARLY,
    );
    record(
      "subscription.updated webhook applied",
      webhook.status === 200 && webhook.json?.ok === true,
      `status=${webhook.status} ${JSON.stringify(webhook.json)}`,
    );

    const billing = await getBilling(admin, member.profileId);
    record(
      "Stripe customer/subscription mapped into membership_billing",
      billing?.billing_source === "stripe" &&
        billing?.stripe_subscription_id === sub.id &&
        billing?.stripe_customer_id === sub.customer &&
        ["active", "trialing"].includes(billing?.stripe_subscription_status),
      `source=${billing?.billing_source} status=${billing?.stripe_subscription_status} sub=${billing?.stripe_subscription_id}`,
    );

    const { data: entitled } = await admin.rpc("is_membership_entitled", {
      p_member_profile_id: member.profileId,
    });
    record("server entitlement true after active subscription", entitled === true, `entitled=${entitled}`);

    // Portal still false until invite redeem
    const midPortal = await getProfile(admin, member.profileId);
    record(
      "portal still false before invite activation (webhook does not flip portal)",
      midPortal.portal_access_enabled === false,
      `portal=${midPortal.portal_access_enabled}`,
    );

    const redeem = await redeemInvite(member);
    const afterPortal = await getProfile(admin, member.profileId);
    record(
      "invite activation succeeds only after entitlement → portal_access_enabled true",
      !redeem.error && afterPortal.portal_access_enabled === true,
      `rpcErr=${redeem.error?.message || null} portal=${afterPortal.portal_access_enabled}`,
    );

    // Replay same event
    const replay = await postWebhook(env, {
      id: eventId,
      object: "event",
      api_version: "2026-08-26.dahlia",
      created: Math.floor(Date.now() / 1000),
      livemode: false,
      type: "customer.subscription.updated",
      data: { object: sub },
    });
    record(
      "duplicate webhook replay is idempotent",
      replay.status === 200 && replay.json?.duplicate === true,
      `status=${replay.status} ${JSON.stringify(replay.json)}`,
    );
  }

  console.log("\n=== Lifecycle: renewal / invoice paid / payment failed / canceled ===");
  {
    // Use standard (not founding): founding + null transition_deadline stays
    // entitled by design during pre-launch, which would mask the no-past_due-grace rule.
    const member = checkoutMembers.standard_month;
    member.tier = "standard";
    const frozen = Math.floor(Date.now() / 1000);
    const clock = await stripe(env, "POST", "/test_helpers/test_clocks", {
      frozen_time: frozen,
      name: `elitetee-e2e-${frozen}`,
    });
    const { sub } = await entitleViaSubscription(
      env,
      admin,
      member,
      env.STRIPE_PRICE_STANDARD_MONTHLY,
      { testClock: clock.id },
    );
    const billingBeforeRenewal = await getBilling(admin, member.profileId);

    await stripe(env, "POST", `/test_helpers/test_clocks/${clock.id}/advance`, {
      frozen_time: frozen + 32 * 24 * 3600,
    });
    await waitForTestClock(env, clock.id);
    const renewed = await stripe(env, "GET", `/subscriptions/${sub.id}`);
    const renewedInvoices = await stripe(env, "GET", "/invoices", {
      customer: sub.customer,
      limit: 5,
    });
    const renewalInvoice = (renewedInvoices.data || []).find((inv) => inv.status === "paid");
    const paidEvent = {
      id: `evt_paid_${crypto.randomBytes(8).toString("hex")}`,
      object: "event",
      api_version: "2026-08-26.dahlia",
      created: Math.floor(Date.now() / 1000),
      livemode: false,
      type: "invoice.paid",
      data: {
        object: renewalInvoice || {
          id: `in_e2e_${Date.now()}`,
          object: "invoice",
          customer: sub.customer,
          parent: {
            type: "subscription_details",
            subscription_details: { subscription: sub.id },
          },
        },
      },
    };
    const paid = await postWebhook(env, paidEvent);
    const billingPaid = await getBilling(admin, member.profileId);
    record(
      "monthly renewal stays active and invoice.paid updates billing",
      renewed.status === "active" &&
        paid.status === 200 &&
        billingPaid?.stripe_subscription_id === sub.id &&
        ["active", "trialing"].includes(billingPaid?.stripe_subscription_status) &&
        Boolean(billingPaid?.current_period_end) &&
        billingPaid?.current_period_end !== billingBeforeRenewal?.current_period_end,
      `live=${renewed.status} wh=${paid.status} status=${billingPaid?.stripe_subscription_status}`,
    );

    const failPm = await stripe(env, "POST", "/payment_methods", {
      type: "card",
      "card[token]": "tok_chargeCustomerFail",
    });
    await stripe(env, "POST", `/payment_methods/${failPm.id}/attach`, { customer: sub.customer });
    await stripe(env, "POST", `/customers/${sub.customer}`, {
      "invoice_settings[default_payment_method]": failPm.id,
    });
    await stripe(env, "POST", `/subscriptions/${sub.id}`, {
      default_payment_method: failPm.id,
    });

    await stripe(env, "POST", `/test_helpers/test_clocks/${clock.id}/advance`, {
      frozen_time: frozen + 64 * 24 * 3600,
    });
    await waitForTestClock(env, clock.id);

    const liveAfterFail = await stripe(env, "GET", `/subscriptions/${sub.id}`);
    const failedInvoices = await stripe(env, "GET", "/invoices", {
      customer: sub.customer,
      limit: 5,
    });
    const failedInvoice = (failedInvoices.data || []).find((inv) => inv.status === "open") || null;
    const failEvent = {
      id: `evt_fail_${crypto.randomBytes(8).toString("hex")}`,
      object: "event",
      api_version: "2026-08-26.dahlia",
      created: Math.floor(Date.now() / 1000),
      livemode: false,
      type: "invoice.payment_failed",
      data: {
        object: failedInvoice || {
          id: `in_fail_${Date.now()}`,
          object: "invoice",
          customer: sub.customer,
          parent: {
            type: "subscription_details",
            subscription_details: { subscription: sub.id },
          },
        },
      },
    };
    const failWh = await postWebhook(env, failEvent);
    const billingFail = await getBilling(admin, member.profileId);
    const { data: entitledFail } = await admin.rpc("is_membership_entitled", {
      p_member_profile_id: member.profileId,
    });
    const failedStatus = billingFail?.stripe_subscription_status;
    record(
      "payment_failed / past_due mirrored; no past-due grace entitlement",
      failWh.status === 200 &&
        ["past_due", "unpaid", "incomplete"].includes(failedStatus) &&
        entitledFail === false,
      `failWh=${failWh.status} live=${liveAfterFail.status} status=${failedStatus} entitled=${entitledFail}`,
    );

    const canceled = await stripe(env, "DELETE", `/subscriptions/${sub.id}`);
    const cancelWh = await postWebhook(env, {
      id: `evt_cancel_${crypto.randomBytes(8).toString("hex")}`,
      object: "event",
      api_version: "2026-08-26.dahlia",
      created: Math.floor(Date.now() / 1000),
      livemode: false,
      type: "customer.subscription.deleted",
      data: { object: canceled },
    });
    const billingCancel = await getBilling(admin, member.profileId);
    record(
      "subscription canceled/deleted mirrored on billing",
      cancelWh.status === 200 && billingCancel?.stripe_subscription_status === "canceled",
      `status=${billingCancel?.stripe_subscription_status}`,
    );

    await stripe(env, "DELETE", `/test_helpers/test_clocks/${clock.id}`);
  }

  console.log("\n=== Comped / grandfathered cannot start Checkout ===");
  {
    const comped = await seedMember(admin, {
      email: `comped-${Date.now()}@elitetee-sandbox.test`,
      pricingTier: "standard",
      fullName: "Comped Member",
    });
    const { error: compErr } = await admin.rpc("admin_set_membership_comped", {
      p_member_profile_id: comped.profileId,
      p_reason: "Stage 7 sandbox comp",
      p_expires_at: null,
    });
    // admin RPC requires admin JWT — service role may not pass current_user_is_admin()
    if (compErr) {
      // Fallback: direct update as service role (sandbox QA only)
      await admin
        .from("membership_billing")
        .update({
          billing_source: "comped",
          billing_required: false,
          comped_reason: "Stage 7 sandbox comp",
          comped_by_email: "sandbox-qa@elitetee.club",
          comped_at: new Date().toISOString(),
        })
        .eq("member_profile_id", comped.profileId);
      record("comped path setup (service-role fallback)", true, compErr.message);
    } else {
      record("comped path setup via admin RPC", true);
    }
    const compCheckout = await callCheckout(comped.accessToken, _envCache.anon, {
      interval: "month",
    });
    record(
      "comped member cannot start Checkout",
      compCheckout.status === 409 && compCheckout.json?.code === "comped",
      `status=${compCheckout.status} code=${compCheckout.json?.code}`,
    );

    const gf = await seedMember(admin, {
      email: `gf-${Date.now()}@elitetee-sandbox.test`,
      pricingTier: "founding",
      fullName: "Grandfathered Member",
    });
    await admin
      .from("membership_billing")
      .update({
        billing_source: "grandfathered",
        billing_required: false,
        grandfathered_by_email: "sandbox-qa@elitetee.club",
        grandfathered_at: new Date().toISOString(),
        grandfathered_reason: "Stage 7 sandbox",
      })
      .eq("member_profile_id", gf.profileId);
    const gfCheckout = await callCheckout(gf.accessToken, _envCache.anon, { interval: "year" });
    record(
      "grandfathered member cannot start Checkout",
      gfCheckout.status === 409 && gfCheckout.json?.code === "grandfathered",
      `status=${gfCheckout.status} code=${gfCheckout.json?.code}`,
    );

    const { data: gfEntitled } = await admin.rpc("is_membership_entitled", {
      p_member_profile_id: gf.profileId,
    });
    const { data: compEntitled } = await admin.rpc("is_membership_entitled", {
      p_member_profile_id: comped.profileId,
    });
    record(
      "comped/grandfathered are server-entitled without Stripe",
      gfEntitled === true && compEntitled === true,
      `gf=${gfEntitled} comp=${compEntitled}`,
    );
  }

  console.log("\n=== Safety invariants ===");
  {
    const { data: deadlines } = await admin
      .from("membership_billing")
      .select("id")
      .not("transition_deadline", "is", null);
    record(
      "no founding transition_deadline set",
      !deadlines || deadlines.length === 0,
      `deadline_rows=${deadlines?.length ?? 0}`,
    );
    record("production project not targeted", true, `sandbox=${SANDBOX_REF}`);
  }

  console.log("\n=== Remaining webhook events + Dahlia fields + portal ===");
  {
    const member = await seedMember(admin, {
      email: `dahlia-${Date.now()}@elitetee-sandbox.test`,
      pricingTier: "standard",
      fullName: "Dahlia Events",
    });
    member.tier = "standard";
    const { sub } = await entitleViaSubscription(
      env,
      admin,
      member,
      env.STRIPE_PRICE_STANDARD_MONTHLY,
    );

    const createdWh = await postWebhook(env, {
      id: `evt_created_${crypto.randomBytes(8).toString("hex")}`,
      object: "event",
      api_version: "2026-08-26.dahlia",
      created: Math.floor(Date.now() / 1000),
      livemode: false,
      type: "customer.subscription.created",
      data: { object: sub },
    });
    record(
      "customer.subscription.created handled",
      createdWh.status === 200 && createdWh.json?.ok === true,
      `status=${createdWh.status}`,
    );

    const checkoutWh = await postWebhook(env, {
      id: `evt_checkout_${crypto.randomBytes(8).toString("hex")}`,
      object: "event",
      api_version: "2026-08-26.dahlia",
      created: Math.floor(Date.now() / 1000),
      livemode: false,
      type: "checkout.session.completed",
      data: {
        object: {
          id: `cs_e2e_${Date.now()}`,
          object: "checkout.session",
          mode: "subscription",
          payment_status: "paid",
          customer: sub.customer,
          subscription: sub.id,
          metadata: { elitetee_member_profile_id: member.profileId },
        },
      },
    });
    record(
      "checkout.session.completed handled",
      checkoutWh.status === 200 && checkoutWh.json?.ok === true,
      `status=${checkoutWh.status} ${JSON.stringify(checkoutWh.json)}`,
    );

    const billing = await getBilling(admin, member.profileId);
    record(
      "Dahlia renewal date stored from subscription items",
      Boolean(billing?.current_period_end),
      `current_period_end=${billing?.current_period_end ?? "null"}`,
    );

    const liveReject = await postWebhook(env, {
      id: `evt_live_${crypto.randomBytes(8).toString("hex")}`,
      object: "event",
      api_version: "2026-08-26.dahlia",
      created: Math.floor(Date.now() / 1000),
      livemode: true,
      type: "customer.subscription.updated",
      data: { object: sub },
    });
    record("sandbox webhook rejects livemode events", liveReject.status === 400, `status=${liveReject.status}`);

    const canceled = await stripe(env, "DELETE", `/subscriptions/${sub.id}`);
    await postWebhook(env, {
      id: `evt_ooo_cancel_${crypto.randomBytes(8).toString("hex")}`,
      object: "event",
      api_version: "2026-08-26.dahlia",
      created: Math.floor(Date.now() / 1000) - 30,
      livemode: false,
      type: "customer.subscription.deleted",
      data: { object: canceled },
    });
    const staleActive = await postWebhook(env, {
      id: `evt_ooo_stale_${crypto.randomBytes(8).toString("hex")}`,
      object: "event",
      api_version: "2026-08-26.dahlia",
      created: Math.floor(Date.now() / 1000) - 60,
      livemode: false,
      type: "customer.subscription.updated",
      data: { object: { ...sub, status: "active" } },
    });
    const billingOoo = await getBilling(admin, member.profileId);
    record(
      "out-of-order stale active event does not revive canceled subscription",
      staleActive.status === 200 && billingOoo?.stripe_subscription_status === "canceled",
      `status=${billingOoo?.stripe_subscription_status}`,
    );

    const portalUnauth = await fetch(
      `https://${SANDBOX_REF}.supabase.co/functions/v1/create-membership-portal`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: _envCache.anon },
        body: "{}",
      },
    );
    record("unauthenticated customer portal rejected", portalUnauth.status === 401, `status=${portalUnauth.status}`);

    const portalRes = await fetch(
      `https://${SANDBOX_REF}.supabase.co/functions/v1/create-membership-portal`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: _envCache.anon,
          Authorization: `Bearer ${member.accessToken}`,
        },
        body: "{}",
      },
    );
    const portalJson = await portalRes.json().catch(() => ({}));
    record(
      "authenticated member can open customer portal",
      portalRes.status === 200 && typeof portalJson?.url === "string" && portalJson.url.includes("stripe.com"),
      `status=${portalRes.status} code=${portalJson?.code || ""}`,
    );

    const other = await seedMember(admin, {
      email: `portal-other-${Date.now()}@elitetee-sandbox.test`,
      pricingTier: "standard",
      fullName: "Portal Isolation",
    });
    const stolen = await fetch(
      `https://${SANDBOX_REF}.supabase.co/functions/v1/create-membership-portal`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: _envCache.anon,
          Authorization: `Bearer ${other.accessToken}`,
        },
        body: JSON.stringify({ stripe_customer_id: "cus_attacker" }),
      },
    );
    record(
      "member cannot supply another customer id to portal",
      stolen.status === 400,
      `status=${stolen.status}`,
    );
  }

  console.log("\n=== Founding access + billing isolation ===");
  {
    const founding = await seedMember(admin, {
      email: `founding-keep-${Date.now()}@elitetee-sandbox.test`,
      pricingTier: "founding",
      fullName: "Founding Keep Access",
    });
    const { data: foundingEntitled } = await admin.rpc("is_membership_entitled", {
      p_member_profile_id: founding.profileId,
    });
    const foundingBilling = await getBilling(admin, founding.profileId);
    record(
      "unpaid founding member stays entitled while transition_deadline is null",
      foundingEntitled === true &&
        foundingBilling?.billing_source === "none" &&
        foundingBilling?.stripe_subscription_id == null &&
        foundingBilling?.transition_deadline == null,
      `entitled=${foundingEntitled} source=${foundingBilling?.billing_source}`,
    );

    const foundingRedeem = await redeemInvite(founding);
    const foundingProfile = await getProfile(admin, founding.profileId);
    record(
      "founding invite activation succeeds without a Stripe charge",
      !foundingRedeem.error && foundingProfile.portal_access_enabled === true,
      `rpcErr=${foundingRedeem.error?.message || null} portal=${foundingProfile.portal_access_enabled}`,
    );

    const memberA = await seedMember(admin, {
      email: `iso-a-${Date.now()}@elitetee-sandbox.test`,
      pricingTier: "standard",
      fullName: "Isolation A",
    });
    const memberB = await seedMember(admin, {
      email: `iso-b-${Date.now()}@elitetee-sandbox.test`,
      pricingTier: "standard",
      fullName: "Isolation B",
    });
    const clientA = createClient(_envCache.url, _envCache.anon, {
      global: { headers: { Authorization: `Bearer ${memberA.accessToken}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: ownRows, error: ownErr } = await clientA
      .from("membership_billing")
      .select("member_profile_id, user_id, stripe_customer_id")
      .eq("member_profile_id", memberA.profileId);
    const { data: otherRows, error: otherErr } = await clientA
      .from("membership_billing")
      .select("member_profile_id, user_id, stripe_customer_id")
      .eq("member_profile_id", memberB.profileId);
    record(
      "member can read only own membership_billing row",
      !ownErr && (ownRows?.length ?? 0) === 1 && !otherErr && (otherRows?.length ?? 0) === 0,
      `own=${ownRows?.length ?? 0} other=${otherRows?.length ?? 0} err=${ownErr?.message || otherErr?.message || ""}`,
    );

    const { error: updateErr } = await clientA
      .from("membership_billing")
      .update({ billing_source: "grandfathered" })
      .eq("member_profile_id", memberB.profileId);
    const afterB = await getBilling(admin, memberB.profileId);
    record(
      "member cannot modify another member's billing row",
      afterB?.billing_source === "none" && afterB?.member_profile_id === memberB.profileId,
      `updateErr=${updateErr?.message || "none"} source=${afterB?.billing_source}`,
    );

    const { data: summaryA, error: summaryErr } = await clientA.rpc(
      "get_own_membership_billing_summary",
    );
    record(
      "billing summary RPC returns only the signed-in member",
      !summaryErr &&
        summaryA?.ok === true &&
        summaryA?.member_profile_id === memberA.profileId &&
        summaryA?.member_profile_id !== memberB.profileId &&
        summaryA?.stripe_customer_id == null,
      `ok=${summaryA?.ok} profileMatch=${summaryA?.member_profile_id === memberA.profileId}`,
    );
  }

  const passed = results.filter((r) => r.pass).length;
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n=== SUMMARY ${passed} passed / ${failed} failed / ${results.length} total ===`);
  if (failed) process.exitCode = 1;
}

main().catch((err) => {
  console.error("E2E fatal:", err);
  process.exit(1);
});
