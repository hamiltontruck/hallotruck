import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import http from 'node:http';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
assert.ok(existsSync('src/components/admin/AdminCompleteDelivery.tsx'),'Shared Admin delivery form must exist');
const result=await build({stdin:{contents:`
 import React from 'react';import{createRoot}from'react-dom/client';import{AdminCompleteDelivery}from'./src/components/admin/AdminCompleteDelivery';
 window.calls=[];window.uploads=[];window.removals=[];window.busy=false;window.closeCallbacks=0;window.completion=null;window.refreshed=0;window.fail=false;window.uploadUncertain=false;window.duplicateUpload=null;window.historyFailure=false;window.loseSuccess=false;
 const order='00000000-0000-4000-8000-000000000010';
 const root=createRoot(document.getElementById('root'));window.unmount=()=>root.unmount();root.render(<React.StrictMode><AdminCompleteDelivery orderId={order} status='in_transit' onCompleted={()=>{window.refreshed++}} onBusyChange={value=>window.busy=value} onCloseAfterCompletion={()=>{window.closeCallbacks++}}/></React.StrictMode>);
 `,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic',plugins:[{name:'fixture',setup(b){
 b.onResolve({filter:/supabase\.client$/},()=>({path:'io',namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`
 export const supabase={auth:{async getUser(){return {data:{user:{id:'00000000-0000-4000-8000-000000000001'}},error:null}}},
 storage:{from(){return {async upload(path){window.uploads.push(path);if(window.uploadUncertain){window.uploadUncertain=false;window.duplicateUpload=path;return {error:{message:'Upload response lost'}}}if(window.duplicateUpload===path){window.duplicateUpload=null;return {error:{statusCode:'409',message:'The resource already exists'}}}return {error:null}},async remove(paths){window.removals.push(...paths);return {error:null}},async createSignedUrl(){return {data:{signedUrl:'https://invalid.test/proof'},error:null}}}}},
 from(table){const q={select(){return q},eq(){return q},async maybeSingle(){return {data:table==='admin_delivery_completions'?window.completion:null,error:window.historyFailure?{message:'History temporarily unavailable'}:null}}};return q},
 async rpc(name,args){window.calls.push({name,args});await new Promise(r=>setTimeout(r,150));
 if(window.fail)return {data:null,error:{message:'Server rejected completion',code:'22023'}};
 if(!window.completion)window.completion={id:'completion-1',order_id:args.p_order_id,request_id:args.p_request_id,actor_id:'00000000-0000-4000-8000-000000000001',actor_name:'QA Admin',recipient_name:args.p_recipient_name,reason:args.p_reason,missing_evidence_reason:args.p_missing_evidence_reason,photo_path:args.p_photo_path,signature_path:args.p_signature_path,original_driver_id:'driver',original_truck_id:'truck',completed_at:'2026-12-03T00:00:00Z'};
 if(window.loseSuccess){window.loseSuccess=false;window.historyFailure=true;return {data:null,error:{message:'Network response lost',code:'FETCH_ERROR'}}}
 return {data:'completion-1',error:null}}};
 `}));
 }}]});
