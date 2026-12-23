import { readdir, readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const productionRef = "febgayjolfrooaqenlje";
const liveLedgerCutover = "20261212183925";
const backportedVersions = new Set([
  "20261204201000", "20261204201100", "20261204201200", "20261204203100",
]);
const contractVersions = new Set([
  ...backportedVersions, "20261213173000", "20261213173100", "20261213173200",
]);

function requireRows(rows, isValid, label) {
  if (!Array.isArray(rows) || rows.length === 0 || !rows.every(isValid)) {
    throw new Error(`Invalid ${label} response from Supabase.`);
  }
  return rows;
}

export async function verifyProductionMigrationParity({
  filenames, catalogSql, token, databaseUrl, legacyUnrecorded = [], request = fetch,
}) {
  if (!token?.trim()) throw new Error("Bind HALLO_PAGES_SUPABASE_READ_TOKEN for the production release gate.");
  if (databaseUrl !== `https://${productionRef}.supabase.co` &&
      databaseUrl !== `https://${productionRef}.supabase.co/`) {
    throw new Error("The Pages build must target the audited production Supabase project.");
  }
  const versions = filenames
    .map((name) => /^(\d{14})_.+\.sql$/.exec(name)?.[1])
    .filter(Boolean);
  const exceptions = new Set(legacyUnrecorded);
  if (!legacyUnrecorded.every((version) => /^\d{14}$/.test(version) &&
      version < liveLedgerCutover && versions.includes(version) && !contractVersions.has(version))) {
    throw new Error("Invalid historical migration exceptions.");
  }
  const required = versions.filter((version) => !exceptions.has(version));
  if (!required.includes(liveLedgerCutover) || new Set(versions).size !== versions.length) {
    throw new Error("Release migration files are incomplete or contain duplicate versions.");
  }

  async function read(path, options = {}) {
    const response = await request(`https://api.supabase.com/v1/projects/${productionRef}/database/${path}`, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`Supabase ${path} verification failed (HTTP ${response.status}).`);
    return response.json();
  }

  const migrations = requireRows(await read("migrations"),
    (row) => row && typeof row.version === "string" && /^\d{14}$/.test(row.version), "migration history");
  const applied = new Set(migrations.map(({ version }) => version));
  const missing = required.filter((version) => !applied.has(version)).sort();
  const catalog = requireRows(await read("query/read-only", {
    method: "POST",
    body: JSON.stringify({ query: catalogSql }),
  }), (row) => row && contractVersions.has(row.version) && Array.isArray(row.missing) &&
    row.missing.every((item) => typeof item === "string"), "release catalog");
  const contracts = new Map(catalog.map((row) => [row.version, row.missing]));
  if (catalog.length !== contractVersions.size || contracts.size !== contractVersions.size) {
    throw new Error("The release catalog returned an incomplete or duplicate set of contracts.");
  }
  const failedContracts = required.flatMap((version) =>
    (contracts.get(version) ?? []).map((item) => `${version} ${item}`));
  if (missing.length || failedContracts.length) {
    throw new Error([
      "Production schema compatibility failed.",
      ...(missing.length ? [`Missing migration ledger entries: ${missing.join(", ")}.`] : []),
      ...failedContracts,
    ].join("\n"));
  }
  return required.length;
}

async function main() {
  const filenames = await readdir(new URL("../supabase/migrations/", import.meta.url));
  const catalogSql = await readFile(new URL("./production-release-catalog.sql", import.meta.url), "utf8");
  const { unrecorded: legacyUnrecorded } = JSON.parse(await readFile(
    new URL("./production-legacy-migration-exceptions.json", import.meta.url), "utf8",
  ));
  const count = await verifyProductionMigrationParity({
    filenames, catalogSql, legacyUnrecorded, token: process.env.HALLO_PAGES_SUPABASE_READ_TOKEN,
    databaseUrl: process.env.VITE_SUPABASE_URL,
  });
  console.log(`Production verified for ${count} required migrations and their active database contracts.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
