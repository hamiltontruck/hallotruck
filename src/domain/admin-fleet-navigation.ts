function searchKey(value: string | null | undefined): string {
  return (value ?? "").normalize("NFKC").toLocaleLowerCase().replace(/[\s\p{Pd}]+/gu, "");
}

export function matchesFleetSearch(query: string, plate?: string | null, trackingId?: string | null): boolean {
  const key = searchKey(query);
  return Boolean(key) && [plate, trackingId].some(value => searchKey(value).includes(key));
}

export function vehicleCamera(point: { lng: number; lat: number } | null | undefined, zoom: number, mode: "focus" | "follow") {
  if (!point) return null;
  return { center: [point.lng, point.lat] as [number, number], zoom: mode === "focus" ? Math.max(14, zoom) : zoom, duration: mode === "focus" ? 450 : 700 };
}
