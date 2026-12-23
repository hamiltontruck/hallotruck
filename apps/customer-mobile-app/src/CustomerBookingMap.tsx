import { customerCurrentPosition, isCustomerNative } from './native/customer-native';
import { useEffect, useRef, useState } from "react";
import maplibregl, { type GeoJSONSource, type Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import "./booking-map.css";
import {
  isHalloOperatingCoordinate,
  reverseCustomerPlace,
  searchCustomerPlaces,
  type CustomerPlaceOption,
  type CustomerRoutePreview,
} from "./customer-quote.service";
import { customerBookingMapCopy, useCustomerLanguage, type CustomerLanguage } from "./customer-language";

import { describeCustomerPlace, uniqueCustomerPlaces, customerSmartCopy } from "./customer-place-presentation";

import { exactCustomerPlace } from "./customer-place-confirmation";

type ActiveField = "pickup" | "dropoff";

type CustomerBookingMapProps = {
  pickup: string;
  dropoff: string;
  pickupPlace: CustomerPlaceOption | null;
  dropoffPlace: CustomerPlaceOption | null;
  routePreview: CustomerRoutePreview | null;
  routeLoading: boolean;
  routeError: string;
  vehicleDisplayName: string;
  onPickupChange: (value: string) => void;
  onDropoffChange: (value: string) => void;
  onPickupSelect: (place: CustomerPlaceOption) => void;
  onDropoffSelect: (place: CustomerPlaceOption) => void;
  onSwap: () => void;
  onReset: () => void;
  onBook: () => void;
};

const mapTilerKey = (import.meta.env.VITE_MAPTILER_KEY as string | undefined)?.trim();
const mapStyle = mapTilerKey
  ? `https://api.maptiler.com/maps/basic-v2/style.json?key=${encodeURIComponent(mapTilerKey)}`
  : "https://tiles.openfreemap.org/styles/liberty";

function markerElement(kind: ActiveField, pickupLabel: string, dropoffLabel: string) {
  const element = document.createElement("div");
  element.className = `booking-map-marker booking-map-marker-${kind}`;
  element.setAttribute("aria-label", kind === "pickup" ? pickupLabel : dropoffLabel);
  element.innerHTML = `<span>${kind === "pickup" ? "P" : "D"}</span>`;
  return element;
}

function readCurrentPosition(options: PositionOptions) {
  if (isCustomerNative()) return customerCurrentPosition(options);
  return new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

function locationErrorMessage(error: GeolocationPositionError, copy: typeof customerBookingMapCopy[CustomerLanguage]) {
  if (error.code === 1) return copy.permissionDenied;
  if (error.code === 2) return copy.locationUnavailable;
  if (error.code === 3) return copy.locationTimeout;
  return copy.locationUnreadable;
}

function bookingMapPoints(
  routePreview: CustomerRoutePreview | null,
  pickupPlace: CustomerPlaceOption | null,
  dropoffPlace: CustomerPlaceOption | null,
) {
  const routeCoordinates = routePreview?.route_coordinates ?? [];
  return routeCoordinates.length >= 2
    ? routeCoordinates
    : [pickupPlace?.coordinates ?? null, dropoffPlace?.coordinates ?? null]
      .filter((point): point is [number, number] => point !== null);
}

export function fitBookingMapToPoints(map: maplibregl.Map, points: [number, number][], duration = 500) {
  if (points.length < 2) return;
  map.resize();
  const bounds = points.slice(1).reduce(
    (current, point) => current.extend(point),
    new maplibregl.LngLatBounds(points[0], points[0]),
  );
  const container = map.getContainer();
  const height = Math.max(container.clientHeight, 1);
  const width = Math.max(container.clientWidth, 1);
  if (width < 32 || height < 32) return;
  // Route fields are below the map; bound padding to its actual visible size.
  const horizontal = Math.max(8, Math.min(32, Math.floor(width * 0.08)));
  const top = Math.max(8, Math.min(32, Math.floor(height * 0.12)));
  const bottom = top;
  map.fitBounds(bounds, {
    padding: { top, right: horizontal, bottom, left: horizontal },
    maxZoom: 13,
    duration,
  });
}
function PlaceSearch({
  field,
  label,
  placeholder,
  value,
  selected,
  language,
  copy,
  onActivate,
  onChange,
  onSelect,
}: {
  field: ActiveField;
  label: string;
  placeholder: string;
  value: string;
  selected: CustomerPlaceOption | null;
  language: CustomerLanguage;
  copy: typeof customerBookingMapCopy[CustomerLanguage];
  onActivate: (field: ActiveField) => void;
  onChange: (value: string) => void;
  onSelect: (place: CustomerPlaceOption) => void;
}) {
  const fieldRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const [results, setResults] = useState<CustomerPlaceOption[]>([]);
  const [searching, setSearching] = useState(false);
  const [message, setMessage] = useState("");
  const smart = customerSmartCopy[language];
  const selectedPresentation = selected && selected.label === value ? describeCustomerPlace(selected) : null;

  useEffect(() => {
    if (!focused || selected?.label === value || value.trim().length < 2) {
      setResults([]);
      setMessage("");
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    setResults([]);
    setMessage("");
    setSearching(true);
    const timer = window.setTimeout(async () => {
      setMessage("");
      try {
        const places = uniqueCustomerPlaces(await searchCustomerPlaces(value, language, controller.signal));
        if (controller.signal.aborted) return;
        setResults(places);
        if (!places.length) setMessage(copy.noPlaces);
      } catch (error) {
        if (!controller.signal.aborted && (error as Error).name !== "AbortError") {
          setResults([]);
          setMessage(copy.searchUnavailable);
        }
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [copy.noPlaces, copy.searchUnavailable, focused, language, selected?.label, value]);

  useEffect(() => {
    if (!focused) return;
    let frame = 0;
    const reveal = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const field = fieldRef.current;
        const scroller = field?.closest<HTMLElement>(".customer-final-route-step");
        if (!field || !scroller) return;
        // Scroll only the route panel. scrollIntoView also pans hidden app ancestors
        // on mobile, pushing the header and map above the visible keyboard viewport.
        const viewport = scroller.getBoundingClientRect();
        const map = scroller.querySelector<HTMLElement>(".booking-map-canvas");
        const top = viewport.top + (map?.offsetHeight ?? 0) + 8;
        const input = field.querySelector("input")!.getBoundingClientRect();
        const list = field.querySelector("[role=listbox]")?.getBoundingClientRect();
        const bottom = Math.min(list?.bottom ?? input.bottom, input.top + viewport.height - (top - viewport.top) - 8);
        if (input.top < top) scroller.scrollTop += input.top - top;
        else if (bottom > viewport.bottom - 8) scroller.scrollTop += bottom - viewport.bottom + 8;
      });
    };
    reveal();
    window.visualViewport?.addEventListener("resize", reveal, { passive: true });
    window.addEventListener("resize", reveal, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.visualViewport?.removeEventListener("resize", reveal);
      window.removeEventListener("resize", reveal);
    };
  }, [focused, results.length]);

  return (
    <div className="booking-place-field" ref={fieldRef} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
    }}>
      <label>
        <span><i className={`route-dot ${field === "pickup" ? "route-dot-green" : "route-dot-gold"}`} /> {label}</span>
        <input
          ref={inputRef}
          value={!focused && selectedPresentation ? selectedPresentation.title : value}
          onFocus={() => {
            setFocused(true); onActivate(field);
            if (selectedPresentation) requestAnimationFrame(() => inputRef.current?.select());
          }}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={focused && results.length > 0}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" && results.length) {
              event.preventDefault();
              fieldRef.current?.querySelector<HTMLButtonElement>("[role=option]")?.focus();
            } else if (event.key === "Escape") {
              setResults([]);
              inputRef.current?.blur();
            }
          }}
        />
      </label>
      {value && <button type="button" className="customer-place-clear" aria-label={`${smart.clear} ${label}`} onPointerDown={event => event.preventDefault()} onClick={() => {
        onChange(""); setResults([]); setMessage("");
        requestAnimationFrame(() => inputRef.current?.focus());
      }}>×</button>}
      {!focused && selectedPresentation && <small className="customer-place-selected-detail">{[selectedPresentation.detail, selectedPresentation.coordinates].filter(Boolean).join(" · ")}</small>}
      {searching && <small className="booking-place-message">{copy.findingPlaces}</small>}
      {!searching && message && <small className="booking-place-message booking-place-error">{message}</small>}
      {focused && results.length > 0 && (
        <div className="booking-place-results" role="listbox" aria-label={`${label} ${copy.results}`}>
          {results.map((place) => {
            const presentation = describeCustomerPlace(place);
            return <button
              type="button"
              role="option"
              aria-selected="false"
              key={`${place.label}-${place.coordinates.join(",")}`}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => {
                onSelect(place);
                setResults([]);
                setMessage("");
                setFocused(false);
                inputRef.current?.blur();
              }}
            >
              <span className={`place-result-pin ${field}`}>{field === "pickup" ? "P" : "D"}</span>
              <span className="customer-place-result-copy"><strong>{presentation.title}{place.kind && <em>{place.kind === "locality" ? smart.locality : smart.area}</em>}</strong>{presentation.detail && <small>{presentation.detail}</small>}</span>
            </button>;
          })}
        </div>
      )}
    </div>
  );
}

