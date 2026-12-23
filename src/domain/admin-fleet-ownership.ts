export type FleetOrigin = "hallo" | "partner";
export type FleetOwner = { partner_id?: string | null; partner_vehicle_id?: string | null; ownership_type?: string };

export function fleetOrigin(vehicle: FleetOwner): FleetOrigin {
  return vehicle.partner_id || vehicle.partner_vehicle_id || vehicle.ownership_type === "partner" ? "partner" : "hallo";
}

export function withAdminFleetOwner<T extends { partner_id?: string | null; partner_organizations?: { name: string } | { name: string }[] | null }>(truck: T) {
  const organization = Array.isArray(truck.partner_organizations) ? truck.partner_organizations[0] : truck.partner_organizations;
  return { ...truck, partner_id: truck.partner_id ?? null, partner_name: truck.partner_id ? organization?.name ?? null : null };
}
