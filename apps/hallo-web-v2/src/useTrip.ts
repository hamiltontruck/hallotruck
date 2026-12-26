import { useEffect, useRef, useState } from "react";
import { classifyTrackingFreshness } from "../../../src/domain/tracking-freshness";
import { db, valid, type Point } from "./api";
import type { T } from "./ui";

export const trackable = (status: string) =>
  ["assigned", "accepted", "in_transit"].includes(status);

type Trip = {
  order_id: string;
  status: string;
  truck_lng: number;
  truck_lat: number;
  pickup_lng: number;
  pickup_lat: number;
  dropoff_lng: number;
  dropoff_lat: number;
  recorded_at: string | null;
  speed_kmh: number | null;
};
export function useTrip(orderId: string, enabled = true) {
  const [trip, set] = useState<Trip>();
  const [loading, pending] = useState(true);
  const [gpsError, setGpsError] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!enabled) return;
    const clock = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(clock);
  }, [enabled]);

  const refresh = useRef<() => void>(() => {});
  useEffect(() => {
    if (!enabled) return;
    let mounted = true;
    let inFlight = false;
    let timer: number;
    async function poll() {
      if (!mounted || inFlight) return;
      window.clearTimeout(timer);
      inFlight = true;
      try {
        const { data, error } = await db.rpc("customer_get_live_trip", {
          p_order_id: orderId,
        });
        if (!mounted) return;
        if (error) throw error;
        const row: Trip | undefined = data?.[0];
        if (row && row.order_id !== orderId) {
          set(undefined);
          throw Error("Tracking order mismatch");
        }
        set(row);
        setNow(Date.now());
        setGpsError(false);
      } catch {
        if (mounted) setGpsError(true);
      } finally {
        inFlight = false;
        if (mounted) {
          pending(false);
          timer = window.setTimeout(poll, 15000);
        }
      }
    }
    refresh.current = () => void poll();
    window.addEventListener("online", refresh.current);
    const onOnline = refresh.current;
    void poll();
    return () => {
      mounted = false;
      window.clearTimeout(timer);
      window.removeEventListener("online", onOnline);
    };
  }, [orderId, enabled]);

  const time = trip?.recorded_at ? Date.parse(trip.recorded_at) : NaN;
  const truck: Point | undefined =
    Number.isFinite(time) && trip && valid([trip.truck_lng, trip.truck_lat])
      ? [trip.truck_lng, trip.truck_lat]
      : undefined;
  const freshness =
    truck && !gpsError
      ? classifyTrackingFreshness(trip?.recorded_at, now)
      : "OFFLINE";
  const rawSpeed = trip?.speed_kmh;
  const speed =
    freshness === "LIVE" &&
    typeof rawSpeed === "number" &&
    Number.isFinite(rawSpeed) &&
    rawSpeed >= 0
      ? rawSpeed
      : null;
  return {
    trip,
    truck,
    time,
    freshness,
    speed,
    loading: enabled && loading,
    gpsError,
    refresh,
  };
}

export function gpsStatus(
  { truck, freshness }: ReturnType<typeof useTrip>,
  t: T,
) {
  return !truck
    ? t("No GPS fix available", "GPS hin jiru", "GPS አልተገኘም")
    : freshness === "LIVE"
      ? t("Live GPS", "GPS yeroo ammaa", "ቀጥታ GPS")
      : freshness === "STALE"
        ? t("Stale · Last known", "Dulloome · Bakka dhumaa", "የቆየ · የመጨረሻ ቦታ")
        : t(
            "Offline · Last known",
            "Offline · Bakka dhumaa",
            "ከመስመር ውጭ · የመጨረሻ ቦታ",
          );
}
