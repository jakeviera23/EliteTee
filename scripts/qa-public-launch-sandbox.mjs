#!/usr/bin/env node
/**
 * Sandbox-only free launch checks: apply, duplicate rejection, admin approval,
 * invite preview, and free account activation.
 *
 * Loads sandbox keys from the billing worktree env files. Never targets production.
 */
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
import { resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";

const ROOT = resolve(import.meta.dirname, "..");
const SANDBOX_REF = "zbjcdegqqtbgrnfbwbmf";
const PROD_REF = "nbacvtscjhdvwggbecbz";
const BILLING_ROOT = "/Users/jakeviera/.cursor/projects/empty-window/elitetee-membership-billing";
const G12_ENV = "/Users/jakeviera/.cursor/projects/empty-window/elitetee/.env.sandbox.g12-qa.local";

dotenv.config({ path: resolve(BILLING_ROOT, ".env.sandbox.local"), override: true, quiet: true });
dotenv.config({ path: G12_ENV, override: false, quiet: true });

const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "").trim();
const anon = (process.env.VITE_SUPABASE_ANON_KEY || "").trim();
const service = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
const adminEmail = (process.env.G12_QA_ADMIN_EMAIL || "").trim();
const adminPassword = (process.env.G12_QA_ADMIN_PASSWORD || "").trim();

const results = [];
function record(name, status, detail = "") {
  results.push({ name, status, detail });
  console.log(`[${status}] ${name}${detail ? ` — ${detail}` : ""}`);
}

function abort(message) {
  console.error(`ABORT: ${message}`);
  process.exit(2);
}

if (!url.includes(SANDBOX_REF) || url.includes(PROD_REF)) abort(`URL is not sandbox: ${url}`);
if (!anon || !service) abort("Missing sandbox anon or service role key.");
if (!adminEmail || !adminPassword) abort("Missing sandbox admin QA credentials.");

