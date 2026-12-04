import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
import {spawnSync} from 'node:child_process';
import http from 'node:http';
const adminSource=readFileSync('src/services/admin.service.ts','utf8');
const adminNames=[...adminSource.matchAll(/export (?:async )?function (\w+)\(/g)].map(m=>m[1]);
const adminStub=adminNames.map(name=>`export async function ${name}(...args){${name==='getDashboardData'?'window.dashboardLoads++;return {...window.fixture,orders:window.fixture.orders.map(order=>({...order}))}':name==='subscribeToAdminData'?'return {}':`throw Error('Unexpected admin action ${name}')`}}`).join('\n');
let css='';if(existsSync('dist/assets')){const file=readdirSync('dist/assets').find(f=>/^index-.*\.css$/.test(f));if(file)css=readFileSync('dist/assets/'+file,'utf8');}
const result=await build({stdin:{contents:`
 import React from 'react';import{createRoot}from'react-dom/client';import{MemoryRouter}from'react-router-dom';
 import{SmartLogistics}from'./src/pages/SmartLogistics';import{AdminOperationsControl}from'./src/components/admin/AdminOperationsControl';
 import{AdminFinancePaymentCollection}from'./src/components/admin/AdminFinancePaymentCollection';import{AdminPaymentLedgerPanel}from'./src/components/admin/AdminPaymentLedgerPanel';import{AdminPaymentReview}from'./src/pages/AdminPaymentReview';
 const order={id:'00000000-0000-4000-8000-000000000010',tracking_id:'QA-ADMIN-DELIVERY',customer_name:'Fixture customer',customer_phone:'0900000000',pickup_address:'Adama',dropoff_address:'Addis',cargo_description:'Grain',vehicle_type:'Truck 22 Ton',price_etb:30000,status:'in_transit',payment_status:'held_escrow',driver_id:'driver',truck_id:'truck',driver_name:'Fami Musa',plate_number:'ET-87665',assignment_label:'Fami Musa · ET-87665',service_date:'2026-12-03',accepted_at:'2026-12-03T00:00:00Z',delivered_at:null,created_at:'2026-12-03T00:00:00Z'};
 const driver={id:'driver',full_name:'Fami Musa',phone:'0900000000',driver_status:'approved'},truck={id:'truck',plate_number:'ET-87665',vehicle_type:'Truck 22 Ton',capacity_tons:22,status:'on_trip',created_at:order.created_at};
 const payment={id:'payment',order_id:order.id,provider:'telebirr',provider_ref:'FIXTURE',amount_etb:30000,event:'held_escrow',receipt_path:null,raw_payload:{source:'admin'},created_at:order.created_at};
 const view=new URL(location.href).searchParams.get('view');const secondOrder={...order,id:'00000000-0000-4000-8000-000000000011',tracking_id:'QA-SECOND-DELIVERY'};const secondPayment={...payment,id:'payment-2',order_id:secondOrder.id};
 window.fixture={metrics:{totalOrders:1,activeOrders:1,deliveredOrders:0,availableTrucks:0,totalCustomers:1,revenueEtb:0},orders:view.includes('switch')?[order,secondOrder]:[order],drivers:[driver],trucks:[truck],customers:[],payments:view.includes('switch')?[payment,secondPayment]:[payment],deliveryProofs:[]};
 window.calls=[];window.completion=null;window.dashboardLoads=0;window.ledgerRequests=[];window.pauseRpc=view.includes('switch');window.resumeRpc=null;window.closeCallbacks=0;window.parentReload=0;window.ledgerLoads=0;
 window.ledgerPage=(input={})=>({items:[input.page===2?{payment:secondPayment,order:secondOrder,driver}:{payment,order,driver}],page:input.page||1,pageSize:100,total:view.includes('switch')?2:1,totalPages:view.includes('switch')?2:1,allCount:2,statusCounts:{all:2,held_escrow:2},summary:{releasedGross:0,refunded:0,releasedNet:0,heldEscrow:30000,initiated:0,paymentCount:1,deliveryProofCount:0}});
 function FixtureApp(){const [ledgerPage,setLedgerPage]=React.useState(1);window.setLedgerPage=setLedgerPage;return <MemoryRouter initialEntries={['/?section=Orders']}>
 {view==='collection-switch'?<AdminFinancePaymentCollection/>:view==='orders'?<SmartLogistics fixture={window.fixture}/>:view.startsWith('ledger')?<AdminPaymentLedgerPanel searchQuery='' paymentStatus='all' page={ledgerPage} pageSize={100} onPage={setLedgerPage} onPageSize={()=>{}} onStatus={()=>{}} onClearFilters={()=>{}} onManage={()=>{}} onParentReload={()=>{window.parentReload++}}/>:view==='review'?<AdminPaymentReview fixture={{payments:[payment],orders:view.includes('switch')?[order,secondOrder]:[order],drivers:[driver],audit:[]}}/>:<AdminOperationsControl view='payments' order={order} allOrders={[order]} trucks={[truck]} drivers={[driver]} onClose={()=>{window.closeCallbacks++}} onDelivered={()=>{window.parentReload++}}/>}
 </MemoryRouter>;}createRoot(document.getElementById('root')).render(<FixtureApp/>);
 `,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic',loader:{'.css':'empty'},define:{'import.meta.env':'{}'},plugins:[{name:'fixture',setup(b){
 b.onResolve({filter:/supabase\.client$/},()=>({path:'io',namespace:'fixture'}));
 b.onResolve({filter:/services\/admin.service$/},()=>({path:'admin',namespace:'fixture'}));
 b.onResolve({filter:/services\/admin-payments.service$/},()=>({path:'payments',namespace:'fixture'}));
 b.onResolve({filter:/tracking\/CustomerLiveTripMap$/},()=>({path:'map',namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:path==='admin'?adminStub:path==='map'?`export function CustomerLiveTripMap(){return null}`:path==='payments'?`
 export const ADMIN_PAYMENT_EVENTS=['all','initiated','held_escrow','released','refunded','failed'];export const ADMIN_PAYMENT_PAGE_SIZES=[50,100];
 export async function getAdminPaymentLedgerPage(input){window.ledgerLoads++;window.ledgerRequests.push(input);return window.ledgerPage(input)};export async function getAdminPaymentOrder(){return window.fixture.orders[0]};export async function getAdminOrderFinancialDetails(){return {payments:window.fixture.payments,proof:null}};
 `:`export const supabase={auth:{async getUser(){return {data:{user:{id:'00000000-0000-4000-8000-000000000001'}},error:null}}},storage:{from(){return {async upload(){throw Error('No fixture upload expected')},async remove(){return {error:null}}}}},channel(){const q={on(){return q},subscribe(){return q}};return q},removeChannel(){},
 from(table){let id;const value=()=>({data:table==='admin_delivery_completions'?(window.completion?.order_id===id?window.completion:null):table==='payments'?window.fixture.payments:null,error:null});const q={select(){return q},eq(k,v){id=v;return q},order(){return q},limit(){return q},async maybeSingle(){return value()},then(a,b){return Promise.resolve(value()).then(a,b)}};return q},
 async rpc(name,args){window.calls.push({name,args});if(name!=='admin_complete_delivery')throw Error('Unexpected RPC '+name);if(window.pauseRpc)await new Promise(resolve=>{window.resumeRpc=resolve});window.completion={id:'completion-1',order_id:args.p_order_id,request_id:args.p_request_id,actor_id:'00000000-0000-4000-8000-000000000001',actor_name:'QA Admin',recipient_name:args.p_recipient_name,reason:args.p_reason,missing_evidence_reason:args.p_missing_evidence_reason,photo_path:null,signature_path:null,completed_at:'2026-12-03T01:00:00Z'};window.fixture.orders[0].status='delivered';window.fixture.orders[0].delivered_at=window.completion.completed_at;return {data:'completion-1',error:null}}};` }));
 }}]});
