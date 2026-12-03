import assert from 'node:assert/strict';
import { build } from 'esbuild';

const result = await build({
  entryPoints: ['src/services/admin-payment-assignment.service.ts'],
  bundle: true, write: false, platform: 'node', format: 'esm',
  plugins: [{name:'authorized-fixture',setup(builder){
    builder.onResolve({filter:/supabase\.client$/},()=>({path:'supabase',namespace:'fixture'}));
    builder.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`
      export const supabase={from(table){let id;globalThis.assignmentQueries.push({table});
        const query={select(columns){globalThis.assignmentQueries.at(-1).columns=columns;return query},
          eq(column,value){id=value;globalThis.assignmentQueries.at(-1).filter={column,value};return query},
          async maybeSingle(){return {data:globalThis.assignmentRows[table]?.[id]??null,error:globalThis.assignmentFailure?{message:'Assignment denied'}:null}}};return query;}};
    `}));
  }}],
});
const {getAdminPaymentAssignment} = await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
globalThis.assignmentQueries=[];
globalThis.assignmentRows={profiles:{'partner-driver':{id:'partner-driver',full_name:'Fami Musa',driver_status:'approved'}},trucks:{'partner-truck':{id:'partner-truck',plate_number:'ET-87665'}}};
const order={driver_id:'partner-driver',truck_id:'partner-truck'};
const assignment=await getAdminPaymentAssignment(order);
assert.equal(assignment.driver.full_name,'Fami Musa');
assert.equal(assignment.truck.plate_number,'ET-87665');
assert.deepEqual(assignmentQueries.map(q=>q.filter),[{column:'id',value:order.driver_id},{column:'id',value:order.truck_id}]);
assert.equal(assignmentQueries.length,2,'Resolve only selected assignment, without workspace roster or all drivers');
assignmentQueries.length=0;
assert.deepEqual(await getAdminPaymentAssignment({driver_id:null,truck_id:null}),{driver:null,truck:null});
assert.equal(assignmentQueries.length,0);
assert.deepEqual(await getAdminPaymentAssignment({driver_id:'missing',truck_id:'missing'}),{driver:null,truck:null});
globalThis.assignmentFailure=true;
await assert.rejects(getAdminPaymentAssignment(order),/Assignment denied/);
console.log('PASS: Finance resolves partner assignments by exact ID; unassigned/missing/denied references stay truthful');
