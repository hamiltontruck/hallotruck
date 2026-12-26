import { useState } from "react";
import {
  PackageOpen,
  Search,
  ChartColumn,
  Radio,
  ArrowUpRight,
} from "lucide-react";
import type { Order } from "./api";
import { links, type T } from "./ui";
import { Track } from "./Freight";
export function status(s: string, t: T) {
  const names: Record<string, string> = {
    placed: t("Placed", "Ajajame", "ታዟል"),
    assigned: t("Assigned", "Ramadame", "ተመድቧል"),
    accepted: t("Accepted", "Fudhatame", "ተቀብሏል"),
    in_transit: t("In transit", "Karaa irra", "በጉዞ ላይ"),
    delivered: t("Delivered", "Gaʼe", "ደርሷል"),
    cancelled: t("Cancelled", "Haqame", "ተሰርዟል"),
    paid: t("Paid", "Kaffalame", "ተከፍሏል"),
    unpaid: t("Unpaid", "Hin kaffalamne", "አልተከፈለም"),
    pending: t("Pending", "Eeggachaa", "በመጠባበቅ ላይ"),
    released: t("Released", "Gad dhiifame", "ተለቋል"),
    held_escrow: t("Held in escrow", "Eegamaa jira", "በአደራ ላይ"),
    initiated: t("Initiated", "Jalqabame", "ተጀምሯል"),
    refunded: t("Refunded", "Deebiʼe", "ተመላሽ"),
  };
  return names[s] || s?.replaceAll("_", " ") || "—";
}
export function Timeline({ value, t }: { value: string; t: T }) {
  const stages = ["placed", "assigned", "accepted", "in_transit", "delivered"],
    index = stages.indexOf(value);
  if (index < 0) return <strong>{status(value, t)}</strong>;
  return (
    <ol className="timeline">
      {stages.map((s, i) => (
        <li
          key={s}
          className={i <= index ? "reached" : ""}
          aria-current={i === index ? "step" : undefined}
        >
          {status(s, t)}
        </li>
      ))}
    </ol>
  );
}
type Panel = { orders: Order[]; t: T };
export function Empty({ t, message }: { t: T; message: string }) {
  return (
    <div className="empty">
      <PackageOpen />
      <p>{message}</p>
      <a href="#book">
        {links(t)[1][1]}
        <ArrowUpRight />
      </a>
    </div>
  );
}
export function Monitor({ orders, t }: Panel) {
  const [id, pick] = useState("");
  const selected = orders.find((o) => o.id === id) || orders[0];
  return (
    <section className="card monitor">
      <h3>
        <Radio /> {t("Active shipments", "Feʼumsa sochii irra jiru", "በጉዞ ላይ")}
      </h3>
      {selected ? (
        <>
          <select
            aria-label={links(t)[2][1]}
            value={selected.id}
            onChange={(e) => pick(e.target.value)}
          >
            {orders.map((o) => (
              <option key={o.id} value={o.id}>
                {o.tracking_id || o.id} · {o.dropoff_address}
              </option>
            ))}
          </select>
          <Track t={t} key={selected.id} order={selected} />
          <a href={"#orders/" + selected.id}>{links(t)[4][1]} →</a>
        </>
      ) : (
        <Empty
          t={t}
          message={t(
            "The map opens when a truck is assigned.",
            "Konkolaataan yeroo ramadamu kaartaan ni banama.",
            "መኪና ሲመደብ ካርታው ይከፈታል።",
          )}
        />
      )}
    </section>
  );
}
export function Analytics({ orders, t }: Panel) {
  const [days, change] = useState(30);
  const today = new Date(Date.now() + 10800000);
  const first =
    Date.UTC(
      today.getUTCFullYear(),
      today.getUTCMonth(),
      today.getUTCDate() - days + 1,
    ) - 10800000;
  const recent = orders.filter((o) => Date.parse(o.created_at) >= first);
  const counts = new Map<string, number>();
  for (const o of recent) counts.set(o.status, (counts.get(o.status) || 0) + 1);
  return (
    <section className="card stats">
      <h3>
        <ChartColumn /> {t("Order activity", "Sochii ajajaa", "የትዕዛዝ እንቅስቃሴ")}
      </h3>
      <div className="choices">
        {[7, 30, 90].map((n) => (
          <button key={n} aria-pressed={days === n} onClick={() => change(n)}>
            {n} {t("days", "guyyaa", "ቀናት")}
          </button>
        ))}
      </div>
      {recent.length ? (
        <>
          <h2>{recent.length}</h2>
          {[...counts].map(([s, n]) => (
            <div key={s}>
              <div className="spread">
                {status(s, t)}
                <strong>{n}</strong>
              </div>
              <meter
                min={0}
                max={recent.length}
                value={n}
                aria-label={status(s, t)}
              />
            </div>
          ))}
        </>
      ) : (
        <p>
          {t(
            "No orders during this period.",
            "Yeroo kana ajajni hin jiru.",
            "በዚህ ጊዜ ትዕዛዝ የለም።",
          )}
        </p>
      )}
    </section>
  );
}
export function Orders({ orders, t }: Panel) {
  const [q, search] = useState(""),
    [filter, choose] = useState(""),
    [sort, orderBy] = useState("new"),
    [page, go] = useState(0);
  const rows = orders.filter(
    (o) =>
      (!filter || o.status === filter) &&
      [o.id, o.tracking_id, o.pickup_address, o.dropoff_address, o.vehicle_type]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  if (sort === "old") rows.reverse();
  if (sort === "price")
    rows.sort((a, b) => (b.price_etb ?? -1) - (a.price_etb ?? -1));
  const none = t("No matches", "Hin argamne", "አልተገኘም");
  return (
    <section className="card ledger">
      <div className="filters" onChange={() => go(0)}>
        <label>
          <Search />
          <input
            type="search"
            value={q}
            onChange={(e) => search(e.target.value)}
            placeholder={t(
              "ID, city or truck",
              "Lakkoofsa, magaalaa",
              "መለያ፣ ከተማ ወይም መኪና",
            )}
          />
        </label>
        <select
          aria-label={t("Status", "Haala", "ሁኔታ")}
          value={filter}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">
            {t("All statuses", "Haala hunda", "ሁሉም ሁኔታዎች")}
          </option>
          {[...new Set(orders.map((o) => o.status))].map((s) => (
            <option key={s} value={s}>
              {status(s, t)}
            </option>
          ))}
        </select>
        <select
          aria-label={t("Sort", "Tartiiba", "ደርድር")}
          value={sort}
          onChange={(e) => orderBy(e.target.value)}
        >
          <option value="new">{t("Newest", "Haaraa", "አዲስ")}</option>
          <option value="old">{t("Oldest", "Durii", "የቆየ")}</option>
          <option value="price">
            {t("Highest price", "Gatii guddaa", "ከፍተኛ ዋጋ")}
          </option>
        </select>
      </div>
      {!orders.length ? (
        <Empty
          t={t}
          message={t("No orders yet", "Ajajni hin jiru", "ትዕዛዝ የለም")}
        />
      ) : !rows.length ? (
        <p>{none}</p>
      ) : (
        <>
          <table>
            <thead>
              <tr>
                {[
                  "ID",
                  t("Route", "Karaa", "መንገድ"),
                  t("Status", "Haala", "ሁኔታ"),
                  "ETB",
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(page * 10, page * 10 + 10).map((o) => (
                <tr key={o.id}>
                  <td>
                    <a href={"#orders/" + o.id}>{o.tracking_id || o.id} ↗</a>
                    <br />
                    {o.created_at?.slice(0, 10)}
                  </td>
                  <td>
                    {o.pickup_address} → {o.dropoff_address}
                    <br />
                    {o.vehicle_type}
                  </td>
                  <td>
                    <a href={"#track/" + o.id}>{status(o.status, t)}</a>
                  </td>
                  <td>
                    {o.price_etb ?? "—"}
                    <br />
                    {status(o.payment_status, t)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row">
            <button disabled={!page} onClick={() => go(page - 1)}>
              ←
            </button>
            {page + 1} / {Math.ceil(rows.length / 10)}
            <button
              disabled={(page + 1) * 10 >= rows.length}
              onClick={() => go(page + 1)}
            >
              →
            </button>
          </div>
        </>
      )}
    </section>
  );
}
