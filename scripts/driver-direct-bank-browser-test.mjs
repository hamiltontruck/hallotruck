import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync,mkdirSync} from 'node:fs';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {dirname} from 'node:path';
const require=createRequire(import.meta.url);
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
const root=process.cwd();
const cssDir='apps/driver-mobile-app/dist/assets';
const cssPath=process.env.DRIVER_QA_CSS_PATH || (existsSync(cssDir) && cssDir+'/'+readdirSync(cssDir).find(name=>/^index-.*\.css$/.test(name)));
assert(cssPath && existsSync(cssPath),'Build Driver app CSS before browser QA');
const css=readFileSync(cssPath,'utf8');
const entry=`import React from 'react';import{createRoot}from'react-dom/client';
import{DriverDirectBankPaymentForm}from'./apps/driver-mobile-app/src/driver/DriverDirectBankPaymentForm';
import{DriverDeliveryProofPanel}from'./apps/driver-mobile-app/src/driver/DriverDeliveryProofPanel';
import{directBankCopy}from'./apps/driver-mobile-app/src/driver/driver-direct-bank.model';
const q=new URL(location.href).searchParams;const language=q.get('lang')||'en';window.labels=directBankCopy(language);window.calls=[];
createRoot(document.getElementById('root')).render(q.get('view')==='wallet'
 ? <DriverDirectBankPaymentForm userId="qa-driver" orderId="qa-order" tripAmountEtb={25100} language={language} onConfirmed={async()=>{window.completed=true}}/>
 : <DriverDeliveryProofPanel trip={{id:'qa-order',trackingId:'QA-DIRECT-BANK',status:'in_transit',selectedPaymentMethod:'bank_telebirr',priceEtb:25100}} userId="qa-driver" language={language} onDelivered={()=>{window.completed=true}}/>);`;
const bundle=await build({stdin:{contents:entry,resolveDir:root,loader:'jsx'},bundle:true,write:false,format:'esm',jsx:'automatic',alias:{react:dirname(require.resolve('react/package.json')),'react-dom':dirname(require.resolve('react-dom/package.json'))},plugins:[{name:'isolated-driver-services',setup(b){
 b.onResolve({filter:/driver-wallet\.service$/},()=>({path:'wallet',namespace:'qa'}));
 b.onResolve({filter:/driver-delivery-proof\.service$/},()=>({path:'delivery',namespace:'qa'}));
 b.onLoad({filter:/.*/,namespace:'qa'},args=>({contents:args.path==='wallet'
 ? `export async function confirmDriverDirectBankPayment(input){window.calls.push(input);await new Promise(r=>setTimeout(r,80));if(input.reference==='duplicate')throw Error('Duplicate transaction reference');}`
 : `export async function submitDriverDeliveryProof(input){window.calls.push({result:input.draft.paymentResult,provider:input.draft.bankProvider,reference:input.draft.bankReference,amount:input.draft.amountCollected});if(input.draft.paymentResult!=='bank_received_by_driver')throw Error('Wrong custody');}`}));
 }}]});
const server=createServer((req,res)=>{if(req.url.startsWith('/bundle')){res.setHeader('Content-Type','text/javascript');res.end(bundle.outputFiles[0].text)}else if(req.url.startsWith('/style')){res.setHeader('Content-Type','text/css');res.end(css)}else{res.setHeader('Content-Type','text/html');res.end('<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/style.css"><div id="root" class="min-w-0 p-4"></div><script type="module" src="/bundle.js"></script>')}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const chrome=process.env.CHROME_PATH||['/usr/bin/chromium','/usr/bin/google-chrome','/usr/bin/chromium-browser'].find(existsSync);
assert(chrome,'Chromium is required');
const browser=await chromium.launch({executablePath:chrome,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const out=process.env.DRIVER_QA_OUTPUT||'artifacts/driver-direct-bank';mkdirSync(out,{recursive:true});
try{
 for(const lang of ['en','om','am']){
  const page=await browser.newPage({viewport:{width:390,height:844}});
  await page.goto(`http://127.0.0.1:${server.address().port}/?view=wallet&lang=${lang}`);
  const labels=await page.evaluate(()=>window.labels);
  await page.getByRole('button',{name:labels.title,exact:true}).click();
  const form=page.locator('form');
  assert(await form.getByRole('button',{name:labels.confirm,exact:true}).isDisabled());
  await form.getByLabel(labels.provider,{exact:true}).selectOption('cbe');
  await form.getByLabel(labels.reference,{exact:true}).fill('duplicate');
  await form.getByRole('button',{name:labels.confirm,exact:true}).evaluate(el=>{el.click();el.click()});
  await page.getByRole('alert').waitFor();
  assert.equal(await page.evaluate(()=>window.calls.length),1,'Repeated click submitted twice');
  assert.equal(await form.getByLabel(labels.reference,{exact:true}).inputValue(),'duplicate');
  for(const width of [320,360,390,412,430]){await page.setViewportSize({width,height:844});assert(await form.evaluate(el=>el.scrollWidth<=el.clientWidth&&document.documentElement.scrollWidth<=innerWidth),lang+' wallet overflow '+width)}
  await form.getByLabel(labels.reference,{exact:true}).fill('qa-actual-driver-reference');
  await page.screenshot({path:out+`/wallet-${lang}.png`,fullPage:true});
  await form.getByRole('button',{name:labels.confirm,exact:true}).click();
  await page.waitForFunction(()=>window.completed===true);
  assert.equal(await page.evaluate(()=>window.calls.at(-1).amountEtb),25100);
  await page.goto(`http://127.0.0.1:${server.address().port}/?view=delivery&lang=${lang}`);
  await page.getByRole('button').first().click();
  await page.locator('input[autocomplete="name"]').fill('QA Receiver');
  await page.locator('input[type="file"]').last().setInputFiles({name:'qa.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=','base64')});
  const canvas=page.locator('canvas');await canvas.scrollIntoViewIfNeeded();const box=await canvas.boundingBox();await page.mouse.move(box.x+10,box.y+10);await page.mouse.down();await page.mouse.move(box.x+50,box.y+30);await page.mouse.up();
  await page.locator('[data-driver-payment-choice="direct-bank"] button').click();
  await page.getByLabel(labels.provider,{exact:true}).selectOption('telebirr');
  await page.getByLabel(labels.reference,{exact:true}).fill('qa-driver-telebirr');
  await page.locator('input[inputmode="decimal"]').fill('25099');assert(await page.locator('button[type="submit"]').isDisabled());
  await page.locator('input[inputmode="decimal"]').fill('25100');
  for(const width of [320,360,390,412,430]){await page.setViewportSize({width,height:844});assert(await page.locator('form').evaluate(el=>el.scrollWidth<=el.clientWidth&&document.documentElement.scrollWidth<=innerWidth),lang+' delivery overflow '+width)}
  await page.screenshot({path:out+`/delivery-${lang}.png`,fullPage:true});
  await page.locator('button[type="submit"]').click();await page.waitForFunction(()=>window.completed===true);
  assert.deepEqual(await page.evaluate(()=>window.calls[0]),{result:'bank_received_by_driver',provider:'telebirr',reference:'qa-driver-telebirr',amount:'25100'});
  await page.close();
 }
 console.log('PASS direct Driver Bank/Telebirr UI: delivery, post-delivery collection, EN/OM/AM, 320–430px, exact amount and retained duplicate-reference retry (mock services; no production writes)');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
