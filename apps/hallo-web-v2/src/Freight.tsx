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
// Match HALLO's ton limits while keeping the isolated Web V2 build self-contained.
const vehicleCapacityTons: Record<string, number> = {
  Pickup: 3,
  Van: 5,
  "Isuzu 5 Ton": 5,
  "Dry Cargo": 10,
  Refrigerated: 15,
  "Truck 22 Ton": 22,
  "Truck 25 Ton": 25,
  "Truck 30 Ton": 30,
  Trailer: 45,
};
type Place = { label: string; point: Point };
const problem = (t: T) =>
  t(
    "Unable to retrieve verified data. Try again.",
    "Odeeffannoon hin argamne. Irra deebiʼi.",
    "መረጃ አልተገኘም። ደግመው ይሞክሩ።",
  );
function Line({ line, truck }: { line: Point[]; truck?: Point }) {
  const pts = truck ? [...line, truck] : line;
  const xs = pts.map((p) => p[0]),
    ys = pts.map((p) => p[1]);
  const x = Math.min(...xs),
    y = Math.max(...ys);
  const scale = Math.min(
    540 / (Math.max(...xs) - x),
    220 / (y - Math.min(...ys)),
  );
  if (!Number.isFinite(scale)) return null;
  const project = ([a, b]: Point) => [
    30 + (a - x) * scale,
    30 + (y - b) * scale,
  ];
  return (
    <svg className="route" viewBox="0 0 600 280">
      <polyline
        fill="none"
        points={line.map(project).join(" ")}
        stroke="var(--orange)"
        strokeWidth="5"
      />
      {[line[0], line[line.length - 1], truck].map(
        (p, i) =>
          p && (
            <circle
              key={i}
              cx={project(p)[0]}
              cy={project(p)[1]}
              r={i === 2 ? 11 : 7}
              stroke="white"
              strokeWidth="3"
              fill={i === 2 ? "var(--green)" : "var(--orange)"}
            />
          ),
      )}
    </svg>
  );
}
type Trip = {
  order_id: string;
  status: string;
  truck_lng: number;
  truck_lat: number;
  pickup_lng: number;
  pickup_lat: number;
  dropoff_lng: number;
  dropoff_lat: number;
  recorded_at: string;
};
export function Track({ order, t }: { order: Order; t: T }) {
  const [trip, set] = useState<Trip>(),
    [line, draw] = useState<Point[]>([]),
    [failed, fail] = useState(false);
  useEffect(() => {
    let current = true,
      timer: number,
      last = "";
    async function poll() {
      try {
        const { data, error } = await db.rpc("customer_get_live_trip", {
          p_order_id: order.id,
        });
        if (!current) return;
        const row: Trip = data?.[0];
        if (error || !row || row.order_id !== order.id) throw Error();
        set(row);
        fail(false);
        const a: Point = [row.pickup_lng, row.pickup_lat],
          b: Point = [row.dropoff_lng, row.dropoff_lat];
        const key = JSON.stringify([a, b]);
        if (key !== last) {
          draw([]);
          const result = await route(a, b, order.vehicle_type);
          if (current) {
            draw(result.line);
            last = key;
          }
        }
      } catch {
        if (current) fail(true);
      } finally {
        if (current) timer = window.setTimeout(poll, 30000);
      }
    }
    void poll();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [order]);
  const truck: Point | undefined =
    trip?.recorded_at && valid([trip.truck_lng, trip.truck_lat])
      ? [trip.truck_lng, trip.truck_lat]
      : undefined;
  return (
    <div className="card stack">
      <strong>
        {order.tracking_id} · {trip?.status || order.status}
      </strong>
      {order.pickup_address} → {order.dropoff_address}
      {failed && <aside>{problem(t)}</aside>}
      {line.length > 0 && (
        <>
          <Line line={line} truck={truck} />
          {t("Planned truck route", "Karaa karoorfame", "የታቀደ መንገድ")}
        </>
      )}
      {truck ? (
        <strong>
          {t("Last GPS fix", "GPS isa dhumaa", "የመጨረሻ GPS")} ·{" "}
          {new Date(trip!.recorded_at).toLocaleString()} · {truck[1]},{" "}
          {truck[0]}
        </strong>
      ) : (
        t("No GPS fix available", "GPS hin jiru", "GPS አልተገኘም")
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
  profile,
  reload,
}: {
  t: T;
  book: boolean;
  profile: Account["profile"];
  reload: () => void;
}) {
  const request = useRef({ body: "", id: "" });
  const [a, start] = useState<Place>(),
    [b, end] = useState<Place>(),
    [vehicle, select] = useState("Truck 30 Ton");
  const [busy, lock] = useState(false),
    [error, fail] = useState(""),
    [quote, set] = useState<{ price: number; line: Point[]; km: number }>();
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !a || !b) return;
    const fields = new FormData(e.currentTarget),
      tons = Number(fields.get("tons")),
      date = String(fields.get("date"));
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
      const { data } = await db
        .rpc("calculate_transport_quote_v2", {
          p_distance_km: km,
          p_vehicle_type: vehicle,
          p_cargo_tons: tons,
        })
        .throwOnError();
      const row = Array.isArray(data) ? data[0] : data,
        price = Number(row?.total_quote_etb);
      if (!Number.isFinite(price) || price <= 0) throw Error();
      if (!book || !quote || quote.price !== price || quote.km !== km) {
        set({ price, km, line });
        return;
      }
      await verify(profile.id);
      if (date !== today()) throw Error();
      const cargo = String(fields.get("cargo")).trim();
      if (!cargo) throw Error();
      const body = {
        pickupAddress: a.label,
        dropoffAddress: b.label,
        pickup: a.point,
        dropoff: b.point,
        vehicleType: vehicle,
        cargoQuantity: tons,
        cargoUnit: "ton",
        cargoCategory: fields.get("category"),
        packagingType: fields.get("package"),
        cargoNotes: cargo,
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
    } finally {
      lock(false);
    }
  }
  return (
    <form className="card" onSubmit={submit} onChange={() => set(undefined)}>
      <fieldset className="stack" disabled={busy}>
        <Search label={t("Pickup", "Kaʼumsa", "መነሻ")} t={t} onPick={start} />
        <Search
          label={t("Destination", "Gaʼumsa", "መድረሻ")}
          t={t}
          onPick={end}
        />
        <label>
          {t("Vehicle", "Konkolaataa", "ተሽከርካሪ")}
          <select value={vehicle} onChange={(e) => select(e.target.value)}>
            {Object.keys(vehicleCapacityTons).map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          {t("Weight (tons)", "Ulfaatina (toonii)", "ክብደት (ቶን)")}
          <input
            name="tons"
            type="number"
            step=".01"
            min=".01"
            max={vehicleCapacityTons[vehicle]}
            required
          />
        </label>
        {book && (
          <>
            <label>
              {t("Service date", "Guyyaa", "ቀን")}
              <input name="date" value={today()} readOnly />
              {t(
                "Today · Addis Ababa time",
                "Harʼa · saʼaatii Finfinnee",
                "ዛሬ · በአዲስ አበባ ሰዓት",
              )}
            </label>
            <label>
              {t("Cargo", "Feʼumsa", "ጭነት")}
              <input name="cargo" required maxLength={300} />
            </label>
            <label>
              {t("Category", "Gosa", "ዓይነት")}
              <select name="category">
                {[
                  "general_goods",
                  "food",
                  "grain_rice",
                  "metal_steel",
                  "construction_materials",
                  "cooking_oil",
                ].map((v, i) => (
                  <option key={v} value={v}>
                    {
                      [
                        t("General goods", "Meeshaalee", "አጠቃላይ"),
                        t("Food", "Nyaata", "ምግብ"),
                        t("Grain", "Midhaan", "እህል"),
                        t("Metal", "Sibiila", "ብረት"),
                        t("Construction", "Ijaarsaa", "ግንባታ"),
                        t("Cooking oil", "Zayita", "ዘይት"),
                      ][i]
                    }
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("Packaging", "Kuusaa", "ማሸጊያ")}
              <select name="package">
                <option value="bagged">{t("Bags", "Keeshaa", "ከረጢት")}</option>
                <option value="pallet">
                  {t("Pallet", "Paaleetii", "ፓሌት")}
                </option>
                <option value="loose_bulk">
                  {t("Bulk", "Jumlaa", "ያልታሸገ")}
                </option>
                <option value="other">{t("Other", "Kan biraa", "ሌላ")}</option>
              </select>
            </label>
            <label>
              {t("Pay driver on delivery", "Yeroo gaʼu kaffali", "ሲደርስ ይክፈሉ")}
              <select name="method">
                <option value="cash">{t("Cash", "Maallaqa", "ጥሬ ገንዘብ")}</option>
                <option value="bank_telebirr">Bank / Telebirr</option>
              </select>
            </label>
          </>
        )}
        {quote && (
          <>
            <Line line={quote.line} />
            <h2>
              {quote.price} ETB · {quote.km} km
            </h2>
          </>
        )}
        {error && <aside>{error}</aside>}
        <button disabled={!a || !b || busy}>
          {busy
            ? "…"
            : book && quote
              ? t("Confirm booking", "Ajaja mirkaneessi", "ትዕዛዝ ያረጋግጡ")
              : links(t)[3][1]}
        </button>
      </fieldset>
    </form>
  );
}
