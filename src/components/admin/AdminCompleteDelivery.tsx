import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  completeAdminDelivery, createAdminDeliveryAttempt, discardAdminDeliveryAttempt,
  getAdminDeliveryCompletion, openAdminDeliveryEvidence,
  type AdminDeliveryAttempt, type AdminDeliveryCompletion,
} from "../../services/admin-delivery-completion.service";

type Props = { orderId: string; status: string; onCompleted: () => void | Promise<void>; disabled?: boolean; onCloseAfterCompletion?: () => void; onBusyChange?: (busy: boolean) => void };
export function AdminCompleteDelivery(props: Props) {
  return <AdminDeliveryForm key={props.orderId} {...props} />;
}
function AdminDeliveryForm({ orderId, status, onCompleted, onCloseAfterCompletion, disabled = false, onBusyChange }: Props) {
  const [open, setOpen] = useState(false), [loading, setLoading] = useState(false), [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<AdminDeliveryCompletion | null>(null), [error, setError] = useState("");
  const [loadError, setLoadError] = useState(""), [loadAttempt, setLoadAttempt] = useState(0), [finished, setFinished] = useState(false);
  const [recipient, setRecipient] = useState(""), [reason, setReason] = useState(""), [missing, setMissing] = useState("");
  const [photo, setPhoto] = useState<File>(), [signature, setSignature] = useState<File>(), [confirmed, setConfirmed] = useState(false);
  const attempt = useRef<AdminDeliveryAttempt | null>(null), mounted = useRef(true);
  const busyRef = useRef(false), busyCallback = useRef(onBusyChange);
  busyCallback.current = onBusyChange;
  useEffect(() => { mounted.current = true; return () => {
    mounted.current = false;
    if (busyRef.current) { busyRef.current = false; busyCallback.current?.(false); }
  }; }, []);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true); setLoadError("");
    void getAdminDeliveryCompletion(orderId).then(value => { if (!cancelled) setHistory(value); })
      .catch(cause => { if (!cancelled) setLoadError(cause instanceof Error ? cause.message : "Completion history could not be loaded."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [orderId, open, loadAttempt]);
  function changed() {
    if (attempt.current) void discardAdminDeliveryAttempt(orderId, attempt.current);
    attempt.current = null; setError("");
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || disabled || history || finished) return;
    const current = attempt.current ?? createAdminDeliveryAttempt(); attempt.current = current;
    setBusy(true); busyRef.current = true; busyCallback.current?.(true); setError("");
    try {
      await completeAdminDelivery({ orderId, recipientName: recipient, reason, missingEvidenceReason: missing, confirmed, photo, signature }, current);
      if (mounted.current) {
        setFinished(true);
        try { const saved = await getAdminDeliveryCompletion(orderId); if (mounted.current) setHistory(saved); }
        catch { if (mounted.current) setError("Delivery completed. Refresh to view its history."); }
      }
      // Data invalidation outlives the form. Closing a modal is a separate,
      // mounted-only action so a newly selected order is never dismissed.
      await onCompleted();
      if (mounted.current) onCloseAfterCompletion?.();
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : "Delivery could not be completed.");
    } finally { if (mounted.current) { setBusy(false); busyRef.current = false; busyCallback.current?.(false); } }
  }
  async function evidence(path: string) {
    try { await openAdminDeliveryEvidence(path); } catch (cause) { setError(cause instanceof Error ? cause.message : "Evidence could not be opened."); }
  }
  if (!["in_transit", "delivered"].includes(status) && !finished) return null;
  return <section className="mt-4 min-w-0 border border-asphalt/15 bg-white p-4">
    {!open ? <button type="button" disabled={disabled} onClick={() => { setLoading(true); setOpen(true); }} className="min-h-11 border border-asphalt px-4 py-3 text-sm font-semibold disabled:opacity-40">{status === "in_transit" && !finished ? "Admin complete delivery" : "Admin delivery history"}</button> : <>
      <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-base font-semibold">{history || finished ? "Admin delivery completed" : "Admin complete delivery"}</h3><button type="button" disabled={busy} onClick={() => { changed(); setPhoto(undefined); setSignature(undefined); setConfirmed(false); setOpen(false); }} className="min-h-11 border border-asphalt/15 px-3 text-xs disabled:opacity-40">Close delivery form</button></div>
      {error && <p role="alert" className="mt-3 text-sm text-route">{error}</p>}
      {loading ? <p role="status" className="mt-3 text-sm text-steel">Loading completion history…</p> : loadError ? <div role="alert" className="mt-3 text-sm text-route"><p>{loadError}</p><button type="button" onClick={() => setLoadAttempt(n => n + 1)} className="min-h-11 underline">Retry completion history</button></div> : history ? <div className="mt-3 space-y-2 text-sm [overflow-wrap:anywhere]">
        <p>Completed by {history.actor_name} · {new Date(history.completed_at).toLocaleString()}</p>
        <p><strong>Recipient:</strong> {history.recipient_name}</p><p><strong>Admin reason:</strong> {history.reason}</p>
        {history.missing_evidence_reason && <p><strong>Missing evidence:</strong> {history.missing_evidence_reason}</p>}
        <div className="flex flex-wrap gap-2">{history.photo_path && <button type="button" onClick={() => void evidence(history.photo_path!)} className="min-h-11 border border-asphalt/20 px-3">Open delivery photo</button>}{history.signature_path && <button type="button" onClick={() => void evidence(history.signature_path!)} className="min-h-11 border border-asphalt/20 px-3">Open recipient signature</button>}</div>
        <p className="text-xs text-steel">Administrative delivery completion. Payment review and escrow release remain separate.</p>
      </div> : finished ? <p role="status" className="mt-3 text-sm text-emerald-800">Delivery completed. Refresh to view history.</p> : status !== "in_transit" ? <p className="mt-3 text-sm text-steel">No Admin exception recorded. Standard delivery history remains in the order.</p> : <form onSubmit={event => void submit(event)} className="mt-3 space-y-3">
        <p className="text-sm text-steel">Use only after the goods were actually received and the driver could not complete in the app. This does not release payment.</p>
        <fieldset disabled={busy || disabled} className="min-w-0 space-y-3">
          <label className="block text-sm font-semibold">Recipient name<input required minLength={2} maxLength={200} value={recipient} onChange={e => { changed(); setRecipient(e.target.value); }} className="mt-1 block min-h-11 w-full min-w-0 border border-asphalt/20 p-3 text-base font-normal" /></label>
          <label className="block text-sm font-semibold">Admin completion reason<textarea aria-label="Admin completion reason" required minLength={10} maxLength={1000} rows={3} value={reason} onChange={e => { changed(); setReason(e.target.value); }} className="mt-1 block w-full min-w-0 border border-asphalt/20 p-3 text-base font-normal" /></label>
          <label className="block text-sm font-semibold">Delivery photo (optional)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => { changed(); setPhoto(e.target.files?.[0]); }} className="mt-2 block w-full min-w-0 max-w-full text-sm font-normal" /></label>
          <label className="block text-sm font-semibold">Recipient signature image (optional)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => { changed(); setSignature(e.target.files?.[0]); }} className="mt-2 block w-full min-w-0 max-w-full text-sm font-normal" /></label>
          {(!photo || !signature) && <label className="block text-sm font-semibold">Missing evidence reason<textarea aria-label="Missing evidence reason" required minLength={10} maxLength={1000} rows={3} value={missing} onChange={e => { changed(); setMissing(e.target.value); }} className="mt-1 block w-full min-w-0 border border-asphalt/20 p-3 text-base font-normal" /></label>}
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" required checked={confirmed} onChange={e => { changed(); setConfirmed(e.target.checked); }} className="mt-1 shrink-0" />I confirm the goods were delivered and received</label>
          <button type="submit" disabled={busy || disabled} className="min-h-11 w-full whitespace-normal bg-emerald-800 px-4 py-3 text-sm font-semibold text-white disabled:opacity-40">{busy ? "Completing delivery…" : "Confirm delivered"}</button>
        </fieldset>
      </form>}
    </>}
  </section>;
}
