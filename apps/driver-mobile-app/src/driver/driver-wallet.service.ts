import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import { mobileSupabase } from "../auth/mobile-supabase";
import {
  normalizeDriverCommissionSummary,
  normalizeDriverFinancialSummary,
  mergeDriverWalletSettlements,
  type DriverCommissionSummary,
  type DriverFinancialSummary,
  type DriverWalletTrip,
} from "./driver-wallet.model";
import { requireExpectedDriverSession } from "./driver-session";

function requireClient(): SupabaseClient {
  if (!mobileSupabase) throw new Error("Supabase mobile configuration hin guutamne.");
  return mobileSupabase;
}

async function requireExpectedDriver(expectedUserId: string): Promise<SupabaseClient> {
  return (await requireExpectedDriverSession(requireClient(), expectedUserId, "Wallet")).client;
}

export async function fetchDriverFinancialSummary(expectedUserId: string): Promise<DriverFinancialSummary> {
  const client = await requireExpectedDriver(expectedUserId);
  const { data, error } = await client.rpc("driver_financial_summary", {
    p_driver_id: expectedUserId,
  });
  if (error) throw new Error(error.message);
  return normalizeDriverFinancialSummary(data);
}

export async function fetchDriverCommissionSummary(expectedUserId: string): Promise<DriverCommissionSummary> {
  const client = await requireExpectedDriver(expectedUserId);
  const { data, error } = await client.rpc("my_driver_commission_summary");
  if (error) throw new Error(error.message);
  return normalizeDriverCommissionSummary(data);
}

export async function fetchDriverWalletTrips(expectedUserId: string): Promise<DriverWalletTrip[]> {
  const client = await requireExpectedDriver(expectedUserId);
  const { data, error } = await client
    .from("driver_trip_payment_results")
    .select("id,order_id,result_type,amount_collected,payment_method,completed_at,commission_etb,driver_gross_etb,driver_net_etb,deposit_consumed_etb,commission_due_after_etb,payments(raw_payload),orders!inner(tracking_id,pickup_address,dropoff_address,vehicle_type,distance_km,price_etb,cargo_description,selected_payment_method,payment_status,accepted_at,delivered_at,truck_id)")
    .eq("assigned_driver_id", expectedUserId)
    .order("completed_at", { ascending: false })
    .limit(40);
  if (error) throw new Error(error.message);
  const { data: settlements, error: settlementError } = await client
    .from("driver_full_payout_settlements")
    .select("payment_id,order_id,gross_etb,payout_etb,commission_etb,driver_net_etb,deposit_consumed_etb,commission_due_after_etb,completed_at,settled_at,orders!inner(tracking_id,pickup_address,dropoff_address,vehicle_type,distance_km,price_etb,cargo_description,selected_payment_method,payment_status,accepted_at,delivered_at,truck_id)")
    .eq("driver_id", expectedUserId)
    .order("completed_at", { ascending: false }).limit(20);
  if (settlementError) throw new Error(settlementError.message);
  return mergeDriverWalletSettlements(data ?? [], settlements ?? []);
}

export function subscribeToDriverWallet(
  userId: string,
  onChange: () => void,
): () => void {
  const client = requireClient();
  const driverFilter = `driver_id=eq.${userId}`;
  let channel: RealtimeChannel | null = client
    .channel(`mobile-driver-wallet-${userId}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "driver_commission_deposits", filter: driverFilter }, onChange)
    .on("postgres_changes", { event: "*", schema: "public", table: "driver_commission_charges", filter: driverFilter }, onChange)
    .on("postgres_changes", { event: "*", schema: "public", table: "driver_commission_payments", filter: driverFilter }, onChange)
    .on("postgres_changes", { event: "*", schema: "public", table: "driver_payment_confirmations", filter: driverFilter }, onChange)
    .on("postgres_changes", { event: "*", schema: "public", table: "driver_trip_payment_results", filter: `assigned_driver_id=eq.${userId}` }, onChange)
    .subscribe();

  return () => {
    if (!channel) return;
    const active = channel;
    channel = null;
    void client.removeChannel(active);
  };
}


export async function confirmDriverDirectBankPayment(input: {
  userId: string; orderId: string; provider: string; reference: string; amountEtb: number;
}): Promise<void> {
  const client = await requireExpectedDriver(input.userId);
  const { error } = await client.rpc("driver_confirm_direct_bank_payment", {
    p_order_id: input.orderId, p_provider: input.provider, p_reference: input.reference.trim(),
    p_amount_etb: input.amountEtb, p_note: null,
  });
  if (error) throw new Error(error.message);
}
