import { useEffect, useState } from "react";
import { Phone, ShieldCheck, Truck, UserRound } from "lucide-react";
import { db, verify, type Order } from "./api";
import { DriverChat } from "./DriverChat";
import type { T } from "./ui";

type Record = {
  order_id: string;
  driver_name: string | null;
  driver_phone: string | null;
  driver_verified: boolean | null;
  plate_number: string | null;
  vehicle_type: string | null;
  truck_photo_path: string | null;
  driver_photo_path: string | null;
};
type Card = { row: Record; driverPhoto?: string; truckPhoto?: string };

export function Assignment({
  order,
  t,
  active,
}: {
  order: Order;
  t: T;
  active: boolean;
}) {
  const [card, setCard] = useState<Card | null>();
  const [failed, fail] = useState(false);
  const [chat, showChat] = useState(false);
  const [revision, retry] = useState(0);
  useEffect(() => {
    if (!active) return;
    let mounted = true;
    const photo = async (path: string | null) => {
      if (!path) return;
      const { data } = await db.storage
        .from("driver-verification")
        .createSignedUrl(path, 300);
      return data?.signedUrl;
    };
    async function load() {
      try {
        await verify(order.customer_id);
        const { data } = await db
          .rpc("customer_driver_assignment_cards")
          .throwOnError();
        const row = (data as Record[] | null)?.find(
          (entry) => entry.order_id === order.id,
        );
        if (!row) {
          if (mounted) setCard(null);
          return;
        }
        const [driverPhoto, truckPhoto] = await Promise.all([
          photo(row.driver_photo_path),
          photo(row.truck_photo_path),
        ]);
        if (mounted) setCard({ row, driverPhoto, truckPhoto });
      } catch {
        if (mounted) {
          setCard(null);
          fail(true);
        }
      }
    }
    void load();
    return () => {
      mounted = false;
    };
  }, [active, order.id, order.customer_id, revision]);
  if (!active) return null;
  const title = t(
    "Assigned driver & truck",
    "Konkolaachisaa fi konkolaataa ramadame",
    "የተመደቡ ሹፌርና መኪና",
  );
  const phone = card?.row.driver_phone?.replace(/[\s()-]/g, "");
  return (
    <section className="assignment card stack">
      <h3>{title}</h3>
      {failed ? (
        <div className="row">
          {t("Assignment unavailable", "Ramaddiin hin argamne", "ምደባው አልተገኘም")}
          <button
            className="muted"
            onClick={() => {
              fail(false);
              setCard(undefined);
              retry((n) => n + 1);
            }}
          >
            {t("Retry", "Irra deebiʼi", "ደግመው ይሞክሩ")}
          </button>
        </div>
      ) : card === undefined ? (
        <progress />
      ) : card === null ? (
        <p>
          {t(
            "Assignment details are unavailable.",
            "Odeeffannoon ramaddii hin jiru.",
            "የምደባ ዝርዝር የለም።",
          )}
        </p>
      ) : (
        <>
          {card.row.driver_verified === true && (
            <span className="order-status">
              <ShieldCheck />{" "}
              {t("Verified driver", "Konkolaachisaa mirkanaaʼe", "የተረጋገጠ ሹፌር")}
            </span>
          )}
          <div className="assignment-grid">
            <div>
              {card.truckPhoto ? (
                <img
                  src={card.truckPhoto}
                  referrerPolicy="no-referrer"
                  alt=""
                />
              ) : (
                <Truck />
              )}
              <strong>{card.row.plate_number || "—"}</strong>
              <span>{card.row.vehicle_type || order.vehicle_type}</span>
            </div>
            <div>
              {card.driverPhoto ? (
                <img
                  src={card.driverPhoto}
                  referrerPolicy="no-referrer"
                  alt=""
                />
              ) : (
                <UserRound />
              )}
              <strong>{card.row.driver_name || "—"}</strong>
            </div>
          </div>
          <div className="row">
            {phone && /^\+?[0-9]{7,15}$/.test(phone) && (
              <a className="primary" href={"tel:" + phone}>
                <Phone />{" "}
                {t("Call driver", "Konkolaachisaaf bilbili", "ለሹፌሩ ይደውሉ")}
              </a>
            )}
            <button
              type="button"
              className="muted"
              aria-expanded={chat}
              onClick={() => showChat(!chat)}
            >
              {t("Driver chat", "Haasawa konkolaachisaa", "የሹፌር ውይይት")}
            </button>
          </div>
          {chat && <DriverChat order={order} t={t} />}
        </>
      )}
    </section>
  );
}
