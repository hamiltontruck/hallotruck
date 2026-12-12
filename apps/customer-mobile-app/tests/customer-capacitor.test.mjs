import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transformSync} from 'esbuild';
import test from 'node:test';
const source=readFileSync(new URL('../src/native/auth-callback.ts',import.meta.url),'utf8');
const js=transformSync(source,{loader:'ts',format:'esm'}).code;
const {nativeAuthCode,nativeAuthRelayTarget,isNativeAuthRelay,customerNativeAuthRedirect}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
const callback='https://hamiltontruck.github.io/hallotruck/customer-mobile/?native_auth=1';
test('PKCE handoff has a fixed Android destination and preserves only the code',()=>{
 const target=nativeAuthRelayTarget(new URL(callback+'&code=example-code&redirect=https://attacker.invalid/#access_token=secret'));
 assert.equal(target,'com.hallotruck.customer://auth/callback?code=example-code');
 assert.equal(nativeAuthCode(target),'example-code');
});
test('foreign origins, paths and missing native marker cannot forward authorization',()=>{
 for(const url of ['https://attacker.invalid/?native_auth=1&code=x','https://hamiltontruck.github.io/other/?native_auth=1&code=x','https://hamiltontruck.github.io/hallotruck/customer-mobile/?code=x']){
  assert.equal(isNativeAuthRelay(new URL(url)),false);assert.equal(nativeAuthRelayTarget(new URL(url)),null);
 }
});
test('only the exact native callback accepts bounded PKCE codes',()=>{
 for(const value of ['https://auth/callback?code=x','com.hallotruck.customer://other/callback?code=x','com.hallotruck.customer://auth/other?code=x','not a URL','com.hallotruck.customer://auth/callback?code='+'x'.repeat(4097)])assert.equal(nativeAuthCode(value),null);
 assert.equal(nativeAuthRelayTarget(new URL(callback+'#access_token=secret')),null);
 assert.equal(nativeAuthRelayTarget(new URL(callback+'&error=access_denied')),'com.hallotruck.customer://auth/callback?error=oauth_failed');
});

test('preview and production apps have independent fixed OAuth callbacks',()=>{
 const preview=customerNativeAuthRedirect('com.hallotruck.customer.preview');
 assert.equal(preview,callback.replace('native_auth=1','native_auth=preview'));
 const target=nativeAuthRelayTarget(new URL(preview+'&code=preview-code'));
 assert.equal(target,'com.hallotruck.customer.preview://auth/callback?code=preview-code');
 assert.equal(nativeAuthCode(target),'preview-code');
 assert.equal(customerNativeAuthRedirect('com.hallotruck.customer'),callback);
 assert.equal(nativeAuthRelayTarget(new URL(callback.replace('native_auth=1','native_auth=attacker')+'&code=x')),null);
});
