import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const require = createRequire(import.meta.url);
const app = resolve(dirname(new URL(import.meta.url).pathname), '..');
const root = resolve(app, '../..');
const output = resolve(root, 'artifacts/shipper-tracking-biometric');
mkdirSync(output, { recursive: true });
const css = ['styles.css', 'customer-tracking-v4.css', 'customer-final-ui.css', 'customer-android-responsive.css', 'customer-biometric-lock.css', 'customer-smart-places.css']
  .map(file => readFileSync(resolve(app, 'src', file), 'utf8')).join('\n');
const mocks = {
  'customer-tracking.service': `export const loadCustomerTrackingData=async()=>({orders:[{id:'order',tracking_id:'HT-fixture',status:'in_transit',pickup_address:'Dire Dawa',dropoff_address:'Jimma'}],assignments:[{order_id:'order',driver_name:'Assigned Driver',driver_phone:'0911000000',plate_number:'3-44641'}],liveTrips:[]});export const subscribeCustomerTracking=async()=>()=>{};`,
  'CustomerTrackingMap': `import React from 'react'; export function CustomerTrackingMap(){return <div className="customer-track-v4"><div className="customer-track-v4__map"/><div className="customer-track-v4__last-update">Last GPS update</div></div>}`,
  'CustomerAssignmentCard': `import React from 'react'; export function CustomerAssignmentCard(){return <section className="customer-v4-assignment" style={{minHeight:180}}>Assigned driver and truck</section>}`,
  'customer-driver-chat.service': `export const openCustomerDriverChat=async()=> 'thread';export const loadCustomerDriverChatMessages=async()=>window.__fixture.messages;export const markCustomerDriverChatRead=async()=>{};export const watchCustomerDriverChat=async()=>()=>{};export const sendCustomerDriverChatMessage=async(u,t,body)=>{window.__fixture.messages.push({id:'message',sender_id:u,body,created_at:new Date().toISOString()});};`,
  'customer-language': `export const useCustomerLanguage=()=>({language:window.__fixture.language});`,
  'customer-supabase': `export const customerSupabase={auth:{signOut:async()=>{window.__fixture.events.push('signOut');return {error:null}}}};`,
};
const bundle = await build({
  stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {CustomerTrackingPage} from './CustomerTrackingPage';import {CustomerBiometricGate,CustomerBiometricSetting} from './CustomerBiometricLock';
    const id='00000000-0000-4000-8000-000000000001';
    const tracking=<div className="customer-app-shell customer-final-shell"><div className="phone-stage customer-final-stage"><CustomerTrackingPage userId={id} onHome={()=>{}} onOrders={()=>{}}/><nav className="customer-final-bottom-nav customer-four-nav"><button>Home</button><button>Book</button><button>Orders</button><button>Profile</button></nav></div></div>;
    const root=createRoot(document.getElementById('root'));window.__changeAccount=(userId)=>root.render(<CustomerBiometricGate userId={userId}><main id="private-account"><h1>Customer account</h1><input aria-label="Draft" defaultValue="retained draft"/><CustomerBiometricSetting/></main></CustomerBiometricGate>);if(location.search.includes('lock'))window.__changeAccount(id);else root.render(tracking);`, resolveDir: resolve(app, 'src'), loader: 'tsx' },
  bundle: true, write: false, format: 'iife', jsx: 'automatic', loader: {'.css':'empty'},
  alias: { react: dirname(require.resolve('react/package.json')), 'react-dom': dirname(require.resolve('react-dom/package.json')) },
  plugins: [{name:'fixtures',setup(api){
    api.onResolve({filter:/.*/},args=>{
      const key=args.path.split('/').at(-1);
      if(mocks[key])return {path:key,namespace:'fixture'};
      if(args.path==='@capacitor/core'||args.path==='@capacitor/app')return {path:args.path,namespace:'fixture'};
    });
    api.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({loader:'tsx',resolveDir:root,contents:mocks[path]??(path.endsWith('/app')?
      `export const App={addListener:async(n,fn)=>{window.__fixture.listener=fn;return {remove:async()=>{}}}};`:
      `export const Capacitor={isNativePlatform:()=>window.__fixture.native,getPlatform:()=>window.__fixture.native?'android':'web'};export const registerPlugin=()=>({getStatus:async()=>{if(window.__fixture.blockStatus)await new Promise(resolve=>window.__fixture.releaseStatus=resolve);return {...window.__fixture.status}},unlock:async()=>window.__fixture.prompt(),setEnabled:async({enabled})=>{await window.__fixture.prompt();window.__fixture.status.enabled=enabled;return {...window.__fixture.status}},forgetAccount:async()=>{window.__fixture.events.push('forgetAccount')}});`)}));
  }}],
});
const server=createServer((req,res)=>{
  res.setHeader('Content-Type',req.url.startsWith('/fixture.js')?'application/javascript':'text/html');
  res.end(req.url.startsWith('/fixture.js')?bundle.outputFiles[0].text:`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><div id="root"></div><script src="/fixture.js"></script>`);
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const origin=`http://127.0.0.1:${server.address().port}`;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
async function fixture(page, options={}) {
  await page.addInitScript(({native,enabled,language})=>{
    const f=window.__fixture={native,language,status:{available:true,enabled,locked:enabled},messages:[],events:[],prompts:0,listener:null};
    f.prompt=()=>{f.prompts++;return new Promise((resolve,reject)=>{f.finish=(success)=>{if(!success)return reject(new Error('cancelled'));f.status.locked=false;resolve({...f.status})}})};
    f.emit=async(active)=>{if(!active)f.status.locked=f.status.enabled;f.listener?.({isActive:active})};
  }, {native:options.native??true,enabled:options.enabled??false,language:options.language??'en'});
}
try {
  for(const width of [320,360,390,430]){
    const page=await browser.newPage({viewport:{width,height:780},isMobile:true,hasTouch:true});await fixture(page);
    await page.goto(origin);
    const contact=page.locator('.customer-track-contact');await contact.waitFor();
    await page.locator('.customer-track-page').evaluate(el=>{el.scrollTop=el.scrollHeight});
    const nav=await page.locator('nav').boundingBox();
    for(const button of [contact.locator('a'),contact.locator('button')]){
      const bounds=await button.boundingBox();assert(bounds.y+bounds.height<=nav.y,`Contact hidden below nav at ${width}`);
    }
    assert.equal(await contact.locator('a').getAttribute('href'),'tel:0911000000');
    await contact.locator('button').tap();await page.getByRole('dialog').waitFor();
    const composer=page.getByRole('textbox',{name:'Message driver'});
    const notCovered=locator=>locator.evaluate(el=>{const r=el.getBoundingClientRect();const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return hit===el||el.contains(hit)});
    await page.screenshot({path:resolve(output,`chat-open-${width}.png`)});
    assert(await notCovered(composer),`Composer covered by navigation at ${width}px`);
    await page.setViewportSize({width,height:420});
    await page.getByRole('textbox',{name:'Message driver'}).fill('Trip update');
    const input=await page.getByRole('textbox',{name:'Message driver'}).boundingBox();assert(input.y>=0&&input.y+input.height<=420);
    assert(await notCovered(composer),`Keyboard composer covered at ${width}px`);
    assert(await notCovered(page.getByRole('button',{name:'Send',exact:true})),`Send covered at ${width}px`);
    await page.getByRole('button',{name:'Send',exact:true}).tap();await page.getByText('Trip update',{exact:true}).waitFor();
    await page.screenshot({path:resolve(output,`chat-${width}.png`)});await page.close();
  }
  for(const language of ['en','om','am']){
    const page=await browser.newPage({viewport:{width:360,height:780}});await fixture(page,{language});await page.goto(origin+'?lock');
    const toggle=page.getByRole('switch');await toggle.waitFor();assert.equal(await toggle.getAttribute('aria-checked'),'false');
    await page.getByRole('textbox',{name:'Draft'}).fill('booking draft');await toggle.click();
    assert.equal(await toggle.getAttribute('aria-checked'),'false');await page.evaluate(()=>window.__fixture.finish(true));
    await page.waitForFunction(()=>document.querySelector('[role=switch]').getAttribute('aria-checked')==='true');
    await page.evaluate(()=>window.__fixture.emit(false));await page.getByRole('dialog').waitFor();
    assert(await page.locator('#private-account').evaluate(el=>el.closest('[inert]')!==null));
    await page.evaluate(()=>window.__fixture.emit(true));
    await page.screenshot({path:resolve(output,`fingerprint-locked-${language}.png`)});
    const unlock=page.locator('.customer-biometric-unlock');await unlock.click();await page.evaluate(()=>window.__fixture.finish(false));
    await page.getByRole('alert').waitFor();assert(await page.getByRole('dialog').isVisible());
    await unlock.click();await page.evaluate(()=>window.__fixture.emit(false));await page.evaluate(()=>window.__fixture.finish(true));
    assert(await page.getByRole('dialog').isVisible(),'Stale success must not unlock background app');
    await page.evaluate(()=>{window.__fixture.status.locked=true;window.__fixture.emit(true)});
    await unlock.click();await page.evaluate(()=>window.__fixture.finish(true));await page.getByRole('dialog').waitFor({state:'detached'});
    assert.equal(await page.getByRole('textbox',{name:'Draft'}).inputValue(),'booking draft');
    await page.screenshot({path:resolve(output,`fingerprint-${language}.png`)});
    await page.evaluate(()=>window.__fixture.emit(false));await page.locator('.customer-biometric-signout').click();
    await page.waitForFunction(()=>window.__fixture.events.length===2);
    assert.deepEqual(await page.evaluate(()=>window.__fixture.events),['signOut','forgetAccount']);await page.close();
  }
  const cold=await browser.newPage({viewport:{width:360,height:780}});await fixture(cold,{enabled:true});await cold.goto(origin+'?lock');
  await cold.getByRole('dialog').waitFor();assert(await cold.locator('#private-account').evaluate(el=>el.closest('[inert]')!==null));
  assert.equal(await cold.getByRole('textbox',{name:'Draft'}).count(),0,'Cold start must hide account from accessibility');
  await cold.locator('.customer-biometric-unlock').click();await cold.evaluate(()=>window.__fixture.finish(true));
  await cold.getByRole('dialog').waitFor({state:'detached'});
  await cold.getByRole('switch').click();await cold.evaluate(()=>window.__fixture.finish(false));await cold.getByRole('alert').waitFor();
  assert.equal(await cold.getByRole('switch').getAttribute('aria-checked'),'true','Cancelled OFF must stay enabled');
  await cold.getByRole('switch').click();await cold.evaluate(()=>window.__fixture.finish(true));
  await cold.waitForFunction(()=>document.querySelector('[role=switch]').getAttribute('aria-checked')==='false');
  await cold.evaluate(()=>window.__fixture.emit(false));assert.equal(await cold.getByRole('dialog').count(),0,'Disabled lock must not block the app');await cold.close();
  const swap=await browser.newPage();await fixture(swap);await swap.goto(origin+'?lock');await swap.getByRole('textbox',{name:'Draft'}).waitFor();
  await swap.evaluate(()=>{window.__fixture.blockStatus=true;window.__changeAccount('00000000-0000-4000-8000-000000000002')});
  await swap.getByRole('dialog').waitFor();assert.equal(await swap.getByRole('textbox',{name:'Draft'}).count(),0,'A different account must not inherit unlocked UI');
  await swap.waitForFunction(()=>typeof window.__fixture.releaseStatus==='function');
  await swap.evaluate(()=>{window.__fixture.status={enabled:true,available:true,locked:true};window.__fixture.releaseStatus()});
  assert(await swap.getByRole('dialog').isVisible());await swap.close();
  const web=await browser.newPage();await fixture(web,{native:false,enabled:true});await web.goto(origin+'?lock');
  await web.getByRole('heading',{name:'Customer account'}).waitFor();assert.equal(await web.getByRole('switch').count(),0);assert.equal(await web.getByRole('dialog').count(),0);await web.close();
  console.log('PASS: tracking Call/Chat above nav at 320/360/390/430px; chat composer/send with reduced viewport; biometric opt-in, cancellation, stale success, draft retention, sign-out ordering and unchanged web in EN/OM/AM. Native biometric services are mocked.');
} finally { await browser.close();server.close(); }
