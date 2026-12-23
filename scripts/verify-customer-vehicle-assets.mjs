import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const source = new URL('../public/vehicles/', import.meta.url);
const output = new URL('../apps/customer-mobile-app/dist/vehicles/', import.meta.url);
const images = readdirSync(source).filter(name => /\.(webp|jpe?g|png)$/i.test(name));
assert(images.length > 0, 'Shared vehicle catalog must not be empty');
for (const name of images) {
  const checksum = location => createHash('sha256').update(readFileSync(location)).digest('hex');
  assert.equal(checksum(new URL(name, output)), checksum(new URL(name, source)), `${name} must be included intact in the standalone Customer build`);
}
console.log(`PASS standalone Customer vehicle assets: ${images.length} image files packaged intact`);
