#!/usr/bin/env node
/**
 * Read-only sandbox schema vs migration-history reconciliation.
 * Never writes SQL, never records migration history, never targets production.
 *
 * Usage: node scripts/qa-sandbox-schema-reconcile.mjs
 */
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const SANDBOX_REF = "zbjcdegqqtbgrnfbwbmf";
const PROD_REF = "nbacvtscjhdvwggbecbz";

function sqlQuery(sql) {
  const out = execFileSync(
    "npx",
    ["--yes", "supabase", "db", "query", `--remote=${SANDBOX_REF}`, "--read-only", "-o", "json", sql],
    { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  const start = out.indexOf("{");
  if (start < 0) throw new Error("No JSON returned from sandbox query");
  return JSON.parse(out.slice(start));
}

function historyHas(rows, version) {
  return rows.some((row) => row.version === version);
}

const history = sqlQuery(`
  select version, name
  from supabase_migrations.schema_migrations
  where version >= '067'
  order by version;
`).rows;

const objects = sqlQuery(`
  select
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='get_own_membership_billing_summary') as has_073,
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='get_membership_invite_by_token' and pg_get_functiondef(p.oid) like '%pricing_tier%') as has_074,
    exists(select 1 from pg_indexes where schemaname='public' and indexname='introduction_requests_one_pending_per_pair') as has_078_index,
    to_regclass('public.member_blocks') is not null as has_member_blocks,
    to_regclass('public.content_reports') is not null as has_content_reports,
    exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='admin_safety_alerts' and pg_catalog.array_to_string(c.relacl, ',') like '%service_role=rw%') as has_082_grants,
    exists(select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='membership_applications' and t.tgname='membership_applications_sanitize_public_insert') as has_083_trigger,
    exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='membership_applications' and pg_catalog.array_to_string(c.relacl, ',') like '%anon=a%') as has_anon_application_insert;
`).rows[0];

if (SANDBOX_REF === PROD_REF) {
  throw new Error("Sandbox ref unexpectedly equals production");
}

const checks = [
  ["073 history missing, SQL present", !historyHas(history, "073") && objects.has_073],
  ["074 history missing, SQL present", !historyHas(history, "074") && objects.has_074],
  ["078 history missing", !historyHas(history, "078")],
  ["078 pair-wide pending index present", objects.has_078_index],
  ["079-081 history present", ["079", "080", "081"].every((version) => historyHas(history, version))],
  ["safety tables present", objects.has_member_blocks && objects.has_content_reports],
  ["082 history missing, service_role grants present", !historyHas(history, "082") && objects.has_082_grants],
  ["083 history missing, sanitizer trigger present", !historyHas(history, "083") && objects.has_083_trigger],
  ["anon can insert membership applications", objects.has_anon_application_insert],
];

console.log("=== Sandbox schema reconciliation (read-only) ===");
console.log(`target=${SANDBOX_REF}`);
console.log("history:", history.map((row) => row.version).join(", "));
let failed = 0;
for (const [name, pass] of checks) {
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}`);
  if (!pass) failed += 1;
}
console.log(`\n=== SUMMARY ${checks.length - failed} passed / ${failed} failed ===`);
if (failed) process.exitCode = 1;
