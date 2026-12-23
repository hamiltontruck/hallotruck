// UI route authorization with a deliberately synthetic transport; NOT hosted Auth.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from 'playwright-core';
const root=process.cwd(),base='http://127.0.0.1:4198/hallotruck/',out=path.resolve('verification/finance-v3-xlsx');
await mkdir(out,{recursive:true});
const server=spawn(path.join(root,'node_modules/.bin/vite'),['preview','--host','127.0.0.1','--port','4198','--strictPort'],{stdio:'ignore'});
let browser;const results=[];
try{
 for(let i=0;i<100;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 const binary=process.env.CHROME_BIN||['google-chrome','chromium'].map(c=>spawnSync('which',[c],{encoding:'utf8'})).find(r=>r.status===0)?.stdout.trim();assert.ok(binary);
 browser=await chromium.launch({executablePath:binary,args:['--no-sandbox','--disable-dev-shm-usage']});
 for(const [role,status,allowed] of [['admin','approved',true],['ceo','approved',true],['admin','suspended',false],['driver','approved',false],['customer','approved',false],['partner','approved',false]]){
  const context=await browser.newContext({viewport:{width:320,height:900}});const page=await context.newPage();
  const user={id:'00000000-0000-0000-0000-000000000001',aud:'authenticated',role:'authenticated',email:'qa-fixture@example.invalid',app_metadata:{},user_metadata:{},created_at:'2026-12-01T00:00:00Z'};
  const payload=Buffer.from(JSON.stringify({sub:user.id,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url');
  const session={access_token:'eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.'+payload+'.fixture',refresh_token:'synthetic-fixture-only',expires_in:3600,token_type:'bearer',user};
  await page.route('**/*',r=>{
   const u=new URL(r.request().url());if(u.origin===new URL(base).origin)return r.continue();if(u.hostname!=='example.supabase.co')return r.abort();
   const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS','content-range':'0-0/0'};
   if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});
   let json=[];if(u.pathname==='/auth/v1/token')json=session;else if(u.pathname==='/auth/v1/user')json=user;else if(u.pathname.endsWith('/profiles')&&u.searchParams.get('select')==='role,driver_status')json={role,driver_status:status};
   else if(u.pathname.includes('/rest/v1/rpc/'))json={rows:[],total:0,page:1,pageSize:50,totalPages:1};
   return r.fulfill({json,headers});
  });
  await page.goto(base+'#/admin/finance');await page.getByRole('heading',{name:'CEO / Admin login',exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Excel page',exact:true}).count(),0);
  if(role==='admin'&&status==='approved')await page.screenshot({path:path.join(out,'fixture-anonymous-320.png')});
  await page.getByLabel('Email address',{exact:true}).fill(user.email);await page.getByLabel('Password',{exact:true}).fill('fixture-password');await page.getByRole('button',{name:'Open control center',exact:true}).click();
  if(allowed)await page.getByRole('heading',{name:'Finance Dashboard V3',exact:true}).waitFor();
  else{await page.getByRole('alert').filter({hasText:'does not have CEO or Admin access'}).waitFor();assert.equal(await page.getByRole('button',{name:'Excel page',exact:true}).count(),0);}
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  results.push({test:`${role} / ${status} Finance route ${allowed?'allowed':'denied'}`,status:'PASS'});await context.close();
 }
 await writeFile(path.join(out,'access-fixture-results.json'),JSON.stringify({classification:'Synthetic Auth API transport and real AdminGate UI; NOT genuine hosted sign-in',results},null,2));console.log('PASS Finance AdminGate fixture: anonymous blocked, active Admin/CEO allowed, suspended Admin/Driver/Customer/Partner denied');
}finally{await browser?.close();server.kill('SIGTERM');}
