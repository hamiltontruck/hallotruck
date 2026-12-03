import type { AdminOrder, Driver, Truck } from "./admin.service";
import { supabase } from "./supabase.client";

// Finance displays the order's actual assignment, including partner drivers.
// The dispatch roster remains restricted to drivers eligible for that workspace.
export async function getAdminPaymentAssignment(order: Pick<AdminOrder, "driver_id" | "truck_id">) {
  const [driverResult, truckResult] = await Promise.all([
    order.driver_id
      ? supabase.from("profiles").select("id,full_name,phone,driver_status").eq("id", order.driver_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    order.truck_id
      ? supabase.from("trucks").select("id,plate_number,vehicle_type,capacity_tons,status,created_at").eq("id", order.truck_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (driverResult.error || truckResult.error) throw new Error((driverResult.error || truckResult.error)!.message);
  return { driver: driverResult.data as Driver | null, truck: truckResult.data as Truck | null };
}
