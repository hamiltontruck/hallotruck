import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";

const url = "https://rmnjhdlbhfcmlvzqtblm.supabase.co";
assert.equal(process.env.HALLO_QA_SUPABASE_URL, url, "Only the HALLO GPS QA project is authorized");
const key = process.env.HALLO_QA_SUPABASE_PUBLISHABLE_KEY;
assert.ok(key?.startsWith("sb_publishable_"), "Bind the staging publishable key");
const roles = [
  ["ADMIN", "admin", true], ["CEO", "ceo", true], ["SUSPENDED_ADMIN", "admin", false],
  ["CUSTOMER", "customer", false], ["DRIVER", "driver", false], ["PARTNER", "partner", false],
];
for (const [account] of roles) {
  for (const field of ["EMAIL", "PASSWORD"]) {
    assert.ok(process.env[`HALLO_QA_${account}_${field}`], `Missing binding HALLO_QA_${account}_${field}`);
  }
}
const client = () => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const collection = (connection) => connection.rpc("admin_payment_collection_page", {
  p_page: 1, p_filter: "all", p_search: "admin-hosted-authorization-check",
});
const anon = await collection(client());
assert.equal(anon.error?.code, "42501", "Anonymous must have no execute permission on the installed RPC");
for (const [account, role, authorized] of roles) {
  const connection = client();
  const { data, error } = await connection.auth.signInWithPassword({
    email: process.env[`HALLO_QA_${account}_EMAIL`],
    password: process.env[`HALLO_QA_${account}_PASSWORD`],
  });
  assert.ok(!error && data.user && data.session, `${account} staged sign-in failed`);
  const { data: profile, error: profileError } = await connection.from("profiles")
    .select("role,driver_status").eq("id", data.user.id).single();
  assert.ok(!profileError && profile, `${account} profile lookup failed`);
  assert.equal(profile.role, role);
  if (account === "SUSPENDED_ADMIN") assert.equal(profile.driver_status, "suspended");
  const probe = await collection(connection);
  if (authorized) assert.ok(!probe.error && Array.isArray(probe.data?.rows), `${account} denied access to collection`);
  else assert.equal(probe.error?.code, "42501", `${account} must be denied collection access`);
  console.log(`PASS hosted Auth and Payment Collection RPC for ${account}`);
}
