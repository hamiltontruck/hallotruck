import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Point } from "./api";
import type { T } from "./ui";
const latLng = ([x, y]: Point) => L.latLng(y, x);
export function JourneyMap({
  line,
  truck,
  t,
}: {
  line: Point[];
  truck?: Point;
  t: T;
}) {
  const node = useRef<HTMLDivElement>(null),
    map = useRef<L.Map | null>(null);
  const [tiles, available] = useState(true);
  const key = import.meta.env.VITE_MAPTILER_KEY;
  const x = truck?.[0],
    y = truck?.[1];
  useEffect(() => {
    const m = L.map(node.current!, {
      scrollWheelZoom: false,
      // Route navigation can unmount the map while a zoom is in progress.
      zoomAnimation: false,
      fadeAnimation: false,
      markerZoomAnimation: false,
      trackResize: false,
      preferCanvas: true,
      attributionControl: true,
      maxZoom: 18,
      minZoom: 2,
    });
    map.current = m;
    if (key)
      L.tileLayer(
        "https://api.maptiler.com/maps/basic-v2/256/{z}/{x}/{y}.png?key=" +
          encodeURIComponent(key),
        { attribution: "© MapTiler © OpenStreetMap contributors", maxZoom: 18 },
      )
        .on("tileerror", () => available(false))
        .addTo(m);
    const coords = line.map(latLng);
    if (coords.length) {
      L.polyline(coords, { color: "#081525", weight: 8 }).addTo(m);
      L.polyline(coords, { color: "#ff7900", weight: 5 }).addTo(m);
      for (const p of [coords[0], coords[coords.length - 1]])
        L.circleMarker(p, {
          color: "#fff",
          fillColor: "#ff7900",
          fillOpacity: 1,
          radius: 7,
        }).addTo(m);
    }
    const resize = new ResizeObserver(() => {
      if (map.current === m) m.invalidateSize({ pan: false });
    });
    resize.observe(node.current!);
    return () => {
      map.current = null;
      resize.disconnect();
      m.stop();
      m.remove();
    };
  }, [line, key]);
  useEffect(() => {
    const m = map.current!;
    if (x == null || y == null) return;
    const marker = L.circleMarker([y, x], {
      radius: 10,
      fillColor: "#10b981",
      fillOpacity: 1,
      color: "#081525",
    })
      .addTo(m)
      .bindTooltip("GPS");
    return () => {
      marker.remove();
    };
  }, [line, x, y]);
  const bounds = () =>
    L.latLngBounds([...line, ...(truck ? [truck] : [])].map(latLng));
  const reset = useRef(() => {});
  reset.current = () => {
    if (line.length || truck)
      map.current?.fitBounds(bounds(), {
        padding: [24, 24],
        maxZoom: 14,
        animate: false,
      });
  };
  useEffect(() => reset.current(), [line, !!truck]);
  return (
    <div className="geo">
      <div
        className="map"
        ref={node}
        aria-label={t("Shipment map", "Kaartaa feʼumsaa", "የጭነት ካርታ")}
      />
      <div className="row">
        <button type="button" className="muted" onClick={() => reset.current()}>
          {t("Fit view", "Guutuu agarsiisi", "ሙሉ እይታ")}
        </button>
        {truck && (
          <button
            type="button"
            className="muted"
            onClick={() =>
              map.current?.setView(latLng(truck), 15, { animate: false })
            }
          >
            GPS
          </button>
        )}
        {(!key || !tiles) && (
          <span>
            {t("Base map unavailable", "Kaartaan hin jiru", "ካርታ አልተገኘም")}
          </span>
        )}
      </div>
    </div>
  );
}