const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end('<div id="root"></div><script>'+result.outputFiles[0].text+'</script>')});await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try{
 const binary=[process.env.CHROME_BIN,'/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser'].filter(Boolean).find(p=>spawnSync(p,['--version'],{encoding:'utf8'}).status===0);assert.ok(binary);
 browser=await chromium.launch({executablePath:binary,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
 const open=async()=>{await page.goto('http://127.0.0.1:'+server.address().port);await page.getByRole('button',{name:'Admin complete delivery',exact:true}).click();};
 const fill=async()=>{await page.getByLabel('Recipient name',{exact:true}).fill('Actual receiver');await page.getByLabel('Admin completion reason',{exact:true}).fill('Driver app failed after actual delivery');await page.getByLabel('Missing evidence reason',{exact:true}).fill('Receiver could not provide a photo or signature');await page.getByLabel('I confirm the goods were delivered and received',{exact:true}).check();};
 await open();await page.getByRole('button',{name:'Confirm delivered',exact:true}).click();assert.equal(await page.evaluate(()=>window.calls.length),0,'Incomplete form cannot submit');
 await fill();await page.evaluate(()=>window.fail=true);await page.getByRole('button',{name:'Confirm delivered',exact:true}).click();await page.getByRole('alert').filter({hasText:'Server rejected completion'}).waitFor({timeout:5000});
 assert.equal(await page.getByLabel('Recipient name',{exact:true}).inputValue(),'Actual receiver');
 await page.evaluate(()=>window.fail=false);await page.getByRole('button',{name:'Confirm delivered',exact:true}).click();await page.getByText('QA Admin',{exact:false}).waitFor();
 assert.equal(await page.evaluate(()=>window.refreshed),1);
 let calls=await page.evaluate(()=>window.calls);assert.equal(calls.length,2);assert.equal(calls[0].args.p_request_id,calls[1].args.p_request_id);assert.equal(calls[1].args.p_confirmed,true);assert.equal(calls[1].args.p_photo_path,null);assert(calls.every(c=>c.name==='admin_complete_delivery'),'No release/payment mutation');
 await open();await fill();await page.getByLabel('Delivery photo (optional)',{exact:true}).setInputFiles({name:'photo.jpg',mimeType:'image/jpeg',buffer:Buffer.from('fixture')});
 await page.evaluate(()=>window.loseSuccess=true);await page.getByRole('button',{name:'Confirm delivered',exact:true}).click();await page.getByRole('alert').filter({hasText:'Network response lost'}).waitFor();
 const first=await page.evaluate(()=>({calls:window.calls,uploads:window.uploads,removals:window.removals}));assert.equal(first.uploads.length,1);assert.equal(first.removals.length,0,'Unknown commit outcome must retain evidence');
 await page.evaluate(()=>window.historyFailure=false);await page.getByRole('button',{name:'Confirm delivered',exact:true}).click();await page.getByText('QA Admin',{exact:false}).waitFor();
 assert.equal(await page.evaluate(()=>window.uploads.length),1,'Retry reuses uploaded proof');calls=await page.evaluate(()=>window.calls);assert.equal(calls[0].args.p_request_id,calls[1].args.p_request_id);
 await open();await fill();await page.getByLabel('Delivery photo (optional)',{exact:true}).setInputFiles({name:'photo.jpg',mimeType:'image/jpeg',buffer:Buffer.from('fixture')});await page.evaluate(()=>window.uploadUncertain=true);
 await page.getByRole('button',{name:'Confirm delivered',exact:true}).click();await page.getByRole('alert').filter({hasText:'Upload response lost'}).waitFor();
 assert.equal(await page.evaluate(()=>window.calls.length),0);await page.getByRole('button',{name:'Confirm delivered',exact:true}).click();await page.getByText('QA Admin',{exact:false}).waitFor({timeout:5000});
 await open();await fill();await page.getByLabel('Delivery photo (optional)',{exact:true}).setInputFiles({name:'photo.jpg',mimeType:'image/jpeg',buffer:Buffer.from('fixture')});await page.getByLabel('Recipient signature image (optional)',{exact:true}).setInputFiles({name:'signature.png',mimeType:'image/png',buffer:Buffer.from('fixture')});await page.getByRole('button',{name:'Close delivery form',exact:true}).click();await page.getByRole('button',{name:'Admin complete delivery',exact:true}).click();await page.getByLabel('Recipient name',{exact:true}).waitFor();
 await page.getByLabel('Missing evidence reason',{exact:true}).waitFor({timeout:5000});assert.equal(await page.getByLabel('Missing evidence reason',{exact:true}).count(),1,'Reopening cannot silently retain files absent from the visible inputs');
 await page.getByLabel('I confirm the goods were delivered and received',{exact:true}).check();await page.getByRole('button',{name:'Confirm delivered',exact:true}).click();await page.getByText('QA Admin',{exact:false}).waitFor();assert.equal((await page.evaluate(()=>window.calls))[0].args.p_photo_path,null);
 await open();await fill();await page.getByLabel('Delivery photo (optional)',{exact:true}).setInputFiles({name:'photo.jpg',mimeType:'image/jpeg',buffer:Buffer.from('fixture')});await page.getByLabel('Recipient signature image (optional)',{exact:true}).setInputFiles({name:'signature.png',mimeType:'image/png',buffer:Buffer.from('fixture')});await page.getByRole('button',{name:'Confirm delivered',exact:true}).click();await page.getByText('QA Admin',{exact:false}).waitFor();assert.equal((await page.evaluate(()=>window.calls))[0].args.p_missing_evidence_reason,null,'Full evidence must not submit a hidden missing-evidence reason');
 await open();await fill();await page.getByRole('button',{name:'Confirm delivered',exact:true}).click();assert.equal(await page.evaluate(()=>window.busy),true);await page.evaluate(()=>window.unmount());assert.equal(await page.evaluate(()=>window.busy),false,'Unmount must release parent busy state');await page.waitForFunction(()=>window.completion!==null);await page.waitForFunction(()=>window.refreshed===1,{},{timeout:5000});assert.equal(await page.evaluate(()=>window.closeCallbacks),0,'Committed old operation must not close another order');
 assert.deepEqual(errors,[]);console.log('PASS shared delivery form: validation, rejected input retained, authorized RPC, lost-response retry/evidence preservation, history and parent refresh');
}catch(error){const p=browser?.contexts()[0]?.pages()[0];console.error(await p?.locator('body').innerText());console.error(await p?.evaluate(()=>({calls:window.calls,completion:window.completion,historyFailure:window.historyFailure})));throw error;}finally{await browser?.close();await new Promise(r=>server.close(r));}
