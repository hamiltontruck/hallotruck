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

if (process.env.CUSTOMER_ANDROID_BUILD === '1') {
  for (const key of ['VITE_SUPABASE_URL','VITE_SUPABASE_ANON_KEY']) {
    if (!process.env[key]?.trim()) throw new Error(`Android runtime configuration is missing ${key}`);
  }
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  if (key.startsWith('sb_secret_')) throw new Error('A secret API key cannot be packaged in Android.');
  if (key.startsWith('eyJ') && JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role !== 'anon') throw new Error('Android requires a public anon/publishable key.');
  if (new URL(process.env.VITE_SUPABASE_URL).hostname !== 'febgayjolfrooaqenlje.supabase.co') throw new Error('Customer APK must use the HALLO production project.');
}