function sqlQuery(sql, { write = false } = {}) {
  const args = ["--yes", "supabase", "db", "query", `--remote=${SANDBOX_REF}`, "-o", "json"];
  if (!write) args.push("--read-only");
  else args.push("--yes");
  args.push(sql);
  const out = execFileSync("npx", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const start = out.indexOf("{");
  return start < 0 ? null : JSON.parse(out.slice(start));
}

const anonClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
const adminAuth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
const serviceClient = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

const stamp = Date.now();
const email = `launch-qa-${stamp}@elitetee-sandbox.test`;
const password = `LaunchQa-${randomBytes(6).toString("hex")}!aA1`;

async function cleanup() {
  await serviceClient.from("membership_applications").delete().ilike("email", email);
  const listed = await serviceClient.auth.admin.listUsers({ page: 1, perPage: 200 });
  const user = listed.data?.users?.find((row) => row.email?.toLowerCase() === email);
  if (user) await serviceClient.auth.admin.deleteUser(user.id);
  await serviceClient.from("member_profiles").delete().eq("email", email);
}

try {
  const grants = sqlQuery(`
    select pg_catalog.array_to_string(c.relacl, ',') as relacl
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname='membership_applications';
  `);
  const relacl = grants?.rows?.[0]?.relacl || "";
  record(
    "anon_insert_only_on_applications",
    relacl.includes("anon=a") && !relacl.includes("anon=arwd") ? "PASS" : "FAIL",
    relacl,
  );

  const selectAttempt = await anonClient.from("membership_applications").select("id").limit(1);
  record(
    "anon_cannot_read_applications",
    selectAttempt.error ? "PASS" : "FAIL",
    selectAttempt.error?.message || "select succeeded",
  );

  const first = await anonClient.from("membership_applications").insert({
    full_name: "  Launch QA  ",
    email: email.toUpperCase(),
    location: "Test City",
    home_club: "Sandbox Club",
    golf_love: "QA",
    why_join: "Public launch readiness",
    status: "pending_review",
    invite_token: `should-be-stripped-${stamp}`,
    founding_member_number: "FM-999",
  });
  record("legitimate_apply", first.error ? "FAIL" : "PASS", first.error?.message || "");

  const duplicate = await anonClient.from("membership_applications").insert({
    full_name: "Launch QA",
    email,
    location: "Test City",
    home_club: "Sandbox Club",
    golf_love: "QA",
    why_join: "Duplicate apply",
    status: "pending_review",
  });
  record(
    "duplicate_pending_rejected",
    duplicate.error &&
      (/already pending review/i.test(duplicate.error.message) ||
        /membership_applications_one_pending_per_email/i.test(duplicate.error.message))
      ? "PASS"
      : "FAIL",
    duplicate.error?.message || "duplicate accepted",
  );

  const stored = await serviceClient
    .from("membership_applications")
    .select("id, email, full_name, status, invite_token, founding_member_number, billing_required")
    .eq("email", email)
    .maybeSingle();
  const sanitized =
    stored.data &&
    stored.data.full_name === "Launch QA" &&
    stored.data.status === "pending_review" &&
    stored.data.invite_token == null &&
    stored.data.founding_member_number == null &&
    stored.data.billing_required === false;
  record(
    "privileged_fields_stripped",
    sanitized ? "PASS" : "FAIL",
    stored.error?.message || JSON.stringify(stored.data),
  );

  const telemetry = await anonClient.from("public_site_events").insert({
    event_name: "apply_submit",
    path: "/#apply",
    referrer_host: "www.elitetee.club",
  });
  record("anon_can_insert_conversion_event", telemetry.error ? "FAIL" : "PASS", telemetry.error?.message || "");

  const telemetryRead = await anonClient.from("public_site_events").select("id").limit(1);
  record(
    "anon_cannot_read_conversion_events",
    telemetryRead.error ? "PASS" : "FAIL",
    telemetryRead.error?.message || "select succeeded",
  );

  const signedIn = await adminAuth.auth.signInWithPassword({ email: adminEmail, password: adminPassword });
  record("admin_sign_in", signedIn.error ? "FAIL" : "PASS", signedIn.error?.message || "");

  const pending = await adminAuth
    .from("membership_applications")
    .select("id, email, status")
    .eq("email", email)
    .eq("status", "pending_review")
    .maybeSingle();
  record(
    "admin_can_read_pending_application",
    pending.data?.id ? "PASS" : "FAIL",
    pending.error?.message || JSON.stringify(pending.data),
  );

  const founding = `FM-QA-${stamp}`;
  const token = randomBytes(24).toString("hex");
  const profileInsert = await adminAuth
    .from("member_profiles")
    .insert({
      full_name: "Launch QA",
      email,
      primary_club: "Sandbox Club",
      additional_clubs: [],
      based_in: "Test City",
      regions: ["Test City"],
      industry: "Not specified",
      golf_interests: ["QA"],
      business_interests: [],
      current_request: "Public launch readiness",
      traveling_to: "",
      membership_status: "Founding Member",
      is_verified: true,
      founding_member_number: founding,
      portal_access_enabled: false,
      user_id: null,
    })
    .select("id")
    .single();
  record("admin_create_profile", profileInsert.data?.id ? "PASS" : "FAIL", profileInsert.error?.message || "");

  const approved = await adminAuth
    .from("membership_applications")
    .update({
      status: "approved",
      reviewed_at: new Date().toISOString(),
      reviewed_by_email: adminEmail,
      member_profile_id: profileInsert.data?.id ?? null,
      founding_member_number: founding,
      invitation_link: `https://www.elitetee.club/invite/${token}`,
      invite_token: token,
      invite_token_created_at: new Date().toISOString(),
      billing_required: false,
      updated_at: new Date().toISOString(),
    })
    .eq("id", pending.data?.id)
    .select("id, status, invite_token")
    .maybeSingle();
  record("admin_approve_application", approved.data?.status === "approved" ? "PASS" : "FAIL", approved.error?.message || "");

  const preview = await anonClient.rpc("get_membership_invite_by_token", { p_token: token });
  record("invite_preview_works", preview.data ? "PASS" : "FAIL", preview.error?.message || "");

  const created = await serviceClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  record("applicant_account_created", created.data.user?.id ? "PASS" : "FAIL", created.error?.message || "");

  const applicant = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const applicantSignIn = await applicant.auth.signInWithPassword({ email, password });
  record("applicant_sign_in", applicantSignIn.error ? "FAIL" : "PASS", applicantSignIn.error?.message || "");

  const activation = await applicant.rpc("complete_membership_invite", { p_token: token });
  const activated =
    !activation.error &&
    activation.data &&
    (activation.data.ok === true || activation.data.completed === true || activation.data.portal_access_enabled === true);
  record(
    "free_invite_activation",
    activated ? "PASS" : "FAIL",
    activation.error?.message || JSON.stringify(activation.data),
  );
} finally {
  await cleanup();
}

const failed = results.filter((row) => row.status === "FAIL").length;
console.log(`\n=== SUMMARY ${results.length - failed} passed / ${failed} failed ===`);
if (failed) process.exitCode = 1;
