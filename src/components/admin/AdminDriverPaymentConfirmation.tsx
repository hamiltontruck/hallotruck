import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLanguage } from "../../i18n/LanguageProvider";
import { supabase } from "../../services/supabase.client";

const copy = {
  en: ["Confirm Driver Payment", "Driver", "Plate number", "Order ID", "Payment held by", "HALLO", "Driver received full payment", "Existing payment", "New direct payment", "Gross payment", "Method", "Cash", "Bank", "Telebirr", "Transaction ID", "Receipt", "Admin confirmation reason", "Full payout to driver", "Commission due", "Confirmation recorded.", "Could not confirm payment. Check the payment details and receipt.", "Use a JPG, PNG, WebP or PDF receipt up to 5 MB.", "Saving…", "Driver deposit commission (2%)", "Upload payment receipt", "Cancel", "Loading order assignment…", "Could not load the current order assignment.", "Bank provider", "Previously uploaded receipt", "Choose a receipt to continue.", "This request was already recorded. Review the saved receipt in the Payment Ledger.", "Confirm the full gross payout to the driver. The 2% commission is charged once to the driver deposit; do not deduct it from this payout."],
  om: ["Kaffaltii konkolaachisaa mirkaneessi", "Konkolaachisaa", "Lakkoofsa gabatee", "ID ajajaa", "Kaffaltii kan qabate", "HALLO", "Konkolaachisaan kaffaltii guutuu fudhate", "Kaffaltii jiru", "Kaffaltii kallattii haaraa", "Maallaqa waliigalaa (ETB)", "Mala kaffaltii", "Maallaqa callaa", "Baankii", "Telebirr", "ID daldalaa", "Nagahee", "Sababa mirkaneessa bulchaa", "Kaffaltii guutuu konkolaachisaaf", "Komishinii kaffalamuu qabu", "Mirkaneessi galmaa’eera.", "Kaffaltiin hin mirkanoofne. Odeeffannoo fi nagahee ilaali.", "Nagahee JPG, PNG, WebP ykn PDF hanga 5 MB fayyadami.", "Galmeessaa jira…", "Komishinii deposit konkolaachisaa (2%)", "Nagahee kaffaltii olkaa’i", "Haqi", "Ramaddii ajajaa fe’aa jira…", "Ramaddii ajajaa ammaa fe’uun hin danda’amne.", "Baankii", "Nagahee duraan olkaa’ame", "Itti fufuuf nagahee filadhu.", "Gaaffiin kun duraan galmaa’eera. Nagahee galmee kaffaltii keessatti ilaali.", "Kaffaltii guutuu konkolaachisaaf raawwatame mirkaneessi. Komishiniin 2% deposit irraa yeroo tokko murama; kaffaltii kana keessaa hin hir’isin."],
  am: ["የአሽከርካሪ ክፍያ አረጋግጥ", "አሽከርካሪ", "የሰሌዳ ቁጥር", "የትዕዛዝ መለያ", "ክፍያውን የያዘው", "HALLO", "አሽከርካሪው ሙሉ ክፍያ ተቀብሏል", "ነባር ክፍያ", "አዲስ ቀጥታ ክፍያ", "ጠቅላላ መጠን (ብር)", "የክፍያ ዘዴ", "ጥሬ ገንዘብ", "ባንክ", "ቴሌብር", "የግብይት መለያ", "ደረሰኝ", "የአስተዳዳሪ ማረጋገጫ ምክንያት", "ለአሽከርካሪው ሙሉ ክፍያ", "የሚከፈል ኮሚሽን", "ማረጋገጫው ተመዝግቧል።", "ክፍያውን ማረጋገጥ አልተቻለም። ዝርዝሩንና ደረሰኙን ያረጋግጡ።", "እስከ 5 MB የሆነ JPG፣ PNG፣ WebP ወይም PDF ደረሰኝ ይጠቀሙ።", "በመመዝገብ ላይ…", "ከአሽከርካሪ ተቀማጭ ኮሚሽን (2%)", "የክፍያ ደረሰኝ ያስገቡ", "ሰርዝ", "የትዕዛዙ ምደባ በመጫን ላይ…", "የአሁኑን የትዕዛዝ ምደባ መጫን አልተቻለም።", "የባንክ አቅራቢ", "ቀድሞ የተጫነ ደረሰኝ", "ለመቀጠል ደረሰኝ ይምረጡ።", "ይህ ጥያቄ ቀድሞ ተመዝግቧል። የተቀመጠውን ደረሰኝ በክፍያ መዝገቡ ይመልከቱ።", "ለአሽከርካሪው ሙሉ ክፍያ ያረጋግጡ። 2% ኮሚሽን ከተቀማጩ አንድ ጊዜ ይቀነሳል፤ ከዚህ ክፍያ አይቀንሱ።"],
} as const;

