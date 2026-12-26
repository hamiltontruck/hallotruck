import { ArrowRight, MapPin, Truck } from "lucide-react";
import type { Order } from "./api";
import { status } from "./Operations";
import { gpsStatus, trackable, useTrip } from "./useTrip";
import type { T } from "./ui";

export function OrderFacts({ order, t }: { order: Order; t: T }) {
  const qty = order.cargo_quantity;
  const price = order.price_etb;
  const method = order.selected_payment_method;
  const items = [
    [
      t("Quote", "Gatii", "ዋጋ"),
      price != null ? `${Number(price).toLocaleString()} ETB` : "—",
    ],
    [
      t("Booked distance", "Fageenya ajajaa", "የትዕዛዝ ርቀት"),
      order.distance_km != null ? `${order.distance_km} km` : "—",
    ],
    [
      t("Load", "Feʼumsa", "ጭነት"),
      qty != null
        ? `${qty} ${order.cargo_unit === "quintal" ? t("quintal", "kuntaala", "ኩንታል") : t("ton", "toonii", "ቶን")}`
        : "—",
    ],
    [t("Payment", "Kaffaltii", "ክፍያ"), status(order.payment_status, t)],
    [t("Vehicle", "Konkolaataa", "መኪና"), order.vehicle_type || "—"],
    [
      t("Service date", "Guyyaa tajaajilaa", "የአገልግሎት ቀን"),
      order.service_date || "—",
    ],
  ];
  return (
    <dl className="order-facts">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
      {method && (
        <div>
          <dt>{t("Payment method", "Karaa kaffaltii", "የክፍያ ዘዴ")}</dt>
          <dd>
            {method === "cash"
              ? t("Cash", "Maallaqa", "ጥሬ ገንዘብ")
              : method === "bank_telebirr"
                ? "Bank / Telebirr"
                : method.replaceAll("_", " ")}
          </dd>
        </div>
      )}
    </dl>
  );
}

export function OrderCard({ order, t }: { order: Order; t: T }) {
  const active = trackable(order.status);
  const tracking = useTrip(order.id, active);
  const detail = "#orders/" + encodeURIComponent(order.id);
  return (
    <section className="order-record">
      <div className="spread">
        <a className="order-number" href={detail}>
          {order.tracking_id || order.id}
        </a>
        <span className="order-status">
          {status(tracking.trip?.status || order.status, t)}
        </span>
      </div>
      <p className="order-route">
        <MapPin />
        {order.pickup_address} <ArrowRight /> {order.dropoff_address}
      </p>
      {active && (
        <div className="order-telemetry">
          <Truck />
          <strong>
            {tracking.loading
              ? t("Checking GPS", "GPS ilaalaa jira", "GPS በመፈተሽ ላይ")
              : gpsStatus(tracking, t)}
          </strong>
          <span data-testid="order-card-speed">
            {tracking.speed !== null
              ? `${Math.round(tracking.speed * 10) / 10} km/h`
              : "—"}
          </span>
          {tracking.truck && (
            <time
              dateTime={new Date(tracking.time).toISOString()}
              aria-label={t("Last GPS fix", "GPS isa dhumaa", "የመጨረሻ GPS")}
            >
              {new Date(tracking.time).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </time>
          )}
        </div>
      )}
      <OrderFacts order={order} t={t} />
      <div className="row order-actions">
        <a
          className="primary"
          href={active ? "#track/" + encodeURIComponent(order.id) : detail}
        >
          {active
            ? t("Live tracking", "Hordoffii kallattii", "ቀጥታ ክትትል")
            : t("Order details", "Ibsa ajajaa", "የትዕዛዝ ዝርዝር")}{" "}
          <ArrowRight />
        </a>
        {active && (
          <a href={detail}>{t("Order details", "Ibsa ajajaa", "የትዕዛዝ ዝርዝር")}</a>
        )}
      </div>
    </section>
  );
}
