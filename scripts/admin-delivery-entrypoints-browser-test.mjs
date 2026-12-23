import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
import {spawnSync} from 'node:child_process';
import http from 'node:http';
const adminSource=readFileSync('src/services/admin.service.ts','utf8');
const adminNames=[...adminSource.matchAll(/export (?:async )?function (\w+)\(/g)].map(m=>m[1]);
const adminStub=adminNames.map(name=>`export async function ${name}(...args){${name==='getDashboardData'?'window.dashboardLoads++;return {...window.fixture,orders:window.fixture.orders.map(order=>({...order}))}':name==='subscribeToAdminData'?'return {}':name==='assignOrder'?'window.assignments=(window.assignments||0)+1;return {}':`throw Error('Unexpected admin action ${name}')`}}`).join('\n');
let css='';if(existsSync('dist/assets')){const file=readdirSync('dist/assets').find(f=>/^index-.*\.css$/.test(f));if(file)css=readFileSync('dist/assets/'+file,'utf8');}
const result=await build({stdin:{contents:`
 import React from 'react';import{createRoot}from'react-dom/client';import{MemoryRouter}from'react-router-dom';
 import{SmartLogistics}from'./src/pages/SmartLogistics';import{AdminOperationsControl}from'./src/components/admin/AdminOperationsControl';
 import{AdminFinancePaymentCollection}from'./src/components/admin/AdminFinancePaymentCollection';import{AdminPaymentLedgerPanel}from'./src/components/admin/AdminPaymentLedgerPanel';import{AdminPaymentReview}from'./src/pages/AdminPaymentReview';
 const order={id:'00000000-0000-4000-8000-000000000010',tracking_id:'QA-ADMIN-DELIVERY',customer_name:'Fixture customer',customer_phone:'0900000000',pickup_address:'Adama',dropoff_address:'Addis',cargo_description:'Grain',vehicle_type:'Truck 22 Ton',price_etb:30000,status:'in_transit',payment_status:'held_escrow',driver_id:'driver',truck_id:'truck',driver_name:'Fami Musa',plate_number:'ET-87665',assignment_label:'Fami Musa · ET-87665',service_date:'2026-12-03',accepted_at:'2026-12-03T00:00:00Z',delivered_at:null,created_at:'2026-12-03T00:00:00Z'};
 const driver={id:'driver',full_name:'Fami Musa',phone:'0900000000',driver_status:'approved'},truck={id:'truck',plate_number:'ET-87665',vehicle_type:'Truck 22 Ton',capacity_tons:22,status:'on_trip',created_at:order.created_at};
 const payment={id:'payment',order_id:order.id,provider:'telebirr',provider_ref:'FIXTURE',amount_etb:30000,event:'held_escrow',receipt_path:null,raw_payload:{source:'admin'},created_at:order.created_at};
 const view=new URL(location.href).searchParams.get('view');const secondOrder={...order,id:'00000000-0000-4000-8000-000000000011',tracking_id:'QA-SECOND-DELIVERY'};const secondPayment={...payment,id:'payment-2',order_id:secondOrder.id};
 const directLedger = view === 'ledger-direct';
 if (view.startsWith('ledger-confirmation') || directLedger) {
   order.status = 'delivered';
   order.tracking_id = 'HT-2026-6B5D76';
   order.price_etb = payment.amount_etb = 10100;
   order.driver_name = driver.full_name = 'Abiyu Nagash';
   if (directLedger) {
     payment.event = 'released';
     payment.raw_payload.source = 'driver_collection';
   }
 }
 const language = new URL(location.href).searchParams.get('lang');
 if (language) localStorage.setItem('hallo_extended_language', language);
 window.receiptUploads = []; window.paymentAudit = null; window.responseMode = new URL(location.href).searchParams.get('response'); window.signedReceipt = null;
 window.fixture={metrics:{totalOrders:1,activeOrders:1,deliveredOrders:0,availableTrucks:0,totalCustomers:1,revenueEtb:0},orders:view.includes('switch')?[order,secondOrder]:[order],drivers:[driver],trucks:[truck],customers:[],payments:view.includes('switch')?[payment,secondPayment]:[payment],deliveryProofs:[]};
 if(view.startsWith('orders-schedule')){window.fixture.orders=[{...order,status:'placed',driver_id:null,truck_id:null,service_date:'2026-11-24'}];window.fixture.trucks=[{...truck,status:'available'}];window.fixture.payments=[];}window.testView=view;window.calls=[];window.completion=null;window.dashboardLoads=0;window.ledgerRequests=[];window.pauseRpc=view.includes('switch');window.resumeRpc=null;window.closeCallbacks=0;window.parentReload=0;window.ledgerLoads=0;
 window.ledgerPage=(input={})=>({items:[input.page===2?{payment:secondPayment,order:secondOrder,driver}:{payment,order,driver}],page:input.page||1,pageSize:100,total:view.includes('switch')?2:1,totalPages:view.includes('switch')?2:1,allCount:2,statusCounts:{all:2,held_escrow:2},summary:{releasedGross:0,refunded:0,releasedNet:0,heldEscrow:30000,initiated:0,paymentCount:1,deliveryProofCount:0}});
 import { LanguageProvider } from './src/i18n/LanguageProvider';
 function FixtureApp(){const [ledgerPage,setLedgerPage]=React.useState(1);window.setLedgerPage=setLedgerPage;return <MemoryRouter initialEntries={['/?section=Orders']}>
 {view==='collection-switch'?<AdminFinancePaymentCollection/>:(view==='orders'||view.startsWith('orders-schedule'))?<SmartLogistics fixture={window.fixture}/>:view.startsWith('ledger')?<AdminPaymentLedgerPanel searchQuery='' paymentStatus='all' page={ledgerPage} pageSize={100} onPage={setLedgerPage} onPageSize={()=>{}} onStatus={()=>{}} onClearFilters={()=>{}} onManage={()=>{}} onParentReload={()=>{window.parentReload++}}/>:view==='review'?<AdminPaymentReview fixture={{payments:[payment],orders:view.includes('switch')?[order,secondOrder]:[order],drivers:[driver],audit:[]}}/>:<AdminOperationsControl view='payments' order={order} allOrders={[order]} trucks={[truck]} drivers={[driver]} onClose={()=>{window.closeCallbacks++}} onDelivered={()=>{window.parentReload++}}/>}
 </MemoryRouter>;}createRoot(document.getElementById('root')).render(<LanguageProvider><FixtureApp/></LanguageProvider>);
 `,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic',loader:{'.css':'empty'},define:{'import.meta.env':'{}'},plugins:[{name:'fixture',setup(b){
 b.onResolve({filter:/supabase\.client$/},()=>({path:'io',namespace:'fixture'}));
 b.onResolve({filter:/services\/admin.service$/},()=>({path:'admin',namespace:'fixture'}));
 b.onResolve({filter:/services\/admin-payments.service$/},()=>({path:'payments',namespace:'fixture'}));
 b.onResolve({filter:/tracking\/CustomerLiveTripMap$/},()=>({path:'map',namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:path==='admin'?adminStub:path==='map'?`export function CustomerLiveTripMap(){return null}`:path==='payments'?`
 export const ADMIN_PAYMENT_EVENTS=['all','initiated','held_escrow','released','refunded','failed'];export const ADMIN_PAYMENT_PAGE_SIZES=[50,100];
 export async function getAdminPaymentLedgerPage(input){window.ledgerLoads++;window.ledgerRequests.push(input);return window.ledgerPage(input)};export async function getAdminPaymentOrder(){return window.fixture.orders[0]};export async function getAdminOrderFinancialDetails(){return {payments:window.fixture.payments,proof:null}};
 `:`export const supabase={auth:{async getUser(){return {data:{user:{id:'00000000-0000-4000-8000-000000000001'}},error:null}}},storage:{from(bucket){return {async upload(path,file){
   if (!window.testView.startsWith('ledger-confirmation') && window.testView !== 'ledger-direct') throw Error('No fixture upload expected');
   window.receiptUploads.push({bucket,path,type:file.type,name:file.name});return {error:null}
 },async createSignedUrl(path){window.signedReceipt=path;return {data:{signedUrl:location.origin+'/synthetic-receipt'},error:null}},async list(){return {data:window.receiptUploads.map(upload=>({name:upload.path.split('/').at(-1),id:upload.path,created_at:new Date().toISOString()})),error:null}},async remove(){return {error:null}}}}},channel(){const q={on(){return q},subscribe(){return q}};return q},removeChannel(){},
 from(table){let id;const value=()=>({data:table==='admin_delivery_completions'?(window.completion?.order_id===id?window.completion:null):table==='payments'?window.fixture.payments:table==='orders'?window.fixture.orders.find(o=>o.id===id):table==='admin_order_schedule_history'?[]:table==='admin_driver_payment_confirmation_events'?(id?(window.paymentAudit??null):(window.paymentAudit?[window.paymentAudit]:[])):table==='profiles'?(id?window.fixture.drivers.find(driver=>driver.id===id)??null:[{id:'00000000-0000-4000-8000-000000000001',full_name:'QA Finance Admin'}]):table==='trucks'?window.fixture.trucks.find(truck=>truck.id===id)??null:table==='driver_trip_payment_results'?(window.paymentAudit?[{order_id:window.fixture.orders[0].id,created_at:'2026-12-03T01:00:00Z',note:'Synthetic Driver dispute'}]:[]):null,error:null});const q={select(){return q},in(){return q},eq(k,v){id=v;return q},order(){return q},limit(){return q},async single(){return value()},async maybeSingle(){return value()},then(a,b){return Promise.resolve(value()).then(a,b)}};return q},
 async rpc(name,args){if(name==='admin_payment_collection_page'){window.dashboardLoads++;return {data:{page:1,pages:1,total:2,counts:{all_count:2,paid_count:2},rows:window.fixture.orders.map(order=>({order:{...order},state:'paid',deliveredAction:false,summary:{invoiceTotal:30000,verifiedPaid:30000,pendingVerification:0,balanceToPay:0,customerCredit:0,ledgerAnomaly:0,legacyRefundRestored:0}}))},error:null}}window.calls.push({name,args});if(name==='order_payment_ready_for_dispatch')throw Error('Internal helper permission denied');if(name==='admin_order_dispatch_ready')return{data:window.testView==='orders-schedule-paid',error:null};if(name==='admin_reschedule_order'){window.fixture.orders[0].service_date=args.p_service_date;return{data:'schedule-audit',error:null}}if(name==='admin_confirm_driver_payment'){
   const mode=window.responseMode;
   window.responseMode=null;
   if(mode==='reject')return {data:null,error:{message:'Synthetic rejection'}};
   window.fixture.payments[0].event='released';
   window.paymentAudit={method:args.p_method,transaction_id:args.p_transaction_id.toLowerCase(),gross_etb:args.p_amount_etb,payment_id:args.p_payment_id,actor_id:'00000000-0000-4000-8000-000000000001',confirmed_at:'2026-12-03T02:00:00Z',reason:args.p_reason,receipt_path:args.p_receipt_path};
   if(mode==='lost')return {data:null,error:{message:'Synthetic lost response'}};
   return {data:args.p_payment_id,error:null};
 }if(name!=='admin_complete_delivery')throw Error('Unexpected RPC '+name);if(window.pauseRpc)await new Promise(resolve=>{window.resumeRpc=resolve});window.completion={id:'completion-1',order_id:args.p_order_id,request_id:args.p_request_id,actor_id:'00000000-0000-4000-8000-000000000001',actor_name:'QA Admin',recipient_name:args.p_recipient_name,reason:args.p_reason,missing_evidence_reason:args.p_missing_evidence_reason,photo_path:null,signature_path:null,completed_at:'2026-12-03T01:00:00Z'};window.fixture.orders[0].status='delivered';window.fixture.orders[0].delivered_at=window.completion.completed_at;return {data:'completion-1',error:null}}};` }));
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
 for(const view of ['orders-schedule-unpaid','orders-schedule-paid']){
  await page.goto('http://127.0.0.1:'+server.address().port+'?view='+view);await page.getByRole('button',{name:'Manage Order',exact:true}).click();await page.getByLabel('New service date',{exact:true}).waitFor();
  await page.getByLabel('New service date',{exact:true}).fill('2099-02-01');await page.getByLabel('Date change reason',{exact:true}).fill('Customer confirmed new service date');await page.getByRole('button',{name:'Save service date',exact:true}).click();await page.getByText('Service date saved. Payment and assignment have not changed.').waitFor();
  await page.locator('select[name="truckId"]').selectOption('truck');await page.locator('select[name="driverId"]').selectOption('driver');const assign=page.getByRole('button',{name:'Assign & accept',exact:true});
  if(view.endsWith('unpaid'))assert.equal(await assign.isDisabled(),true,'Changing date cannot bypass bank verification');else{await page.waitForFunction(()=>!document.querySelector('button[title="Assign truck and driver to this order"]')?.disabled);await assign.click();await page.waitForFunction(()=>window.assignments===1);}
  assert.equal(await page.evaluate(()=>window.fixture.payments.length),0,'Schedule and assignment must not create payments');
 }
 const fillCurrent=async()=>{await page.getByLabel('Recipient name',{exact:true}).fill('Actual receiver');await page.getByLabel('Admin completion reason',{exact:true}).fill('Driver app failed after actual delivery');await page.getByLabel('Missing evidence reason',{exact:true}).fill('Unable to obtain the photo or signature');await page.getByLabel('I confirm the goods were delivered and received',{exact:true}).check();};
 await page.goto('http://127.0.0.1:'+server.address().port+'?view=collection-switch');
 await page.getByRole('button',{name:'Open payment collection',exact:true}).click();await page.getByRole('button',{name:'All 2',exact:true}).click();
 await page.locator('article').filter({hasText:'QA-ADMIN-DELIVERY'}).getByRole('button',{name:'Open control →',exact:true}).click();await page.getByRole('button',{name:'Admin complete delivery',exact:true}).click();await fillCurrent();await page.getByRole('button',{name:'Confirm delivered',exact:true}).click();await page.waitForFunction(()=>window.resumeRpc!==null);
 await page.getByRole('button',{name:'Close ×',exact:true}).click();await page.locator('article').filter({hasText:'QA-SECOND-DELIVERY'}).getByRole('button',{name:'Open control →',exact:true}).click();await page.getByRole('button',{name:'Admin complete delivery',exact:true}).click();await page.getByLabel('Recipient name',{exact:true}).fill('Preserve pending receiver B');
 await page.evaluate(()=>window.resumeRpc());await page.waitForFunction(()=>window.dashboardLoads>=2,{},{timeout:5000});await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 assert.equal(await page.getByRole('heading',{name:'QA-SECOND-DELIVERY',exact:true}).count(),1,'Old completion must not close the newly selected order');assert.equal(await page.getByLabel('Recipient name',{exact:true}).inputValue(),'Preserve pending receiver B','New order form survives another order refresh');
 await page.goto('http://127.0.0.1:'+server.address().port+'?view=ledger-switch');await page.getByRole('button',{name:'Admin complete delivery',exact:true}).click();await fillCurrent();await page.getByRole('button',{name:'Confirm delivered',exact:true}).click();await page.waitForFunction(()=>window.resumeRpc!==null);await page.evaluate(()=>window.setLedgerPage(2));await page.waitForFunction(()=>window.ledgerRequests.some(r=>r.page===2));await page.evaluate(()=>window.resumeRpc());await page.waitForFunction(()=>window.parentReload===1,{},{timeout:5000});assert.equal(await page.evaluate(()=>window.ledgerRequests.at(-1).page),2,'Background completion refreshes the current ledger page');
 const labels = {
  en: 'Confirm Driver Payment',
  om: 'Kaffaltii konkolaachisaa mirkaneessi',
  am: 'የአሽከርካሪ ክፍያ አረጋግጥ',
 };
 for (const [language, title] of Object.entries(labels)) {
  await page.goto('http://127.0.0.1:'+server.address().port+'?view=ledger-confirmation&lang='+language);
  await page.getByRole('button',{name:'Release payment',exact:true}).waitFor();
  await page.getByRole('button',{name:'Correct / refund',exact:true}).waitFor();
  await page.getByRole('button',{name:'Payment / delivery evidence',exact:true}).waitFor();
  await page.getByRole('button',{name:title,exact:true}).click();
  const form = page.locator('[id^="driver-payment-"] form');
  await form.waitFor();
  const content = await form.innerText();
  for (const value of ['HT-2026-6B5D76','Abiyu Nagash','ET-87665','ETB 10,100','ETB 202']) {
   assert.ok(content.includes(value), language+' driver confirmation missing '+value);
  }
  if (css) for (const width of [320,360,390,412,430]) {
   await page.setViewportSize({width,height:844});
   assert(await form.evaluate(node => node.scrollWidth <= node.clientWidth && document.documentElement.scrollWidth <= innerWidth), language+' confirmation overflow at '+width);
  }
  if (language === 'en') {
   assert.ok(content.includes('Full payout to driver'));
   assert.ok(!content.includes('ETB 9,898'));
   assert.ok(content.includes('charged once to the driver deposit'));
   assert.deepEqual(await form.locator('select[name="method"] option').allTextContents(), ['Cash','Bank','Telebirr']);
   await form.getByLabel('Transaction ID',{exact:true}).fill('QA-PAYOUT');
   await form.getByLabel('Admin confirmation reason',{exact:true}).fill('Synthetic verified payout');
   await form.getByLabel('Upload payment receipt',{exact:true}).setInputFiles({name:'qa.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4')});
   await form.getByRole('button',{name:title,exact:true}).click();
   await page.waitForFunction(()=>window.parentReload===1);
   const confirmation = await page.evaluate(()=>({calls:window.calls,uploads:window.receiptUploads}));
   assert.deepEqual(confirmation.calls.map(call=>call.name), ['admin_confirm_driver_payment']);
   assert.equal(confirmation.calls[0].args.p_payment_id,'payment');
   assert.equal(confirmation.calls[0].args.p_amount_etb,10100);
   assert.equal(confirmation.calls[0].args.p_custody,'hallo');
   assert.equal(confirmation.calls[0].args.p_transaction_id,'QA-PAYOUT');
   assert.equal(confirmation.uploads.length,1);
   assert.equal(confirmation.uploads[0].bucket,'driver-commission-receipts');
   assert.equal(confirmation.calls[0].args.p_receipt_path,confirmation.uploads[0].path);
   const adminHistory = page.getByRole('region',{name:'Admin payment confirmation'});
   const driverHistory = page.getByRole('region',{name:'Driver payment confirmations'});
   await adminHistory.getByText(/QA Finance Admin/).waitFor();
   await adminHistory.getByText('Synthetic verified payout',{exact:true}).waitFor();
   await driverHistory.getByText(/Synthetic Driver dispute/).waitFor();
   assert.equal(await page.getByRole('button',{name:title,exact:true}).count(),0);
   await adminHistory.getByRole('button',{name:'Open Admin confirmation receipt'}).click();
   assert.equal(await page.evaluate(()=>window.signedReceipt),confirmation.uploads[0].path);

  }
 }
 await page.goto('http://127.0.0.1:'+server.address().port+'?view=ledger-direct&lang=en');
 await page.getByRole('button',{name:'Confirm Driver Payment',exact:true}).click();
 const directForm = page.locator('[id^="driver-payment-"] form');
 await directForm.getByText('Commission due',{exact:true}).waitFor();
 assert.equal(await directForm.getByLabel('Transaction ID',{exact:true}).inputValue(),'FIXTURE');
 assert.ok((await directForm.innerText()).includes('ETB 202'));
 await directForm.getByLabel('Admin confirmation reason',{exact:true}).fill('Synthetic direct collection');
 await directForm.getByLabel('Upload payment receipt',{exact:true}).setInputFiles({name:'qa.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4')});
 await directForm.getByRole('button',{name:'Confirm Driver Payment',exact:true}).click();
 await page.waitForFunction(()=>window.parentReload===1);
 assert.deepEqual(await page.evaluate(()=>window.calls.map(call=>[call.name,call.args.p_custody,call.args.p_amount_etb])),[['admin_confirm_driver_payment','driver',10100]]);
 for (const response of ['reject','lost']) {
  await page.goto('http://127.0.0.1:'+server.address().port+'?view=ledger-confirmation&lang=en&response='+response);
  await page.getByRole('button',{name:'Confirm Driver Payment',exact:true}).click();
  const retry = page.locator('[id^="driver-payment-"] form');
  await retry.getByLabel('Transaction ID',{exact:true}).fill('QA-RETRY');
  await retry.getByLabel('Admin confirmation reason',{exact:true}).fill('Synthetic verification');
  const receipt = retry.getByLabel('Upload payment receipt',{exact:true});
  const add = (name) => receipt.setInputFiles({name,mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4')});
  await add('first.pdf');
  const submit = retry.getByRole('button',{name:'Confirm Driver Payment',exact:true});
  await submit.click();
  await page.getByText(/Could not confirm payment/).waitFor();
  if (response === 'reject') await add('replacement.pdf');
  await submit.click();
  await page.waitForFunction(()=>window.parentReload===1);
  const result = await page.evaluate(()=>({calls:window.calls,uploads:window.receiptUploads}));
  assert.equal(result.uploads.length,response==='reject'?2:1);
  assert.equal(result.calls.length,response==='reject'?2:1);
  if (response==='reject') {
   assert.equal(result.uploads[1].name,'replacement.pdf');
   assert.notEqual(result.uploads[1].path,result.uploads[0].path);
   assert.equal(result.calls[1].args.p_receipt_path,result.uploads[1].path);
  }
 }
 console.log('PASS Payment Ledger driver confirmation at 320–430px in English, Afaan Oromoo and Amharic');
 assert.deepEqual(errors,[]);console.log('PASS Orders, Finance collection, ledger and review share one explicit completion flow; refresh callbacks and held payment preserved');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
