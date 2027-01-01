#!/usr/bin/env node
/**
 * Stage 7 sandbox readiness / safety probe for EliteTee membership billing.
 *
 * Safety:
 *   - NEVER applies migrations 067–071
 *   - NEVER deploys Edge Functions
 *   - Refuses to treat the linked production project as a sandbox target
 *
 * Usage:
 *   node scripts/qa-membership-billing-stage7.mjs
 *
 * Live Stripe E2E requires a dedicated sandbox project + secrets (see report).
 */
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(new URL("..", import.meta.url)));
dotenv.config({ path: join(root, ".env.local") });

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "";
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const projectRef = url.replace(/^https:\/\//, "").replace(/\.supabase\.co.*$/, "");

const requiredStripeEnv = [
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "STRIPE_PRICE_FOUNDING_MONTHLY",
  "STRIPE_PRICE_FOUNDING_YEARLY",
  "STRIPE_PRICE_STANDARD_MONTHLY",
  "STRIPE_PRICE_STANDARD_YEARLY",
  "SITE_URL",
];

const report = {
  generatedAt: new Date().toISOString(),
  projectRef,
  supabaseUrlHost: (() => {
    try {
      return new URL(url).host;
    } catch {
      return null;
    }
  })(),
  productionSafety: {},
  stripeSecretsPresent: {},
  offlineTests: {},
  liveE2E: { status: "blocked", reasons: [] },
  blockers: [],
  notes: [],
};

function section(title) {
  console.log(`\n=== ${title} ===`);
}

if (!url || !serviceKey) {
  report.blockers.push("Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY in .env.local");
}

const supabase = url && serviceKey
  ? createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

section("Production safety probe (read-only)");

if (supabase) {
  const { count: portalCount } = await supabase
    .from("member_profiles")
    .select("*", { count: "exact", head: true })
    .eq("portal_access_enabled", true);

  const billing = await supabase.from("membership_billing").select("id").limit(1);
  const webhookEvents = await supabase.from("stripe_webhook_events").select("event_id").limit(1);

  report.productionSafety = {
    portalAccessEnabledCount: portalCount,
    membershipBillingTablePresent: !billing.error,
    stripeWebhookEventsTablePresent: !webhookEvents.error,
    billingError: billing.error?.message ?? null,
    looksLikeProduction: (portalCount ?? 0) >= 10,
    migrations067to071Applied: !billing.error,
  };

  console.log(JSON.stringify(report.productionSafety, null, 2));

  if (report.productionSafety.looksLikeProduction) {
    report.notes.push(
      `Linked project ${projectRef} has ${portalCount} portal members — treating as PRODUCTION. Migrations/deploy must NOT run here.`,
    );
  }

  if (!report.productionSafety.membershipBillingTablePresent) {
    report.notes.push("Billing migrations are NOT applied on the linked project (good for production).");
  }
} else {
  console.log("Skipped — no Supabase credentials");
}

section("Stripe sandbox secrets");

for (const key of requiredStripeEnv) {
  const present = Boolean(process.env[key]?.trim());
  report.stripeSecretsPresent[key] = present;
  if (!present) report.liveE2E.reasons.push(`Missing env ${key}`);
  console.log(`${key}: ${present ? "present" : "MISSING"}`);
}

if (process.env.STRIPE_SECRET_KEY?.startsWith("sk_live")) {
  report.blockers.push("STRIPE_SECRET_KEY looks like live mode (sk_live). Refuse Stage 7 live runs.");
  report.liveE2E.reasons.push("Live-mode Stripe key detected");
}

section("Offline unit/security matrix");

const testFiles = [
  "src/lib/membershipCheckout.test.ts",
  "src/lib/membershipCheckoutReturn.test.ts",
  "src/lib/membershipPlanCatalog.test.ts",
  "src/lib/membershipAdminBilling.test.ts",
  "src/lib/membershipEntitlement.test.ts",
  "src/lib/membershipStripeSync.test.ts",
  "src/lib/inviteMembershipPaymentFlow.test.ts",
  "src/lib/inviteCompletion.test.ts",
  "src/lib/membershipInviteActivation.test.ts",
];

const vitest = spawnSync(
  "npm",
  ["test", "--", "--run", ...testFiles],
  { cwd: root, encoding: "utf8", shell: false },
);
report.offlineTests = {
  exitCode: vitest.status,
  passed: vitest.status === 0,
  summary: (vitest.stdout || "").split("\n").filter((line) => /Test Files|Tests /.test(line)).slice(-4),
};
console.log(report.offlineTests.summary.join("\n") || vitest.stdout?.slice(-500));
if (vitest.status !== 0) {
  report.blockers.push("Offline billing unit tests failed");
  console.error(vitest.stderr?.slice(-1000));
}

section("Live E2E gate");

const sandboxRef = process.env.SUPABASE_SANDBOX_PROJECT_REF?.trim();
const allowLinked = process.env.ELITETEE_ALLOW_LINKED_PROJECT_AS_SANDBOX === "1";

if (!sandboxRef && report.productionSafety.looksLikeProduction && !allowLinked) {
  report.liveE2E.reasons.push(
    "No SUPABASE_SANDBOX_PROJECT_REF configured; linked project looks like production",
  );
}

if (report.liveE2E.reasons.length === 0 && report.blockers.length === 0) {
  report.liveE2E.status = "ready_to_run_manually";
  report.notes.push("Secrets look present — run Checkout E2E against the dedicated sandbox project.");
} else {
  report.liveE2E.status = "blocked";
}

console.log(JSON.stringify(report.liveE2E, null, 2));

section("Hard stops (this script will not)");
console.log("- apply migrations 067–071");
console.log("- deploy create-membership-checkout / stripe-membership-webhook");
console.log("- create production Stripe webhooks or live prices");
console.log("- set founding transition_deadline");
console.log("- revoke portal access");

section("Report");
console.log(JSON.stringify(report, null, 2));

if (report.liveE2E.status === "blocked" || report.blockers.length > 0) {
  process.exitCode = 2;
}
