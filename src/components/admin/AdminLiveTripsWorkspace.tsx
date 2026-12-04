import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { getAdminActiveTrips, type ActiveTripPage } from "../../services/admin-live-trips.service";
import type { AdminOrder, Driver, Truck } from "../../services/admin.service";
import { AdminLiveTripsPanel } from "./AdminLiveTripsPanel";

export function AdminLiveTripsWorkspace({ trucks, drivers, onManage }: { trucks: Truck[]; drivers: Driver[]; onManage: (order: AdminOrder) => void }) {
  const [params,setParams] = useSearchParams();
  const selectedId = params.get("trip");
  const [query,setQuery] = useState(""); const [search,setSearch] = useState("");
  const [status,setStatus] = useState("all"); const [page,setPage] = useState(1);
  const [loadedKey,setLoadedKey] = useState("");
  const [report,setReport] = useState<ActiveTripPage | null>(null);
  const [loading,setLoading] = useState(true); const [error,setError] = useState(""); const [revision,setRevision] = useState(0);
  const request = useRef(0); const jump = useRef(false); const detail = useRef<HTMLElement>(null);
  useEffect(() => { const timer=setTimeout(()=>setSearch(query.trim()),300);return()=>clearTimeout(timer); },[query]);
  useEffect(() => {
    let active=true;
    async function load(silent=false) {
      const id=++request.current;if(!silent)setLoading(true);
      try { const next=await getAdminActiveTrips({page,search,status,selectedId});if(!active||id!==request.current)return;setReport(next);setLoadedKey(`${next.page}|${search}|${status}`);setError("");if(next.page!==page)setPage(next.page); }
      catch(failure){if(active&&id===request.current)setError(failure instanceof Error?failure.message:"Active trips could not be loaded.");}
      finally{if(active&&id===request.current)setLoading(false);}
    }
    void load();const timer=setInterval(()=>void load(true),10000);
    return()=>{active=false;request.current++;clearInterval(timer);};
  },[page,search,status,selectedId,revision]);
  const selected=report?.selected?.id===selectedId?report.selected:null;
  useEffect(()=>{if(selected&&jump.current){jump.current=false;detail.current?.scrollIntoView({behavior:"smooth",block:"start"});}},[selected]);
  const selectedOrders=useMemo(()=>selected?[selected]:[],[selected]);
  const selectedTrucks=useMemo(()=>selected?.truck_id?[...trucks.filter(truck=>truck.id!==selected.truck_id),{id:selected.truck_id,plate_number:selected.plate_number??"Plate unavailable",vehicle_type:selected.vehicle_type,capacity_tons:selected.truck_capacity_tons,status:selected.truck_status??"unknown",created_at:selected.truck_created_at??"",gps_provider:selected.gps_provider}]:trucks,[selected,trucks]);
  const selectedDrivers=useMemo(()=>selected?.driver_id?[{id:selected.driver_id,full_name:selected.driver_name,phone:selected.driver_phone,driver_status:selected.driver_status}]:drivers,[selected,drivers]);
  function select(id:string|null){if(id===selectedId){detail.current?.scrollIntoView({behavior:"smooth",block:"start"});return;}jump.current=Boolean(id);setLoading(true);const next=new URLSearchParams(params);if(id)next.set("trip",id);else next.delete("trip");setParams(next);}
  const searching=loading||query.trim()!==search;
  return <div data-admin-live-trips-workspace>
    <section className="mb-5 min-w-0 rounded-2xl border border-asphalt/10 bg-white p-4 sm:p-6" aria-label="Active trip search">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-display text-xl font-semibold">Active trips</h2><span className="rounded-full bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">{report?`${report.totalActive.toLocaleString()} active`:"Loading trips…"}</span></div>
      <p className="mt-2 text-xs text-steel">Search all active trips, then select the shipment to track.</p>
      <label className="mt-4 block text-xs font-semibold">Search trip, plate or driver<input type="search" value={query} onChange={event=>{setQuery(event.target.value);setPage(1);}} maxLength={120} placeholder="Tracking number, plate, driver or phone" className="mt-2 min-h-12 w-full min-w-0 rounded-xl border border-asphalt/20 px-3 text-sm"/></label>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Active trip status">{([['all','All'],['accepted','Assigned'],['in_transit','In transit']] as const).map(([value,label])=><button key={value} type="button" aria-pressed={status===value} onClick={()=>{if(status===value)return;setLoading(true);setStatus(value);setPage(1);}} className={`min-h-11 rounded-xl border px-4 text-xs font-semibold ${status===value?'bg-asphalt text-white':'bg-white'}`}>{label}</button>)}</div>
      {error&&<div className="mt-3"><p role="alert" className="break-words text-sm text-route">{error}</p><button type="button" onClick={()=>setRevision(value=>value+1)} className="mt-2 min-h-11 border px-4 text-xs">Retry active trips</button></div>}
      <div className="mt-4 max-h-[480px] overflow-y-auto rounded-xl border border-asphalt/10" aria-busy={searching}>
        {searching?<p role="status" className="p-5 text-sm text-steel">Searching active trips…</p>:loadedKey!==`${page}|${search}|${status}`?<p className="p-5 text-sm text-steel">Active trip results are unavailable. Retry the search.</p>:report?.rows.length?report.rows.map(trip=><button key={trip.id} type="button" aria-label={`Select trip ${trip.tracking_id}`} aria-pressed={selectedId===trip.id} onClick={()=>select(trip.id)} className={`block w-full min-w-0 border-b border-asphalt/10 p-4 text-left ${selectedId===trip.id?'bg-emerald-50 ring-inset ring-2 ring-emerald-700':'bg-white hover:bg-bone'}`}><span className="flex flex-wrap justify-between gap-2"><strong className="break-all text-sm">{trip.tracking_id}</strong><span className="text-xs capitalize text-emerald-700">{trip.status.replaceAll('_',' ')}</span></span><span className="mt-2 block break-words text-sm font-semibold">{trip.plate_number??'Plate unavailable'} · {trip.driver_name??trip.driver_phone??'Driver unavailable'}</span><span className="mt-1 block break-words text-xs text-steel">{trip.pickup_address} → {trip.dropoff_address}</span></button>):<p className="p-5 text-sm text-steel">No active trips match this search.</p>}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs"><span>{report?`${report.total.toLocaleString()} matching · Page ${report.page} of ${report.totalPages}`:''}</span><div className="flex gap-2"><button type="button" disabled={searching||page<=1} onClick={()=>{setLoading(true);setPage(value=>value-1);}} className="min-h-11 rounded-xl border px-4 disabled:opacity-40">Previous trips</button><button type="button" disabled={searching||!report||page>=report.totalPages} onClick={()=>{setLoading(true);setPage(value=>value+1);}} className="min-h-11 rounded-xl border px-4 disabled:opacity-40">Next trips</button></div></div>
    </section>
    <section ref={detail} className="mb-4 scroll-mt-24 lg:sticky lg:top-20 lg:z-10 rounded-2xl border border-emerald-700/25 bg-white p-4" aria-label="Selected trip">
      {selected?<><p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Selected trip</p><h2 className="mt-1 break-all text-lg font-bold">{selected.tracking_id}</h2><p className="mt-1 break-words text-sm font-semibold">Truck: {selected.plate_number??'Unavailable'} · Driver: {selected.driver_name??selected.driver_phone??'Unavailable'}</p><p className="mt-1 break-words text-xs text-steel">{selected.pickup_address} → {selected.dropoff_address}</p></>:<p role="status" className="text-sm text-steel">{selectedId?(loading?'Loading selected trip…':error?'Selected trip could not be refreshed.':'Selected trip is no longer active or available.'):'Select a trip above to open its driver, vehicle and GPS.'}</p>}
      {selectedId && <button type="button" onClick={()=>select(null)} className="mt-2 min-h-11 text-xs font-semibold underline">Clear selected trip</button>}
    </section>
    {(!selectedId||selected)&&<AdminLiveTripsPanel orders={selectedOrders} trucks={selectedTrucks} drivers={selectedDrivers} onManage={onManage} selectionOnly/>}
  </div>;
}
