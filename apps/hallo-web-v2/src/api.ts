import { createClient } from "@supabase/supabase-js";
const env = import.meta.env;
export const configured = Boolean(
  env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY,
);
function init() {
  return createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, {
    auth: { storageKey: "hallo-web-v2" },
  });
}
export const db = configured ? init() : null!;
export async function verify(uid: string) {
  const { data, error } = await db.auth.getUser();
  if (error || data.user?.id !== uid) throw Error();
}
async function pages<R extends { id: string }>(
  read: (start: number) => PromiseLike<{ data: R[]; count: number | null }>,
) {
  const rows: R[] = [];
  let total: number | null = null;
  do {
    const { data, count } = await read(rows.length);
    if (total !== null && total !== count) throw Error();
    total = count;
    rows.push(...data);
    if (!data.length) break;
  } while (total !== null && rows.length < total);
  if (
    (total != null && rows.length !== total) ||
    new Set(rows.map((r) => r.id)).size !== rows.length
  )
    throw Error();
  return rows;
}
export async function load(uid: string) {
  await verify(uid);
  const role = await db.from("profiles").select("role").eq("id", uid).single();
  if (role.error || role.data.role !== "customer") throw Error();
  const profile = (await db.rpc("customer_get_profile").throwOnError())
    .data?.[0];
  if (profile?.id !== uid) throw Error();
  const fetchOrders = (start: number) =>
    db
      .from("orders")
      .select(
        "customer_id,id,tracking_id,pickup_address,dropoff_address,vehicle_type,distance_km,price_etb,status,payment_status,selected_payment_method,cargo_quantity,cargo_unit,cargo_description,service_date,created_at",
        { count: "exact" },
      )
      .eq("customer_id", uid)
      .order("created_at", { ascending: false })
      .order("id")
      .range(start, start + 199)
      .throwOnError();
  const orders = await pages(fetchOrders);
  if (orders.some((o) => o.customer_id !== uid)) throw Error();
  const ids = new Set(orders.map((o) => o.id));
  const fetchPayments = (batch: string[], start: number) =>
    db
      .from("payments")
      .select("id,order_id,event,amount_etb,provider,created_at,receipt_path", {
        count: "exact",
      })
      .in("order_id", batch)
      .order("created_at", { ascending: false })
      .order("id")
      .range(start, start + 199)
      .throwOnError();
  const payments: Awaited<ReturnType<typeof fetchPayments>>["data"] = [];
  for (let i = 0; i < orders.length; i += 60) {
    const batch = orders.slice(i, i + 60).map((o) => o.id);
    payments.push(...(await pages((start) => fetchPayments(batch, start))));
  }
  payments.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  if (payments.some((p) => !ids.has(p.order_id))) throw Error();
  return { profile, orders, payments };
}
export type Account = Awaited<ReturnType<typeof load>>;
export type Order = Account["orders"][number];
export type Point = [number, number];
export function valid(p: unknown): p is Point {
  return (
    Array.isArray(p) &&
    p.length >= 2 &&
    Number.isFinite(p[0]) &&
    Number.isFinite(p[1]) &&
    Math.abs(p[0]) <= 180 &&
    Math.abs(p[1]) <= 90
  );
}
export async function route(
  pickup: Point,
  dropoff: Point,
  vehicleType: string,
) {
  if (!valid(pickup) || !valid(dropoff)) throw Error();
  const { data, error } = await db.functions.invoke("quote-route", {
    body: { pickup, dropoff, vehicleType },
  });
  if (
    error ||
    data?.provider !== "openrouteservice" ||
    data.profile !== "driving-hgv" ||
    !Array.isArray(data.coordinates) ||
    data.coordinates.length < 2 ||
    !data.coordinates.every(valid) ||
    !Number.isFinite(data.distanceKm) ||
    data.distanceKm <= 0
  )
    throw Error();
  return { km: data.distanceKm as number, line: data.coordinates as Point[] };
}
