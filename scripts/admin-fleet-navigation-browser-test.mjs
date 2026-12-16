import assert from 'node:assert/strict';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const bundle = await build({ stdin: { contents: `
import React from 'react'; import { createRoot } from 'react-dom/client';
import { AdminOnlineDriversMap } from './src/components/admin/AdminOnlineDriversMap';
const orders = [1,2,3].map(n => ({id:'order'+n,driver_id:'driver'+n,truck_id:'truck'+n,status:'in_transit',tracking_id:'HT-2026-TEST'+n}));
const trucks = [1,2,3].map(n => ({id:'truck'+n,plate_number:n===1?'3-44641':'AA-00'+n}));
const drivers = [1,2,3].map(n => ({id:'driver'+n,full_name:'Driver '+n}));
const root = createRoot(document.getElementById('root'));
window.updateFleet = (longitude=39, lost=false) => root.render(<AdminOnlineDriversMap orders={window.idle?[]:window.conflict?[...orders,{...orders[0],id:"conflict",driver_id:"other-driver"}]:orders} trucks={trucks} drivers={window.idle?[]:drivers} hardwarePositions={lost?[]:[1,2].map(n=>({truck_id:'truck'+n,plate_number:trucks[n-1].plate_number,source:'traccar',recorded_at:new Date().toISOString(),status:'LIVE',location:{longitude:longitude+n-1,latitude:9,speed_kmh:55,heading:90}}))}/>);
window.updateFleet();
`, resolveDir: process.cwd(), loader: 'tsx' }, loader: { '.css': 'empty' }, bundle: true, write: false, format: 'iife', jsx: 'automatic', define: { 'import.meta.env': '{"VITE_MAPTILER_KEY":"fixture"}' }, plugins: [{ name: 'fixtures', setup(b) {
  b.onResolve({filter:/supabase\.client$/},()=>({path:'supabase',namespace:'fixture'}));
  b.onResolve({filter:/^maplibre-gl$/},()=>({path:'map',namespace:'fixture'}));
  b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({loader:'js',contents:path==='supabase'?`
export const supabase={async rpc(){return {data:[]}},from(){const q={select(){return q},order(){return Promise.resolve({data:[]})},not(){return Promise.resolve({data:[]})}};return q}};
`:`
class Map { constructor(options){this.zoom=10;this.cameras=[];this.fits=0;this.handlers={};this.container=options.container;window.fixtureMap=this}addControl(){}resize(){}on(name,fn){(this.handlers[name]??=[]).push(fn);return this}emit(name,event){for(const fn of this.handlers[name]??[])fn(event)}getZoom(){return this.zoom}easeTo(camera){this.cameras.push(camera);this.zoom=camera.zoom;this.emit('movestart',{});}fitBounds(){this.fits++;this.zoom=12}stop(){this.stopped=true}remove(){} }
class Marker {constructor({element}){this.element=element}setLngLat(coords){this.coords=coords;return this}getLngLat(){return {lng:this.coords[0],lat:this.coords[1]}}setPopup(popup){this.popup=popup;return this}getPopup(){return this.popup}getElement(){return this.element}addTo(map){map.container.appendChild(this.element);return this}remove(){this.element.remove()}}
class Popup {setDOMContent(content){this.content=content;return this}}
class LngLatBounds {extend(){return this}}
export default {Map,Marker,Popup,LngLatBounds,NavigationControl:class {}};
` }));
}}] });
const cssPath = readdirSync('dist/assets').find(name => name.endsWith('.css'));
assert.ok(cssPath, 'Run npm run build before browser QA');
const css = readFileSync(`dist/assets/${cssPath}`, 'utf8');
const server = http.createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end(`<meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><div id="root"></div><script>${bundle.outputFiles[0].text}</script>`)});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try {
 const executablePath=[process.env.CHROME_BIN,'/usr/bin/google-chrome','/usr/bin/chromium'].filter(Boolean).find(path=>spawnSync(path,['--version'],{encoding:'utf8'}).status===0);
 assert.ok(executablePath,'Install Chrome or set CHROME_BIN');
 browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 const page=await browser.newPage({viewport:{width:320,height:844}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`http://127.0.0.1:${server.address().port}`);
 await page.getByText('2 LIVE',{exact:true}).waitFor();
 const search=page.getByRole('searchbox',{name:'Find a vehicle'});
 await search.fill('3 44641');
 await page.locator('#fleet-search-results button').click();
 await page.getByRole('status').filter({hasText:'Following'}).waitFor();
 assert.equal(await page.evaluate(()=>window.fixtureMap.cameras.at(-1).zoom),14,'selection restores street zoom');
 const fits=await page.evaluate(()=>window.fixtureMap.fits);
 await page.evaluate(()=>window.updateFleet(39.1));
 await page.waitForFunction(()=>window.fixtureMap.cameras.at(-1).center[0]===39.1);
 assert.equal(await page.evaluate(()=>window.fixtureMap.cameras.at(-1).zoom),14);
 assert.equal(await page.evaluate(()=>window.fixtureMap.fits),fits);
 await page.evaluate(()=>{window.fixtureMap.zoom=17;window.fixtureMap.emit('zoomstart',{originalEvent:{type:'wheel'}})});
 await page.getByRole('status').filter({hasText:'Follow paused'}).waitFor();
 const cameras=await page.evaluate(()=>window.fixtureMap.cameras.length);
 await page.evaluate(()=>window.updateFleet(39.2));
 await page.waitForTimeout(100);
 assert.equal(await page.evaluate(()=>window.fixtureMap.cameras.length),cameras,'paused camera remains unchanged');
 await page.getByRole('button',{name:'Recenter',exact:true}).click();
 assert.equal(await page.evaluate(()=>window.fixtureMap.cameras.at(-1).center[0]),39.2);
 assert.equal(await page.evaluate(()=>window.fixtureMap.cameras.at(-1).zoom),17);
 await page.getByRole('button',{name:'Follow',exact:true}).click();
 await page.evaluate(()=>window.updateFleet(39.3));
 await page.waitForFunction(()=>window.fixtureMap.cameras.at(-1).center[0]===39.3);
 await search.fill('ht2026test2');
 await page.locator('#fleet-search-results button').click();
 await page.getByRole('status').filter({hasText:'Following'}).waitFor();
 assert.equal(await page.evaluate(()=>window.fixtureMap.cameras.at(-1).center[0]),40.3,'tracking number selects second truck');
 await page.evaluate(()=>window.updateFleet(39,true));
 await page.getByRole('status').filter({hasText:'GPS unavailable'}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Recenter',exact:true}).isDisabled(),true);
 await search.fill('HT-2026-TEST3');
 await page.locator('#fleet-search-results button').click();
 await page.getByRole('status').filter({hasText:'GPS unavailable'}).waitFor();
 await search.fill('not-found');
 await page.getByText('No matching plate or active trip tracking number.').waitFor();
 await page.evaluate(()=>window.updateFleet(39));
 await page.getByRole('button',{name:'Show all',exact:true}).click();
 assert.equal(await page.getByRole('button',{name:'Recenter',exact:true}).count(),0);
 await page.getByRole('button',{name:'Select 3-44641',exact:true}).click();
 await page.getByRole('status').filter({hasText:'Following'}).waitFor();
 for(const width of [320,390,412]){
  await page.setViewportSize({width,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`no horizontal overflow at ${width}px`);
 }
 await page.evaluate(()=>{window.idle=true;window.updateFleet(39.4)});
 await page.getByText('2 LIVE',{exact:true}).waitFor();
 assert.equal(await page.getByText('0 AVAILABLE',{exact:true}).count(),1,'Vehicle GPS does not invent driver availability');
 await search.fill('3 44641');await page.locator('#fleet-search-results button').click();
 await page.getByRole('status').filter({hasText:'Following'}).waitFor();
 assert.equal(await page.evaluate(()=>window.fixtureMap.cameras.at(-1).center[0]),39.4,'Unassigned vehicle remains searchable and locatable');
 await page.getByRole('button',{name:'Select 3-44641',exact:true}).waitFor();
 await page.evaluate(()=>{window.idle=false;window.conflict=true;window.updateFleet(39.5)});
 await search.fill('3 44641');await page.locator('#fleet-search-results button').click();
 await page.getByText(/Assignment needs review/).first().waitFor();
 assert.equal(await page.getByText('0 AVAILABLE',{exact:true}).count(),1,'Conflicting assignments never assert driver availability');
 await page.evaluate(()=>{window.idle=true;window.conflict=false;window.updateFleet(39.6)});
 await search.fill('3 44641');await page.locator('#fleet-search-results button').click();
 await page.clock.install();
 await page.clock.fastForward(125000);
 await page.getByRole('status').filter({hasText:'Follow paused'}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Follow',exact:true}).isDisabled(),true,'aging GPS pauses follow');
 assert.deepEqual(errors,[]);
 console.log('PASS mobile fleet UI: plate/trip search, selection, moving follow, gesture pause, preserved zoom, recenter, missing GPS, Show all, marker selection, freshness aging and 320/390/412px layout (mocked GPS/map API)');
} finally { await browser?.close();await new Promise(resolve=>server.close(resolve)); }
