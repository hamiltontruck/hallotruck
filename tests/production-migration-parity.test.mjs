import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { verifyProductionMigrationParity } from "../scripts/verify-production-migration-parity.mjs";

const catalogSql = await readFile(new URL("../scripts/production-release-catalog.sql", import.meta.url), "utf8");
const workflow = await readFile(new URL("../.github/workflows/deploy-pages.yml", import.meta.url), "utf8");
const baseline = "20261212183925";
const versions = [
  "20261204201000", "20261204201100", "20261204201200", "20261204203100",
  "20261213173000", "20261213173100", "20261213173200",
];
const productionUrl = "https://febgayjolfrooaqenlje.supabase.co";

function verify({
  required = versions, applied = [baseline, ...versions],
  rows = versions.map((version) => ({ version, missing: [] })),
  databaseUrl = productionUrl, token = "test-token", status = 200, legacyUnrecorded = [],
} = {}) {
  return verifyProductionMigrationParity({
    filenames: [baseline, ...required].map((version) => version + "_fixture.sql"),
    catalogSql, databaseUrl, token, legacyUnrecorded,
    request: async (url, options) => {
      const endpoint = new URL(url);
      assert.equal(endpoint.origin, "https://api.supabase.com");
      assert.equal(options.redirect, "error");
      assert.equal(options.headers.Authorization, "Bearer test-token");
      if (endpoint.pathname.endsWith("/migrations")) {
        assert.equal(options.method, undefined);
        return Response.json(applied.map((version) => ({ version })), { status });
      }
      assert.equal(endpoint.pathname, "/v1/projects/febgayjolfrooaqenlje/database/query/read-only");
      assert.equal(options.method, "POST");
      assert.equal(JSON.parse(options.body).query, catalogSql);
      return Response.json(rows);
    },
  });
}

test("accepts exact migration membership and all active contracts", async () => {
  assert.equal(await verify(), 8);
  assert.equal(await verify({ required: ["20261215090000"], applied: [baseline, "20261215090000"] }), 2);
});

test("a newer marker cannot cover a missing Admin backport", async () => {
  await assert.rejects(verify({
    applied: [baseline, "20261220000000", ...versions.slice(1)],
  }), /Missing migration ledger entries: 20261204201000/);
});

test("historical exceptions are explicit and cannot hide new backdated or contracted releases", async () => {
  const old = "20260822222908";
  const added = "20260901233001";
  assert.equal(await verify({ required: [old], applied: [baseline], legacyUnrecorded: [old] }), 1);
  await assert.rejects(verify({
    required: [old, added], applied: [baseline], legacyUnrecorded: [old],
  }), /Missing migration ledger entries: 20260901233001/);
  await assert.rejects(verify({ legacyUnrecorded: [versions[0]] }), /Invalid historical migration exceptions/);
});

test("an applied ledger cannot cover a mismatched RPC or missing database dependency", async () => {
  const rows = versions.map((version) => ({ version, missing: [] }));
  rows[1].missing.push("reviewed replacement body differs", "missing dependency");
  await assert.rejects(verify({ rows }), /reviewed replacement body differs[\s\S]*missing dependency/);
});

test("a staged release does not require contracts for migrations absent from its checkout", async () => {
  const rows = versions.map((version) => ({ version, missing: [] }));
  rows[6].missing.push("later Admin RPC unavailable");
  assert.equal(await verify({ required: versions.slice(0, 4), rows }), 5);
});

test("rejects missing credentials, a different project, HTTP failure and incomplete contracts", async () => {
  await assert.rejects(verify({ token: "" }), /HALLO_PAGES_SUPABASE_READ_TOKEN/);
  await assert.rejects(verify({ databaseUrl: "https://rmnjhdlbhfcmlvzqtblm.supabase.co" }), /audited production/);
  await assert.rejects(verify({ status: 403 }), /HTTP 403/);
  await assert.rejects(verify({ rows: versions.slice(1).map((version) => ({ version, missing: [] })) }), /incomplete/);
});

test("production credential and publishing steps are restricted to main outside PR runs", () => {
  const [build, deploy] = workflow.split("\n  deploy:\n");
  assert.doesNotMatch(build, /HALLO_PAGES_SUPABASE_READ_TOKEN/);
  assert.match(build, /node --test tests\/production-migration-parity\.test\.mjs/);
  assert.match(deploy, /if: github\.event_name != 'pull_request' && github\.ref == 'refs\/heads\/main'[\s\S]*?environment:\s+name: github-pages[\s\S]*?needs: build/);
  assert.match(deploy, /name: Block deploy when production migrations are behind[\s\S]*?run: node scripts\/verify-production-migration-parity\.mjs\s+env:\s+HALLO_PAGES_SUPABASE_READ_TOKEN: \$\{\{ secrets\.HALLO_PAGES_SUPABASE_READ_TOKEN \}\}/);
  assert.ok(deploy.indexOf("verify-production-migration-parity.mjs") < deploy.indexOf("uses: actions/deploy-pages"));
});
