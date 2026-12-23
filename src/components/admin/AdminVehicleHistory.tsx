import { useEffect, useRef, useState } from "react";
import { getAdminVehicleHistory, type VehicleHistoryPage, type VehicleHistoryTarget } from "../../services/admin-vehicle-history.service";

function timestamp(value: string | null | undefined) {
  return value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString() : "Not recorded";
}
function label(value: string) { return value.replaceAll("_", " "); }

export function AdminVehicleHistory({ target, registeredAt }: { target: VehicleHistoryTarget; registeredAt?: string | null }) {
  const [data, setData] = useState<VehicleHistoryPage | null>(null);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(0);
  const inFlight = useRef(false);
  useEffect(() => () => { request.current++; }, []);
  async function load(nextPage: number) {
    if (inFlight.current) return;
    inFlight.current = true;
    const current = ++request.current;
    setLoading(true); setError("");
    try {
      const next = await getAdminVehicleHistory(target, nextPage);
      if (request.current !== current) return;
      setData(previous => ({ ...next, events: nextPage === 0 ? next.events : [...new Map([...(previous?.events ?? []), ...next.events].map(event => [event.id, event])).values()] }));
      setPage(nextPage);
    } catch (failure) {
      if (request.current === current) setError(failure instanceof Error ? failure.message : "Vehicle history could not be loaded.");
    } finally {
      if (request.current === current) { inFlight.current = false; setLoading(false); }
    }
  }
  return <div className="mt-3 min-w-0 text-xs" data-admin-vehicle-history>
    <p className="text-steel">Registered on: <time dateTime={data?.registeredAt ?? registeredAt ?? undefined}>{data || registeredAt ? timestamp(data?.registeredAt ?? registeredAt) : "Open history to view registration date"}</time></p>
    <details className="mt-2" onToggle={event => { if (event.currentTarget.open && !data && !inFlight.current) void load(0); }}>
      <summary className="min-h-11 cursor-pointer py-3 font-semibold text-emerald-700">Vehicle history</summary>
      <div className="rounded-xl border border-asphalt/10 p-3" aria-busy={loading}>
        <p className="text-steel">Recorded vehicle changes, newest first.</p>
        {loading && <p role="status" className="mt-3">Loading vehicle history…</p>}
        {error && <div className="mt-3"><p role="alert" className="break-words text-route">{error}</p><button type="button" disabled={loading} onClick={() => void load(data ? page + 1 : 0)} className="mt-2 min-h-11 border px-3">Retry history</button></div>}
        {data && !data.events.length && <p className="mt-3 text-steel">No recorded changes for this vehicle.</p>}
        {data && data.events.length > 0 && <ol className="mt-3 divide-y divide-asphalt/10">{data.events.map(event => <li key={event.id} className="min-w-0 py-3">
          <p className="font-semibold capitalize">{label(event.event_type)} · {event.source}</p>
          <time dateTime={event.created_at} className="mt-1 block text-steel">{timestamp(event.created_at)}</time>
          {event.reason && <p className="mt-1 break-words">{event.reason}</p>}
          {typeof event.new_values.status === "string" && <p className="mt-1 break-words capitalize">Status: {typeof event.old_values.status === "string" ? `${label(event.old_values.status)} → ` : ""}{label(event.new_values.status)}</p>}
        </li>)}</ol>}
        {data?.hasMore && !error && <button type="button" disabled={loading} onClick={() => void load(page + 1)} className="mt-3 min-h-11 border px-3 disabled:opacity-40">Load older history</button>}
      </div>
    </details>
  </div>;
}
