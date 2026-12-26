import { useState } from "react";
import { ArrowRight, Network, Warehouse, MapPin, Truck } from "lucide-react";
import type { T } from "./ui";
export const fleet = [
  ["Pickup", 3, "pickup-3-ton"],
  ["Van", 5, "cargo-van-5-ton"],
  ["Isuzu 5 Ton", 5, "cab-over-box-truck-5-ton"],
  ["Dry Cargo", 10, "dry-cargo-truck-10-ton"],
  ["Refrigerated", 15, "refrigerated-truck-15-ton"],
  ["Truck 22 Ton", 22, "cargo-truck-22-ton"],
  ["Truck 25 Ton", 25, "cargo-truck-25-ton"],
  ["Truck 30 Ton", 30, "truck"],
  ["Trailer", 45, "semi-trailer-45-ton"],
] as const;
export function Fleet({ t }: { t: T }) {
  const [group, choose] = useState(0);
  const groups = [
    t("Local delivery", "Geejjiba naannoo", "የአካባቢ ማጓጓዣ"),
    t("Heavy freight", "Feʼumsa ulfaataa", "ከባድ ጭነት"),
    t("Cold chain", "Geejjiba qabbanaaʼaa", "የቀዝቃዛ ጭነት"),
  ];
  return (
    <section id="fleet">
      <small>{t("Fleet directory", "Tarree konkolaataa", "የመኪና ዝርዝር")}</small>
      <h2>
        {t(
          "Find the right truck",
          "Konkolaataa sirrii filadhu",
          "ተስማሚ መኪና ይምረጡ",
        )}
      </h2>
      <div className="choices">
        {groups.map((g, i) => (
          <button key={g} aria-pressed={i === group} onClick={() => choose(i)}>
            {g}
          </button>
        ))}
      </div>
      <div className="grid">
        {fleet.map(
          ([name, capacity, file], i) =>
            (i < 3 ? 0 : i === 4 ? 2 : 1) === group && (
              <a className="vehicle card" key={name} href={"#book/" + i}>
                <img alt={name} src={"/" + file + ".webp"} />
                <div>
                  <span className="vehicle-name">
                    <strong>{name}</strong>
                    <ArrowRight aria-hidden="true" />
                  </span>
                  <span>
                    {capacity} {t("ton capacity", "toonii", "ቶን አቅም")}
                  </span>
                </div>
              </a>
            ),
        )}
      </div>
    </section>
  );
}
export function NetworkView({ t }: { t: T }) {
  const [focus, select] = useState(0);
  const nodes = [
    {
      I: Warehouse,
      name: t("Pickup", "Kaʼumsa", "መነሻ"),
      text: t(
        "Select the loading location and match the load to a truck.",
        "Bakka feʼumsaa fi konkolaataa filadhu.",
        "የመጫኛ ቦታና መኪና ይምረጡ።",
      ),
      url: "#book",
    },
    {
      I: Truck,
      name: t("Transit", "Imala", "ጉዞ"),
      text: t(
        "Follow the planned HGV route and the latest available GPS reading.",
        "Karaa karoorfamee fi GPS isa dhumaa hordofi.",
        "የታቀደውን መንገድና የቅርብ GPS መረጃ ይከታተሉ።",
      ),
      url: "#track",
    },
    {
      I: MapPin,
      name: t("Delivery", "Gaʼumsa", "ርክክብ"),
      text: t(
        "Review delivery status and open available payment receipts.",
        "Haala geejjibaa fi nagahee ilaali.",
        "የርክክብ ሁኔታና ደረሰኞችን ይመልከቱ።",
      ),
      url: "#orders",
    },
  ];
  return (
    <section className="network split">
      <div>
        <small>
          <Network aria-hidden="true" /> HALLO /{" "}
          {t("Network", "Neetworkii", "አውታረ መረብ")}
        </small>
        <h2>
          {t(
            "From pickup to delivery",
            "Kaʼumsaa hanga gaʼumsaatti",
            "ከመነሻ እስከ መድረሻ",
          )}
        </h2>
        <p aria-live="polite">{nodes[focus].text}</p>
        <a href={nodes[focus].url}>
          {nodes[focus].name}
          <ArrowRight aria-hidden="true" />
        </a>
      </div>
      <div className="diagram">
        <svg
          viewBox="0 0 500 220"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path
            d="M75 150 Q125 150 157 90 T250 53 T337 119 T425 150"
            fill="none"
            stroke="#ff7900"
            strokeDasharray="7 5"
            strokeWidth="3"
          />
        </svg>
        {nodes.map(({ I, name }, i) => (
          <button
            key={name}
            onClick={() => select(i)}
            aria-pressed={focus === i}
          >
            <I aria-hidden="true" />
            {name}
          </button>
        ))}
      </div>
    </section>
  );
}
