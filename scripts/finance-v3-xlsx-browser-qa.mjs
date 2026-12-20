import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdir,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from 'playwright-core';
import {buildFinanceV3Xlsx} from '../src/utils/finance-v3-xlsx.ts';

const root=process.cwd(),out=path.resolve(process.env.FINANCE_QA_OUTPUT||'verification/finance-v3-xlsx');
const work=path.join(root,'.finance-xlsx-download-qa'),port=4196,base=`http://127.0.0.1:${port}/hallotruck/`;
await mkdir(out,{recursive:true});await mkdir(work,{recursive:true});
const timestamp=new Date().toISOString();
const model=`
const names=['English QA Driver','Fayyisaa Qorannoo','አበበ የሙከራ አሽከርካሪ'];
const pickup=['Addis Ababa & <depot>','Adaamaa, Itoophiyaa','ሐዋሳ, ኢትዮጵያ'];
const dropoff=['Dire Dawa','Finfinnee, Itoophiyaa','ሂርና, ኢትዮጵያ'];
const events=['released','held_escrow','initiated','refunded','failed'];
const now=new URL(location.href).searchParams.has('historical')?'2020-01-01T00:00:00Z':${JSON.stringify(timestamp)};
const profiles=names.map((full_name,i)=>({id:'d'+i,full_name,role:'driver',phone:'000000000'+i,email:'driver'+i+'@example.invalid'}));
const orders=Array.from({length:5000},(_,i)=>({id:'o'+i,tracking_id:'HT-XLSX-QA-'+String(i+1).padStart(5,'0'),customer_id:'c1',customer_name:'Synthetic QA Customer',driver_id:'d'+i%3,truck_id:'t'+i%4,plate_number:['00-OR 063439','0007-AA','አአ-00123',null][i%4],pickup_address:pickup[i%3],dropoff_address:dropoff[i%3],vehicle_type:'Dry Cargo',price_etb:1000+i+.25,status:'delivered',payment_status:events[i%5],created_at:now}));
const payments=orders.map((o,i)=>({id:'p'+i,order_id:o.id,provider:i%2?'telebirr':'cbe',provider_ref:String(i+1).padStart(12,'0'),amount_etb:o.price_etb,event:events[i%5],created_at:now,reviewed_at:now}));
const fixture={profiles,orders,payments,deposits:[],commissionCharges:[],commissionPayments:[],confirmations:[],corrections:[]};
`;
const entry=path.join(work,'entry.mjs'),bundle=path.join(root,'dist','finance-xlsx-download-qa.js'),html=path.join(root,'dist','finance-xlsx-download-qa.html');
await writeFile(entry,`import React from 'react';import{createRoot}from'react-dom/client';import{AdminFinanceDashboardV3}from${JSON.stringify(path.join(root,'src/pages/AdminFinanceDashboardV3.tsx'))};import{LanguageProvider}from${JSON.stringify(path.join(root,'src/i18n/LanguageProvider.tsx'))};${model}\nconst q=new URL(location.href).searchParams;localStorage.setItem('hallo_language',q.get('lang')||'en');localStorage.setItem('hallo_extended_language',q.get('lang')||'en');createRoot(document.getElementById('root')).render(React.createElement(LanguageProvider,null,React.createElement(AdminFinanceDashboardV3,q.has('remote')?{}:{fixture})));`);
const built=spawnSync(path.join(root,'node_modules/.bin/esbuild'),[entry,'--bundle','--format=esm','--platform=browser','--target=chrome120',`--outfile=${bundle}`,'--define:import.meta.env.VITE_SUPABASE_URL="https://hallo-audit.invalid"','--define:import.meta.env.VITE_SUPABASE_ANON_KEY="ci-anon-key"','--define:import.meta.env.VITE_MAPTILER_KEY=""'],{encoding:'utf8'});assert.equal(built.status,0,built.stderr);
const css=(await readdir(path.join(root,'dist/assets'))).find(n=>/^index-.*\.css$/.test(n));assert.ok(css);
await writeFile(html,`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="./assets/${css}"></head><body><div id="root"></div><script type="module" src="./finance-xlsx-download-qa.js"></script></body></html>`);
const server=spawn(path.join(root,'node_modules/.bin/vite'),['preview','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:'ignore'});
let browser;const results=[],samples=[];
const source=(index)=>({tracking_id:'HT-XLSX-QA-'+String(index+1).padStart(5,'0'),provider:index%2?'telebirr':'cbe',provider_ref:String(index+1).padStart(12,'0'),event:['released','held_escrow','initiated','refunded','failed'][index%5],amount_etb:1000+index+.25,plate_number:['00-OR 063439','0007-AA','አአ-00123',null][index%4],driver_name:['English QA Driver','Fayyisaa Qorannoo','አበበ የሙከራ አሽከርካሪ'][index%3],pickup_address:['Addis Ababa & <depot>','Adaamaa, Itoophiyaa','ሐዋሳ, ኢትዮጵያ'][index%3],dropoff_address:['Dire Dawa','Finfinnee, Itoophiyaa','ሂርና, ኢትዮጵያ'][index%3],created_at:timestamp});
const indices=Array.from({length:5000},(_,i)=>i);
async function ready(page,count,first){await page.waitForFunction(({count,first})=>{const a=[...document.querySelectorAll('article')];return a.length===count&&(!first||a[0]?.textContent.includes(first));},{count,first});await page.getByRole('button',{name:'Excel page',exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Excel page',exact:true}).isEnabled(),true);}
async function download(page,name,button,expected){
 const wait=page.waitForEvent('download');await page.getByRole('button',{name:button,exact:true}).click();const d=await wait;assert.equal(d.suggestedFilename(),button==='Excel page'?'hallo-finance-v3-page.xlsx':'hallo-finance-v3-page.csv');assert.equal(await d.failure(),null);const file=path.join(out,name);await d.saveAs(file);
 const metadata=await page.evaluate(()=>window.__downloadMetadata.at(-1));assert.equal(metadata.type,button==='Excel page'?'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'text/csv;charset=utf-8');
 const bytes=await readFile(file);if(button==='Excel page')assert.equal(bytes.readUInt32LE(0),0x04034b50);
 const articles=await page.locator('article').allTextContents();assert.equal(articles.length,expected.length);
 for(let i=0;i<expected.length;i++){for(const text of [expected[i].tracking_id,expected[i].driver_name,expected[i].provider_ref,expected[i].pickup_address,expected[i].dropoff_address,expected[i].event.replaceAll('_',' ')])assert.ok(articles[i].includes(text),`${name} displayed row ${i}: ${text}`);}
 if(button==='Excel page')assert.deepEqual(await page.locator('[data-finance-plate]').evaluateAll(elements=>elements.map(e=>e.getAttribute('data-finance-plate'))),expected.map(r=>r.plate_number||''));
 const times=await page.locator('article time').allTextContents();const formatted=await page.evaluate(t=>new Date(t).toLocaleString(),expected[0]?.created_at||timestamp);assert.ok(times.every(t=>t===formatted));
 samples.push({file:name,type:metadata.type,expected,displayedRows:articles.length,domAmounts:await page.locator('article strong').allTextContents(),timestamp:formatted});results.push({test:name,status:'PASS',rows:expected.length});
}
try{
 for(let i=0;i<100;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 const chrome=process.env.CHROME_BIN||['google-chrome','chromium'].map(c=>spawnSync('which',[c],{encoding:'utf8'})).find(r=>r.status===0)?.stdout.trim();assert.ok(chrome);browser=await chromium.launch({executablePath:chrome,args:['--no-sandbox','--disable-dev-shm-usage']});
 const page=await browser.newPage({viewport:{width:390,height:900},timezoneId:'Africa/Addis_Ababa',locale:'en-US',acceptDownloads:true});
 let remotePlateMode=false;const plateReads=[];
 await page.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin===new URL(base).origin)return route.continue();if(u.hostname==='hallo-audit.invalid'){if(remotePlateMode){
  if(u.pathname.includes('admin_finance_v3_report'))return route.fulfill({json:{drilldown:{page:1,pageSize:50,total:2,totalPages:1,rows:[0,6].map(i=>({...source(i),id:'p'+i,order_id:'o'+i,customer_name:'Synthetic QA Customer',vehicle_type:'Dry Cargo'}))}}});
  if(u.pathname.endsWith('/orders')){plateReads.push(u.search);return route.fulfill({json:[{id:'o0',truck_id:'historical-truck'},{id:'o6',truck_id:'later-truck'}]});}
  if(u.pathname.endsWith('/trucks')){plateReads.push(u.search);return route.fulfill({json:[{id:'historical-truck',plate_number:source(0).plate_number},{id:'later-truck',plate_number:source(6).plate_number},{id:'driver-current',plate_number:'WRONG-CURRENT'}]});}
 }if(u.pathname.includes('admin_finance_v3_report')){await new Promise(r=>setTimeout(r,800));return route.fulfill({status:500,json:{message:'Synthetic QA report error'}});}return route.fulfill({json:{rows:[],total:0,totalPages:1,page:1,pageSize:25,counts:{all:0}}});}return route.abort();});
 await page.addInitScript(()=>{window.__downloadMetadata=[];window.__printCalls=0;const original=URL.createObjectURL.bind(URL);URL.createObjectURL=b=>{window.__downloadMetadata.push({type:b.type,size:b.size});return original(b);};const print=window.print.bind(window);window.print=()=>{window.__printCalls++;return print();};});
 await page.goto(base+'finance-xlsx-download-qa.html');await ready(page,50,source(0).tracking_id);assert.ok((await page.locator('body').innerText()).includes('5,000'));
 await download(page,'page-1-50.xlsx','Excel page',indices.slice(0,50).map(source));
 await page.getByLabel(/^Rows/).last().selectOption('100');await ready(page,100,source(0).tracking_id);await download(page,'page-1-100.xlsx','Excel page',indices.slice(0,100).map(source));
 await page.getByRole('button',{name:'Next',exact:true}).click();await ready(page,100,source(100).tracking_id);await download(page,'page-2-100.xlsx','Excel page',indices.slice(100,200).map(source));
 await page.getByLabel(/^Provider/).last().selectOption('telebirr');const selected=indices.filter(i=>i%2===1);await ready(page,100,source(1).tracking_id);await download(page,'filtered-provider.xlsx','Excel page',selected.slice(0,100).map(source));
 await page.getByLabel('Driver',{exact:true}).fill('አበበ');const combined=selected.filter(i=>i%3===2);await ready(page,100,source(combined[0]).tracking_id);await download(page,'filtered-driver-am.xlsx','Excel page',combined.slice(0,100).map(source));
 await page.getByLabel('Global search',{exact:true}).fill('NO-MATCH-QA');await ready(page,0);await download(page,'empty.xlsx','Excel page',[]);
 await page.goto(base+'finance-xlsx-download-qa.html');await ready(page,50,source(0).tracking_id);
 await page.getByLabel('Customer',{exact:true}).fill('Synthetic QA');await page.getByLabel('Route',{exact:true}).fill('Adaamaa');await page.getByLabel('Truck',{exact:true}).fill('Dry Cargo');const routes=indices.filter(i=>i%3===1);await ready(page,50,source(1).tracking_id);await download(page,'filtered-customer-route-truck.xlsx','Excel page',routes.slice(0,50).map(source));
 await page.getByLabel('Customer',{exact:true}).fill('UNKNOWN-CUSTOMER-QA');await ready(page,0);results.push({test:'customer mismatch excludes rows',status:'PASS'});
 await page.goto(base+'finance-xlsx-download-qa.html');await ready(page,50,source(0).tracking_id);await page.getByRole('button',{name:/^Refunded /}).click();const refunds=indices.filter(i=>i%5===3);await ready(page,50,source(3).tracking_id);await download(page,'filtered-refunded.xlsx','Excel page',refunds.slice(0,50).map(source));
 await page.goto(base+'finance-xlsx-download-qa.html?historical=1');await ready(page,0);await download(page,'date-today-empty.xlsx','Excel page',[]);await page.getByLabel(/^Date range/).selectOption('all');await ready(page,50,source(0).tracking_id);await download(page,'date-all-historical.xlsx','Excel page',indices.slice(0,50).map(i=>({...source(i),created_at:'2020-01-01T00:00:00Z'})));
 for(const width of [320,360,390,412,430])for(const language of ['en','om','am']){await page.setViewportSize({width,height:900});await page.goto(base+'finance-xlsx-download-qa.html?lang='+language);await ready(page,50,source(0).tracking_id);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.getByText(language==='am'?'HT-XLSX-QA-00003':language==='om'?'HT-XLSX-QA-00002':'HT-XLSX-QA-00001',{exact:true}).scrollIntoViewIfNeeded();await page.screenshot({path:path.join(out,`finance-${width}-${language}.png`)});results.push({test:`fixture viewport ${width}px ${language}`,status:'PASS'});}
 await download(page,'unicode.xlsx','Excel page',indices.slice(0,50).map(source));await download(page,'preserved.csv','CSV page',indices.slice(0,50).map(source));
 await page.emulateMedia({media:'print'});assert.equal(await page.locator('article').first().evaluate(e=>getComputedStyle(e).visibility),'visible');await page.pdf({path:path.join(out,'finance-print.pdf'),format:'A4'});await page.emulateMedia({media:'screen'});await page.getByRole('button',{name:'PDF / Print',exact:true}).click();assert.ok(await page.evaluate(()=>window.__printCalls)>0);assert.equal((await readFile(path.join(out,'finance-print.pdf'))).subarray(0,5).toString(),'%PDF-');results.push({test:'unchanged CSV and Print handler / Chromium PDF',status:'PASS'});
 remotePlateMode=true;await page.goto(base+'finance-xlsx-download-qa.html?remote=plates');await ready(page,2,source(0).tracking_id);await download(page,'historical-assignments.xlsx','Excel page',[source(0),source(6)]);assert.equal(plateReads.length,2);assert.ok(plateReads.every(query=>!query.includes('driver_id')));results.push({test:'real Finance service transport fixture: historical order trucks, not driver-current truck',status:'PASS'});remotePlateMode=false;
 await page.goto(base+'finance-xlsx-download-qa.html?remote=error');await page.getByText('Loading DB-side finance report…',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Excel page',exact:true}).isDisabled(),true);await page.getByText('Finance data failed to load',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Excel page',exact:true}).isDisabled(),true);results.push({test:'loading and error prevent stale XLSX export',status:'PASS'});
 const safeRow={...source(0),tracking_id:'HT-XLSX-TYPED-TEXT',provider_ref:'00001234',driver_name:'=1+1',plate_number:'0000123'};
 await writeFile(path.join(out,'safe-identifiers.xlsx'),Buffer.from(buildFinanceV3Xlsx([safeRow,{...source(1),tracking_id:'HT-XLSX-NULLABLE',provider_ref:null,driver_name:null,amount_etb:0}])));
 samples.push({file:'safe-identifiers.xlsx',method:'writer safety fixture, not browser',expected:[safeRow,{...source(1),tracking_id:'HT-XLSX-NULLABLE',provider_ref:null,driver_name:null,amount_etb:0}]});
 await writeFile(path.join(out,'browser-results.json'),JSON.stringify({classification:'Synthetic component fixture with real Chromium downloads; NOT authenticated hosted QA',sourceRows:5000,results,samples},null,2));console.log('PASS Finance XLSX actual browser downloads, 5000-source-row pagination, filters, Unicode, empty, CSV/PDF and 15 mobile/language cases');
}finally{await browser?.close();server.kill('SIGTERM');await Promise.all([rm(work,{recursive:true,force:true}),rm(bundle,{force:true}),rm(html,{force:true})]);}
