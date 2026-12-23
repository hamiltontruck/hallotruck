import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
const result=await build({entryPoints:[fileURLToPath(new URL('../src/customer-place-presentation.ts',import.meta.url))],bundle:true,write:false,platform:'node',format:'esm'});
const {describeCustomerPlace,uniqueCustomerPlaces}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
test('place suggestions remove duplicate display labels without merging different localities',()=>{
 const one={label:'Adama, Oromia, Ethiopia',coordinates:[39.2695,8.5414],providerId:'place.1'};
 const duplicate={...one,label:' ADAMA , Oromia , Ethiopia ',providerId:'place.2'};
 const other={label:'Adama, Tigray, Ethiopia',coordinates:[39.5,13.5],providerId:'place.3'};
 assert.deepEqual(uniqueCustomerPlaces([one,duplicate,other]),[one,other]);
});
test('selected place has a short title and latitude/longitude detail without changing routing coordinates',()=>{
 const place={label:'Adama, Oromia, Ethiopia',coordinates:[39.2695,8.5414]};
 assert.deepEqual(describeCustomerPlace(place),{title:'Adama',detail:'Oromia, Ethiopia',coordinates:'8.5414, 39.2695'});
 assert.deepEqual(place.coordinates,[39.2695,8.5414]);
});
test('the provider identity retains the first localized result and rejects non-finite coordinates',()=>{
 const local={label:'Finfinne, Itoophiyaa',name:'Finfinne',context:'Itoophiyaa',coordinates:[38.75,9.03],providerId:'city.1'};
 assert.deepEqual(uniqueCustomerPlaces([local,{...local,label:'Addis Ababa, Ethiopia'},{label:'Invalid',coordinates:[NaN,1]}]),[local]);
 assert.equal(describeCustomerPlace(local).title,'Finfinne');
});
