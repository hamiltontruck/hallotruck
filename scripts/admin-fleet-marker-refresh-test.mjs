import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const source = readFileSync('src/components/admin/AdminOnlineDriversMap.tsx', 'utf8');
const start = source.indexOf('    const map = mapRef.current;');
const end = source.indexOf('\n  }, [visible,', start);
assert.ok(start > 0 && end > start);
let fits = 0, created = 0;
class Popup {
  setDOMContent(content) { this.content = content; return this; }
}
class Marker {
  constructor({ element }) { created++; this.element = element; }
  setLngLat(coords) { this.coords = coords; return this; }
  setPopup(popup) { this.popup = popup; return this; }
  getPopup() { return this.popup; }
  getElement() { return this.element; }
  addTo() { return this; }
  remove() { this.removed = true; }
}
class Bounds { extend() { return this; } }
const point = { driver_id: 'one', lng: 39, lat: 9, freshness: 'LIVE', updated_at: 'now', telemetry: null };
const context = vm.createContext({
  mapRef: { current: { fitBounds() { fits++; } } },
  markers: { current: new Map() }, framedDrivers: { current: '' },
  visible: [point], drivers: [], trucks: [], orders: [], driverTrucks: [],
  document: { createElement() { return { style: {} }; } },
  assignedTruck() {}, activeOrderForDriver() {}, ageLabel() { return '1s ago'; },
  telemetryText() { return 'Speed 50 km/h'; }, markerElement() { return { dataset: {} }; },
  maplibregl: { Marker, Popup, LngLatBounds: Bounds },
});
const refresh = () => vm.runInContext(`(() => {${source.slice(start, end)} })()`, context);
refresh();
const marker = context.markers.current.get('one');
assert.ok(marker, 'driver marker is keyed by identity');
marker.popup.open = true;
context.visible = [{ ...point, lng: 40, freshness: 'STALE' }];
refresh();
assert.equal(context.markers.current.get('one'), marker, 'updates preserve marker identity');
assert.equal(marker.popup.open, true, 'an open popup survives GPS refresh');
assert.equal(marker.coords[0], 40, 'position updates');
assert.equal(marker.element.dataset.trackingFreshness, 'STALE');
assert.equal(fits, 1, 'telemetry does not override operator viewport');
assert.equal(created, 1);
context.visible = [];
refresh();
assert.equal(marker.removed, true);
assert.equal(context.markers.current.size, 0);
context.visible = [point];
refresh();
assert.equal(fits, 2, 'returning fleet is framed after empty state');
console.log('PASS fleet refresh: marker/popup identity, coordinates, freshness, viewport and removal');
