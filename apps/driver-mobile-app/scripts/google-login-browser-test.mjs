import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {dirname,resolve} from 'node:path';
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
const require=createRequire(import.meta.url),app=resolve(dirname(new URL(import.meta.url).pathname),'..');
const result=await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import {Login} from './auth';import {DriverAccess} from './onboarding';const root=createRoot(document.getElementById('root'));window.showDriver=()=>root.render(<DriverAccess session={{user:{id:'00000000-0000-4000-8000-000000000001',email:'driver@example.test',user_metadata:{}}}}><div id="approved-driver">Approved Driver workspace</div></DriverAccess>);root.render(<Login/>);`,resolveDir:resolve(app,'src'),loader:'tsx'},bundle:true,write:false,jsx:'automatic',format:'iife',define:{'import.meta.env.BASE_URL':'"./"'},loader:{'.css':'empty','.webp':'dataurl','.svg':'dataurl'},alias:{react:dirname(require.resolve('react/package.json')),'react-dom':dirname(require.resolve('react-dom/package.json'))},plugins:[{name:'fixtures',setup(api){api.onResolve({filter:/^(?:lucide-react|@capacitor\/core|\.\/supabase)$/},a=>({path:a.path,namespace:'fixture'}));api.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({loader:'tsx',contents:path==='lucide-react'?`import React from 'react';export const Mail=()=>null,LockKeyhole=()=>null,Eye=()=>null,EyeOff=()=>null,Fingerprint=()=>null;`:path==='@capacitor/core'?`export const Capacitor={isNativePlatform:()=>f.native,getPlatform:()=>'android'};export const registerPlugin=()=>({signIn:async(options)=>{f.events.push('native');f.nonce=options.nonce;if(f.cancel)throw {code:'GOOGLE_SIGN_IN_CANCELLED'};return {idToken:'synthetic'};}});`:`export const supabase={auth:{signInWithIdToken:async(options)=>{f.events.push('idToken');f.authRequest=options;return {error:f.reject?new Error('invalid audience'):null}},signInWithOAuth:async()=>{f.events.push('webOAuth');return {data:{url:null},error:new Error('web OAuth fixture')}}},from:(table)=>{const q={select:()=>q,eq:()=>q,order:()=>q,maybeSingle:async()=>({data:table==='profiles'?f.profile:null,error:null}),then:(resolve)=>Promise.resolve({data:[],error:null}).then(resolve)};return q}};`}));}}]});
const server=createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/fixture.js'?'application/javascript':'text/html');res.end(req.url==='/fixture.js'?result.outputFiles[0].text:'<div id="root"></div><script src="/fixture.js"></script>')});await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
try{
 for(const scenario of ['cancel','reject','approved','customer','suspended','pending','missing','web']){
  const page=await browser.newPage();await page.addInitScript(({scenario})=>{localStorage.setItem('hallo-driver-language','en');window.f={native:scenario!=='web',cancel:scenario==='cancel',reject:scenario==='reject',events:[],profile:scenario==='missing'?null:{role:scenario==='customer'?'customer':'driver',driver_status:['suspended','pending'].includes(scenario)?scenario:'approved'}}},{scenario});await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.locator('.driver-auth-google').click();await page.waitForFunction(()=>!document.querySelector('.driver-auth-google').disabled);
  const events=await page.evaluate(()=>f.events);
  assert.deepEqual(events,scenario==='web'?['webOAuth']:scenario==='cancel'?['native']:['native','idToken']);
  assert.equal(new URL(page.url()).hostname,'127.0.0.1','Native login must not navigate externally');
  if(scenario==='cancel')assert.equal(await page.getByRole('alert').count(),0);
  else if(scenario==='reject')await page.getByRole('alert').filter({hasText:'invalid audience'}).waitFor();
  else if(scenario!=='web'){
   assert.match(await page.evaluate(()=>f.nonce),/^[a-f0-9]{64}$/);
   await page.evaluate(()=>window.showDriver());
   if(scenario==='approved')await page.locator('#approved-driver').waitFor();
   else {await page.waitForFunction(()=>!document.body.textContent.includes('Loading driver account'));assert.equal(await page.locator('#approved-driver').count(),0,scenario+' must not access Driver workspace');}
  }
  await page.close();
 }
 console.log('PASS: actual Driver Google button uses native credentials; cancel/rejection fail closed; web OAuth preserved; actual DriverAccess accepts approved Driver and denies customer/suspended/pending/missing profiles.');
}finally{await browser.close();await new Promise(r=>server.close(r))}
