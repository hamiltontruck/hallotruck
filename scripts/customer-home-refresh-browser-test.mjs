import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
import {createServer} from 'node:http';
import {readFileSync,mkdirSync} from 'node:fs';
const truckImage='data:image/webp;base64,'+readFileSync('public/vehicles/dry-cargo-truck-10-ton.webp').toString('base64');
const bundle=await build({stdin:{contents:`
import React from 'react';import {createRoot} from 'react-dom/client';import {CustomerHomePage} from './apps/customer-mobile-app/src/CustomerHomePage';
window.actions=[];window.fail=new URLSearchParams(location.search).has('fail');
createRoot(document.getElementById('root')).render(<CustomerHomePage userId="fixture-customer" fullName="Sofi Customer" onBook={()=>window.actions.push('book')} onOrders={()=>window.actions.push('orders')} onTrack={id=>window.actions.push('track:'+id)} onPayments={()=>window.actions.push('payments')} onSaved={()=>window.actions.push('saved')} onSupport={()=>window.actions.push('support')} onOrder={id=>window.actions.push('order:'+id)}/>);
`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic',alias:{react:process.cwd()+'/node_modules/react'},define:{'import.meta.env':'{}'},plugins:[{name:'fixture',setup(b){
b.onResolve({filter:/customer-data\.service$/},()=>({path:'data',namespace:'fixture'}));
b.onResolve({filter:/customer-vehicle-catalog$/},()=>({path:'catalog',namespace:'fixture'}));
b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:path==='catalog'?`export const customerTruckByKey=()=>({image:${JSON.stringify(truckImage)}});`:`
export function formatOrderStatus(v){return v.replaceAll('_',' ')};
export async function loadCustomerMobileData(){await new Promise(r=>setTimeout(r,20));if(window.fail)throw Error('Fixture denied');return {orders:new URLSearchParams(location.search).has('empty')?[]:[...Array.from({length:3},(_,i)=>({id:'done-'+i,tracking_id:'DONE-'+i,status:'delivered',pickup_address:'Addis',dropoff_address:'Adama',created_at:'2026-11-28T00:00:00Z'})),{id:'active-trip',tracking_id:'HT-ACTIVE',status:'in_transit',pickup_address:'Addis Ababa',dropoff_address:'Dire Dawa',created_at:'2026-11-25T00:00:00Z'}]}};`}));
}}]});
const css=['styles.css','customer-booking-responsive.css','auth-language-compact.css','customer-final-ui.css','customer-android-responsive.css','customer-home-refresh.css'].map(p=>{try{return readFileSync('apps/customer-mobile-app/src/'+p,'utf8')}catch{return ''}}).join('\n');
const server=createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/fixture.js'?'application/javascript':'text/html');res.end(req.url==='/fixture.js'?bundle.outputFiles[0].text:`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><div class="customer-final-stage" id="root"></div><script src="/fixture.js"></script>`)});
await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
try{
 browser=await chromium.launch({executablePath:process.env.CHROME_BIN||(process.env.CI?'/usr/bin/google-chrome':'/usr/bin/chromium'),args:['--no-sandbox']});
 mkdirSync('verification/customer-home',{recursive:true});
 for(const language of ['en','om','am'])for(const width of [320,390,430,768]){
  const page=await browser.newPage({viewport:{width,height:900}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(lang=>localStorage.setItem('hallo-customer-language',lang),language);
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  try { await page.locator('.customer-home-current').waitFor({timeout:5000}); } catch(e) { console.error({language,width,errors,body:(await page.locator('body').innerText()).slice(0,1500)}); throw e; }
  assert.match(await page.locator('.customer-home-current').textContent(),/HT-ACTIVE/,'Active trip must survive newer delivered orders');
  await page.locator('.customer-home-track').click();
  assert.equal((await page.evaluate(()=>window.actions)).at(-1),'track:active-trip','Track opens this exact order');
  await page.locator('.customer-final-book-hero').click();
  assert.equal((await page.evaluate(()=>window.actions)).at(-1),'book');
  assert.equal(await page.locator('.customer-final-quick-grid button').count(),4);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${language}/${width}: overflow`);
  assert(await page.locator('.customer-final-quick-grid button').evaluateAll(nodes=>nodes.every(n=>n.getBoundingClientRect().height>=44)));
  assert.deepEqual(errors,[]);
  if(width===390 && language==='en'){
    for(const action of ['orders','payments','saved']){const index=['orders','payments','saved'].indexOf(action)+1;await page.locator('.customer-final-quick-grid button').nth(index).click();assert.equal((await page.evaluate(()=>window.actions)).at(-1),action);}
    await page.locator('.customer-home-support').click();assert.equal((await page.evaluate(()=>window.actions)).at(-1),'support');
    await page.locator('.customer-home-current footer button').first().click();assert.equal((await page.evaluate(()=>window.actions)).at(-1),'order:active-trip');
    await page.evaluate(()=>{document.querySelector('.customer-final-stage').scrollTop=0;window.scrollTo(0,0)});
  }
  if(width===390)await page.screenshot({path:`verification/customer-home/${language}-390.png`,fullPage:true});
  await page.close();
 }
 const page=await browser.newPage({viewport:{width:390,height:844}});
 await page.addInitScript(()=>localStorage.setItem('hallo-customer-language','en'));
 await page.goto(`http://127.0.0.1:${server.address().port}?fail`);
 await page.getByRole('alert').waitFor();
 assert.equal(await page.getByText('No orders yet',{exact:true}).count(),0,'Read failure must not become empty account');
 await page.evaluate(()=>{window.fail=false});await page.getByRole('button',{name:'Retry',exact:true}).click();await page.locator('.customer-home-current').waitFor();
 await page.goto(`http://127.0.0.1:${server.address().port}?empty`);await page.getByText('No orders yet',{exact:true}).waitFor();assert.equal(await page.locator('.customer-home-current').count(),0);
 console.log('PASS Customer Home: 3 languages × 4 widths, older active order, exact tracking target, booking, error retry, empty state and touch targets');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
