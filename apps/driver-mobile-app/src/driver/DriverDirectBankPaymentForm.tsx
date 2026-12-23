import { useRef, useState, type FormEvent } from "react";
import { DIRECT_BANK_PROVIDERS, directBankCopy, validDirectBankDetails } from "./driver-direct-bank.model";
import { isExactDriverCollection } from "./driver-delivery-proof.model";
import { confirmDriverDirectBankPayment } from "./driver-wallet.service";

export function DriverDirectBankPaymentForm({ userId, orderId, tripAmountEtb, language, onConfirmed }: {
  userId: string; orderId: string; tripAmountEtb: number | null; language: string; onConfirmed: () => Promise<void>;
}) {
  const t = directBankCopy(language);
  const [open, setOpen] = useState(false);
  const [provider, setProvider] = useState("");
  const [reference, setReference] = useState("");
  const [amount, setAmount] = useState(tripAmountEtb === null ? "" : String(tripAmountEtb));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const ready = validDirectBankDetails(provider, reference) && isExactDriverCollection(amount, tripAmountEtb);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || busy.current) return;
    busy.current = true; setSaving(true); setError("");
    try {
      await confirmDriverDirectBankPayment({ userId, orderId, provider, reference, amountEtb: Number(amount) });
      setOpen(false);
      await onConfirmed();
    } catch (e) { setError(e instanceof Error ? e.message : t.help); }
    finally { busy.current = false; setSaving(false); }
  }
  const field = "mt-2 min-h-12 w-full min-w-0 rounded-xl border border-halo-line bg-white px-3 text-sm";
  return <div className="mt-3 min-w-0">
    {!open ? <button type="button" onClick={() => setOpen(true)} className="min-h-12 w-full rounded-xl bg-halo-blue p-3 text-xs font-black text-white">{t.title}</button>
      : <form onSubmit={submit} className="grid min-w-0 gap-3 rounded-xl border border-halo-line p-3">
        <p className="text-xs leading-5">{t.help}</p>
        {error && <p role="alert" className="break-words text-xs text-red-700">{error}</p>}
        <label className="text-xs font-bold">{t.provider}<select aria-label={t.provider} className={field} value={provider} onChange={e => setProvider(e.target.value)} disabled={saving} required><option value="">—</option>{DIRECT_BANK_PROVIDERS.map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label className="text-xs font-bold">{t.reference}<input aria-label={t.reference} className={field} value={reference} onChange={e => setReference(e.target.value)} maxLength={120} disabled={saving} required /></label>
        <label className="text-xs font-bold">{t.amount}<input aria-label={t.amount} className={field} type="number" step="0.01" min="0.01" value={amount} onChange={e => setAmount(e.target.value)} disabled={saving} required /></label>
        <button type="submit" disabled={!ready || saving} className="min-h-12 rounded-xl bg-halo-blue p-3 text-xs font-black text-white disabled:opacity-40">{saving ? t.saving : t.confirm}</button>
        <button type="button" onClick={() => setOpen(false)} disabled={saving} className="min-h-12 rounded-xl border border-halo-line text-xs font-bold">{t.cancel}</button>
      </form>}
  </div>;
}
