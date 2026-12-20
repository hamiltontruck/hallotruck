import { supabase } from "./supabase.client";

/** Resolve only persisted order assignments, never the driver's current truck.
 * Call after the authorized Finance RPC succeeds. Reads remain subject to RLS.
 * Missing assignments/registrations stay null; permission/network errors fail closed.
 */
export async function getFinanceV3OrderPlates(orderIds: readonly string[]): Promise<Map<string, string | null>> {
  const ids = [...new Set(orderIds)];
  if (ids.length > 100) throw new Error("Finance plate lookup exceeds loaded page.");
  if (!ids.length) return new Map();
  const orders = await supabase.from("orders").select("id,truck_id").in("id", ids);
  if (orders.error) throw new Error("Finance vehicle assignments could not be loaded.");
  const assignments = (orders.data ?? []) as { id: string; truck_id: string | null }[];
  const truckIds = [...new Set(assignments.map((order) => order.truck_id).filter((id): id is string => Boolean(id)))];
  if (!truckIds.length) return new Map(ids.map((id) => [id, null]));
  const trucks = await supabase.from("trucks").select("id,plate_number").in("id", truckIds);
  if (trucks.error) throw new Error("Finance vehicle plates could not be loaded.");
  const plates = new Map<string, string | null>((trucks.data ?? []).map((truck: { id: string; plate_number: unknown }) => [
    truck.id, typeof truck.plate_number === "string" && truck.plate_number.trim() ? truck.plate_number : null,
  ]));
  const byOrder = new Map(assignments.map((order) => [order.id, order.truck_id ? plates.get(order.truck_id) ?? null : null]));
  return new Map(ids.map((id) => [id, byOrder.get(id) ?? null]));
}
