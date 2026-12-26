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
  recorded_at: string;
};
export function Track({ order, t }: { order: Order; t: T }) {
  const [trip, set] = useState<Trip>(),
    [line, draw] = useState<Point[]>([]),
    [loading, pending] = useState(true),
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
        if (error || (row && row.order_id !== order.id)) {
          set(undefined);
          draw([]);
          last = "";
          throw Error();
        }
        if (!row) {
          set(undefined);
          draw([]);
          last = "";
          return;
        }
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
        if (current) pending(false);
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
        {order.tracking_id} · {status(trip?.status || order.status, t)}
      </strong>
      {order.pickup_address} → {order.dropoff_address}
      <Timeline value={trip?.status || order.status} t={t} />
      {loading && <progress />}
      {failed && <aside>{problem(t)}</aside>}
      {(line.length > 0 || truck) && (
        <>
          <JourneyMap line={line} truck={truck} t={t} />
          {!!line.length &&
            t("Planned truck route", "Karaa karoorfame", "የታቀደ መንገድ")}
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
      tons: number;
      cargo: string;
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
      const price = await quoteAmount(km, vehicle, tons);
      if (!book || !quote || quote.price !== price || quote.km !== km) {
        set({
          price,
          km,
          line,
          tons,
          cargo: String(fields.get("cargo")),
          method: String(fields.get("method")),
          date,
        });
        move(2);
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
            <label>
              {t("Weight (tons)", "Ulfaatina (toonii)", "ክብደት (ቶን)")}
              <input
                disabled={step === 0}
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
                  <input
                    disabled={step === 0}
                    name="cargo"
                    required
                    maxLength={300}
                  />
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
                    <option value="bagged">
                      {t("Bags", "Keeshaa", "ከረጢት")}
                    </option>
                    <option value="pallet">
                      {t("Pallet", "Paaleetii", "ፓሌት")}
                    </option>
                    <option value="loose_bulk">
                      {t("Bulk", "Jumlaa", "ያልታሸገ")}
                    </option>
                    <option value="other">
                      {t("Other", "Kan biraa", "ሌላ")}
                    </option>
                  </select>
                </label>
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
              {vehicle} · {quote.tons} t{" "}
              {book && (
                <>
                  {" "}
                  · {quote.date} · {quote.cargo} ·{" "}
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
