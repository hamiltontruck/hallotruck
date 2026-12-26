import type { Session } from "@supabase/supabase-js";
import { customerSupabase } from "./auth/customer-supabase";
import type { CustomerLanguage } from "./customer-language";
import { mapTilerSearchLanguage } from "./customer-geocode-language";
import { selectGeocodeCandidates as selectProviderIdentityCandidates } from "./customer-geocoder-selection";
import type { GeocodeFeature } from "./customer-geocoder-selection";
import { isCoordinate, isRouteCoordinates } from "../../../shared/geocoder-routing.js";

import { isCanonicalCustomerCityId } from "./customer-place-confirmation";
import { uniqueCustomerPlaces } from "./customer-place-presentation";

export type CustomerPlaceOption = {
  label: string;
  coordinates: [number, number];
  name?: string;
  context?: string;
  kind?: "locality" | "place";
  providerId?: string;
};

export type CustomerRoutePreview = {
  pickup_label: string;
  dropoff_label: string;
  pickup: [number, number];
  dropoff: [number, number];
  vehicle_type: string;
  distance_km: number;
  duration_minutes: number;
  route_coordinates: [number, number][];
};

export type CustomerQuotePreview = CustomerRoutePreview & {
  cargo_tons: number;
  total_quote_etb: number;
  pricing_formula: "ton_km" | "legacy";
};

type OperatingBounds = {
  west: number;
  south: number;
  east: number;
  north: number;
};

const mapTilerKey = (import.meta.env.VITE_MAPTILER_KEY as string | undefined)?.trim() ?? "";
const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? "";
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? "";
const functionsUrl = ((import.meta.env.VITE_SUPABASE_FUNCTIONS_URL as string | undefined)?.trim()
  || (supabaseUrl ? `${supabaseUrl}/functions/v1` : "")).replace(/\/$/, "");

const HALLO_OPERATING_BOUNDS: readonly OperatingBounds[] = [
  { west: 32.8, south: 3.0, east: 48.1, north: 15.2 },
  { west: 41.6, south: 10.8, east: 43.6, north: 12.9 },
  { west: 40.8, south: -1.9, east: 51.7, north: 12.3 },
];

const NON_ROUTABLE_PLACE_TYPES = new Set(["continental_marine", "country", "major_landform"]);
const LOCALITY_GEOCODE_TYPES = ["municipality", "locality", "place", "region", "subregion", "county"] as const;
const ROUTABLE_LOCALITY_PLACE_TYPES = new Set<string>(LOCALITY_GEOCODE_TYPES);
const ROUTE_CACHE_TTL_MS = 2 * 60 * 1000;
const routeCache = new Map<string, { route: CustomerRoutePreview; storedAt: number }>();

function routeCacheKey(pickup: CustomerPlaceOption, dropoff: CustomerPlaceOption, vehicleType: string) {
  return [pickup.coordinates.join(","), dropoff.coordinates.join(","), vehicleType.trim().toLowerCase()].join("|");
}

function cacheRoute(route: CustomerRoutePreview, pickup: CustomerPlaceOption, dropoff: CustomerPlaceOption, vehicleType: string) {
  routeCache.set(routeCacheKey(pickup, dropoff, vehicleType), { route, storedAt: Date.now() });
}

function readCachedRoute(pickup: CustomerPlaceOption, dropoff: CustomerPlaceOption, vehicleType: string) {
  const cached = routeCache.get(routeCacheKey(pickup, dropoff, vehicleType));
  if (!cached || Date.now() - cached.storedAt > ROUTE_CACHE_TTL_MS) return null;
  return cached.route;
}

function finitePositive(value: unknown, label: string) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) throw new Error(`${label} is invalid.`);
  return number;
}


export function isHalloOperatingCoordinate(coordinates: [number, number]) {
  const [longitude, latitude] = coordinates;
  return HALLO_OPERATING_BOUNDS.some(({ west, south, east, north }) => longitude >= west && longitude <= east && latitude >= south && latitude <= north);
}

