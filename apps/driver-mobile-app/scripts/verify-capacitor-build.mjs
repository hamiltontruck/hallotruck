// Distributable APKs must never silently ship the CI example backend.
if (process.env.DRIVER_ANDROID_BUILD === '1') {
  if (process.env.VITE_SUPABASE_URL !== 'https://febgayjolfrooaqenlje.supabase.co') throw new Error('Driver APK requires the production HALLO backend.');
  const key = process.env.VITE_SUPABASE_ANON_KEY || '';
  let publicKey = key.startsWith('sb_publishable_');
  try { publicKey ||= JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role === 'anon'; } catch {}
  if (!publicKey) throw new Error('Driver APK requires a public Supabase key.');
}
import { existsSync, readFileSync } from "node:fs";
import { resolve, sep } from "node:path";

const distDir = resolve("dist");
const indexPath = resolve(distDir, "index.html");

if (!existsSync(indexPath)) {
  throw new Error("Vite build did not create dist/index.html.");
}

const html = readFileSync(indexPath, "utf8");
const assets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
  .map((match) => match[1])
  .filter((asset) => !/^(?:https?:|data:|#)/i.test(asset));

if (assets.length === 0) {
  throw new Error("Built index.html has no local script or stylesheet assets.");
}

for (const asset of assets) {
  if (asset.startsWith("/") || /^[a-z]+:/i.test(asset)) {
    throw new Error(`Capacitor requires relative local assets; found "${asset}".`);
  }

  const assetPath = resolve(distDir, asset);
  if (assetPath !== distDir && !assetPath.startsWith(distDir + sep)) {
    throw new Error(`Built asset escapes the dist directory: "${asset}".`);
  }
  if (!existsSync(assetPath)) {
    throw new Error(`Built asset is missing from dist: "${asset}".`);
  }
}

console.log(`Capacitor build asset check passed (${assets.length} local assets).`);
