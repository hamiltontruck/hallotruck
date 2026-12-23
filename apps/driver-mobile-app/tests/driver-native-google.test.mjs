import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformSync, build } from 'esbuild';

const source = readFileSync(new URL('../src/native/google-native-sign-in.ts', import.meta.url), 'utf8');
const js = transformSync(source, { loader: 'ts', format: 'esm' }).code;
const { signInWithNativeGoogle, nativeGoogleWasCancelled } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
const hex = bytes => Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');

test('native Google exchanges an ID token with the original nonce, never a client secret', async () => {
  let nativeRequest, authRequest;
  await signInWithNativeGoogle({ auth: { signInWithIdToken: async args => { authRequest = args; return { error: null }; } } }, {
    signIn: async args => { nativeRequest = args; return { idToken: 'synthetic-identity-token' }; },
  });
  assert.deepEqual(Object.keys(nativeRequest), ['nonce']);
  assert.match(nativeRequest.nonce, /^[0-9a-f]{64}$/);
  assert.match(authRequest.nonce, /^[0-9a-f]{64}$/);
  assert.equal(nativeRequest.nonce, hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(authRequest.nonce))));
  assert.deepEqual(authRequest, { provider: 'google', token: 'synthetic-identity-token', nonce: authRequest.nonce });
  assert.notEqual(nativeRequest.nonce, authRequest.nonce);
});

test('each sign-in attempt uses a fresh nonce', async () => {
  const nonces = [];
  const client = { auth: { signInWithIdToken: async () => ({ error: null }) } };
  const native = { signIn: async ({nonce}) => { nonces.push(nonce); return { idToken: 'synthetic' }; } };
  await signInWithNativeGoogle(client, native); await signInWithNativeGoogle(client, native);
  assert.notEqual(nonces[0], nonces[1]);
});

test('cancellation is preserved and no Supabase session is attempted', async () => {
  const cancelled = { code: 'GOOGLE_SIGN_IN_CANCELLED' };
  let calls = 0;
  await assert.rejects(signInWithNativeGoogle({ auth: { signInWithIdToken: async () => { calls++; } } }, {
    signIn: async () => { throw cancelled; },
  }), error => error === cancelled);
  assert.equal(calls, 0);
  assert.equal(nativeGoogleWasCancelled(cancelled), true);
  for (const value of [null, undefined, 'cancelled', {}, {code:'GOOGLE_SIGN_IN_UNAVAILABLE'}]) assert.equal(nativeGoogleWasCancelled(value), false);
});

test('missing identity tokens do not call Supabase', async () => {
  let calls = 0;
  await assert.rejects(signInWithNativeGoogle({ auth: { signInWithIdToken: async () => { calls++; } } }, {
    signIn: async () => ({ idToken: '' }),
  }), /identity token/);
  assert.equal(calls, 0);
});

test('Supabase rejects invalid Google credentials instead of completing login', async () => {
  const error = new Error('invalid audience');
  await assert.rejects(signInWithNativeGoogle({ auth: { signInWithIdToken: async () => ({ error }) } }, {
    signIn: async () => ({ idToken: 'synthetic-invalid' }),
  }), error);
});

const bundled = await build({
  entryPoints: [new URL('../src/native/driver-native.ts', import.meta.url).pathname],
  bundle: true, write: false, platform: 'node', format: 'esm',
  plugins: [{ name: 'native-runtime-fixture', setup(api) {
    api.onResolve({ filter: /^@capacitor\/(core|app|browser|geolocation)$/ }, args => ({path:args.path,namespace:'fixture'}));
    api.onLoad({ filter: /.*/, namespace: 'fixture' }, ({path}) => ({loader:'js', contents:
      path.endsWith('/core') ? `export const Capacitor={isNativePlatform:()=>globalThis.__googleFixture.native,getPlatform:()=>globalThis.__googleFixture.platform}; export const registerPlugin=()=>({signIn:options=>globalThis.__googleFixture.signIn(options)});`
      : path.endsWith('/browser') ? `export const Browser={open:()=>{throw new Error('Unexpected browser open')},close:async()=>{}};`
      : path.endsWith('/app') ? `export const App={};` : `export const Geolocation={};`
    }));
  }}],
});
const { openDriverNativeGoogleSignIn } = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'));
test('web retains its existing OAuth route while Android completes without any browser', async () => {
  let calls=0;
  globalThis.__googleFixture={native:false,platform:'web',signIn:async()=>{calls++;return {idToken:'synthetic'};}};
  const client={auth:{signInWithIdToken:async()=>({error:null})}};
  assert.equal(await openDriverNativeGoogleSignIn(client),false); assert.equal(calls,0);
  globalThis.__googleFixture.native=true;globalThis.__googleFixture.platform='android';
  assert.equal(await openDriverNativeGoogleSignIn(client),true);assert.equal(calls,1);
  globalThis.__googleFixture.platform='ios';
  await assert.rejects(openDriverNativeGoogleSignIn(client),/Android/);assert.equal(calls,1);
  delete globalThis.__googleFixture;
});
