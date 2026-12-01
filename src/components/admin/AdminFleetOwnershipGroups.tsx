import { AdminVehicleHistory } from "./AdminVehicleHistory";
import { fleetOrigin } from "../../domain/admin-fleet-ownership";
import type { Truck } from "../../services/admin.service";

export function AdminFleetOwnershipGroups({ trucks }: { trucks: Truck[] }) {
  return <div>{(["hallo", "partner"] as const).map((origin) => {
    const vehicles = trucks.filter((truck) => fleetOrigin(truck) === origin);
    const title = origin === "hallo" ? "HALLO fleet" : "Partner fleet";
    return <section key={origin} aria-label={title} className="min-w-0 border-t border-asphalt/10">
      <h3 className="bg-bone/50 px-5 py-3 text-sm font-semibold">{title} <span className="text-steel">({vehicles.length})</span></h3>
      {vehicles.length ? vehicles.map((truck) => <article key={truck.id} className="flex min-w-0 flex-wrap items-start justify-between gap-3 border-t border-asphalt/10 px-5 py-4">
        <div className="min-w-0 flex-1"><p className="break-all text-sm font-semibold">{truck.plate_number}</p><p className="mt-1 break-words text-xs text-steel">{truck.vehicle_type} · {truck.capacity_tons ?? "—"} tons</p>{origin === "partner" && <p className="mt-2 break-words text-xs font-semibold text-emerald-700">Partner: {truck.partner_name || "Name unavailable"}</p>}<AdminVehicleHistory target={{id: truck.id, kind: "truck"}} registeredAt={truck.created_at}/></div>
        <span className="rounded-full bg-bone px-3 py-1 text-xs font-semibold capitalize">{truck.status.replaceAll("_", " ")}</span>
      </article>) : <p className="px-5 py-4 text-xs text-steel">No matching vehicles in this fleet.</p>}
    </section>;
  })}</div>;
}
