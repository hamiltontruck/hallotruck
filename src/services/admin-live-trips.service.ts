import { supabase } from "./supabase.client";
import { normalizeAdminOrder } from "./admin-orders.service";
import type { AdminOrder } from "./admin.service";
export type ActiveTripRow = AdminOrder & { driver_phone: string | null; gps_provider: string | null; truck_created_at: string | null; truck_capacity_tons: number | null; truck_status: string | null; driver_status: string | null };
export type ActiveTripPage = { rows: ActiveTripRow[]; selected: ActiveTripRow | null; total: number; totalActive: number; page: number; totalPages: number; statusCounts: Record<string, number> };
function row(value: unknown): ActiveTripRow {
  const raw = value as Record<string, unknown>;
  return { ...normalizeAdminOrder(raw), driver_phone: raw.driver_phone == null ? null : String(raw.driver_phone), gps_provider: raw.gps_provider == null ? null : String(raw.gps_provider), truck_created_at: raw.truck_created_at == null ? null : String(raw.truck_created_at), truck_capacity_tons: raw.truck_capacity_tons == null ? null : Number(raw.truck_capacity_tons), truck_status: raw.truck_status == null ? null : String(raw.truck_status), driver_status: raw.driver_status == null ? null : String(raw.driver_status) };
}
export async function getAdminActiveTrips(options: { page: number; search: string; status: string; selectedId: string | null }): Promise<ActiveTripPage> {
  if (options.selectedId && !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(options.selectedId)) throw new Error("Selected trip link is invalid.");
  const { data, error } = await supabase.rpc("admin_live_trips_page", { p_page: Math.max(1,Math.trunc(options.page)), p_search: options.search.trim().slice(0,120) || null, p_status: options.status, p_selected_order_id: options.selectedId });
  if (error) throw new Error(error.message);
  const result = (data ?? {}) as Record<string, unknown>;
  return { rows: Array.isArray(result.rows) ? result.rows.map(row) : [], selected: result.selected ? row(result.selected) : null, total: Number(result.total ?? 0), totalActive: Number(result.totalActive ?? 0), page: Number(result.page ?? 1), totalPages: Number(result.totalPages ?? 1), statusCounts: (result.statusCounts ?? {}) as Record<string,number> };
}
