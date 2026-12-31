import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {dirname,resolve} from 'node:path';
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
const require=createRequire(import.meta.url),app=resolve(dirname(new URL(import.meta.url).pathname),'..');
const bundle=await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import {createPortal} from 'react-dom';import {DriverBiometricGate,DriverBiometricSetting} from './DriverBiometricLock';const root=createRoot(document.getElementById('root'));window.changeAccount=(userId)=>root.render(<DriverBiometricGate userId={userId}>{userId && <main id="private"><input aria-label="Trip draft" defaultValue="trip"/><DriverBiometricSetting language={window.f.language}/>{createPortal(<div id="proof" style={{position:'fixed',inset:0,zIndex:99999}}>Private delivery proof</div>,document.body)}</main>}</DriverBiometricGate>);window.changeAccount('00000000-0000-4000-8000-000000000001');`,resolveDir:resolve(app,'src'),loader:'tsx'},bundle:true,write:false,jsx:'automatic',format:'iife',define:{'import.meta.env.BASE_URL':'"./"'},loader:{'.css':'empty','.webp':'dataurl','.svg':'dataurl'},alias:{react:dirname(require.resolve('react/package.json')),'react-dom':dirname(require.resolve('react-dom/package.json'))},plugins:[{name:'fixtures',setup(api){api.onResolve({filter:/^(?:lucide-react|@capacitor\/(?:core|app)|\.\/supabase)$/},a=>({path:a.path,namespace:'fixture'}));api.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({loader:'js',contents:path==='lucide-react'?`export const Mail=()=>null,LockKeyhole=()=>null,Eye=()=>null,EyeOff=()=>null,Fingerprint=()=>null;`:path.endsWith('supabase')?`export const supabase={auth:{signOut:async()=>{f.events.push('signOut');if(f.signOutError)return {error:new Error('QA sign-out failed')};window.changeAccount(null);return {error:null}},signInWithPassword:async()=>{f.events.push('password');return {error:new Error('QA sign-in failed')}}}}`:path.endsWith('/app')?`export const App={addListener:async(n,fn)=>{f.listener=fn;return {remove:async()=>{}}}}`:`export const Capacitor={isNativePlatform:()=>f.native,getPlatform:()=>'android'};export const registerPlugin=()=>({getStatus:async()=>({...f.status}),unlock:async()=>f.prompt(),setEnabled:async({enabled})=>{await f.prompt();f.status.enabled=enabled;return {...f.status}},forgetAccount:async()=>f.events.push('forgetAccount')});`}));}}]});
const css=readFileSync(resolve(app,'src/auth/driver-auth.css'),'utf8')+'\n'+readFileSync(resolve(app,'src/driver-biometric-lock.css'),'utf8');
const server=createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/fixture.js'?'application/javascript':'text/html');res.end(req.url==='/fixture.js'?bundle.outputFiles[0].text:`<html><head><style>${css}</style></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>`)});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
try{
 for(const language of ['en','om','am']){
  const page=await browser.newPage({viewport:{width:360,height:780}});
  await page.addInitScript(({language})=>{localStorage.setItem('hallo-driver-language',language);window.f={native:true,language,status:{available:true,enabled:false,locked:false},events:[],prompts:0};f.prompt=()=>new Promise((resolve,reject)=>{f.prompts++;f.finish=success=>{if(!success)return reject(Error('cancel'));f.status.locked=false;resolve({...f.status})}});f.emit=active=>{if(!active)f.status.locked=f.status.enabled;f.listener({isActive:active})}}, {language});
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  const toggle=page.getByRole('switch');await toggle.waitFor();
  // The proof portal deliberately outranks the lock; it must still be masked.
  await page.locator('#proof').evaluate(e=>e.style.pointerEvents='none');
  await page.getByRole('textbox').fill('retained trip draft');
  await toggle.click();await page.evaluate(()=>f.finish(true));
  await page.waitForFunction(()=>document.querySelector('[role=switch]').getAttribute('aria-checked')==='true');
  const entry=page.locator('.driver-biometric-screen');
  await page.evaluate(()=>f.emit(false));await entry.waitFor();
  await entry.getByRole('img',{name:'HALLO'}).waitFor();
  assert.equal(await entry.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
  assert.equal(await entry.getByText('App locked',{exact:true}).count(),0);
  assert.equal(await entry.locator('.driver-biometric-unlock').count(),1);
  assert.equal(await entry.locator('.driver-auth input[autocomplete=username]').count(),1);
  assert.equal(await entry.locator('.driver-auth-google:not(.driver-biometric-unlock)').count(),1);
  assert.equal(await page.locator('.driver-auth').count(),1);
  assert(await page.locator('#proof').evaluate(e=>e.inert&&getComputedStyle(e).display==='none'));
  assert(await page.locator('#private').evaluate(e=>!!e.closest('[inert]')));
  await page.evaluate(()=>f.emit(true));const unlock=page.locator('.driver-biometric-unlock');
  await unlock.click();await page.evaluate(()=>f.finish(false));await page.getByRole('alert').waitFor();
  await unlock.click();await page.evaluate(()=>{f.emit(false);f.finish(true)});assert(await entry.isVisible());
  await page.evaluate(()=>{f.status.locked=true;f.emit(true)});
  const beforeUnlock=await page.evaluate(()=>f.prompts);
  await unlock.click();
  // Android can resume the Activity before it delivers the fingerprint result.
  await page.evaluate(()=>{f.emit(true);f.finish(true)});
  await entry.waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>f.prompts),beforeUnlock+1);
  await page.evaluate(()=>f.emit(true));
  await page.getByRole('textbox').waitFor();
  assert.equal(await page.getByRole('textbox').inputValue(),'retained trip draft');assert(await page.locator('#proof').evaluate(e=>!e.inert&&getComputedStyle(e).display!=='none'));
  await toggle.click();await page.evaluate(()=>f.finish(false));assert.equal(await toggle.getAttribute('aria-checked'),'true');
  await page.evaluate(()=>{f.status.locked=true;window.changeAccount('00000000-0000-4000-8000-000000000002')});await entry.waitFor();
  const login=page.locator('.driver-auth');
  await login.evaluate(el=>el.dataset.testOriginalLogin='yes');
  await login.locator('input[type=email]').fill('driver@example.test');
  await login.locator('input[type=password]').fill('synthetic-password');
  await page.evaluate(()=>f.signOutError=true);
  await login.locator('button[type=submit]').click();
  await login.getByText('QA sign-out failed').waitFor();
  assert.deepEqual(await page.evaluate(()=>f.events),['signOut']);
  await page.evaluate(()=>f.signOutError=false);
  await login.locator('button[type=submit]').click();
  await login.getByText('QA sign-in failed').waitFor();
  assert.deepEqual(await page.evaluate(()=>f.events),['signOut','signOut','forgetAccount','password']);
  assert.equal(await login.getAttribute('data-test-original-login'),'yes');
  assert.equal(await login.locator('.driver-biometric-unlock').count(),0);
  await page.close();
 }
 const web=await browser.newPage();await web.addInitScript(()=>window.f={native:false,language:'en'});await web.goto(`http://127.0.0.1:${server.address().port}`);await web.locator('#private').waitFor();assert.equal(await web.getByRole('switch').count(),0);await web.close();
 console.log('PASS: Driver lock, single prompt after Android resume, cancel, background race, portal privacy, draft retention, account isolation, signout ordering, EN/OM/AM and web fallback.');
}finally{await browser.close();await new Promise(r=>server.close(r))}
