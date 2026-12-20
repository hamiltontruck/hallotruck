import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { classifyTrackingFreshness, type TrackingFreshness } from "../../domain/tracking-freshness";
import { supabase } from "../../services/supabase.client";
import type { AdminOrder, Driver, Truck } from "../../services/admin.service";

import { matchesFleetSearch, vehicleCamera } from "../../domain/admin-fleet-navigation";
import { preferHardware, type HardwareGpsPosition } from "../../domain/admin-hardware-gps";

type PresenceRow = {
  driver_id: string;
  is_available: boolean;
  accuracy_m: number | null;
  updated_at: string;
  location: { type?: string; coordinates?: number[] } | string | null;
};
type DriverTruckRow = Pick<Truck, "id" | "plate_number" | "vehicle_type"> & { driver_id: string | null };
type TripTelemetry = { recordedAt: string | null; speedKmh: number | null; heading: number | null };
type DriverPoint = PresenceRow & { lng: number; lat: number; freshness: TrackingFreshness; telemetry: TripTelemetry | null; source?: string; vehicle_id?: string; assignmentConflict?: boolean };

const mapTilerKey = import.meta.env.VITE_MAPTILER_KEY as string | undefined;
const mapStyle = `https://api.maptiler.com/maps/basic-v2/style.json?key=${mapTilerKey ?? ""}`;

function ewkbPoint(value: string): [number, number] | null {
  if (!/^[0-9a-f]+$/i.test(value) || value.length < 42 || value.length % 2 !== 0) return null;
  try {
    const bytes = new Uint8Array(value.match(/.{2}/g)!.map((byte) => Number.parseInt(byte, 16)));
    const view = new DataView(bytes.buffer);
    const littleEndian = view.getUint8(0) === 1;
    const type = view.getUint32(1, littleEndian);
    if ((type & 0xff) !== 1) return null;
    const hasSrid = (type & 0x20000000) !== 0;
    const offset = hasSrid ? 9 : 5;
    if (bytes.byteLength < offset + 16) return null;
    const lng = view.getFloat64(offset, littleEndian);
    const lat = view.getFloat64(offset + 8, littleEndian);
    return Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : null;
  } catch { return null; }
}

function coordinates(location: PresenceRow["location"]): [number, number] | null {
  if (location && typeof location === "object" && Array.isArray(location.coordinates)) {
    const [lng, lat] = location.coordinates.map(Number);
    if (Number.isFinite(lng) && Number.isFinite(lat)) return [lng, lat];
  }
  if (typeof location === "string") {
    const match = location.match(/POINT\s*\(\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\)/i);
    if (match) return [Number(match[1]), Number(match[2])];
    return ewkbPoint(location);
  }
  return null;
}

function ageLabel(value: string | null) {
  if (!value) return "No GPS received";
  const ms = new Date(value).getTime();
  if (!Number.isFinite(ms)) return "Unknown update";
  const seconds = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  return `${Math.floor(minutes / 60)}h ago`;
}

function markerElement(freshness: TrackingFreshness) {
  const element = document.createElement("button");
  element.type = "button";
  element.className = "grid h-9 w-9 place-items-center rounded-full border-2 border-white bg-asphalt text-xs font-bold text-white shadow-lg";
  element.dataset.trackingFreshness = freshness;
  element.textContent = "🚚";
  return element;
}

function assignedTruck(driverId: string, orders: AdminOrder[], trucks: Truck[], driverTrucks: DriverTruckRow[]) {
  if (driverId.startsWith("vehicle:")) return trucks.find(truck => truck.id === driverId.slice(8));
  const assignment = orders.find((order) => order.driver_id === driverId && order.truck_id && ["accepted", "in_transit"].includes(order.status));
  if (assignment?.truck_id) return trucks.find((truck) => truck.id === assignment.truck_id);
  return driverTrucks.find((truck) => truck.driver_id === driverId);
}

function activeOrderForDriver(driverId: string, orders: AdminOrder[]) {
  return orders.find((order) => order.driver_id === driverId && ["accepted", "in_transit"].includes(order.status));
}