function normalizePlaceSearchText(value: string) {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function placeMatchesSearchQuery(query: string, label: string) {
  const normalizedQuery = normalizePlaceSearchText(query);
  const normalizedLabel = normalizePlaceSearchText(label);
  if (!normalizedQuery || !normalizedLabel) return false;
  return normalizedQuery.split(/\s+/).filter(Boolean).every((token) => normalizedLabel.includes(token));
}

function rankGeocodeFeature(query: string, feature: GeocodeFeature) {
  const label = (feature.place_name ?? feature.text ?? "").trim();
  if (!placeMatchesSearchQuery(query, label)) return -1;
  const normalizedQuery = normalizePlaceSearchText(query);
  const normalizedText = normalizePlaceSearchText(feature.text ?? "");
  const types = feature.place_type ?? [];
  let score = 0;
  if (normalizedText === normalizedQuery) score += 100;
  else if (normalizedText.startsWith(normalizedQuery)) score += 60;
  if (types.some((type) => ROUTABLE_LOCALITY_PLACE_TYPES.has(type))) score += 40;
  if (types.includes("poi")) score -= 20;
  return score;
}

function localityIdentityText(feature: GeocodeFeature) {
  return (feature.place_name ?? feature.text ?? "").split(",", 1)[0].trim();
}

function isPreferredRoutableLocalityMatch(query: string, feature: GeocodeFeature) {
  const normalizedQuery = normalizePlaceSearchText(query);
  const normalizedIdentity = normalizePlaceSearchText(localityIdentityText(feature));
  if (!normalizedQuery || !normalizedIdentity) return false;
  const types = feature.place_type ?? [];
  const localityIdentityMatches = normalizedIdentity === normalizedQuery || normalizedIdentity.startsWith(`${normalizedQuery} `);
  return localityIdentityMatches && types.some((type) => ROUTABLE_LOCALITY_PLACE_TYPES.has(type));
}

function selectGeocodeCandidates(query: string, localityFeatures: GeocodeFeature[], generalFeatures: GeocodeFeature[]) {
  const providerIdentityCandidates = selectProviderIdentityCandidates(query, localityFeatures, generalFeatures);
  if (normalizePlaceSearchText(query) === "djibouti" && providerIdentityCandidates.length === 1 && providerIdentityCandidates[0]?.id === "region.1713") {
    return providerIdentityCandidates;
  }
  const preferredLocalities = localityFeatures.filter((feature) => isPreferredRoutableLocalityMatch(query, feature));
  return preferredLocalities.length > 0 ? preferredLocalities : [...localityFeatures, ...generalFeatures];
}

function validSelectedPlace(place: CustomerPlaceOption | null | undefined) {
  return Boolean(place?.label.trim() && isCoordinate(place.coordinates) && isHalloOperatingCoordinate(place.coordinates));
}

function featureToPlace(feature: GeocodeFeature): CustomerPlaceOption | null {
  if (!isCoordinate(feature.center)) return null;
  const coordinates: [number, number] = [Number(feature.center[0]), Number(feature.center[1])];
  if (!isHalloOperatingCoordinate(coordinates)) return null;
  if (feature.place_type?.some((type) => NON_ROUTABLE_PLACE_TYPES.has(type))) return null;
  const label = (feature.place_name ?? feature.text ?? "").trim();
  return label ? {
    label, coordinates,
    name: feature.text?.trim() || label.split(",")[0].trim(),
    context: label.split(",").slice(1).map(part => part.trim()).filter(Boolean).join(", "),
    kind: (feature.place_type?.some(type => type === "place" || type === "municipality" || type === "locality") || isCanonicalCustomerCityId(feature.id)) ? "locality" : "place",
    providerId: feature.id,
  } : null;
}

async function fetchLocalityGeocodeFeatures(query: string, autocomplete: boolean, language: CustomerLanguage = "en", signal?: AbortSignal, providerLanguageOverride?: CustomerLanguage) {
  const clean = query.trim();
  if (clean.length < 2) return [] as GeocodeFeature[];
  if (!mapTilerKey) throw new Error("Map search is not configured.");

  const url = new URL(`https://api.maptiler.com/geocoding/${encodeURIComponent(clean)}.json`);
  url.searchParams.set("key", mapTilerKey);
  url.searchParams.set("limit", "6");
  url.searchParams.set("language", providerLanguageOverride ?? mapTilerSearchLanguage(clean, language));
  url.searchParams.set("autocomplete", autocomplete ? "true" : "false");
  url.searchParams.set("country", "et,dj,so");
  url.searchParams.set("types", LOCALITY_GEOCODE_TYPES.join(","));

  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error("Place search is temporarily unavailable.");
  const payload = await response.json() as { features?: GeocodeFeature[] };
  return payload.features ?? [];
}

async function fetchGeocodeFeatures(query: string, autocomplete: boolean, language: CustomerLanguage = "en", signal?: AbortSignal) {
  const clean = query.trim();
  if (clean.length < 2) return [] as GeocodeFeature[];
  if (!mapTilerKey) throw new Error("Map search is not configured.");

  const url = new URL(`https://api.maptiler.com/geocoding/${encodeURIComponent(clean)}.json`);
  url.searchParams.set("key", mapTilerKey);
  url.searchParams.set("limit", "6");
  url.searchParams.set("language", mapTilerSearchLanguage(clean, language));
  url.searchParams.set("autocomplete", autocomplete ? "true" : "false");
  url.searchParams.set("country", "et,dj,so");
  url.searchParams.set("types", [...NON_ROUTABLE_PLACE_TYPES].join(","));
  url.searchParams.set("excludeTypes", "true");

  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error("Place search is temporarily unavailable.");
  const payload = await response.json() as { features?: GeocodeFeature[] };
  return payload.features ?? [];
}

export async function searchCustomerPlaces(query: string, language: CustomerLanguage = "en", signal?: AbortSignal): Promise<CustomerPlaceOption[]> {
  const clean = query.trim();
  const [autocompleteLocalityFeatures, exactLocalityFeatures, generalFeatures] = await Promise.all([
    fetchLocalityGeocodeFeatures(clean, true, language, signal),
    fetchLocalityGeocodeFeatures(clean, false, language, signal, language !== "en" ? language : undefined),
    fetchGeocodeFeatures(clean, true, language, signal),
  ]);
  const localityFeatures = [...exactLocalityFeatures, ...autocompleteLocalityFeatures];
  if (language !== "en") {
    // Translations change names (Addis Ababa → Finfinne / አዲስ አበባ),
    // never provider identity or coordinates. Match either name, display the
    // localized result, and retain the canonical city rather than its districts.
    const canonical = await fetchLocalityGeocodeFeatures(clean, false, "en", signal);
    // Keep translated labels from the exact native-language lookup; English autocomplete
    // and POI results must never override those labels for the same provider ID.
    const localized = new Map([...generalFeatures, ...autocompleteLocalityFeatures, ...exactLocalityFeatures].map(feature => [feature.id, feature]));
    const candidates = [...canonical, ...localityFeatures, ...generalFeatures];
    const matches = candidates.filter(feature => {
      const translated = localized.get(feature.id);
      return [feature.place_name, feature.text, translated?.place_name, translated?.text]
        .some(label => label && placeMatchesSearchQuery(clean, label));
    });
    const city = matches.find(feature => feature.id === "region.606" &&
      [feature.text, localized.get(feature.id)?.text].some(name => name &&
        normalizePlaceSearchText(name).startsWith(normalizePlaceSearchText(clean))));
    const matchingIds = new Set(matches.map(feature => feature.id));
    const canonicalById = new Map(canonical.map(feature => [feature.id, feature]));
    const canonicalQuery = canonical.find(feature => {
      const name = localized.get(feature.id)?.text;
      return name && normalizePlaceSearchText(name) === normalizePlaceSearchText(clean);
    })?.text ?? clean;
    const matchingLocalities = [...canonical, ...localityFeatures.map(feature => canonicalById.get(feature.id) ?? feature)]
      .filter(feature => matchingIds.has(feature.id));
    const matchingGeneral = generalFeatures.filter(feature => matchingIds.has(feature.id));
    const selected = city ? [city] : selectGeocodeCandidates(canonicalQuery, matchingLocalities, matchingGeneral)
      .sort((left, right) => rankGeocodeFeature(canonicalQuery, right) - rankGeocodeFeature(canonicalQuery, left));
    const unique = new Map<string, CustomerPlaceOption>();
    for (const feature of selected) {
      const place = featureToPlace(localized.get(feature.id) ?? feature);
      if (place && !unique.has(place.label)) unique.set(place.label, place);
    }
    return uniqueCustomerPlaces([...unique.values()]);
  }
  const features = selectGeocodeCandidates(clean, localityFeatures, generalFeatures);
  const unique = new Map<string, CustomerPlaceOption>();
  for (const feature of [...features].sort((left, right) => rankGeocodeFeature(clean, right) - rankGeocodeFeature(clean, left))) {
    const place = featureToPlace(feature);
    if (place && placeMatchesSearchQuery(clean, place.label) && !unique.has(place.label)) unique.set(place.label, place);
  }
  return uniqueCustomerPlaces([...unique.values()]);
}

export async function reverseCustomerPlace(coordinates: [number, number], language: CustomerLanguage = "en", signal?: AbortSignal): Promise<CustomerPlaceOption> {
  if (!isHalloOperatingCoordinate(coordinates)) throw new Error("The selected place is outside the HALLO Ethiopia–Djibouti–Somalia operating corridor.");
  if (!mapTilerKey) return { label: `${coordinates[1].toFixed(5)}, ${coordinates[0].toFixed(5)}`, coordinates };

  const url = new URL(`https://api.maptiler.com/geocoding/${coordinates[0]},${coordinates[1]}.json`);
  url.searchParams.set("key", mapTilerKey);
  url.searchParams.set("limit", "1");
  url.searchParams.set("language", language);
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error("This map position could not be resolved to a place name.");
  const payload = await response.json() as { features?: GeocodeFeature[] };
  const label = payload.features?.[0]?.place_name ?? payload.features?.[0]?.text ?? `${coordinates[1].toFixed(5)}, ${coordinates[0].toFixed(5)}`;
  return { label, coordinates };
}

async function requireCustomerSession(userId: string) {
  const client = customerSupabase;
  if (!client) throw new Error("Customer Supabase is not configured.");
  const { data, error } = await client.auth.getSession();
  if (error || !data.session || data.session.user.id !== userId) throw new Error("Customer session expired.");
  return { client, session: data.session };
}

async function geocodePlace(query: string, language: CustomerLanguage = "en"): Promise<CustomerPlaceOption> {
  const clean = query.trim();
  if (clean.length < 2) throw new Error("Choose both pickup and drop-off places.");
  const [localityFeatures, generalFeatures] = await Promise.all([fetchLocalityGeocodeFeatures(clean, false, language), fetchGeocodeFeatures(clean, false, language)]);
  const place = selectGeocodeCandidates(clean, localityFeatures, generalFeatures)
    .sort((left, right) => rankGeocodeFeature(clean, right) - rankGeocodeFeature(clean, left))
    .map(featureToPlace)
    .find((item): item is CustomerPlaceOption => item !== null && placeMatchesSearchQuery(clean, item.label));
  if (!place) throw new Error(`"${clean}" was not found inside the HALLO Ethiopia–Djibouti–Somalia operating corridor.`);
  return place;
}

async function requestHgvRoute(session: Session, input: { pickup: CustomerPlaceOption; dropoff: CustomerPlaceOption; vehicleType: string; signal?: AbortSignal; }): Promise<CustomerRoutePreview> {
  if (!functionsUrl || !supabaseAnonKey) throw new Error("Customer routing backend is not configured.");
  if (!validSelectedPlace(input.pickup) || !validSelectedPlace(input.dropoff)) throw new Error("Pickup and drop-off must be valid HALLO operating-corridor places.");

  const response = await fetch(`${functionsUrl}/quote-route`, {
    method: "POST", signal: input.signal,
    headers: { Authorization: `Bearer ${session.access_token}`, apikey: supabaseAnonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ pickup: input.pickup.coordinates, dropoff: input.dropoff.coordinates, vehicleType: input.vehicleType }),
  });
  const payload = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok) throw new Error(typeof payload?.error === "string" ? payload.error : "Truck route could not be calculated.");

  const distanceKm = finitePositive(payload?.distanceKm, "Route distance");
  const durationMinutes = finitePositive(payload?.durationMinutes, "Route duration");
  const coordinates = payload?.coordinates;
  if (payload?.provider !== "openrouteservice" || payload?.profile !== "driving-hgv" || !isRouteCoordinates(coordinates)) throw new Error("Truck routing returned an invalid HGV route.");

  const route = { pickup_label: input.pickup.label, dropoff_label: input.dropoff.label, pickup: input.pickup.coordinates, dropoff: input.dropoff.coordinates, vehicle_type: String(payload.requestedVehicleType ?? input.vehicleType), distance_km: distanceKm, duration_minutes: durationMinutes, route_coordinates: coordinates } satisfies CustomerRoutePreview;
  cacheRoute(route, input.pickup, input.dropoff, input.vehicleType);
  return route;
}

