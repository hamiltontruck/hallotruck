import {useEffect,useRef,useState,type FormEvent} from 'react';
import {loadOrderSchedule,rescheduleOrder} from '../../services/admin-order-schedule.service';

type Props={orderId:string;status:string;disabled:boolean;onBusyChange:(busy:boolean)=>void;onDispatchReady:(ready:boolean)=>void;onUpdated:()=>void|Promise<void>};
export function AdminOrderSchedule(props:Props){return <ScheduleForm key={props.orderId} {...props}/>;}
function ScheduleForm({orderId,status,disabled,onBusyChange,onDispatchReady,onUpdated}:Props){
 const [details,setDetails]=useState<Awaited<ReturnType<typeof loadOrderSchedule>>|null>(null);
 const [date,setDate]=useState('');const [reason,setReason]=useState('');const [error,setError]=useState('');const [success,setSuccess]=useState('');const [busy,setBusy]=useState(false);const [revision,setRevision]=useState(0);
 const mounted=useRef(false);const callbacks=useRef({onBusyChange,onDispatchReady,onUpdated});callbacks.current={onBusyChange,onDispatchReady,onUpdated};
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;callbacks.current.onBusyChange(false);};},[]);
 useEffect(()=>{let active=true;callbacks.current.onDispatchReady(false);void loadOrderSchedule(orderId).then(next=>{if(!active)return;setDetails(next);setDate(next.order.service_date??'');setError('');callbacks.current.onDispatchReady(next.ready);}).catch(e=>{if(active)setError(e instanceof Error?e.message:'Could not load dispatch eligibility.');});return()=>{active=false;};},[orderId,revision]);
 async function submit(event:FormEvent){event.preventDefault();if(!details||busy||disabled)return;setError('');setSuccess('');setBusy(true);callbacks.current.onBusyChange(true);
  try{await rescheduleOrder(orderId,date,details.order.service_date,reason);if(mounted.current){setDetails({...details,order:{...details.order,service_date:date}});setReason('');setSuccess('Service date saved. Payment and assignment have not changed.');setRevision(n=>n+1);}
   try{await callbacks.current.onUpdated();}catch{if(mounted.current)setError('Date saved, but the order list could not refresh. Refresh before assignment.');}
  }catch(e){if(mounted.current)setError(e instanceof Error?e.message:'Service date could not be saved.');}
  finally{callbacks.current.onBusyChange(false);if(mounted.current)setBusy(false);}
 }
 const editable=['quoted','placed'].includes(status)&&details&&!details.order.driver_id&&!details.order.truck_id&&['quoted','placed'].includes(details.order.status);
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Addis_Ababa',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 return <section aria-label="Service date and dispatch eligibility" className="mt-5 min-w-0 border border-asphalt/15 bg-bone p-4">
 <h3 className="font-semibold">Service date & assignment</h3>
 {error&&<p role="alert" className="mt-3 break-words text-sm text-route">{error}</p>}
 {!details?<><p className="mt-2 text-xs text-steel">Checking service date and payment eligibility…</p>{error&&<button type="button" disabled={disabled} onClick={()=>setRevision(n=>n+1)} className="mt-2 min-h-11 border px-3 text-xs">Retry schedule</button>}</>:<>
 <p className="mt-2 text-xs text-steel">Quoted and placed orders appear in Orders. Active trips begin after assignment.</p><p className="mt-2 text-sm">Current service date: <strong>{details.order.service_date??'Not set'}</strong></p>
 {!details.order.service_date&&<p className="mt-2 text-xs text-amber-dim">No service date is set. Driver V4 hides unscheduled jobs. Set the agreed service date here.</p>}
 {details.order.service_date&&details.order.service_date<today&&<p className="mt-2 text-xs text-amber-dim">This service date is in the past. Confirm a new date with the customer before assignment. The original creation date stays unchanged.</p>}
 {!details.ready?<p className="mt-3 border border-route/20 bg-route/5 p-3 text-sm text-route">{details.order.selected_payment_method==='bank_telebirr'?'Bank / Telebirr must be verified in full before assignment. This order is hidden from available driver jobs until payment is verified.':'Payment method and verified payment must be reviewed in Finance before assignment.'} Changing the service date does not confirm payment.</p>:<p className="mt-3 text-xs text-emerald-800">Payment permits dispatch. Driver approval, truck eligibility, documents and active-trip checks still apply.</p>}
 {editable?<form onSubmit={submit} aria-busy={busy} className="mt-4 grid gap-3"><label className="text-xs font-semibold">New service date<input type="date" required min={today} value={date} disabled={disabled||busy} onChange={e=>setDate(e.target.value)} className="mt-2 block min-h-12 w-full min-w-0 border border-asphalt/20 bg-white px-3 text-sm"/></label><label className="text-xs font-semibold">Date change reason<textarea required minLength={5} maxLength={500} value={reason} disabled={disabled||busy} onChange={e=>setReason(e.target.value)} className="mt-2 block w-full border border-asphalt/20 bg-white p-3 text-sm"/></label><button type="submit" disabled={disabled||busy||!date||date===details.order.service_date||reason.trim().length<5} className="min-h-12 bg-asphalt px-4 text-sm font-semibold text-white disabled:opacity-40">{busy?'Saving service date…':'Save service date'}</button></form>:<p className="mt-3 text-xs text-steel">Date changes are available only before driver and truck assignment.</p>}
 {details.history.length>0&&<details className="mt-4"><summary className="cursor-pointer text-xs font-semibold">Service-date history</summary>{details.history.map(item=><div key={item.id} className="mt-2 border-t border-asphalt/10 pt-2 text-xs"><p>{item.old_service_date??'Not set'} → {item.new_service_date} · {new Date(item.created_at).toLocaleString()}</p><p className="mt-1 whitespace-pre-wrap break-words">{item.reason}</p></div>)}</details>}
 </>}{success&&<p role="status" className="mt-3 text-sm text-emerald-800">{success}</p>}
 </section>;
}
