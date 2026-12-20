import assert from 'node:assert/strict';
import http from 'node:http';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
const bundle=await build({stdin:{contents:`
 import React from 'react';import{createRoot}from'react-dom/client';import{MemoryRouter}from'react-router-dom';
 import{AdminPaymentReview}from'./src/pages/AdminPaymentReview';
 import{AdminFinancePaymentCollection}from'./src/components/admin/AdminFinancePaymentCollection';
 const order={id:'order-1',tracking_id:'QA-ESCROW',customer_name:'Fixture customer',pickup_address:'Addis',dropoff_address:'Adama',vehicle_type:'Truck',price_etb:30000,status:'in_transit',payment_status:'paid',driver_id:'partner-driver',truck_id:'partner-truck',created_at:'2026-12-03T00:00:00Z'};
 const payment={id:'payment-1',order_id:order.id,provider:'telebirr',provider_ref:'FIXTURE',amount_etb:30000,event:new URL(location.href).searchParams.get('event')||'held_escrow',receipt_path:null,raw_payload:{source:'admin'},created_at:order.created_at};
 window.fixture={orders:[order],payments:[payment],drivers:[{id:'partner-driver',full_name:'Fami Musa'}],audit:[]};window.calls=[];window.assignmentQueries=[];
 createRoot(document.getElementById('root')).render(<MemoryRouter>{location.search.includes('collection')?<AdminFinancePaymentCollection/>:<AdminPaymentReview fixture={window.fixture}/>}</MemoryRouter>);
 `,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic',plugins:[{name:'fixture-io',setup(b){
 b.onResolve({filter:/supabase\.client$/},()=>({path:'supabase',namespace:'fixture'}));
 b.onResolve({filter:/services\/admin.service$/},()=>({path:'admin',namespace:'fixture'}));
 b.onResolve({filter:/tracking\/CustomerLiveTripMap$/},()=>({path:'map',namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:path==='admin'?`
 export async function getDashboardData(){return {orders:window.fixture.orders,drivers:[],trucks:[]}};
 export function recordPayment(){throw Error('Must not create another payment')};export function assignOrder(){throw Error('Must not assign')};export function openDeliveryProof(){};export function printInvoice(){};
 `:path==='map'?`export function CustomerLiveTripMap(){return null}`:`
 export const supabase={auth:{async getUser(){return {data:{user:{id:'admin'}},error:null}}},storage:{from(){return {async upload(path){window.calls.push({kind:'upload',path});return {error:null}},async remove(){return {error:null}}}}},
 async rpc(name,args){if(name==='admin_payment_collection_page'){window.collectionRequest=args;return {data:{page:1,pages:1,total:1,counts:{all_count:1,paid_count:1},rows:[{order:window.fixture.orders[0],state:'paid',deliveredAction:false,summary:{invoiceTotal:30000,verifiedPaid:30000,pendingVerification:0,balanceToPay:0,customerCredit:0,ledgerAnomaly:0,legacyRefundRestored:0}}]},error:null}}window.calls.push({name,args});if(name==='admin_attach_payment_receipt'){window.fixture.payments[0].receipt_path=args.p_receipt_path;return {data:null,error:{message:'Connection interrupted'}}}return {data:[],error:null}},
 channel(){const q={on(){return q},subscribe(){return q}};return q},removeChannel(){},
 from(table){let id;const value=()=>({data:table==='profiles'?{id,full_name:'Fami Musa',driver_status:'approved'}:table==='trucks'?{id,plate_number:'ET-87665',vehicle_type:'Truck'}:table==='payments'?window.fixture.payments:[],error:null});
 const q={select(){return q},in(k,ids){if(k==='order_id')window.collectionScope=ids;return q},range(start){if(table==='payments'&&start===0)return Promise.resolve({data:Array.from({length:500},(_,i)=>({id:'failed-'+i,order_id:'order-1',event:'failed',amount_etb:10,provider_ref:null})),error:null});return Promise.resolve(start===0||table==='payments'?value():{data:[],error:null})},eq(k,v){id=v;if(table==='profiles'||table==='trucks')window.assignmentQueries.push({table,k,v});return q},order(){return q},limit(){return q},async maybeSingle(){return table==='payments'?{data:window.fixture.payments[0],error:null}:value()},then(a,b){return Promise.resolve(value()).then(a,b)}};return q;}};
 `}));
 }}]});
const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end('<div id="root"></div><script>'+bundle.outputFiles[0].text+'</script>')});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try{
 const binary=[process.env.CHROME_BIN,'/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser'].filter(Boolean).find(p=>spawnSync(p,['--version'],{encoding:'utf8'}).status===0);
 assert.ok(binary,'Install Chrome/Chromium or set CHROME_BIN');
 browser=await chromium.launch({executablePath:binary,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack)});
 await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
 const url='http://127.0.0.1:'+server.address().port;
 for(const event of ['initiated','held_escrow','released','refunded','failed']){
  await page.goto(url+'?event='+event);
  await page.getByRole('button',{name:'View details',exact:true}).click();
  assert.equal(await page.getByRole('button',{name:'Attach receipt',exact:true}).count(),['initiated','held_escrow'].includes(event)?1:0,event);
  assert.equal(await page.getByRole('button',{name:/^Release ETB/}).count(),0,'In-transit trip stays release-locked');
 }
 await page.goto(url);
 await page.getByRole('button',{name:'View details',exact:true}).click();
 await page.getByLabel('Payment receipt',{exact:true}).setInputFiles({name:'fixture.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 fixture')});
 await page.getByRole('button',{name:'Attach receipt',exact:true}).click();
 await page.getByRole('button',{name:'Open receipt',exact:true}).waitFor();
 const state=await page.evaluate(()=>({calls:window.calls,payments:window.fixture.payments}));
 assert.equal(state.payments.length,1);assert.equal(state.payments[0].event,'held_escrow');assert.equal(state.payments[0].amount_etb,30000);
 assert.deepEqual(state.calls.filter(c=>c.name).map(c=>c.name),['admin_attach_payment_receipt']);
 await page.goto(url+'?collection');
 await page.getByRole('button',{name:'Open payment collection',exact:true}).click();
 await page.getByRole('button',{name:'All 1',exact:true}).click();
 await page.getByRole('searchbox',{name:'Search orders'}).fill('FIXTURE');
 await page.getByRole('button',{name:'Open control →',exact:true}).waitFor();
 await page.waitForFunction(()=>window.collectionRequest.p_search==='FIXTURE');
 await page.getByRole('button',{name:'Open control →',exact:true}).click();
 await page.getByText('Fami Musa',{exact:true}).waitFor();
 await page.getByText('ET-87665',{exact:true}).first().waitFor();
 assert.equal(await page.getByText('Unassigned',{exact:true}).count(),0);
 assert.deepEqual(await page.evaluate(()=>window.assignmentQueries),[{table:'profiles',k:'id',v:'partner-driver'},{table:'trucks',k:'id',v:'partner-truck'}]);
 assert.deepEqual(errors,[]);
 console.log('PASS: held receipt attaches once without money/state changes; in-transit release stays locked; Finance displays assigned partner driver');
}catch(error){const page=browser?.contexts()[0]?.pages()[0];console.error(await page?.locator('body').innerText());console.error(await page?.evaluate(()=>({queries:window.assignmentQueries,calls:window.calls})));throw error;}finally{await browser?.close();await new Promise(r=>server.close(r));}
