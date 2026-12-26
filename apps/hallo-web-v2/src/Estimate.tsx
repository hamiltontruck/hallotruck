import { useState, type FormEvent } from "react";
import { db, verify } from "./api";
import { fleet } from "./Fleet";
import type { T } from "./ui";
export async function quoteAmount(km: number, vehicle: string, tons: number) {
  const { data } = await db
    .rpc("calculate_transport_quote_v2", {
      p_distance_km: km,
      p_vehicle_type: vehicle,
      p_cargo_tons: tons,
    })
    .throwOnError();
  const row = Array.isArray(data) ? data[0] : data;
  const amount = Number(row?.total_quote_etb);
  if (!Number.isFinite(amount) || amount <= 0) throw Error();
  return amount;
}
export function Estimate({ uid, t }: { uid: string; t: T }) {
  const [vehicle, pick] = useState(0),
    [price, set] = useState<number>(),
    [busy, lock] = useState(false),
    [failed, fail] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const f = new FormData(e.currentTarget);
    lock(true);
    fail(false);
    set(undefined);
    try {
      await verify(uid);
      set(
        await quoteAmount(
          Number(f.get("km")),
          fleet[vehicle][0],
          Number(f.get("tons")),
        ),
      );
    } catch {
      fail(true);
    } finally {
      lock(false);
    }
  }
  return (
    <form
      className="card"
      onSubmit={submit}
      onChange={() => {
        set(undefined);
        fail(false);
      }}
    >
      <fieldset className="stack" disabled={busy}>
        <p>
          {t(
            "Estimate for a known road distance. Booking recalculates the truck route and price.",
            "Fageenya karaa beekamuuf tilmaama. Yeroo ajajaa karaa fi gatiin irra deebiʼamee shallagama.",
            "በሚታወቅ የመንገድ ርቀት የዋጋ ግምት። ሲያዙ መንገድና ዋጋ እንደገና ይሰላሉ።",
          )}
        </p>
        <label>
          {t("Distance", "Fageenya", "ርቀት")} (km)
          <input
            required
            type="number"
            name="km"
            min="0.1"
            max="5000"
            step="0.1"
          />
        </label>
        <label>
          {t("Vehicle", "Konkolaataa", "ተሽከርካሪ")}
          <select
            value={vehicle}
            onChange={(e) => pick(e.target.selectedIndex)}
          >
            {fleet.map(([name], i) => (
              <option key={name} value={i}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("Load", "Feʼumsa", "ጭነት")} (t)
          <input
            required
            type="number"
            name="tons"
            min=".01"
            max={fleet[vehicle][1]}
            step=".01"
          />
        </label>
        <button>
          {busy ? "…" : t("Calculate estimate", "Tilmaama shallagi", "ግምት ያስሉ")}
        </button>
        <output>
          {failed
            ? t(
                "Price unavailable. Check your load and retry.",
                "Gatiin hin argamne. Feʼumsa ilaali.",
                "ዋጋ አልተገኘም። ጭነትዎን ያረጋግጡ።",
              )
            : price && <strong>{price} ETB</strong>}
        </output>
      </fieldset>
    </form>
  );
}