const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end('<style>'+css+'</style><div id="root"></div><script>'+result.outputFiles[0].text+'</script>')});await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try{
 const binary=[process.env.CHROME_BIN,'/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser'].filter(Boolean).find(p=>spawnSync(p,['--version'],{encoding:'utf8'}).status===0);assert.ok(binary);
 browser=await chromium.launch({executablePath:binary,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
 for(const view of ['orders','collection','ledger','review']){
  await page.goto('http://127.0.0.1:'+server.address().port+'?view='+view);
  if(view==='orders')await page.getByRole('button',{name:'Manage Order',exact:true}).first().click();
  if(view==='review')await page.getByRole('button',{name:'View details',exact:true}).click();
  await page.getByRole('button',{name:'Admin complete delivery',exact:true}).click({timeout:5000});
  await page.getByLabel('Recipient name',{exact:true}).fill('Actual receiver');await page.getByLabel('Admin completion reason',{exact:true}).fill('Driver app failed after actual handover');await page.getByLabel('Missing evidence reason',{exact:true}).fill('Signature and photo could not be captured');await page.getByLabel('I confirm the goods were delivered and received',{exact:true}).check();
  if(css)for(const width of [320,390,430,768]){await page.setViewportSize({width,height:844});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),view+' overflow at '+width);}
  await page.getByRole('button',{name:'Confirm delivered',exact:true}).click();await page.waitForFunction(()=>window.completion!==null);await page.waitForFunction(()=>window.fixture.orders[0].status==='delivered');
  assert.equal(await page.evaluate(()=>window.calls.filter(c=>c.name==='admin_complete_delivery').length),1,view);
  assert.equal(await page.evaluate(()=>window.fixture.payments[0].event),'held_escrow');assert.equal(await page.evaluate(()=>window.fixture.payments[0].amount_etb),30000);
  if(view==='orders')await page.getByRole('heading',{name:'Manage order',exact:true}).waitFor({state:'hidden'});
  if(view==='collection')await page.waitForFunction(()=>window.parentReload===1);
  if(view==='ledger')await page.waitForFunction(()=>window.ledgerLoads>=2);
 }
 const fillCurrent=async()=>{await page.getByLabel('Recipient name',{exact:true}).fill('Actual receiver');await page.getByLabel('Admin completion reason',{exact:true}).fill('Driver app failed after actual delivery');await page.getByLabel('Missing evidence reason',{exact:true}).fill('Unable to obtain the photo or signature');await page.getByLabel('I confirm the goods were delivered and received',{exact:true}).check();};
 await page.goto('http://127.0.0.1:'+server.address().port+'?view=collection-switch');
 await page.getByRole('button',{name:'Open payment collection',exact:true}).click();await page.getByRole('button',{name:'All 2',exact:true}).click();
 await page.locator('article').filter({hasText:'QA-ADMIN-DELIVERY'}).getByRole('button',{name:'Open control →',exact:true}).click();await page.getByRole('button',{name:'Admin complete delivery',exact:true}).click();await fillCurrent();await page.getByRole('button',{name:'Confirm delivered',exact:true}).click();await page.waitForFunction(()=>window.resumeRpc!==null);
 await page.getByRole('button',{name:'Close ×',exact:true}).click();await page.locator('article').filter({hasText:'QA-SECOND-DELIVERY'}).getByRole('button',{name:'Open control →',exact:true}).click();await page.getByRole('button',{name:'Admin complete delivery',exact:true}).click();await page.getByLabel('Recipient name',{exact:true}).fill('Preserve pending receiver B');
 await page.evaluate(()=>window.resumeRpc());await page.waitForFunction(()=>window.dashboardLoads>=2,{},{timeout:5000});await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 assert.equal(await page.getByRole('heading',{name:'QA-SECOND-DELIVERY',exact:true}).count(),1,'Old completion must not close the newly selected order');assert.equal(await page.getByLabel('Recipient name',{exact:true}).inputValue(),'Preserve pending receiver B','New order form survives another order refresh');
 await page.goto('http://127.0.0.1:'+server.address().port+'?view=ledger-switch');await page.getByRole('button',{name:'Admin complete delivery',exact:true}).click();await fillCurrent();await page.getByRole('button',{name:'Confirm delivered',exact:true}).click();await page.waitForFunction(()=>window.resumeRpc!==null);await page.evaluate(()=>window.setLedgerPage(2));await page.waitForFunction(()=>window.ledgerRequests.some(r=>r.page===2));await page.evaluate(()=>window.resumeRpc());await page.waitForFunction(()=>window.parentReload===1,{},{timeout:5000});assert.equal(await page.evaluate(()=>window.ledgerRequests.at(-1).page),2,'Background completion refreshes the current ledger page');
 assert.deepEqual(errors,[]);console.log('PASS Orders, Finance collection, ledger and review share one explicit completion flow; refresh callbacks and held payment preserved');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
