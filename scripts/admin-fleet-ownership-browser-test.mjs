import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
const bundle = await build({ stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
import React from 'react';import {createRoot} from 'react-dom/client';
import {SmartLogistics} from './src/pages/SmartLogistics';
import {MemoryRouter} from 'react-router-dom';
import {AdminFleetMaintenance} from './src/pages/AdminFleetMaintenance';
const trucks=[{id:'h',plate_number:'HALLO-123',vehicle_type:'Isuzu 5 Ton',capacity_tons:5,status:'available',partner_id:null},{id:'p',plate_number:'PARTNER-456',vehicle_type:'Trailer',capacity_tons:45,status:'available',partner_id:'partner',partner_name:'Partner Logistics Company'}];
const vehicles=trucks.map(t=>({...t,vehicle_id:t.id,ownership_type:t.partner_id?'partner':'owner_operator',partner_vehicle_id:t.partner_id?'pv':null,assigned_driver_id:null,assigned_driver_name:null,branch_id:null,branch_name:null,active_trip_id:null,current_odometer_km:null,insurance_expiry:null,license_expiry:null,roadworthiness_expiry:null,health_status:'healthy',maintenance_status:'clear',dispatch_ready:true,gps_provider:null,gps_external_id:null,has_truck_record:true}));
const fixture={vehicles,records:[],branches:[],audit:[],drivers:[],summary:{total:2,available:2,assigned:0,on_trip:0,maintenance:0,suspended:0,inactive:0,expiry_alerts:0,service_alerts:0,dispatch_ready:2}};
createRoot(document.getElementById('root')).render(<><div data-groups><MemoryRouter initialEntries={["/admin?section=Fleet%20%26%20drivers"]}><SmartLogistics fixture={{metrics:{totalOrders:0,activeOrders:0,deliveredOrders:0,availableTrucks:2,totalCustomers:0,revenueEtb:0},trucks,orders:[],customers:[],payments:[],drivers:[],deliveryProofs:[]}}/></MemoryRouter></div><AdminFleetMaintenance fixture={fixture}/></>);
` }, bundle:true, write:false, format:'iife', jsx:'automatic', loader:{'.css':'empty'}, define:{'import.meta.env':'{}'}, plugins:[{name:'fixture',setup(b){b.onResolve({filter:/supabase\.client$/},()=>({path:'fixture',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const supabase={};'}));}}] });
const cssName=readdirSync('dist/assets').find(n=>/^index-.*\.css$/.test(n));
const css=readFileSync(`dist/assets/${cssName}`,'utf8');
const server=createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/fixture.js'?'application/javascript':'text/html');res.end(req.url==='/fixture.js'?bundle.outputFiles[0].text:`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><div id="root"></div><script src="/fixture.js"></script>`)});
await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
try {
 browser=await chromium.launch({executablePath:process.env.CHROME_BIN||(process.env.CI?'/usr/bin/google-chrome':'/usr/bin/chromium'),args:['--no-sandbox']});
 for(const width of [320,390,768,1280]){
  const page=await browser.newPage({viewport:{width,height:900}});const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(`http://127.0.0.1:${server.address().port}`);
  const groups=page.locator('[data-groups]');
  assert.match(await groups.getByRole('region',{name:'HALLO fleet',exact:true}).textContent(),/HALLO-123/);
  assert.doesNotMatch(await groups.getByRole('region',{name:'HALLO fleet',exact:true}).textContent(),/PARTNER-456/);
  assert.match(await groups.getByRole('region',{name:'Partner fleet',exact:true}).textContent(),/Partner Logistics Company/);
  const center=page.getByTestId('fleet-enterprise-page');const cards=center.getByTestId('fleet-vehicle-card');await cards.first().waitFor();assert.equal(await cards.count(),2);
  const origin=center.getByRole('group',{name:'Fleet origin'});
  await origin.getByRole('button',{name:'Partner fleet (1)',exact:true}).click();assert.equal(await cards.count(),1);assert.match(await cards.textContent(),/PARTNER-456/);assert.equal(await origin.getByRole('button',{name:'Partner fleet (1)',exact:true}).getAttribute('aria-pressed'),'true');
  await origin.getByRole('button',{name:'HALLO fleet (1)',exact:true}).click();assert.equal(await cards.count(),1);assert.match(await cards.textContent(),/HALLO-123/);
  await center.getByRole('textbox',{name:'Search fleet'}).fill('PARTNER-456');assert.equal(await cards.count(),0,'Search and ownership filters intersect');
  await origin.getByRole('button',{name:'All fleets (2)',exact:true}).click();assert.equal(await cards.count(),1);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`No horizontal overflow at ${width}px`);assert.deepEqual(errors,[]);await page.close();
 }
 console.log('PASS Admin fleet ownership: separated groups and Partner names, canonical owner filters, combined search and mobile widths 320/390/768/1280');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
