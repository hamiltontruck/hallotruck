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
import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{CustomerBookingMap,fitBookingMapToPoints}from'./apps/customer-mobile-app/src/CustomerBookingMap';
window.testPadding=()=>[72,150,330].every(height=>{let valid=false;fitBookingMapToPoints({resize(){},getContainer(){return {clientWidth:320,clientHeight:height}},fitBounds(_bounds,{padding}){valid=padding.top+padding.bottom<height && padding.left+padding.right<320}},[[39,8],[41,9]],0);return valid});
function Fixture(){const[text,setText]=useState('');const[place,setPlace]=useState(null);return <div className="customer-final-booking-shell"><header className="customer-final-booking-header"><button type="button" aria-label="Back">‹</button><h1>New shipment</h1><span>1/5</span></header><div className="customer-final-route-step"><CustomerBookingMap pickup="Hirna, West Harerghe, Ethiopia" pickupPlace={{label:'Hirna, West Harerghe, Ethiopia',coordinates:[41,9]}} dropoff={text} dropoffPlace={place} routePreview={null} routeLoading={false} routeError="" vehicleDisplayName="Pickup" onPickupChange={()=>{}} onDropoffChange={v=>{setText(v);setPlace(null);window.currentPlace=null}} onPickupSelect={()=>{}} onDropoffSelect={v=>{setText(v.label);setPlace(v);window.selected=v;window.currentPlace=v}} onSwap={()=>{}} onReset={()=>{}} onBook={()=>{}}/></div></div>};createRoot(document.getElementById('root')).render(<Fixture/>);
`},bundle:true,write:false,format:'iife',jsx:'automatic',loader:{'.css':'empty'},alias:{react:process.cwd()+'/node_modules/react'},define:{'import.meta.env':JSON.stringify({BASE_URL:'/'})},plugins:[{name:'providers',setup(b){b.onResolve({filter:/^maplibre-gl$/},()=>({path:'map',namespace:'fixture'}));b.onResolve({filter:/customer-quote\.service$/},()=>({path:'quote',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:path==='map'?renderer:`export const isHalloOperatingCoordinate=()=>true;export async function reverseCustomerPlace(){return null};export async function searchCustomerPlaces(query){await new Promise(r=>setTimeout(r,query==='slow'?500:20));return [{label:query==='slow'?'Stale old result':'Mojo, Oromia, Ethiopia',coordinates:[39.12,8.58],name:'Mojo',context:'Oromia, Ethiopia',kind:'locality',providerId:'place.mojo'},{label:'MOJO , Oromia , Ethiopia',coordinates:[39.12,8.58],kind:'locality',providerId:'alias.mojo'},{label:'Mojo station, Ethiopia',coordinates:[39.13,8.58]}]};`}));}}]});
const css=['styles.css','customer-booking-responsive.css','customer-final-ui.css','booking-map.css','customer-android-responsive.css','customer-simple-booking.css','customer-smart-places.css'].map(p=>readFileSync('apps/customer-mobile-app/src/'+p,'utf8')).join('\n');
const server=createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/fixture.js'?'application/javascript':'text/html');res.end(req.url==='/fixture.js'?output.outputFiles[0].text:`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><div class="phone-stage customer-final-stage" id="root"></div><script src="/fixture.js"></script>`)});
await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
try{browser=await chromium.launch({executablePath:process.env.CHROME_BIN||(process.env.CI?'/usr/bin/google-chrome':'/usr/bin/chromium'),args:['--no-sandbox']});mkdirSync('verification/booking-keyboard',{recursive:true});
for(const language of ['en','om','am'])for(const width of [320,390,430]){
 const page=await browser.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true});const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.addInitScript(lang=>localStorage.setItem('hallo-customer-language',lang),language);await page.goto(`http://127.0.0.1:${server.address().port}`);
 assert(await page.evaluate(()=>window.testPadding()),'Route padding must fit the compact map while searching');
 const input=page.locator('.booking-place-field input').nth(1);await input.fill('mojo');
 await page.setViewportSize({width,height:330});
 await page.evaluate(()=>{document.documentElement.style.setProperty('--customer-app-height','330px');window.visualViewport.dispatchEvent(new Event('resize'));});
 const option=page.getByRole('option',{name:/Mojo.*Oromia.*Ethiopia/});await option.waitFor();await page.waitForTimeout(100);
 assert.equal(await page.getByRole('option').count(),2,'Duplicate city suggestions must be removed');
 const header=await page.locator('.customer-final-booking-header').boundingBox();
 const map=await page.locator('.booking-map-canvas').boundingBox();
 assert(header.y>=0,'Focused place must not scroll the booking header out of view');
 assert(map.y>=header.y+header.height-1 && map.height>=48,`A map strip must remain below the header while typing: ${JSON.stringify({header,map})}`);
 assert.equal(await page.evaluate(()=>document.scrollingElement.scrollTop),0,'Place focus must not pan the document');
 const list=await page.getByRole('listbox').boundingBox();assert(list.y+list.height<=330,`Search list must stay above the keyboard: ${JSON.stringify({list,header,map,input:await input.boundingBox()})}`);
 const inputBounds=await input.boundingBox();assert(inputBounds.y>=map.y+map.height,'Focused input must not hide behind the map');
 const bounds=await option.boundingBox();assert(bounds.y>=0 && bounds.y+bounds.height<=330,`${language}: result outside visible app: ${JSON.stringify(bounds)}`);
 assert(await option.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}),'Result must be tappable');await page.screenshot({path:`verification/booking-keyboard/${language}-${width}-search.png`,clip:{x:0,y:0,width,height:330}});
 await option.tap();assert.equal(await input.inputValue(),'Mojo');assert.deepEqual(await page.evaluate(()=>window.selected.coordinates),[39.12,8.58]);assert.equal(await page.getByRole('listbox').count(),0);
 assert.match(await page.locator('.customer-place-selected-detail').last().textContent(),/8.5800, 39.1200/);
 await page.locator('.booking-place-field').nth(1).locator('.customer-place-clear').tap();assert.equal(await input.inputValue(),'');assert.equal(await page.evaluate(()=>window.currentPlace),null);
 await input.fill('slow');await page.waitForTimeout(330);await input.fill('mojo');await option.waitFor();await page.waitForTimeout(550);assert.equal(await page.getByText('Stale old result',{exact:true}).count(),0);
 await page.setViewportSize({width,height:844});await page.evaluate(()=>document.documentElement.style.setProperty('--customer-app-height','844px'));await page.locator('h1').tap();assert.equal(await page.getByRole('listbox').count(),0);assert.deepEqual(errors,[]);await page.close();
}
console.log('PASS booking keyboard: stable header/map, no document pan, 3 languages, 330px visible viewport, tappable results, coordinates, stale-response rejection and blur cleanup');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
