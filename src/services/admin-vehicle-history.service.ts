import { supabase } from "./supabase.client";

export type VehicleHistoryTarget = { id: string; kind: "truck" | "partner_vehicle" };
export type VehicleHistoryEvent = { id: number; event_type: string; reason: string | null; source: string; created_at: string; old_values: Record<string, unknown>; new_values: Record<string, unknown> };
export type VehicleHistoryPage = { registeredAt: string | null; events: VehicleHistoryEvent[]; hasMore: boolean };
export const VEHICLE_HISTORY_PAGE_SIZE = 50;

export async function getAdminVehicleHistory(target: VehicleHistoryTarget, page = 0): Promise<VehicleHistoryPage> {
  if (!Number.isSafeInteger(page) || page < 0) throw new Error("Invalid history page.");
  const registration = supabase.from(target.kind === "truck" ? "trucks" : "partner_fleet_vehicles").select("created_at").eq("id", target.id).maybeSingle();
  let audit = supabase.from("fleet_audit_events").select("id,event_type,reason,source,created_at,old_values,new_values");
  audit = target.kind === "truck" ? audit.eq("truck_id", target.id) : audit.eq("partner_vehicle_id", target.id);
  const [record, history] = await Promise.all([registration, audit.order("created_at", { ascending: false }).order("id", { ascending: false }).range(page * VEHICLE_HISTORY_PAGE_SIZE, (page + 1) * VEHICLE_HISTORY_PAGE_SIZE)]);
  if (record.error) throw new Error(record.error.message);
  if (!record.data) throw new Error("Vehicle registration was not found.");
  if (history.error) throw new Error(history.error.message);
  const events = (history.data ?? []) as VehicleHistoryEvent[];
  return { registeredAt: record.data.created_at ?? null, events: events.slice(0, VEHICLE_HISTORY_PAGE_SIZE), hasMore: events.length > VEHICLE_HISTORY_PAGE_SIZE };
}
