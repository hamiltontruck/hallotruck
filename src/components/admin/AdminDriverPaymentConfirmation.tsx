import { useRef, useState, type FormEvent } from "react";
import { useLanguage } from "../../i18n/LanguageProvider";
import { supabase } from "../../services/supabase.client";

const copy = {
  en: ["Confirm Driver Payment", "Driver", "Plate number", "Order ID", "Payment held by", "HALLO", "Driver received full payment", "Existing payment", "New direct payment", "Gross payment", "Method", "Cash", "Bank", "Telebirr", "Transaction ID", "Receipt", "Admin confirmation reason", "Net payment to driver", "Commission due", "Confirmation recorded.", "Could not confirm payment. Check the payment details and receipt.", "Use a JPG, PNG, WebP or PDF receipt up to 5 MB.", "Saving…", "HALLO commission (2%)", "Upload payment receipt", "Cancel", "Loading order assignment…", "Could not load the current order assignment."],
  om: ["Kaffaltii konkolaachisaa mirkaneessi", "Konkolaachisaa", "Lakkoofsa gabatee", "ID ajajaa", "Kaffaltii kan qabate", "HALLO", "Konkolaachisaan kaffaltii guutuu fudhate", "Kaffaltii jiru", "Kaffaltii kallattii haaraa", "Maallaqa waliigalaa (ETB)", "Mala kaffaltii", "Maallaqa callaa", "Baankii", "Telebirr", "ID daldalaa", "Nagahee", "Sababa mirkaneessa bulchaa", "Maallaqa qulqulluu konkolaachisaa", "Komishinii kaffalamuu qabu", "Mirkaneessi galmaa’eera.", "Kaffaltiin hin mirkanoofne. Odeeffannoo fi nagahee ilaali.", "Nagahee JPG, PNG, WebP ykn PDF hanga 5 MB fayyadami.", "Galmeessaa jira…", "Komishinii HALLO (2%)", "Nagahee kaffaltii olkaa’i", "Haqi", "Ramaddii ajajaa fe’aa jira…", "Ramaddii ajajaa ammaa fe’uun hin danda’amne."],
  am: ["የአሽከርካሪ ክፍያ አረጋግጥ", "አሽከርካሪ", "የሰሌዳ ቁጥር", "የትዕዛዝ መለያ", "ክፍያውን የያዘው", "HALLO", "አሽከርካሪው ሙሉ ክፍያ ተቀብሏል", "ነባር ክፍያ", "አዲስ ቀጥታ ክፍያ", "ጠቅላላ መጠን (ብር)", "የክፍያ ዘዴ", "ጥሬ ገንዘብ", "ባንክ", "ቴሌብር", "የግብይት መለያ", "ደረሰኝ", "የአስተዳዳሪ ማረጋገጫ ምክንያት", "የአሽከርካሪው የተጣራ ክፍያ", "የሚከፈል ኮሚሽን", "ማረጋገጫው ተመዝግቧል።", "ክፍያውን ማረጋገጥ አልተቻለም። ዝርዝሩንና ደረሰኙን ያረጋግጡ።", "እስከ 5 MB የሆነ JPG፣ PNG፣ WebP ወይም PDF ደረሰኝ ይጠቀሙ።", "በመመዝገብ ላይ…", "የHALLO ኮሚሽን (2%)", "የክፍያ ደረሰኝ ያስገቡ", "ሰርዝ", "የትዕዛዙ ምደባ በመጫን ላይ…", "የአሁኑን የትዕዛዝ ምደባ መጫን አልተቻለም።"],
} as const;

const extensions: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf",
};

type ConfirmationPayment = { id: string; provider: string; provider_ref?: string | null; event: string; amount_etb: number | string };

function defaultMethod(provider: string) {
  const key = provider.trim().toLowerCase().replaceAll(" ", "_");
  if (["cash", "cash_to_driver", "driver_cash"].includes(key)) return "cash";
  return key.includes("telebirr") ? "telebirr" : "bank";
}