export function CustomerBookingMap({
  pickup,
  dropoff,
  pickupPlace,
  dropoffPlace,
  routePreview,
  routeLoading,
  routeError,
  vehicleDisplayName,
  onPickupChange,
  onDropoffChange,
  onPickupSelect,
  onDropoffSelect,
  onSwap,
  onReset,
  onBook,
}: CustomerBookingMapProps) {
  const { language, ui } = useCustomerLanguage();
  const mapCopy = customerBookingMapCopy[language];
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const pickupMarkerRef = useRef<Marker | null>(null);
  const dropoffMarkerRef = useRef<Marker | null>(null);
  const activeFieldRef = useRef<ActiveField>("pickup");
  const languageRef = useRef(language);
  const mapCopyRef = useRef(mapCopy);
  const pickupSelectRef = useRef(onPickupSelect);
  const dropoffSelectRef = useRef(onDropoffSelect);
  const placeFieldsRef = useRef<HTMLDivElement>(null);
  const continueRequest = useRef<AbortController | null>(null);
  const [confirmingPlaces, setConfirmingPlaces] = useState(false);
  const [continueMessage, setContinueMessage] = useState("");
  useEffect(() => {
    continueRequest.current?.abort(); continueRequest.current = null;
    setConfirmingPlaces(false); setContinueMessage("");
  }, [pickup, dropoff]);
  useEffect(() => () => continueRequest.current?.abort(), []);
  const [mapReady, setMapReady] = useState(false);
  const [locating, setLocating] = useState(false);
  const [mapMessage, setMapMessage] = useState("");

  useEffect(() => { pickupSelectRef.current = onPickupSelect; }, [onPickupSelect]);
  useEffect(() => { dropoffSelectRef.current = onDropoffSelect; }, [onDropoffSelect]);
  useEffect(() => { languageRef.current = language; }, [language]);
  useEffect(() => { mapCopyRef.current = mapCopy; }, [mapCopy]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: mapStyle,
      center: [39.6, 8.8],
      zoom: 5.2,
      attributionControl: false,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-left");
    map.on("load", () => setMapReady(true));
    map.on("click", (event) => {
      const coordinates: [number, number] = [event.lngLat.lng, event.lngLat.lat];
      const field = activeFieldRef.current;
      setMapMessage(mapCopyRef.current.resolvingPosition);
      void reverseCustomerPlace(coordinates, languageRef.current)
        .then((place) => {
          if (field === "pickup") {
            pickupSelectRef.current(place);
            activeFieldRef.current = "dropoff";
          } else {
            dropoffSelectRef.current(place);
          }
          setMapMessage("");
        })
        .catch((error: unknown) => {
          setMapMessage(mapCopyRef.current.selectPositionError);
        });
    });
    mapRef.current = map;

    return () => {
      pickupMarkerRef.current?.remove();
      dropoffMarkerRef.current?.remove();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const activeMap = map;

    function syncMarker(
      current: Marker | null,
      place: CustomerPlaceOption | null,
      kind: ActiveField,
    ) {
      if (!place) {
        current?.remove();
        return null;
      }
      if (current) {
        current.setLngLat(place.coordinates);
        return current;
      }

      const marker = new maplibregl.Marker({
        element: markerElement(kind, mapCopyRef.current.pickupLocation, mapCopyRef.current.dropoffLocation),
        anchor: "bottom",
        draggable: true,
      })
        .setLngLat(place.coordinates)
        .addTo(activeMap);

      marker.on("dragend", () => {
        const position = marker.getLngLat();
        const coordinates: [number, number] = [position.lng, position.lat];
        setMapMessage(mapCopyRef.current.updatingPosition);
        void reverseCustomerPlace(coordinates, languageRef.current)
          .then((updated) => {
            if (kind === "pickup") pickupSelectRef.current(updated);
            else dropoffSelectRef.current(updated);
            setMapMessage("");
          })
          .catch((error: unknown) => {
            setMapMessage(mapCopyRef.current.updatePositionError);
          });
      });
      return marker;
    }

    pickupMarkerRef.current = syncMarker(pickupMarkerRef.current, pickupPlace, "pickup");
    dropoffMarkerRef.current = syncMarker(dropoffMarkerRef.current, dropoffPlace, "dropoff");

    const sourceId = "customer-booking-hgv-route";
    const layerId = "customer-booking-hgv-route-line";
    const coordinates = routePreview?.route_coordinates ?? [];
    const source = map.getSource(sourceId) as GeoJSONSource | undefined;

    if (coordinates.length >= 2) {
      const data = {
        type: "Feature" as const,
        properties: {},
        geometry: { type: "LineString" as const, coordinates },
      };
      if (source) {
        source.setData(data);
      } else {
        map.addSource(sourceId, { type: "geojson", data });
        map.addLayer({
          id: layerId,
          type: "line",
          source: sourceId,
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#d68e25", "line-width": 5, "line-opacity": 0.9 },
        });
      }
    } else if (source) {
      if (map.getLayer(layerId)) map.removeLayer(layerId);
      map.removeSource(sourceId);
    }

    const points = bookingMapPoints(routePreview, pickupPlace, dropoffPlace);
    fitBookingMapToPoints(map, points);
  }, [dropoffPlace, mapReady, pickupPlace, routePreview]);

  useEffect(() => {
    const map = mapRef.current;
    const container = containerRef.current;
    if (!map || !container || !mapReady) return;

    let animationFrame = 0;
    const syncViewport = () => {
      window.cancelAnimationFrame(animationFrame);
      animationFrame = window.requestAnimationFrame(() => {
        const points = bookingMapPoints(routePreview, pickupPlace, dropoffPlace);
        if (points.length >= 2) fitBookingMapToPoints(map, points, 0);
        else map.resize();
      });
    };
    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(syncViewport);
    resizeObserver?.observe(container);
    window.visualViewport?.addEventListener("resize", syncViewport);
    window.addEventListener("orientationchange", syncViewport);
    syncViewport();

    return () => {
      window.cancelAnimationFrame(animationFrame);
      resizeObserver?.disconnect();
      window.visualViewport?.removeEventListener("resize", syncViewport);
      window.removeEventListener("orientationchange", syncViewport);
    };
  }, [dropoffPlace, mapReady, pickupPlace, routePreview]);
  async function useMyLocation() {
    if (locating) return;
    if (!isCustomerNative() && (typeof navigator === "undefined" || !navigator.geolocation)) {
      setMapMessage(mapCopy.deviceLocationUnavailable);
      return;
    }

    setLocating(true);
    setMapMessage(mapCopy.findingLocation);
    try {
      let position: GeolocationPosition;
      try {
        position = await readCurrentPosition({ enableHighAccuracy: true, timeout: 12_000, maximumAge: 30_000 });
      } catch (caught) {
        const locationError = caught as GeolocationPositionError;
        if (locationError.code === 1) throw locationError;
        setMapMessage(mapCopy.gpsSlow);
        position = await readCurrentPosition({ enableHighAccuracy: false, timeout: 10_000, maximumAge: 120_000 });
      }

      const coordinates: [number, number] = [position.coords.longitude, position.coords.latitude];
      if (!isHalloOperatingCoordinate(coordinates)) {
        setMapMessage(mapCopy.outsideCorridor);
        return;
      }

      let place: CustomerPlaceOption;
      try {
        place = await reverseCustomerPlace(coordinates, language);
      } catch {
        place = { label: `${coordinates[1].toFixed(5)}, ${coordinates[0].toFixed(5)}`, coordinates };
      }

      onPickupSelect(place);
      activeFieldRef.current = "dropoff";
      mapRef.current?.flyTo({ center: coordinates, zoom: 10, duration: 500 });
      setMapMessage("");
    } catch (caught) {
      setMapMessage(locationErrorMessage(caught as GeolocationPositionError, mapCopy));
    } finally {
      setLocating(false);
    }
  }

  const smart = customerSmartCopy[language];
  const routeSelected = Boolean(pickupPlace && dropoffPlace);
  const routeReady = Boolean(routeSelected && routePreview && routePreview.distance_km > 0 && !routeLoading && !routeError);
  const canConfirmPlaces = !routeSelected && pickup.trim().length >= 2 && dropoff.trim().length >= 2;

  async function continueBooking() {
    if (continueRequest.current || routeLoading) return;
    if (routeReady) { onBook(); return; }
    if (!canConfirmPlaces) return;
    const controller = new AbortController();
    continueRequest.current = controller;
    setConfirmingPlaces(true); setContinueMessage("");
    try {
      const [confirmedPickup, confirmedDropoff] = await Promise.all([
        pickupPlace ? Promise.resolve(pickupPlace) : searchCustomerPlaces(pickup, language, controller.signal).then(places => exactCustomerPlace(pickup, places)),
        dropoffPlace ? Promise.resolve(dropoffPlace) : searchCustomerPlaces(dropoff, language, controller.signal).then(places => exactCustomerPlace(dropoff, places)),
      ]);
      if (controller.signal.aborted) return;
      if (confirmedPickup && !pickupPlace) onPickupSelect(confirmedPickup);
      if (confirmedDropoff && !dropoffPlace) onDropoffSelect(confirmedDropoff);
      if (!confirmedPickup || !confirmedDropoff) {
        setContinueMessage(!confirmedPickup ? smart.choosePickup : smart.chooseDropoff);
        requestAnimationFrame(() => placeFieldsRef.current?.querySelectorAll<HTMLInputElement>(".booking-place-field input")[confirmedPickup ? 1 : 0]?.focus());
      }
    } catch {
      if (!controller.signal.aborted) setContinueMessage(smart.lookupFailed);
    } finally {
      if (continueRequest.current === controller) { continueRequest.current = null; setConfirmingPlaces(false); }
    }
  }
  const routeHours = routePreview ? Math.floor(routePreview.duration_minutes / 60) : 0;
  const routeMinutes = routePreview ? Math.round(routePreview.duration_minutes % 60) : 0;

  const statusTitle = confirmingPlaces ? smart.confirming : canConfirmPlaces ? smart.confirmPlaces : routeLoading
    ? ui.calculatingRoute
    : routeError
      ? ui.routeUnavailable
      : routeReady
        ? ui.routeReady
        : routeSelected
          ? ui.routeSelected
          : ui.startBooking;
  const statusText = continueMessage || (canConfirmPlaces ? smart.choosePlaces : "") || (routeLoading
    ? mapCopy.findingRoute
    : routeError
      ? routeError
      : routePreview
        ? `${routePreview.distance_km.toFixed(1)} km · ${routeHours > 0 ? `${routeHours}${mapCopy.hourShort} ` : ""}${routeMinutes}${mapCopy.minuteShort} ${mapCopy.estimatedDrivingTime}`
        : routeSelected
          ? mapCopy.distanceWillCalculate
          : ui.startBookingHelp);

  const driveMinutes = routePreview ? Math.max(0, Math.round(routePreview.duration_minutes)) : 0;
  const driveTime = `${Math.floor(driveMinutes / 60) ? `${Math.floor(driveMinutes / 60)}${mapCopy.hourShort} ` : ""}${driveMinutes % 60}${mapCopy.minuteShort}`;

  return (
    <section className="map-surface real-booking-map" aria-label={mapCopy.mapLabel}>
      <div ref={containerRef} className="booking-map-canvas" />

      <div className="route-card real-route-card" ref={placeFieldsRef}>
        <PlaceSearch
          field="pickup"
          label={ui.pickup}
          placeholder={ui.findPickup}
          value={pickup}
          selected={pickupPlace}
          language={language}
          copy={mapCopy}
          onActivate={(field) => { activeFieldRef.current = field; }}
          onChange={onPickupChange}
          onSelect={(place) => {
            onPickupSelect(place);
            activeFieldRef.current = "dropoff";
          }}
        />
        <div className="route-divider" />
        <PlaceSearch
          field="dropoff"
          label={ui.dropoff}
          placeholder={ui.findDropoff}
          value={dropoff}
          selected={dropoffPlace}
          language={language}
          copy={mapCopy}
          onActivate={(field) => { activeFieldRef.current = field; }}
          onChange={onDropoffChange}
          onSelect={onDropoffSelect}
        />
      </div>

      <div className="portal-map-actions" aria-label={mapCopy.routeControls}>
        <button type="button" onClick={useMyLocation} disabled={locating}>{locating ? ui.locating : ui.myLocation}</button>
        <button type="button" onClick={onSwap} disabled={!routeSelected}>{ui.swap}</button>
        <button type="button" onClick={onReset} disabled={!pickup && !dropoff}>{ui.reset}</button>
      </div>

      {routePreview && routeSelected && !routeLoading && (
        <div className="real-route-summary" aria-label={mapCopy.routeSummary}>
          <div><small>{smart.distance}</small><strong>{routePreview.distance_km.toLocaleString(undefined, { maximumFractionDigits: 1 })} km</strong></div>
          <div><small>{smart.driveTime}</small><strong>{driveTime}</strong></div>
        </div>
      )}
      {mapMessage && <div className="booking-map-message" role="status">{mapMessage}</div>}

      <div className={`start-sheet real-start-sheet ${routeError ? "has-error" : ""} ${routeReady ? "is-ready" : ""}`}>
        <span className="sheet-handle" />
        <div>
          <strong>{statusTitle}</strong>
          <small>{statusText}</small>
        </div>
        <button type="button" onClick={() => void continueBooking()} disabled={confirmingPlaces || routeLoading || (!routeReady && !canConfirmPlaces)}>{confirmingPlaces ? smart.confirming : routeLoading ? ui.calculatingRoute : canConfirmPlaces ? smart.findRoute : ui.continue} <span aria-hidden="true">→</span></button>
      </div>
    </section>
  );
}