export async function loadCustomerRoutePreview(userId: string, input: { pickup: CustomerPlaceOption; dropoff: CustomerPlaceOption; vehicleType: string; signal?: AbortSignal; }): Promise<CustomerRoutePreview> {
  const { session } = await requireCustomerSession(userId);
  const cached = readCachedRoute(input.pickup, input.dropoff, input.vehicleType);
  return cached ?? requestHgvRoute(session, input);
}

export async function loadCustomerQuotePreview(userId: string, input: { pickupQuery: string; dropoffQuery: string; pickupPlace?: CustomerPlaceOption | null; dropoffPlace?: CustomerPlaceOption | null; vehicleType: string; cargoTons: number; language?: CustomerLanguage; }): Promise<CustomerQuotePreview> {
  const cargoTons = finitePositive(input.cargoTons, "Cargo weight");
  const { client, session } = await requireCustomerSession(userId);
  const pickup = validSelectedPlace(input.pickupPlace) ? input.pickupPlace as CustomerPlaceOption : await geocodePlace(input.pickupQuery, input.language);
  const dropoff = validSelectedPlace(input.dropoffPlace) ? input.dropoffPlace as CustomerPlaceOption : await geocodePlace(input.dropoffQuery, input.language);
  const cachedRoute = readCachedRoute(pickup, dropoff, input.vehicleType);
  const route = cachedRoute ?? await requestHgvRoute(session, { pickup, dropoff, vehicleType: input.vehicleType });

  const { data, error } = await client.rpc("calculate_transport_quote_v2", { p_distance_km: route.distance_km, p_vehicle_type: input.vehicleType, p_cargo_tons: cargoTons });
  if (error) throw new Error(error.message);
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
  if (!row) throw new Error("Quote calculation returned no result.");
  return { ...route, vehicle_type: String(row.vehicle_type ?? route.vehicle_type), cargo_tons: finitePositive(row.cargo_tons ?? cargoTons, "Quoted cargo weight"), distance_km: finitePositive(row.distance_km ?? route.distance_km, "Quoted distance"), total_quote_etb: finitePositive(row.total_quote_etb, "Quote total"), pricing_formula: row.pricing_formula === "ton_km" ? "ton_km" : "legacy" };
}
