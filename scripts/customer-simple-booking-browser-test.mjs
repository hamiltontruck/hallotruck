import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
import {createServer} from 'node:http';
import {readFileSync,mkdirSync} from 'node:fs';
const renderer=`
class Map {constructor({container}){this.container=container;this.sources={};container.style.background='repeating-linear-gradient(20deg,#e8eff0,#e8eff0 35px,#f6f8f8 36px,#f6f8f8 39px)';container.innerHTML='<small style="display:block;padding:16px;color:#64748b">Map rendering fixture</small>';}addControl(){}on(event,cb){if(event==='load')queueMicrotask(cb);return this}getContainer(){return this.container}resize(){}fitBounds(){}getSource(id){return this.sources[id]}addSource(id,{data}){window.fixtureRoute=data.geometry.coordinates;this.sources[id]={setData(value){window.fixtureRoute=value.geometry.coordinates}}}addLayer(){}getLayer(){return null}removeLayer(){}removeSource(){}remove(){}}
class Marker{setLngLat(){return this}addTo(){return this}on(){return this}remove(){}}
class Bounds{extend(){return this}}
export default {Map,Marker,LngLatBounds:Bounds,NavigationControl:class{},AttributionControl:class{}};
`;
const output=await build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{CustomerBookingJourney}from'./apps/customer-mobile-app/src/CustomerBookingJourney';
const pickup={label:'Adama',coordinates:[39.27,8.54]},dropoff={label:'Hirna',coordinates:[41.1,9.2]};
function Fixture(){const[truck,setTruck]=useState('');return <><div className="customer-booking-layer"><CustomerBookingJourney userId="fixture" pickup={pickup.label} dropoff={dropoff.label} pickupPlace={pickup} dropoffPlace={dropoff} selectedTruck={truck} routePreview={{distance_km:240,duration_minutes:240,route_coordinates:[pickup.coordinates,dropoff.coordinates]}} routeLoading={false} routeError="" onTruckChange={setTruck} onPickupChange={()=>{}} onDropoffChange={()=>{}} onPickupSelect={()=>{}} onDropoffSelect={()=>{}} onSwap={()=>{}} onReset={()=>{}} onClose={()=>{}} onCreated={()=>{}} onViewOrder={()=>{}}/></div><nav className="customer-final-bottom-nav customer-four-nav" aria-label="Fixture navigation">{["Home","Book","Orders","Profile"].map(label=><button key={label}>{label}</button>)}</nav></>};createRoot(document.getElementById('root')).render(<Fixture/>);
`},bundle:true,write:false,format:'iife',jsx:'automatic',loader:{'.css':'empty'},alias:{react:process.cwd()+'/node_modules/react'},define:{'import.meta.env':JSON.stringify({BASE_URL:'/customer-mobile/'})},plugins:[{name:'providers',setup(b){
b.onResolve({filter:/^maplibre-gl$/},()=>({path:'map',namespace:'fixture'}));
b.onResolve({filter:/customer-quote\.service$/},()=>({path:'quote',namespace:'fixture'}));
b.onResolve({filter:/customer-order\.service-v2$/},()=>({path:'order',namespace:'fixture'}));
b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:path==='map'?renderer:path==='order'?`export async function createCustomerMobileOrder(){throw Error('Unexpected write')}`:`export const isHalloOperatingCoordinate=()=>true;export async function reverseCustomerPlace(){return {label:'Adama',coordinates:[39.27,8.54]}};export async function searchCustomerPlaces(){return []};export async function loadCustomerQuotePreview(){return {total_quote_etb:1000}};`}));
}}]});
const css=['styles.css','customer-booking-responsive.css','customer-final-ui.css','booking-map.css','customer-android-responsive.css','customer-home-refresh.css','customer-simple-booking.css','customer-smart-places.css'].map(p=>readFileSync('apps/customer-mobile-app/src/'+p,'utf8')).join('\n');
const server=createServer((req,res)=>{if(req.url.startsWith('/vehicles/')){try{res.setHeader('Content-Type',req.url.endsWith('.jpg')?'image/jpeg':'image/webp');return res.end(readFileSync('public'+req.url));}catch{res.statusCode=404;return res.end();}}res.setHeader('Content-Type',req.url==='/fixture.js'?'application/javascript':'text/html');res.end(req.url==='/fixture.js'?output.outputFiles[0].text:`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><div class="phone-stage customer-final-stage" id="root"></div><script src="/fixture.js"></script>`)});
await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
try{browser=await chromium.launch({executablePath:process.env.CHROME_BIN||(process.env.CI?'/usr/bin/google-chrome':'/usr/bin/chromium'),args:['--no-sandbox']});mkdirSync('verification/simple-booking',{recursive:true});
 for(const language of ['en','om','am'])for(const [width,height] of [[320,600],[390,844],[430,900]]){
  const page=await browser.newPage({viewport:{width,height}});const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.addInitScript(lang=>localStorage.setItem('hallo-customer-language',lang),language);await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.waitForFunction(()=>window.fixtureRoute?.length===2);
  assert.deepEqual(await page.evaluate(()=>window.fixtureRoute),[[39.27,8.54],[41.1,9.2]]);
  await page.locator('.real-start-sheet button').scrollIntoViewIfNeeded();
  const card=await page.locator('.real-route-card').boundingBox(),map=await page.locator('.booking-map-canvas').boundingBox(),cta=await page.locator('.real-start-sheet button').boundingBox();
  const nav=await page.getByRole('navigation',{name:'Fixture navigation'}).boundingBox();assert(cta.y+cta.height<=nav.y,'Continue must clear four-tab navigation');
  assert(card.y>map.y+60,`${language}/${width}: route fields must sit below map`);assert(cta.y>=card.y+card.height,`${language}/${width}: Continue must not cover route fields`);
  const controls=await page.locator('.portal-map-actions button').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().y));assert(Math.max(...controls)-Math.min(...controls)<2,'Map controls should remain a compact row');
  assert.match(await page.locator('.real-route-summary').textContent(),/240.*km/);
  if(width===390)await page.screenshot({path:`verification/simple-booking/${language}-route.png`});
  await page.locator('.real-start-sheet button').click();
  const button=page.locator('.customer-final-truck-action button');assert(await button.isDisabled());
  const first=page.locator('.customer-final-truck-row').first();
  const title=await page.locator('.customer-final-booking-header').boundingBox(),firstCard=await first.boundingBox();
  assert(title.height<=62 && firstCard.y-title.y-title.height<=24,'Truck header should be one compact blue bar directly above cards');
  assert(!(await page.locator('.customer-final-step-body--truck>.customer-final-step-help').isVisible()),'Truck picker should omit extra help row');
  await first.click();assert.equal(await first.getAttribute('aria-pressed'),'true');assert(!(await button.isDisabled()));
  const image=await first.locator('.customer-final-truck-image').boundingBox(),caption=await first.locator('strong').boundingBox();assert(caption.y>=image.y+image.height-2,'Truck name must be below the image');
  const last=page.locator('.customer-final-truck-row').last();await last.scrollIntoViewIfNeeded();const row=await last.boundingBox(),action=await button.boundingBox();assert(row.y+row.height<=action.y+1,'Last card must clear Continue');await first.scrollIntoViewIfNeeded();
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(width===390)await page.screenshot({path:`verification/simple-booking/${language}-trucks.png`});
  await button.click();const weight=page.locator('.customer-final-weight-row input');assert.equal(await weight.inputValue(),'3','Use configured pickup capacity, not the reference image number');assert.equal(await weight.getAttribute('readonly'),'');const note=page.locator('.customer-final-field textarea').first();await note.fill('Fragile glass - keep upright');await page.locator('.customer-final-step-body > .customer-final-primary').click();await page.locator('.customer-final-price-card').waitFor();await page.locator('.customer-final-step-body > .customer-final-primary').click();const acceptance=page.locator('.customer-final-terms input');await acceptance.waitFor();assert.equal(await acceptance.isChecked(),false);await page.locator('.customer-information-links > button').first().click();await page.getByRole('dialog').waitFor({state:'visible'});assert.equal(await acceptance.isChecked(),false,'Reading terms must not accept them');await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'hidden'});assert.equal(await acceptance.isChecked(),false);await acceptance.check();await page.locator('.customer-information-links > button').nth(1).click();await page.getByRole('dialog').waitFor({state:'visible'});await page.keyboard.press('Escape');assert.equal(await acceptance.isChecked(),true,'Closing privacy must preserve explicit acceptance');await page.locator('.customer-final-booking-header > button').click();await page.locator('.customer-final-booking-header > button').click();assert.equal(await page.locator('.customer-final-field textarea').first().inputValue(),'Fragile glass - keep upright','Reading terms must preserve real booking notes');assert.deepEqual(errors,[]);await page.close();
 }
 console.log('PASS simple booking: real route component/geometry, 3 languages × 3 viewports, image cards, explicit selection, fixed CTA clearance and unchanged capacity');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
