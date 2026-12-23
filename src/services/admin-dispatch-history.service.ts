import { supabase } from "./supabase.client";

export interface DispatchHistoryRow {
  id: string;
  tracking_id: string;
  status: string;
  payment_status: string;
  pickup_address: string;
  dropoff_address: string;
  driver_id: string | null;
  truck_id: string | null;
  driver_name: string | null;
  plate_number: string | null;
  partner_name: string | null;
  price_etb: number | null;
  service_date: string | null;
  created_at: string;
  accepted_at: string | null;
  delivered_at: string | null;
  cancelled_at: string | null;
  has_photo: boolean;
  has_signature: boolean;
}
export interface DispatchFilters {
  search?: string;
  status?: string;
  evidence?: string;
  from?: string;
  through?: string;
  driverId?: string;
  truckId?: string;
  page: number;
}
export const DISPATCH_PAGE_SIZE = 50;
export interface DispatchPage { rows: DispatchHistoryRow[]; total: number; page: number }

export async function getDispatchHistory(filters: DispatchFilters): Promise<DispatchPage> {
  const { data, error } = await supabase.rpc("admin_dispatch_history_page", {
    p_search: filters.search?.trim() || null,
    p_status: filters.status || "all",
    p_evidence: filters.evidence || "all",
    p_from: filters.from || null,
    p_through: filters.through || null,
    p_page: filters.page,
    p_driver_id: filters.driverId || null,
    p_truck_id: filters.truckId || null,
  });
  if (error) throw new Error(error.message);
  return data as DispatchPage;
}

export async function getDispatchOrderEvidence(orderId: string) {
  const [proofs, adminCompletion, payments, assignments] = await Promise.all([
    supabase.from("delivery_proofs")
      .select("recipient_name,delivery_note,photo_path,signature_path,delivered_at")
      .eq("order_id", orderId).maybeSingle(),
    supabase.from("admin_delivery_completions")
      .select("recipient_name,missing_evidence_reason,photo_path,signature_path,completed_at")
      .eq("order_id", orderId).maybeSingle(),
    supabase.from("payments")
      .select("id,provider,amount_etb,event,receipt_path,created_at")
      .eq("order_id", orderId).order("created_at", { ascending: false }).order("id"),
    supabase.from("order_assignment_history")
      .select("id,action,created_at,old_driver_id,new_driver_id,old_truck_id,new_truck_id")
      .eq("order_id", orderId).order("created_at", { ascending: true }).order("id"),
  ]);
  const driverProof = proofs.data;
  const completion = adminCompletion.data;
  const proof = driverProof || completion ? {
    recipient_name: driverProof?.recipient_name ?? completion?.recipient_name,
    delivery_note: driverProof?.delivery_note,
    missing_evidence_reason: completion?.missing_evidence_reason,
    photo_path: driverProof?.photo_path || completion?.photo_path,
    signature_path: driverProof?.signature_path || completion?.signature_path,
  } : null;
  return { proof, payments: payments.data ?? [], assignments: assignments.data ?? [],
    proofUnavailable: Boolean(proofs.error || adminCompletion.error), paymentUnavailable: Boolean(payments.error),
    assignmentUnavailable: Boolean(assignments.error) };
}