const extensions: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf",
};

const receiptBucket = "driver-commission-receipts";
const bankProviders = [
  ["cbe", "CBE"], ["awash_bank", "Awash Bank"], ["bank_of_abyssinia", "Bank of Abyssinia"],
  ["dashen_bank", "Dashen Bank"], ["coop_bank_oromia", "Cooperative Bank of Oromia"],
] as const;

function getDraft(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function setDraft(key: string, path: string | null) {
  try {
    if (path) localStorage.setItem(key, path);
    else localStorage.removeItem(key);
  } catch { /* The open form retains the request in memory if storage is unavailable. */ }
}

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
  return { title: copy[0], loadingAssignment: copy[26], assignmentError: copy[27], cancel: copy[25] };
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
    due, success, failure, fileError, savingLabel, commissionLabel, uploadLabel, cancel, , , bankProvider, previousReceipt, missingReceipt, existingConfirmation, payoutHelp] = useDriverPaymentConfirmationCopy();
  const [open, setOpen] = useState(false);
  const [custody, setCustody] = useState(ledgerPayment?.event === "released" ? "driver" : "hallo");
  const [paymentId, setPaymentId] = useState(ledgerPayment?.id ?? "");
  const [amount, setAmount] = useState(ledgerPayment ? String(ledgerPayment.amount_etb) : "");
  const [paymentMethod, setPaymentMethod] = useState(ledgerPayment ? defaultMethod(ledgerPayment.provider) : "bank");
  const [bankCode, setBankCode] = useState<string>(() => {
    const provider = ledgerPayment?.provider.trim().toLowerCase();
    return bankProviders.find(([code]) => code === provider)?.[0] ?? "";
  });
  const [reference, setReference] = useState(ledgerPayment?.event === "released" ? ledgerPayment.provider_ref ?? "" : "");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const busy = useRef(false);
  const pending = useRef<{ key: string; path: string } | null>(null);
  const [pendingPath, setPendingPath] = useState<string | null>(null);
  const showingForm = open || Boolean(ledgerPayment);
  const draftKey = (actor: string) => `hallo:admin-payment:${actor}:${orderId}:${paymentId || "new"}:${custody}`;

  useEffect(() => {
    if (!showingForm) return;
    let current = true;
    setPendingPath(null);
    void supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!current || !user) return;
      const key = `hallo:admin-payment:${user.id}:${orderId}:${paymentId || "new"}:${custody}`;
      const folder = `${user.id}/admin-driver-payment/${orderId}`;
      const saved = getDraft(key);
      if (saved?.startsWith(`${folder}/`)) {
        pending.current = { key, path: saved };
        setPendingPath(saved);
      }
      // Storage RLS and the receipt FK recheck expiry and linkage at deletion.
      const bucket = supabase.storage.from(receiptBucket);
      const { data } = await bucket.list(folder, { limit: 50, sortBy: { column: "created_at", order: "asc" } });
      if (!current || !data) return;
      const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
      const expired = data.filter(file => file.id && file.created_at && Date.parse(file.created_at) < cutoff
        && `${folder}/${file.name}` !== saved).map(file => `${folder}/${file.name}`);
      if (expired.length) await bucket.remove(expired);
    }).catch(() => { /* Receipt validation still runs on submit. */ });
    return () => { current = false; };
  }, [showingForm, orderId, paymentId, custody]);
  const candidates = payments.filter(payment => payment.event === (custody === "hallo" ? "held_escrow" : "released"));
  const cents = Math.round(Number(amount) * 100);
  const commission = Math.round(cents * 0.02);
  const formatMoney = (value: number) => `ETB ${(value / 100).toLocaleString("en-ET", { maximumFractionDigits: 2 })}`;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    const form = new FormData(event.currentTarget);
    const file = form.get("receipt");
    const selected = file instanceof File && file.size > 0 ? file : null;
    const receiptInput = event.currentTarget.elements.namedItem("receipt") as HTMLInputElement | null;
    if (selected && (!extensions[selected.type] || selected.size > 5 * 1024 * 1024)) {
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
      const key = draftKey(user.id);
      const folder = `${user.id}/admin-driver-payment/${orderId}`;
      const saved = pending.current?.key === key ? pending.current.path : getDraft(key);
      let path = saved?.startsWith(`${folder}/`) ? saved : null;
      const bucket = supabase.storage.from(receiptBucket);

      if (path) {
        const filename = path.slice(folder.length + 1);
        const requestId = filename.split(".")[0];
        const { data: committed, error } = await supabase.from("admin_driver_payment_confirmation_events")
          .select("method,transaction_id,reason,gross_etb").eq("request_id", requestId).maybeSingle();
        if (error) throw error;
        if (committed) {
          setDraft(key, null);
          pending.current = null;
          setPendingPath(null);
          setConfirmed(true);
          const method = paymentMethod === "bank" ? bankCode : paymentMethod;
          const sameEvidence = !selected && committed.method === method
            && committed.transaction_id === reference.trim().toLowerCase()
            && committed.reason === String(form.get("reason")).trim()
            && Number(committed.gross_etb) === Number(amount);
          setFeedback(sameEvidence ? success : existingConfirmation);
          if (sameEvidence) {
            setOpen(false);
            onConfirmed();
          }
          return;
        }
        if (selected) path = null;
        else {
          const { data: files, error: listError } = await bucket.list(folder, { search: filename });
          if (listError) throw listError;
          if (!files?.some(item => item.name === filename)) path = null;
        }
      }

      if (!path) {
        if (!selected) {
          setFeedback(missingReceipt);
          return;
        }
        path = `${folder}/${crypto.randomUUID()}.${extensions[selected.type]}`;
        pending.current = { key, path };
        setDraft(key, path);
        const { error } = await bucket.upload(path, selected, { contentType: selected.type, upsert: false });
        if (error) throw error;
        setPendingPath(path);
        if (receiptInput) receiptInput.value = "";
      }

      const { error } = await supabase.rpc("admin_confirm_driver_payment", {
        p_order_id: orderId, p_driver_id: driverId, p_payment_id: paymentId || null,
        p_custody: custody, p_amount_etb: Number(amount), p_method: paymentMethod === "bank" ? bankCode : paymentMethod,
        p_transaction_id: reference, p_receipt_path: path, p_reason: form.get("reason"),
      });
      if (error) throw error;
      setDraft(key, null);
      pending.current = null;
      setPendingPath(null);
      setConfirmed(true);
      setFeedback(success);
      setOpen(false);
      onConfirmed();
    } catch (error) {
      const message =
        error && typeof error === "object" &&
        "message" in error &&
        typeof error.message === "string"
          ? error.message
          : "";
      setFeedback(message ? `${failure}: ${message}` : failure);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  const field = "block min-h-11 w-full min-w-0 rounded border border-asphalt/20 px-2 py-2 text-sm";
  const button = "min-h-11 w-full rounded bg-asphalt px-3 py-2 text-sm font-semibold text-white disabled:opacity-50";

  const breakdown = cents > 0 && <dl className="grid gap-2 rounded bg-[#f5f3ed] p-3 text-sm">
    <div className="flex flex-wrap justify-between gap-x-3"><dt>{gross}</dt><dd>{formatMoney(cents)}</dd></div>
    <div className="flex flex-wrap justify-between gap-x-3"><dt>{commissionLabel}</dt><dd>{formatMoney(commission)}</dd></div>
    <div className="flex flex-wrap justify-between gap-x-3 border-t border-asphalt/15 pt-2 font-semibold">
      <dt>{custody === "hallo" ? net : due}</dt><dd>{formatMoney(custody === "hallo" ? cents : commission)}</dd>
    </div>
  </dl>;

  return <section className="min-w-0 rounded border border-asphalt/10 bg-white p-3 sm:p-5">
    {ledgerPayment ? <h3 className="font-display text-lg font-semibold">{title}</h3> : <button type="button" className={button} aria-expanded={open} onClick={() => setOpen(value => !value)}>{title}</button>}
    {feedback && <p className="mt-2 text-sm" role={confirmed ? "status" : "alert"}>{feedback}</p>}
    {(open || ledgerPayment) && <form onSubmit={submit} className="mt-3 min-w-0 space-y-3">
      <dl className="mb-3 space-y-2 text-sm">
        <div><dt>{orderLabel}</dt><dd className="break-all font-mono">{trackingId || orderId}</dd></div>
        <div><dt>{driverLabel}</dt><dd className="break-words font-semibold">{driver}</dd></div>
        <div><dt>{plateLabel}</dt><dd className="break-words font-semibold">{plate}</dd></div>
      </dl>
      {custody === "hallo" && <p className="rounded border border-amber/30 bg-amber/10 p-3 text-sm">{payoutHelp}</p>}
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
            setReference(custody === "driver" ? payment?.provider_ref ?? "" : "");
          }}>
          <option value="">{custody === "driver" ? newPayment : "—"}</option>
          {candidates.map(payment => <option key={payment.id} value={payment.id}>{payment.provider} · {payment.amount_etb} · {payment.provider_ref ?? "—"}</option>)}
        </select></label>
        <label>{gross}<input className={field} type="number" min="0.25" step="0.01" value={amount}
          onChange={event => setAmount(event.target.value)} required /></label>
        </>}
        <label>{method}<select className={field} name="method" value={paymentMethod} onChange={event => setPaymentMethod(event.target.value)} required>
          <option value="cash">{cash}</option>
          <option value="bank">{bank}</option><option value="telebirr">{telebirr}</option>
        </select></label>
        {paymentMethod === "bank" && <label>{bankProvider}<select className={field} value={bankCode} onChange={event => setBankCode(event.target.value)} required>
          <option value="">—</option>
          {bankProviders.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select></label>}
        <label>{transaction}<input className={field} value={reference} onChange={event => setReference(event.target.value)} maxLength={120} required /></label>
        <label>{ledgerPayment ? uploadLabel : receipt}<input className={field} name="receipt" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" required={!pendingPath} /></label>
        {pendingPath && <p className="text-xs text-steel">{previousReceipt}</p>}
        <label>{reason}<textarea className={field} name="reason" minLength={3} maxLength={500} required /></label>
        {!ledgerPayment && breakdown}
        <button className={button} type="submit" disabled={confirmed}>{saving ? savingLabel : title}</button>
        {onCancel && <button type="button" className="min-h-11 rounded border border-asphalt/20 px-3 text-sm" onClick={onCancel}>{cancel}</button>}
      </fieldset>
    </form>}
  </section>;
}