function useDriverPaymentConfirmationCopy() {
  const { language } = useLanguage();
  return copy[language === "om" || language === "am" ? language : "en"];
}

export function useDriverPaymentConfirmationLabels() {
  const copy = useDriverPaymentConfirmationCopy();
  return { title: copy[0], loadingAssignment: copy[25], assignmentError: copy[26] };
}

interface Props {
  orderId: string;
  driverId: string;
  driver: string;
  plate: string;
  payments?: ConfirmationPayment[];
  ledgerPayment?: ConfirmationPayment;
  trackingId?: string | null;
  onCancel?: () => void;
  onConfirmed: () => void;
}

export function AdminDriverPaymentConfirmation({ orderId, driverId, driver, plate, payments = [], ledgerPayment, trackingId, onCancel, onConfirmed }: Props) {
  const [title, driverLabel, plateLabel, orderLabel, custodyLabel, hallo, direct, existing,
    newPayment, gross, method, cash, bank, telebirr, transaction, receipt, reason, net,
    due, success, failure, fileError, savingLabel, commissionLabel, uploadLabel, cancel] = useDriverPaymentConfirmationCopy();
  const [open, setOpen] = useState(false);
  const [custody, setCustody] = useState(ledgerPayment?.event === "released" ? "driver" : "hallo");
  const [paymentId, setPaymentId] = useState(ledgerPayment?.id ?? "");
  const [amount, setAmount] = useState(ledgerPayment ? String(ledgerPayment.amount_etb) : "");
  const [reference, setReference] = useState(ledgerPayment?.event === "released" ? ledgerPayment.provider_ref ?? "" : "");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const busy = useRef(false);
  const uploaded = useRef<{ path: string } | null>(null);
  const candidates = payments.filter(payment => payment.event === (custody === "hallo" ? "held_escrow" : "released"));
  const cents = Math.round(Number(amount) * 100);
  const commission = Math.round(cents * 0.02);
  const formatMoney = (value: number) => `ETB ${(value / 100).toLocaleString("en-ET", { maximumFractionDigits: 2 })}`;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    const form = new FormData(event.currentTarget);
    const file = form.get("receipt");
    if (!(file instanceof File) || !extensions[file.type] || file.size === 0 || file.size > 5 * 1024 * 1024) {
      setFeedback(fileError);
      return;
    }

    busy.current = true;
    setSaving(true);
    setFeedback("");
    setConfirmed(false);
    try {
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) throw authError ?? new Error("Sign-in required");
      if (!uploaded.current) {
        const path = `${user.id}/admin-driver-payment/${orderId}/${crypto.randomUUID()}.${extensions[file.type]}`;
        const { error } = await supabase.storage.from("driver-commission-receipts").upload(path, file);
        if (error) throw error;
        uploaded.current = { path };
      }
      const { error } = await supabase.rpc("admin_confirm_driver_payment", {
        p_order_id: orderId, p_driver_id: driverId, p_payment_id: paymentId || null,
        p_custody: custody, p_amount_etb: Number(amount), p_method: form.get("method"),
        p_transaction_id: reference, p_receipt_path: uploaded.current.path, p_reason: form.get("reason"),
      });
      if (error) throw error;
      setConfirmed(true);
      setFeedback(success);
      setOpen(false);
      uploaded.current = null;
      onConfirmed();
    } catch {
      setFeedback(failure);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  const field = "block min-h-11 w-full min-w-0 rounded border border-asphalt/20 px-2 py-2 text-sm";
  const button = "min-h-11 w-full rounded bg-asphalt px-3 py-2 text-sm font-semibold text-white disabled:opacity-50";

  const breakdown = cents > 0 && <dl className="grid gap-2 rounded bg-[#f5f3ed] p-3 text-sm">
          <div className="flex flex-wrap justify-between gap-x-3"><dt>{gross}</dt><dd>{formatMoney(cents)}</dd></div>
          <div className="flex flex-wrap justify-between gap-x-3"><dt>{commissionLabel}</dt><dd>{custody === "hallo" ? "− " : ""}{formatMoney(commission)}</dd></div>
          <div className="flex flex-wrap justify-between gap-x-3 border-t border-asphalt/15 pt-2 font-semibold">
            <dt>{custody === "hallo" ? net : due}</dt><dd>{formatMoney(custody === "hallo" ? cents - commission : commission)}</dd>
          </div>
        </dl>;

  return <section className="min-w-0 rounded border border-asphalt/10 bg-white p-3 sm:p-5">
    {ledgerPayment ? <h3 className="font-display text-lg font-semibold">{title}</h3> : <button type="button" className={button} aria-expanded={open} onClick={() => setOpen(value => !value)}>{title}</button>}
    {feedback && <p className="mt-2 text-sm" role={confirmed ? "status" : "alert"}>{feedback}</p>}
    {(open || ledgerPayment) && <form onSubmit={submit} className="mt-3 min-w-0 space-y-3">
      <dl className="mb-3 space-y-2 text-sm">
        <div><dt>{driverLabel}</dt><dd className="break-words font-semibold">{driver}</dd></div>
        <div><dt>{plateLabel}</dt><dd className="break-words font-semibold">{plate}</dd></div>
        <div><dt>{orderLabel}</dt><dd className="break-all font-mono">{trackingId || orderId}</dd></div>
      </dl>
      {ledgerPayment && breakdown}
      <fieldset disabled={saving} className="grid min-w-0 gap-3">
        {ledgerPayment ? <p className="text-sm">{custodyLabel} · {custody === "hallo" ? hallo : direct}</p> : <>
        <label>{custodyLabel}<select className={field} value={custody} onChange={event => {
          setCustody(event.target.value); setPaymentId(""); setAmount(""); setReference("");
        }}><option value="hallo">{hallo}</option><option value="driver">{direct}</option></select></label>
        <label>{existing}<select className={field} value={paymentId} required={custody === "hallo"}
          onChange={event => {
            const payment = candidates.find(item => item.id === event.target.value);
            setPaymentId(event.target.value);
            setAmount(payment ? String(payment.amount_etb) : "");
            setReference(payment?.provider_ref ?? "");
          }}>
          <option value="">{custody === "driver" ? newPayment : "—"}</option>
          {candidates.map(payment => <option key={payment.id} value={payment.id}>{payment.provider} · {payment.amount_etb} · {payment.provider_ref ?? "—"}</option>)}
        </select></label>
        <label>{gross}<input className={field} type="number" min="0.25" step="0.01" value={amount}
          onChange={event => setAmount(event.target.value)} required /></label>
        </>}
        <label>{method}<select className={field} name="method" defaultValue={ledgerPayment ? defaultMethod(ledgerPayment.provider) : "bank"} required>
          <option value="cash">{cash}</option>
          <option value="bank">{bank}</option><option value="telebirr">{telebirr}</option>
        </select></label>
        <label>{transaction}<input className={field} value={reference} onChange={event => setReference(event.target.value)} maxLength={120} required /></label>
        <label>{ledgerPayment ? uploadLabel : receipt}<input className={field} name="receipt" type="file" onChange={() => { uploaded.current = null; }} accept="image/jpeg,image/png,image/webp,application/pdf" required /></label>
        <label>{reason}<textarea className={field} name="reason" minLength={3} maxLength={500} required /></label>
        {!ledgerPayment && breakdown}
        <button className={button} type="submit">{saving ? savingLabel : title}</button>
        {onCancel && <button type="button" className="min-h-11 rounded border border-asphalt/20 px-3 text-sm" onClick={onCancel}>{cancel}</button>}
      </fieldset>
    </form>}
  </section>;
}
