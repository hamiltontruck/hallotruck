import { classifyTrackingFreshness } from "../../../src/domain/tracking-freshness";
import { CargoDetails, readCargo } from "./CargoDetails";
import { cargoToTons, formatCargoLoad } from "../../../src/domain/cargo-load";
import { quoteAmount } from "./Estimate";
import { useRef, useEffect, useState, type FormEvent } from "react";
import {
  db,
  route,
  valid,
  verify,
  type Point,
  type Order,
  type Account,
} from "./api";
import { links, type T } from "./ui";
import { fleet } from "./Fleet";
import { JourneyMap } from "./Map";
import { Timeline, status } from "./Operations";
const vehicleCapacityTons = Object.fromEntries(
  fleet.map(([name, capacity]) => [name, capacity]),
);
type Place = { label: string; point: Point };
const problem = (t: T) =>
  t(
    "Unable to retrieve verified data. Try again.",
    "Odeeffannoon hin argamne. Irra deebiʼi.",
    "መረጃ አልተገኘም። ደግመው ይሞክሩ።",
  );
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
export function Track({ order, t }: { order: Order; t: T }) {
  const [trip, set] = useState<Trip>();
  const [line, draw] = useState<Point[]>([]);
  const [loading, pending] = useState(true);
  const [gpsError, setGpsError] = useState(false);
  const [routeError, setRouteError] = useState(false);
  const [retry, retryRoute] = useState(0);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const clock = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(clock);
  }, []);

  const refresh = useRef<() => void>(() => {});
  useEffect(() => {
    let mounted = true;
    let inFlight = false;
    let timer: number;
    async function poll() {
      if (!mounted || inFlight) return;
      window.clearTimeout(timer);
      inFlight = true;
      try {
        const { data, error } = await db.rpc("customer_get_live_trip", {
          p_order_id: order.id,
        });
        if (!mounted) return;
        if (error) throw error;
        const row: Trip | undefined = data?.[0];
        if (row && row.order_id !== order.id) {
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
  }, [order.id]);

  const pickupLng = trip?.pickup_lng;
  const pickupLat = trip?.pickup_lat;
  const dropoffLng = trip?.dropoff_lng;
  const dropoffLat = trip?.dropoff_lat;
  useEffect(() => {
    const pickup = [pickupLng, pickupLat];
    const dropoff = [dropoffLng, dropoffLat];
    let mounted = true;
    draw([]);
    setRouteError(false);
    if (valid(pickup) && valid(dropoff)) {
      void route(pickup, dropoff, order.vehicle_type)
        .then((result) => {
          if (mounted) draw(result.line);
        })
        .catch(() => {
          if (mounted) setRouteError(true);
        });
    }
    return () => {
      mounted = false;
    };
  }, [pickupLng, pickupLat, dropoffLng, dropoffLat, order.vehicle_type, retry]);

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
  const gpsLabel = !truck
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
  return (
    <div className="card stack">
      <strong>
        {order.tracking_id} · {status(trip?.status || order.status, t)}
      </strong>
      {order.pickup_address} → {order.dropoff_address}
      <Timeline value={trip?.status || order.status} t={t} />
      {loading && <progress />}
      <div className="tracking-metrics">
        <div>
          <small>GPS</small>
          <strong data-freshness={freshness}>{gpsLabel}</strong>
        </div>
        <div>
          <small>{t("Speed", "Saffisa", "ፍጥነት")}</small>
          <strong data-testid="truck-speed">
            {speed != null ? `${Math.round(speed * 10) / 10} km/h` : "—"}
          </strong>
        </div>
      </div>
      <div className="row">
        <button
          type="button"
          className="muted"
          onClick={() => {
            refresh.current();
            if (routeError) retryRoute((value) => value + 1);
          }}
        >
          {t("Refresh GPS", "GPS haaromsi", "GPS ያድሱ")}
        </button>
      </div>
      {gpsError && (
        <aside>
          {t(
            "GPS updates are unavailable.",
            "Odeeffannoon GPS hin argamne.",
            "የGPS መረጃ አልተገኘም።",
          )}
        </aside>
      )}
      {routeError && (
        <aside>
          {t(
            "Planned route unavailable.",
            "Karaan karoorfame hin argamne.",
            "የታቀደው መንገድ አልተገኘም።",
          )}
        </aside>
      )}
      {(line.length > 0 || truck) && (
        <JourneyMap
          line={line}
          truck={truck}
          truckLive={freshness === "LIVE"}
          t={t}
        />
      )}
      {!!line.length && (
        <span>{t("Planned truck route", "Karaa karoorfame", "የታቀደ መንገድ")}</span>
      )}
      {truck && (
        <span>
          {t("Last GPS fix", "GPS isa dhumaa", "የመጨረሻ GPS")} ·{" "}
          <time dateTime={new Date(time).toISOString()}>
            {new Date(time).toLocaleString()}
          </time>
        </span>
      )}
    </div>
  );
}
function Search({
  label,
  t,
  onPick,
}: {
  label: string;
  t: T;
  onPick: (p?: Place) => void;
}) {
  const [q, query] = useState(""),
    [options, show] = useState<Place[]>([]),
    [picked, choose] = useState(false),
    [error, fail] = useState(false);
  useEffect(() => {
    if (picked || q.trim().length < 2) return;
    const c = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const key = import.meta.env.VITE_MAPTILER_KEY;
        if (!key) throw Error();
        const res = await fetch(
          "https://api.maptiler.com/geocoding/" +
            encodeURIComponent(q.trim()) +
            ".json?" +
            new URLSearchParams({
              key,
              country: "et,dj,so",
              limit: "6",
              language: document.documentElement.lang,
            }),
          { signal: c.signal },
        );
        const data = await res.json();
        const places: Place[] = data.features
          .filter(
            (f: { center: Point; place_name: string; place_type: string[] }) =>
              valid(f.center) &&
              f.place_name &&
              !f.place_type?.includes("country"),
          )
          .map((f: { center: Point; place_name: string }) => ({
            point: f.center,
            label: f.place_name,
          }));
        if (!c.signal.aborted) {
          show(places);
          fail(!places.length);
        }
      } catch {
        if (!c.signal.aborted) fail(true);
      }
    }, 400);
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [q, picked]);
  return (
    <div>
      <label>
        {label}
        <input
          required
          value={q}
          autoComplete="off"
          onChange={(e) => {
            query(e.target.value);
            choose(false);
            show([]);
            fail(false);
            onPick();
          }}
        />
      </label>
      {error && <aside>{problem(t)}</aside>}
      {options.map((p, i) => (
        <button
          key={i}
          className="muted"
          type="button"
          onClick={() => {
            choose(true);
            query(p.label);
            show([]);
            onPick(p);
          }}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}
const today = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Addis_Ababa" }).format(
    new Date(),
  );
export function Booking({
  t,
  book,
  code,
  profile,
  reload,
}: {
  t: T;
  book: boolean;
  code: string;
  profile: Account["profile"];
  reload: () => void;
}) {
  const [step, move] = useState(0);
  const labels = [
    t("Route", "Karaa", "መንገድ"),
    t("Load", "Feʼumsa", "ጭነት"),
    t("Review", "Ilaali", "ግምገማ"),
  ];
  const request = useRef({ body: "", id: "" });
  const [a, start] = useState<Place>(),
    [b, end] = useState<Place>(),
    [vehicle, select] = useState<string>(
      (code && fleet[Number(code)]?.[0]) || "Truck 30 Ton",
    );
  const [busy, lock] = useState(false),
    [error, fail] = useState(""),
    [quote, set] = useState<{
      price: number;
      line: Point[];
      km: number;
      load: string;
      cargo?: string | null;
      method: string;
      date: string;
    }>();
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !a || !b) return;
    if (step === 0) {
      move(1);
      return;
    }
    const fields = new FormData(e.currentTarget),
      quantity = Number(fields.get("tons")),
      unit = fields.get("cargoUnit") === "quintal" ? "quintal" : "ton",
      tons = cargoToTons(quantity, unit),
      date = String(fields.get("date"));
    const details = book ? readCargo(fields, vehicle, t) : undefined;
    if (details?.error) {
      fail(details.error);
      return;
    }
    lock(true);
    fail("");
    try {
      await verify(profile.id);
      if (
        !Number.isFinite(tons) ||
        tons <= 0 ||
        tons > vehicleCapacityTons[vehicle]
      )
        throw Error();
      const { km, line } = await route(a.point, b.point, vehicle);
      const price = await quoteAmount(km, vehicle, tons);
      if (!book || !quote || quote.price !== price || quote.km !== km) {
        set({
          price,
          km,
          line,
          load: formatCargoLoad(quantity, unit),
          cargo: details?.cargo?.cargoNotes,
          method: String(fields.get("method")),
          date,
        });
        move(2);
        return;
      }
      await verify(profile.id);
      if (date !== today()) throw Error();
      if (!details?.cargo) throw Error();
      const body = {
        pickupAddress: a.label,
        dropoffAddress: b.label,
        pickup: a.point,
        dropoff: b.point,
        vehicleType: vehicle,
        cargoQuantity: quantity,
        cargoUnit: unit,
        ...details.cargo,
        paymentMethod: fields.get("method"),
        expectedQuoteEtb: price,
      };
      const fingerprint = JSON.stringify(body);
      if (request.current.body !== fingerprint)
        request.current = { body: fingerprint, id: crypto.randomUUID() };
      const result = await db.functions.invoke("customer-booking", {
        body: { ...body, requestId: request.current.id },
      });
      if (
        result.error ||
        !result.data?.order?.id ||
        !result.data.order.trackingId
      )
        throw Error();
      location.hash = "orders/" + encodeURIComponent(result.data.order.id);
      reload();
    } catch {
      fail(
        book && quote
          ? t(
              "Booking unconfirmed. Check My orders before retrying.",
              "Ajaja kee dura ilaali.",
              "ከመድገምዎ በፊት ትዕዛዞቼን ያረጋግጡ።",
            )
          : problem(t),
      );
      set(undefined);
      move(1);
    } finally {
      lock(false);
    }
  }
  return (
    <form className="card" onSubmit={submit} onChange={() => set(undefined)}>
      {!import.meta.env.VITE_MAPTILER_KEY && (
        <aside>
          {t(
            "Place search requires MapTiler configuration. Contact support for routing assistance.",
            "Barbaacha iddoo irratti deeggarsa qunnami.",
            "ቦታ ለመፈለግ ድጋፍ ያነጋግሩ።",
          )}{" "}
          <a href="#support">{links(t)[7][1]} →</a>
        </aside>
      )}
      <ol className="timeline">
        {labels.map((name, i) => (
          <li
            key={name}
            className={step >= i ? "reached" : ""}
            aria-current={step === i ? "step" : undefined}
          >
            {name}
          </li>
        ))}
      </ol>
      <fieldset className="stack" disabled={busy}>
        <div hidden={step !== 0}>
          <div className="stack">
            <Search
              label={t("Pickup", "Kaʼumsa", "መነሻ")}
              t={t}
              onPick={start}
            />
            <Search
              label={t("Destination", "Gaʼumsa", "መድረሻ")}
              t={t}
              onPick={end}
            />
          </div>
        </div>
        <div hidden={step !== 1}>
          <div className="stack">
            <div className="vehiclePreview">
              <img
                src={"/" + fleet.find((f) => f[0] === vehicle)?.[2] + ".webp"}
                alt={vehicle}
              />
              <strong>
                {vehicle} · {vehicleCapacityTons[vehicle]} t
              </strong>
            </div>
            <label>
              {t("Vehicle", "Konkolaataa", "ተሽከርካሪ")}
              <select value={vehicle} onChange={(e) => select(e.target.value)}>
                {Object.keys(vehicleCapacityTons).map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <CargoDetails
              t={t}
              capacity={vehicleCapacityTons[vehicle]}
              date={today()}
              book={book}
              disabled={step === 0}
            />
            {book && (
              <>
                <label>
                  {t(
                    "Pay driver on delivery",
                    "Yeroo gaʼu kaffali",
                    "ሲደርስ ይክፈሉ",
                  )}
                  <select name="method">
                    <option value="cash">
                      {t("Cash", "Maallaqa", "ጥሬ ገንዘብ")}
                    </option>
                    <option value="bank_telebirr">Bank / Telebirr</option>
                  </select>
                </label>
              </>
            )}
          </div>
        </div>
        {step === 2 && quote && (
          <>
            <strong>
              {a?.label} → {b?.label}
            </strong>
            <JourneyMap t={t} line={quote.line} />
            <p>
              {vehicle} · {quote.load}{" "}
              {book && (
                <>
                  {" "}
                  · {quote.date}
                  {quote.cargo && ` · ${quote.cargo}`} ·{" "}
                  {quote.method === "cash"
                    ? t("Cash", "Maallaqa", "ጥሬ ገንዘብ")
                    : "Bank / Telebirr"}
                </>
              )}
            </p>
            <h2>
              {quote.price} ETB · {quote.km} km
            </h2>
          </>
        )}
        {error && <aside>{error}</aside>}
        {step > 0 && (
          <button
            className="muted"
            type="button"
            onClick={() => {
              move(step - 1);
              fail("");
              set(undefined);
            }}
          >
            ← {t("Back", "Deebiʼi", "ተመለስ")}
          </button>
        )}
        {(book || step !== 2) && (
          <button disabled={!a || !b || busy}>
            {busy
              ? "…"
              : step === 0
                ? t("Continue", "Itti fufi", "ቀጥል")
                : book && quote
                  ? t("Confirm booking", "Ajaja mirkaneessi", "ትዕዛዝ ያረጋግጡ")
                  : links(t)[3][1]}
          </button>
        )}
      </fieldset>
    </form>
  );
}
