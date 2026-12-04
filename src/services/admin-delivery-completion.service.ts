import { supabase } from "./supabase.client";

export interface AdminDeliveryCompletion {
  id: string; order_id: string; request_id: string; actor_id: string; actor_name: string;
  recipient_name: string; reason: string; missing_evidence_reason: string | null;
  photo_path: string | null; signature_path: string | null; completed_at: string;
}
export interface AdminDeliveryInput {
  orderId: string; recipientName: string; reason: string; missingEvidenceReason: string;
  confirmed: boolean; photo?: File; signature?: File;
}
export interface AdminDeliveryAttempt {
  requestId: string; actorId?: string; photoPath?: string; signaturePath?: string;
  outcome: "not_submitted" | "unknown" | "rejected" | "completed";
}
export const createAdminDeliveryAttempt = (): AdminDeliveryAttempt => ({ requestId: crypto.randomUUID(), outcome: "not_submitted" });
const imageExtensions: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export async function getAdminDeliveryCompletion(orderId: string): Promise<AdminDeliveryCompletion | null> {
  const { data, error } = await supabase.from("admin_delivery_completions")
    .select("id,order_id,request_id,actor_id,actor_name,recipient_name,reason,missing_evidence_reason,photo_path,signature_path,completed_at")
    .eq("order_id", orderId).maybeSingle();
  if (error) throw new Error(error.message);
  return data as AdminDeliveryCompletion | null;
}

export async function completeAdminDelivery(input: AdminDeliveryInput, attempt: AdminDeliveryAttempt): Promise<string> {
  const recipient = input.recipientName.trim(), reason = input.reason.trim(), missing = input.photo && input.signature ? "" : input.missingEvidenceReason.trim();
  if (!input.confirmed) throw new Error("Confirm that the goods were delivered and received.");
  if (recipient.length < 2 || recipient.length > 200) throw new Error("Recipient name must contain 2 to 200 characters.");
  if (reason.length < 10 || reason.length > 1000) throw new Error("Admin completion reason must contain 10 to 1000 characters.");
  if (((!input.photo || !input.signature) && missing.length < 10) || missing.length > 1000) throw new Error("Explain missing photo or signature in 10 to 1000 characters.");
  for (const file of [input.photo, input.signature]) if (file && (!imageExtensions[file.type] || !file.size || file.size > 8 * 1024 * 1024)) throw new Error("Evidence must be a JPG, PNG or WebP image up to 8 MB.");
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) throw new Error("Sign in again to complete delivery.");
  if (attempt.actorId && attempt.actorId !== auth.user.id) throw new Error("Account changed. Close this form and start again.");
  attempt.actorId = auth.user.id;
  const prefix = `${input.orderId}/admin-completion/${auth.user.id}/${attempt.requestId}/`;
  for (const kind of ["photo", "signature"] as const) {
    const file = input[kind], key = kind === "photo" ? "photoPath" : "signaturePath";
    if (file && !attempt[key]) {
      const path = `${prefix}${kind}.${imageExtensions[file.type]}`;
      const { error } = await supabase.storage.from("delivery-proofs").upload(path, file, { contentType: file.type, upsert: false });
      // A previous upload may have committed even if its response was lost.
      // The request/actor path is deterministic and inputs get a new request on edit.
      const alreadyUploaded = error && (("statusCode" in error && String(error.statusCode) === "409") || error.message.toLowerCase().includes("already exists"));
      if (error && !alreadyUploaded) throw new Error(error.message);
      attempt[key] = path;
    }
  }
  attempt.outcome = "unknown";
  const { data, error } = await supabase.rpc("admin_complete_delivery", {
    p_order_id: input.orderId, p_recipient_name: recipient, p_reason: reason,
    p_missing_evidence_reason: missing || null, p_photo_path: attempt.photoPath || null,
    p_signature_path: attempt.signaturePath || null, p_confirmed: input.confirmed, p_request_id: attempt.requestId,
  });
  if (error) {
    // Never delete evidence when a success response may have been lost.
    try {
      const saved = await getAdminDeliveryCompletion(input.orderId);
      if (saved?.request_id === attempt.requestId && saved.actor_id === attempt.actorId
        && saved.recipient_name === recipient && saved.reason === reason
        && saved.missing_evidence_reason === (missing || null)
        && saved.photo_path === (attempt.photoPath || null) && saved.signature_path === (attempt.signaturePath || null)) {
        attempt.outcome = "completed";
        return saved.id;
      }
    } catch { /* Preserve the original operation error and evidence for retry. */ }
    if (/^(22|23|42|P0001)/.test(error.code || "")) attempt.outcome = "rejected";
    throw new Error(error.message);
  }
  if (typeof data !== "string" || !data) throw new Error("Completion response was unavailable. Retry the same form.");
  attempt.outcome = "completed";
  return data;
}

export async function discardAdminDeliveryAttempt(orderId: string, attempt: AdminDeliveryAttempt): Promise<void> {
  if (attempt.outcome === "unknown" || attempt.outcome === "completed") return;
  const paths = [attempt.photoPath, attempt.signaturePath].filter((p): p is string => Boolean(p));
  if (!paths.length) return;
  try {
    const saved = await getAdminDeliveryCompletion(orderId);
    const unused = paths.filter(path => path !== saved?.photo_path && path !== saved?.signature_path);
    if (unused.length) await supabase.storage.from("delivery-proofs").remove(unused);
  } catch { /* A failed cleanup must not discard potentially committed evidence. */ }
}

export async function openAdminDeliveryEvidence(path: string) {
  const { data, error } = await supabase.storage.from("delivery-proofs").createSignedUrl(path, 300);
  if (error) throw new Error(error.message);
  window.open(data.signedUrl, "_blank", "noopener,noreferrer");
}
