// Optional, genuine hosted Auth QA. Credentials remain in runtime bindings only.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from 'playwright-core';

const qaOrigin='https://rmnjhdlbhfcmlvzqtblm.supabase.co';
const email=process.env.QA_ADMIN_EMAIL,password=process.env.QA_ADMIN_PASSWORD;
const state=process.env.QA_ADMIN_STORAGE_STATE;
if(!state&&(!email||!password)){
 console.log('BLOCKED genuine hosted QA: bind QA_ADMIN_EMAIL and QA_ADMIN_PASSWORD, or QA_ADMIN_STORAGE_STATE. No credentials were read or changed.');
 process.exit(2);
}
if(!state)assert.match(email,/^hallo-admin-qa-admin-.*@example\.test$/,'Only the existing synthetic QA Admin is allowed');
assert.equal(process.env.HALLO_QA_SUPABASE_URL,qaOrigin,'Only designated HALLO QA is allowed');
const base=process.env.FINANCE_QA_BASE_URL||'http://127.0.0.1:4197/hallotruck/';
const origin=new URL(base).origin;assert.ok(['127.0.0.1','localhost'].includes(new URL(base).hostname),'Use a local, unpublished build only');
const out=path.resolve(process.env.FINANCE_QA_OUTPUT||'verification/finance-v3-xlsx-hosted');await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
try{
 const context=await browser.newContext({acceptDownloads:true,timezoneId:'Africa/Addis_Ababa',locale:'en-US',...(state?{storageState:state}:{})});
 await context.route('**/*',r=>[origin,qaOrigin].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
 const page=await context.newPage();let source;let authorizedProfile=false;let assignmentsRead=false;const assignments=new Map(),plates=new Map();
 page.on('response',async response=>{
  if(!response.url().startsWith(qaOrigin))return;
  if(response.url().includes('/rest/v1/rpc/admin_finance_v3_report')&&response.ok())source=await response.json();
  if(new URL(response.url()).pathname==='/rest/v1/orders'&&response.ok()){const rows=await response.json();for(const row of rows)assignments.set(row.id,row.truck_id);assignmentsRead=true;}
  if(new URL(response.url()).pathname==='/rest/v1/trucks'&&response.ok()){for(const row of await response.json())plates.set(row.id,typeof row.plate_number==='string'&&row.plate_number.trim()?row.plate_number:null);}
  if(response.url().includes('/rest/v1/profiles')&&response.ok()){
   const data=await response.json();const rows=Array.isArray(data)?data:[data];authorizedProfile=authorizedProfile||rows.some(p=>p?.role==='admin'&&p?.driver_status!=='suspended');
  }
 });
 await page.addInitScript(()=>{window.__xlsxType='';const original=URL.createObjectURL.bind(URL);URL.createObjectURL=b=>{window.__xlsxType=b.type;return original(b);};});
 await page.goto(base+'#/admin/finance');
 if(!state){await page.getByLabel('Email address',{exact:true}).fill(email);await page.getByLabel('Password',{exact:true}).fill(password);await page.getByRole('button',{name:'Open control center',exact:true}).click();}
 await page.getByRole('heading',{name:'Finance Dashboard V3',exact:true}).waitFor({timeout:30000});
 await page.getByLabel(/^Date range/).selectOption('all');
 await page.getByRole('button',{name:'Excel page',exact:true}).waitFor();
 for(let i=0;i<100&&(!source||!await page.getByRole('button',{name:'Excel page',exact:true}).isEnabled());i++)await page.waitForTimeout(200);
 assert.ok(authorizedProfile,'Genuine QA Admin profile response required');assert.ok(source?.drilldown?.rows,'Genuine QA Finance RPC response required');
 const syntheticSession=await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('sb-')&&k.endsWith('-auth-token')).some(k=>{try{return /^hallo-admin-qa-admin-.*@example\.test$/.test(JSON.parse(localStorage.getItem(k))?.user?.email||'');}catch{return false;}}));assert.ok(syntheticSession,'Only the existing synthetic QA Admin session is permitted');
 assert.ok(!source.drilldown.rows.length||assignmentsRead,'Authorized QA order assignments response required');
 const expected=source.drilldown.rows.map(row=>({...row,plate_number:plates.get(assignments.get(row.order_id))??null}));const articles=await page.locator('article').allTextContents();
 for(const row of expected)assert.ok(articles.some(t=>t.includes(row.tracking_id)&&t.includes(row.driver_name||'Unassigned driver')),'Source row not displayed');
 assert.deepEqual(await page.locator('[data-finance-plate]').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('data-finance-plate'))),expected.map(row=>row.plate_number||''));
 const pending=page.waitForEvent('download');await page.getByRole('button',{name:'Excel page',exact:true}).click();const file=await pending;assert.equal(file.suggestedFilename(),'hallo-finance-v3-page.xlsx');assert.equal(await file.failure(),null);await file.saveAs(path.join(out,'authenticated-page.xlsx'));
 const mime=await page.evaluate(()=>window.__xlsxType);assert.equal(mime,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
 await page.screenshot({path:path.join(out,'authenticated-finance.png'),fullPage:true});
 const report={classification:'Real designated QA Supabase Auth and RPC; no production access',sourceRows:source.drilldown.total,results:[{test:'genuine Admin sign-in, Finance route and browser download',status:'PASS'}],samples:[{file:'authenticated-page.xlsx',type:mime,expected,displayedRows:expected.length}]};
 await writeFile(path.join(out,'browser-results.json'),JSON.stringify(report,null,2));console.log('PASS genuine hosted QA Admin download; validate with finance-v3-xlsx-validate.py');
}finally{await browser.close();}
