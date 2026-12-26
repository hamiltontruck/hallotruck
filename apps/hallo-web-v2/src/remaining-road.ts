import { useEffect, useRef, useState } from "react";
import { route, valid, type Point } from "./api";

function nearby(a: Point, b: Point) {
  const scale = Math.cos((a[1] * Math.PI) / 180);
  return Math.hypot((a[0] - b[0]) * scale, a[1] - b[1]) * 111.195 < 1;
}

// Ask the existing HGV routing endpoint for distance when the fix
// cannot be placed on the original route. Keep refreshes bounded.
export function useRemainingRoad(
  truck: Point | undefined,
  destinationLng: number | undefined,
  destinationLat: number | undefined,
  vehicle: string,
) {
  const position = useRef(truck);
  position.current = truck;
  const [road, save] = useState<{ from: Point; key: string; km: number }>();
  const key = JSON.stringify([destinationLng, destinationLat, vehicle]);
  const enabled = !!truck;

  useEffect(() => {
    const destination = [destinationLng, destinationLat];
    if (!enabled || !valid(destination)) return;
    let mounted = true;
    let timer: number;
    async function update() {
      const from = position.current;
      if (!mounted || !from) return;
      try {
        const { km } = await route(from, destination as Point, vehicle);
        if (mounted) save({ from, key, km });
      } catch {
        if (mounted) save(undefined);
      } finally {
        if (mounted) timer = window.setTimeout(update, 60000);
      }
    }
    void update();
    return () => {
      mounted = false;
      window.clearTimeout(timer);
    };
  }, [enabled, key, destinationLng, destinationLat, vehicle]);

  return truck && road?.key === key && nearby(truck, road.from)
    ? road.km
    : null;
}
