import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';import {fileURLToPath} from 'node:url';
const out=await build({entryPoints:[fileURLToPath(new URL('../src/customer-place-confirmation.ts',import.meta.url))],bundle:true,write:false,platform:'node',format:'esm'});
const{exactCustomerPlace}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].text).toString('base64'));
const adama={label:'Adama, Oromia, Ethiopia',name:'Adama',kind:'locality',coordinates:[39.27,8.54]};
test('exact provider city confirmation preserves its full label and coordinates',()=>assert.equal(exactCustomerPlace(' adama ',[adama]),adama));
test('ambiguous cities and partial text require a user choice',()=>{assert.equal(exactCustomerPlace('Ada',[adama]),null);assert.equal(exactCustomerPlace('Adama',[adama,{...adama,label:'Adama, Other region',coordinates:[39.5,13]}]),null);assert.equal(exactCustomerPlace('missing',[]),null)});
test('full provider labels can disambiguate cities',()=>assert.equal(exactCustomerPlace(adama.label,[adama,{...adama,label:'Adama, Other region'}]),adama));

test('a business with a matching short name is not silently treated as a city',()=>assert.equal(exactCustomerPlace('Adama',[{...adama,kind:'place',label:'Adama, Business district, Ethiopia'}]),null));

test('MapTiler canonical Adama county identity confirms the city without guessing other counties',()=>{
 const actual={label:'Adama, Ethiopia',name:'Adama',kind:'place',providerId:'county.18973',coordinates:[39.270546063780785,8.54102616721442]};
 assert.equal(exactCustomerPlace('Adama',[actual]),actual);
 assert.equal(exactCustomerPlace('Adama',[{...actual,providerId:'poi.18973'}]),null);
});