function telemetryText(telemetry: TripTelemetry | null) {
  if (!telemetry) return "Speed — · Heading —";
  const speed = telemetry.speedKmh == null ? "—" : `${Math.round(telemetry.speedKmh)} km/h`;
  const heading = telemetry.heading == null ? "—" : `${Math.round(telemetry.heading)}°`;
  return `Speed ${speed} · Heading ${heading}`;
}

export function AdminOnlineDriversMap({ drivers, trucks, orders, hardwarePositions = [], driverIds, contextLabel }: { contextLabel?: string; driverIds?: string[]; drivers: Driver[]; trucks: Truck[]; orders: AdminOrder[]; hardwarePositions?: HardwareGpsPosition[] }) {
  const scopeKey = driverIds ? [...new Set(driverIds)].sort().join(",") : null;
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markers = useRef<Map<string, maplibregl.Marker>>(new Map());
  const framedDrivers = useRef("");
  const [presence, setPresence] = useState<PresenceRow[]>([]);
  const [driverTrucks, setDriverTrucks] = useState<DriverTruckRow[]>([]);
  const [telemetryByDriver, setTelemetryByDriver] = useState<Record<string, TripTelemetry>>({});
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const [following, setFollowing] = useState(false);
  const [now, setNow] = useState(Date.now);
  const lastFollowFix = useRef("");

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const activeAssignments = orders.filter((order) => order.driver_id && ["accepted", "in_transit"].includes(order.status));
      const scopedIds = scopeKey === null ? null : scopeKey ? scopeKey.split(",") : [];
      let presenceQuery = supabase.from("driver_presence").select("driver_id,is_available,accuracy_m,updated_at,location");
      let trucksQuery = supabase.from("trucks").select("id,plate_number,vehicle_type,driver_id");
      if (scopedIds?.length) { presenceQuery = presenceQuery.in("driver_id", scopedIds); trucksQuery = trucksQuery.in("driver_id", scopedIds); }
      const [presenceResult, trucksResult, telemetryResults] = await Promise.all([
        scopedIds?.length === 0 ? Promise.resolve({data:[],error:null}) : presenceQuery.order("updated_at", { ascending: false }),
        scopedIds?.length === 0 ? Promise.resolve({data:[],error:null}) : trucksQuery.not("driver_id", "is", null),
        Promise.all(activeAssignments.map(async (order) => {
          const result = await supabase.rpc("customer_get_live_trip", { p_order_id: order.id });
          return { driverId: order.driver_id!, result };
        })),
      ]);
      if (cancelled) return;
      const queryError = presenceResult.error || trucksResult.error;
      if (queryError) { setError(queryError.message); return; }
      setError("");
      setPresence((presenceResult.data ?? []) as PresenceRow[]);
      setDriverTrucks((trucksResult.data ?? []) as DriverTruckRow[]);
      const nextTelemetry: Record<string, TripTelemetry> = {};
      telemetryResults.forEach(({ driverId, result }) => {
        if (result.error) return;
        const row = (result.data?.[0] ?? null) as { recorded_at?: string | null; speed_kmh?: number | null; heading?: number | null } | null;
        if (!row) return;
        nextTelemetry[driverId] = {
          recordedAt: row.recorded_at ?? null,
          speedKmh: row.speed_kmh == null ? null : Number(row.speed_kmh),
          heading: row.heading == null ? null : Number(row.heading),
        };
      });
      setTelemetryByDriver(nextTelemetry);
    }
    void load();
    const interval = window.setInterval(() => void load(), 8000);
    return () => { cancelled = true; window.clearInterval(interval); };
  }, [orders, scopeKey]);

  const points = useMemo<DriverPoint[]>(() => {
    const nowMs = Math.max(now, Date.now());
    const phonePoints: DriverPoint[] = presence.flatMap((row) => {
    const point = coordinates(row.location);
    if (!point || Math.abs(point[0]) > 180 || Math.abs(point[1]) > 90) return [];
    const telemetry = telemetryByDriver[row.driver_id] ?? null;
    const freshness = classifyTrackingFreshness(row.updated_at, nowMs);
    return [{ ...row, lng: point[0], lat: point[1], freshness, is_available: row.is_available && freshness !== "OFFLINE", telemetry }];
    });
    for (const position of hardwarePositions) {
      const assignments = orders.filter(order => order.truck_id === position.truck_id && ["accepted", "in_transit"].includes(order.status));
      const assignedDriver = assignments.length === 1 ? assignments[0].driver_id : null;
      const confirmedDriver = assignedDriver && orders.filter(order => order.driver_id === assignedDriver && ["accepted", "in_transit"].includes(order.status)).length === 1 ? assignedDriver : null;
      // A vehicle fix stays visible without asserting an unconfirmed driver location.
      const driverId = confirmedDriver ?? `vehicle:${position.truck_id}`;
      const index = phonePoints.findIndex(point => point.driver_id === driverId);
      const phone = phonePoints[index];
      if (!preferHardware(position, phone?.updated_at)) continue;
      const row: DriverPoint = { driver_id: driverId, is_available: Boolean(phone?.is_available) && classifyTrackingFreshness(phone?.updated_at, nowMs) !== "OFFLINE", accuracy_m: null, updated_at: position.recorded_at, location: null, lng: position.location.longitude, lat: position.location.latitude, freshness: classifyTrackingFreshness(position.recorded_at, nowMs), telemetry: { recordedAt: position.recorded_at, speedKmh: position.location.speed_kmh, heading: position.location.heading }, source: 'Hardware GPS', ...(!confirmedDriver ? { vehicle_id: position.truck_id, assignmentConflict: assignments.length > 0 } : {}) };
      if (index >= 0) phonePoints[index] = row; else phonePoints.push(row);
    }
    return phonePoints;
  }, [presence, telemetryByDriver, hardwarePositions, orders, now]);
  const visible = points.filter((point) => point.freshness !== "OFFLINE");
  const liveCount = visible.filter((point) => point.freshness === "LIVE").length;
  const availableCount = visible.filter((point) => point.is_available).length;

  const fleet = useMemo(() => {
    const ids = new Set([...drivers.map(driver => driver.id), ...points.map(point => point.driver_id), ...driverTrucks.flatMap(truck => truck.driver_id ? [truck.driver_id] : []), ...orders.filter(order => ["accepted", "in_transit"].includes(order.status)).flatMap(order => order.driver_id ? [order.driver_id] : [])]);
    const representedTrucks = new Set([...ids].map(id => assignedTruck(id, orders, trucks, driverTrucks)?.id));
    for (const truck of trucks) {
      if (truck.gps_provider === "traccar" && !representedTrucks.has(truck.id)) ids.add(`vehicle:${truck.id}`);
    }
    return [...ids].map(driverId => ({
      driverId,
      driver: drivers.find(driver => driver.id === driverId),
      truck: assignedTruck(driverId, orders, trucks, driverTrucks),
      order: activeOrderForDriver(driverId, orders),
      point: points.find(point => point.driver_id === driverId),
    })).filter(item => item.point || !item.truck || !points.some(point => point.vehicle_id === item.truck?.id));
  }, [drivers, points, driverTrucks, orders, trucks]);
  const matches = fleet.filter(item => matchesFleetSearch(query, item.truck?.plate_number, item.order?.tracking_id));
  const selected = fleet.find(item => item.driverId === selectedDriverId);
  const selectedPoint = visible.find(point => point.driver_id === selectedDriverId);

  function focusDriver(driverId: string, follow = true) {
    setSelectedDriverId(driverId);
    const point = visible.find(item => item.driver_id === driverId);
    const map = mapRef.current;
    setFollowing(Boolean(point && point.freshness === "LIVE" && follow));
    lastFollowFix.current = point ? `${driverId}:${point.lng}:${point.lat}` : "";
    if (!map || !point) return;
    const camera = vehicleCamera(point, map.getZoom(), "focus");
    if (camera) map.easeTo(camera);
  }

  function showAll() {
    setSelectedDriverId(null);
    setFollowing(false);
    setQuery("");
    const map = mapRef.current;
    if (!map || !visible.length) return;
    const bounds = new maplibregl.LngLatBounds([visible[0].lng, visible[0].lat], [visible[0].lng, visible[0].lat]);
    visible.slice(1).forEach(point => bounds.extend([point.lng, point.lat]));
    map.fitBounds(bounds, { padding: 55, maxZoom: 12 });
  }

  useEffect(() => {
    if (!container.current || mapRef.current || !mapTilerKey) return;
    const map = new maplibregl.Map({ container: container.current, style: mapStyle, center: [39.6, 8.8], zoom: 6 });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    mapRef.current = map;
    const resize = new ResizeObserver(() => map.resize());
    resize.observe(container.current);
    const pauseForGesture = (event: { originalEvent?: unknown }) => {
      if (event.originalEvent) { map.stop(); setFollowing(false); }
    };
    map.on("movestart", pauseForGesture);
    map.on("zoomstart", pauseForGesture);
    map.on("dragstart", pauseForGesture);
    return () => { resize.disconnect(); markers.current.forEach((marker) => marker.remove()); markers.current.clear(); framedDrivers.current = ""; map.remove(); mapRef.current = null; };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const visibleIds = new Set(visible.map((point) => point.driver_id));
    markers.current.forEach((marker, driverId) => {
      if (!visibleIds.has(driverId)) { marker.remove(); markers.current.delete(driverId); }
    });
    visible.forEach((point) => {
      const driver = drivers.find((item) => item.id === point.driver_id);
      const truck = assignedTruck(point.driver_id, orders, trucks, driverTrucks);
      const activeOrder = activeOrderForDriver(point.driver_id, orders);
      const updateAt = point.updated_at;
      const content = document.createElement('div');
      content.style.whiteSpace = 'pre-line';
      content.textContent = [driver?.full_name ?? (point.vehicle_id ? 'Vehicle GPS' : 'Driver'), driver?.phone ?? (point.vehicle_id ? 'Driver assignment unconfirmed' : 'Phone unavailable'), truck?.plate_number ?? truck?.vehicle_type ?? 'Truck unavailable', `${point.source ?? 'Driver app'} · ${point.freshness} · ${ageLabel(updateAt)}`, telemetryText(point.telemetry), activeOrder ? `Trip ${activeOrder.tracking_id}` : point.assignmentConflict ? 'Assignment needs review' : 'No active trip', point.is_available ? 'Available for dispatch' : 'Not available'].join('\n');
      const existing = markers.current.get(point.driver_id);
      if (existing) {
        existing.setLngLat([point.lng, point.lat]);
        existing.getElement().dataset.trackingFreshness = point.freshness;
        existing.getElement().setAttribute("aria-label", `Select ${truck?.plate_number ?? driver?.full_name ?? "vehicle"}`);
        existing.getPopup()?.setDOMContent(content);
      } else {
        const popup = new maplibregl.Popup({ offset: 18 }).setDOMContent(content);
        const element = markerElement(point.freshness);
        element.setAttribute("aria-label", `Select ${truck?.plate_number ?? driver?.full_name ?? "vehicle"}`);
        element.addEventListener("click", () => {
          setSelectedDriverId(point.driver_id);
          setFollowing(element.dataset.trackingFreshness === "LIVE");
          const location = marker.getLngLat();
          lastFollowFix.current = `${point.driver_id}:${location.lng}:${location.lat}`;
          const camera = vehicleCamera(location, map.getZoom(), "focus");
          if (camera) map.easeTo(camera);
        });
        const marker = new maplibregl.Marker({ element, anchor: "center" }).setLngLat([point.lng, point.lat]).setPopup(popup).addTo(map);
        markers.current.set(point.driver_id, marker);
      }
    });
    // Frame a changed fleet once; preserve the operator's pan/zoom on telemetry updates.
    const fleetKey = [...visibleIds].sort().join(",");
    if (visible.length && !selectedDriverId && fleetKey !== framedDrivers.current) {
      const bounds = new maplibregl.LngLatBounds([visible[0].lng, visible[0].lat], [visible[0].lng, visible[0].lat]);
      visible.slice(1).forEach((point) => bounds.extend([point.lng, point.lat]));
      map.fitBounds(bounds, { padding: 55, maxZoom: 12 });
    }
    framedDrivers.current = fleetKey;
  }, [visible, drivers, trucks, orders, driverTrucks, selectedDriverId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!following || !map) return;
    if (!selectedPoint || selectedPoint.freshness !== "LIVE") { setFollowing(false); return; }
    const fixKey = `${selectedDriverId}:${selectedPoint.lng}:${selectedPoint.lat}`;
    if (lastFollowFix.current === fixKey) return;
    lastFollowFix.current = fixKey;
    const camera = vehicleCamera(selectedPoint, map.getZoom(), "follow");
    if (camera) map.easeTo(camera);
  }, [following, selectedPoint, selectedDriverId]);

  return <section className="mb-5 overflow-hidden rounded-2xl border border-asphalt/10 bg-white" aria-label="Online drivers live fleet">
    <div className="flex flex-col gap-3 border-b border-asphalt/10 p-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
      <div><p className="font-mono text-[10px] tracking-[.18em] text-emerald-700">LIVE FLEET</p><h2 className="mt-1 font-display text-lg font-semibold">{contextLabel ?? "Online drivers & vehicles"}</h2><p className="mt-1 text-xs text-steel">Driver presence and linked vehicle GPS. Hardware GPS does not make a driver available for dispatch.</p></div>
      <div className="flex flex-wrap gap-2 text-[10px] font-semibold"><span className="rounded-full bg-emerald-50 px-3 py-1.5 text-emerald-700">{liveCount} LIVE</span><span className="rounded-full bg-amber/15 px-3 py-1.5 text-amber-dim">{availableCount} AVAILABLE</span><span className="rounded-full bg-bone px-3 py-1.5 text-steel">{visible.length} ON MAP</span></div>
    </div>
    <div className="border-b border-asphalt/10 bg-bone/50 p-4 sm:px-6">
      <label htmlFor="fleet-map-search" className="mb-2 block text-xs font-semibold">Find a vehicle</label>
      <form className="flex gap-2" onSubmit={event => { event.preventDefault(); if (matches.length === 1) { focusDriver(matches[0].driverId); setQuery(""); } }}>
        <input id="fleet-map-search" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Tracking number or plate" className="min-w-0 flex-1 rounded-xl border border-asphalt/20 bg-white px-3 py-3 text-sm outline-none focus:border-emerald-700" aria-controls="fleet-search-results" autoComplete="off" />
        <button type="button" onClick={showAll} disabled={!mapTilerKey} className="shrink-0 rounded-xl border border-asphalt/20 bg-white px-3 text-xs font-semibold disabled:opacity-40">Show all</button>
      </form>
      <div id="fleet-search-results" aria-live="polite">
        {query.trim() && <><p className="mt-2 text-xs text-steel">{matches.length ? `${matches.length} matching vehicles` : "No matching plate or active trip tracking number."}</p>
          <ul className="mt-2 max-h-52 space-y-1 overflow-y-auto">{matches.slice(0, 20).map(item => <li key={item.driverId}><button type="button" className="w-full rounded-xl border border-asphalt/10 bg-white p-3 text-left text-xs focus:ring-2 focus:ring-emerald-700" onClick={() => { focusDriver(item.driverId); setQuery(""); }}><strong>{item.truck?.plate_number ?? "Plate unavailable"}</strong><span className="ml-2 text-steel">{item.order?.tracking_id ?? (item.point?.assignmentConflict ? "Assignment needs review" : "No active trip")}</span><span className="mt-1 block text-steel">{item.driver?.full_name ?? "Vehicle GPS"} · {item.point?.freshness === "LIVE" ? "LIVE" : item.point?.freshness === "STALE" ? "STALE — last known position" : "OFFLINE — no current GPS"}</span></button></li>)}</ul></>}
      </div>
      {selectedDriverId && <div className="mt-3 rounded-xl border border-emerald-700/20 bg-white p-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{selected?.truck?.plate_number ?? selected?.driver?.full_name ?? "Selected vehicle"}</strong><span role="status" className="text-xs font-semibold text-emerald-700">{following ? "Following" : selectedPoint ? "Follow paused" : "GPS unavailable"}</span></div>
        <p className="mt-1 break-words text-xs text-steel">{selected?.order?.tracking_id ?? (selected?.point?.assignmentConflict ? "Assignment needs review" : "No active trip")} · {selectedPoint?.freshness ?? "OFFLINE"} · {ageLabel(selected?.point?.updated_at ?? null)}</p>
        <p className="mt-1 text-xs text-steel">{selectedPoint ? telemetryText(selectedPoint.telemetry) : "No current GPS. Select another vehicle or wait for a new fix."}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" disabled={!mapTilerKey || selectedPoint?.freshness !== "LIVE"} aria-pressed={following} onClick={() => { if (following) setFollowing(false); else focusDriver(selectedDriverId); }} className="rounded-lg bg-asphalt px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-40">{following ? "Pause follow" : "Follow"}</button>
          <button type="button" disabled={!mapTilerKey || !selectedPoint} onClick={() => focusDriver(selectedDriverId, false)} className="rounded-lg border border-asphalt/20 px-4 py-2.5 text-xs font-semibold disabled:opacity-40">Recenter</button>
        </div>
        <p className="mt-2 text-[11px] text-steel">Pan or zoom to pause following. Recenter brings this vehicle back into view.</p>
      </div>}
    </div>
    {error && <p role="alert" className="border-b border-route/20 bg-route/5 p-4 text-xs text-route">Unable to load driver presence: {error}</p>}
    {!mapTilerKey ? <p className="p-5 text-sm text-route">Map key is not configured.</p> : <div ref={container} className="h-[min(420px,55vh)] min-h-64 w-full bg-bone" />}
    <div className="grid gap-2 border-t border-asphalt/10 p-4 sm:grid-cols-2 sm:px-6 lg:grid-cols-3">
      {visible.slice(0, 9).map((point) => {
        const driver = drivers.find((item) => item.id === point.driver_id);
        const truck = assignedTruck(point.driver_id, orders, trucks, driverTrucks);
        const activeOrder = activeOrderForDriver(point.driver_id, orders);
        const updateAt = point.updated_at;
        return <div key={point.driver_id} className="rounded-xl bg-bone p-3 text-xs"><div className="flex items-center justify-between gap-2"><strong className="truncate">{driver?.full_name ?? driver?.phone ?? truck?.plate_number ?? "Vehicle GPS"}</strong><span className={point.freshness === "LIVE" ? "text-emerald-700" : "text-amber-dim"}>{point.freshness}</span></div><p className="mt-1 truncate text-steel">{truck?.plate_number ?? truck?.vehicle_type ?? "Truck unavailable"} · {ageLabel(updateAt)}</p><p className="mt-1 text-steel">{point.source ?? "Driver app"} · {telemetryText(point.telemetry)}</p><p className="mt-1 truncate text-steel">{activeOrder ? `Trip ${activeOrder.tracking_id}` : point.assignmentConflict ? "Assignment needs review" : "No active trip"} · {point.is_available ? "Available for dispatch" : "Not available"}</p><button type="button" onClick={() => focusDriver(point.driver_id)} disabled={!mapTilerKey} className="mt-2 rounded-lg border border-asphalt/20 bg-white px-3 py-2 text-xs font-semibold disabled:opacity-40">Locate &amp; follow</button></div>;
      })}
      {!visible.length && !error && <p className="text-sm text-steel">No current or recently active driver locations.</p>}
    </div>
  </section>;
}
