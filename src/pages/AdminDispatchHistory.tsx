import { useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useLanguage } from "../i18n/LanguageProvider";
import { openDeliveryProof, openPaymentReceipt } from "../services/admin.service";
import { DISPATCH_PAGE_SIZE, getDispatchHistory, getDispatchOrderEvidence, type DispatchFilters, type DispatchHistoryRow, type DispatchPage } from "../services/admin-dispatch-history.service";

const copy = {
  en: { title: "Dispatch history", report: "Trip finance report", driver: "Driver", vehicle: "Vehicle", search: "Tracking ID, plate, driver or Partner", status: "Trip status", proof: "Delivery proof", all: "All", available: "Available", missing: "Missing", from: "Created from", through: "Created through", find: "Search", loading: "Loading…", unavailable: "Unavailable or access denied. Try again.", empty: "No matching orders.", previous: "Previous", next: "Next", open: "Open evidence", payment: "Payment receipts", photo: "Delivery photo", signature: "Recipient signature", history: "Assignment history", service: "Service date", created: "Created", assigned: "Assigned", delivered: "Delivered", cancelled: "Cancelled", recipient: "Recipient", partner: "Partner", unknown: "Not recorded", language: "Addis Ababa time", statuses: ["All", "Quoted", "Placed", "Assigned", "In transit", "Delivered", "Cancelled"] },
  om: { title: "Seenaa ramaddii", report: "Gabaasa maallaqa imalaa", driver: "Konkolaachisaa", vehicle: "Konkolaataa", search: "Lakkoofsa hordoffii, gabatee, konkolaachisaa ykn michuu", status: "Haala imalaa", proof: "Ragaa geessuu", all: "Hunda", available: "Jira", missing: "Hin jiru", from: "Guyyaa uumame irraa", through: "Guyyaa uumame hanga", find: "Barbaadi", loading: "Fe'amaa jira…", unavailable: "Hin argamne ykn hayyamni hin jiru. Irra deebi'i.", empty: "Ajajni walsimu hin jiru.", previous: "Duraa", next: "Itti aanu", open: "Ragaa bani", payment: "Nagahee kaffaltii", photo: "Suuraa geessuu", signature: "Mallattoo fudhataa", history: "Seenaa ramaddii", service: "Guyyaa tajaajilaa", created: "Uumame", assigned: "Ramadame", delivered: "Geessame", cancelled: "Haqame", recipient: "Fudhataa", partner: "Michuu", unknown: "Hin galmoofne", language: "Sa'aatii Finfinnee", statuses: ["Hunda", "Gatiin dhiyaate", "Ajajame", "Ramadame", "Karra irra", "Geessame", "Haqame"] },
  am: { title: "የምደባ ታሪክ", report: "የጉዞ ፋይናንስ ሪፖርት", driver: "አሽከርካሪ", vehicle: "ተሽከርካሪ", search: "የክትትል ቁጥር፣ ታርጋ፣ አሽከርካሪ ወይም አጋር", status: "የጉዞ ሁኔታ", proof: "የማድረሻ ማስረጃ", all: "ሁሉም", available: "አለ", missing: "የለም", from: "ከተፈጠረበት ቀን", through: "እስከ ተፈጠረበት ቀን", find: "ፈልግ", loading: "በመጫን ላይ…", unavailable: "አይገኝም ወይም ፈቃድ የለም። ይድገሙ።", empty: "የሚዛመድ ትዕዛዝ የለም።", previous: "ቀዳሚ", next: "ቀጣይ", open: "ማስረጃ ክፈት", payment: "የክፍያ ደረሰኞች", photo: "የማድረሻ ፎቶ", signature: "የተቀባይ ፊርማ", history: "የምደባ ታሪክ", service: "የአገልግሎት ቀን", created: "የተፈጠረ", assigned: "የተመደበ", delivered: "የደረሰ", cancelled: "የተሰረዘ", recipient: "ተቀባይ", partner: "አጋር", unknown: "አልተመዘገበም", language: "የአዲስ አበባ ሰዓት", statuses: ["ሁሉም", "ዋጋ ቀረበ", "ተወስኗል", "ተመደበ", "በጉዞ ላይ", "ደረሰ", "ተሰረዘ"] },
};

const statuses = ["all", "quoted", "placed", "accepted", "in_transit", "delivered", "cancelled"];
const field = "mt-1 block min-h-11 w-full min-w-0 border border-asphalt/20 bg-white px-2";
const button = "inline-flex min-h-11 items-center justify-center border border-asphalt/20 px-3 font-semibold disabled:opacity-40";

export function AdminDispatchHistory() {
  const [params] = useSearchParams();
  const tracking = params.get("tracking") || "";
  const driverId = params.get("driver") || undefined;
  const truckId = params.get("truck") || undefined;

  return <DispatchHistorySearch
    key={JSON.stringify([tracking, driverId, truckId])}
    tracking={tracking}
    driverId={driverId}
    truckId={truckId}
  />;
}

function DispatchHistorySearch({ tracking, driverId, truckId }: {
  tracking: string;
  driverId?: string;
  truckId?: string;
}) {
  const { language } = useLanguage();
  const labels = copy[language] ?? copy.en;
  const [filters, setFilters] = useState<DispatchFilters>({ page: 1, search: tracking, driverId, truckId });
  const [query, setQuery] = useState(tracking);
  const [results, setResults] = useState<DispatchPage>();
  const [selected, setSelected] = useState<DispatchHistoryRow>();
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let current = true;
    setStatus("loading");
    setSelected(undefined);
    getDispatchHistory(filters).then((report) => {
      if (current) { setResults(report); setStatus("ready"); }
    }).catch(() => { if (current) setStatus("error"); });
    return () => { current = false; };
  }, [filters]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setFilters({ page: 1, search: query, driverId, truckId, status: String(data.get("status")), evidence: String(data.get("proof")),
      from: String(data.get("from")), through: String(data.get("through")) });
  }

  return <main className="mx-auto max-w-6xl min-w-0 space-y-5 p-4 sm:p-7">
    <header><h1 className="break-words font-display text-3xl font-semibold">{labels.title}</h1><p className="text-sm text-steel">{labels.language}</p></header>
    <form onSubmit={submit} className="grid min-w-0 gap-3 border bg-white p-4 sm:grid-cols-2 lg:grid-cols-3">
      <label className="min-w-0">{labels.search}<input className={field} value={query} maxLength={120} onChange={(event) => setQuery(event.target.value)} /></label>
      <label>{labels.status}<select className={field} name="status">{statuses.map((value, index) => <option key={value} value={value}>{labels.statuses[index]}</option>)}</select></label>
      <label>{labels.proof}<select className={field} name="proof"><option value="all">{labels.all}</option><option value="available">{labels.available}</option><option value="missing">{labels.missing}</option></select></label>
      <label>{labels.from}<input className={field} type="date" name="from" /></label>
      <label>{labels.through}<input className={field} type="date" name="through" /></label>
      <button className={button + " self-end bg-asphalt text-white"}>{labels.find}</button>
    </form>
    {status === "loading" && <p role="status">{labels.loading}</p>}
    {status === "error" && <p role="alert">{labels.unavailable}</p>}
    {status === "ready" && results && <>
      {!results.rows.length && <p>{labels.empty}</p>}
      <ul className="divide-y border bg-white">{results.rows.map((row) => <li key={row.id}>
        <button type="button" aria-pressed={selected?.id === row.id} onClick={() => setSelected(row)} className="grid w-full min-w-0 gap-1 break-words p-3 text-left hover:bg-bone">
          <strong>{row.tracking_id}</strong><span>{row.pickup_address} → {row.dropoff_address}</span>
          <span className="text-sm text-steel">{[row.plate_number, row.driver_name, row.partner_name, labels.statuses[statuses.indexOf(row.status)]].filter(Boolean).join(" · ")}</span>
        </button>
      </li>)}</ul>
      {results.total > DISPATCH_PAGE_SIZE && <nav className="flex flex-wrap items-center gap-2" aria-label={labels.title}>
        <button className={button} disabled={results.page <= 1} onClick={() => setFilters({ ...filters, page: results.page - 1 })}>{labels.previous}</button>
        <span>{results.page} / {Math.ceil(results.total / DISPATCH_PAGE_SIZE)} ({results.total})</span>
        <button className={button} disabled={results.page * DISPATCH_PAGE_SIZE >= results.total} onClick={() => setFilters({ ...filters, page: results.page + 1 })}>{labels.next}</button>
      </nav>}
    </>}
    {selected && <DispatchEvidence key={selected.id} row={selected} labels={labels} language={language} />}
  </main>;
}

function DispatchEvidence({ row, labels, language }: { row: DispatchHistoryRow; labels: typeof copy[keyof typeof copy]; language: string }) {
  const [details, setDetails] = useState<Awaited<ReturnType<typeof getDispatchOrderEvidence>>>();
  const [failed, setFailed] = useState(false);
  const [fileError, setFileError] = useState("");
  useEffect(() => {
    let current = true;
    getDispatchOrderEvidence(row.id).then((data) => { if (current) setDetails(data); })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [row.id]);

  const formatDate = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Addis_Ababa" });
  const localDate = (value: string | null) => value ? formatDate.format(new Date(value)) : labels.unknown;
  async function openFile(path: string, receipt = false) {
    setFileError("");
    try { await (receipt ? openPaymentReceipt(path) : openDeliveryProof(path)); }
    catch { setFileError(labels.unavailable); }
  }
  const file = (name: string, path?: string | null) => <section className="min-w-0 border p-3">
    <h3 className="font-semibold">{name}</h3>
    {path ? <button className={button + " mt-2"} onClick={() => void openFile(path)}>{labels.open}</button>
      : <p>{details?.proofUnavailable ? labels.unavailable : details ? labels.missing : labels.loading}</p>}
  </section>;

  return <section className="min-w-0 space-y-4 border bg-white p-4" aria-label={row.tracking_id}>
    <h2 className="break-words font-display text-2xl">{row.tracking_id}</h2>
    <div className="flex flex-wrap gap-2">
      {row.driver_id && <Link className={button} to={"/admin/trip-finance?driver=" + row.driver_id}>{labels.driver} · {labels.report}</Link>}
      {row.truck_id && <Link className={button} to={"/admin/trip-finance?truck=" + row.truck_id}>{labels.vehicle} · {labels.report}</Link>}
    </div>
    <dl className="grid break-words gap-2 sm:grid-cols-2">
      <div><dt>{labels.service}</dt><dd>{row.service_date || labels.unknown}</dd></div>
      <div><dt>{labels.created}</dt><dd>{localDate(row.created_at)}</dd></div>
      <div><dt>{labels.assigned}</dt><dd>{localDate(row.accepted_at)}</dd></div>
      <div><dt>{labels.delivered}</dt><dd>{localDate(row.delivered_at)}</dd></div>
      {row.cancelled_at && <div><dt>{labels.cancelled}</dt><dd>{localDate(row.cancelled_at)}</dd></div>}
      {row.partner_name && <div><dt>{labels.partner}</dt><dd>{row.partner_name}</dd></div>}
    </dl>
    <p>{row.payment_status.replaceAll("_", " ")} · {row.price_etb == null ? labels.unknown : Number(row.price_etb).toLocaleString(language) + " ETB"}</p>
    {(failed || fileError) && <p role="alert">{labels.unavailable}</p>}
    {details?.proof && <p className="break-words">{labels.recipient}: {details.proof.recipient_name || labels.unknown}{details.proof.delivery_note && " · " + details.proof.delivery_note}</p>}
    {details?.proof?.missing_evidence_reason && <p className="break-words">{labels.proof}: {details.proof.missing_evidence_reason}</p>}
    <div className="grid gap-3 sm:grid-cols-2">{file(labels.photo, details?.proof?.photo_path)}{file(labels.signature, details?.proof?.signature_path)}</div>
    <section className="min-w-0 border p-3"><h3 className="font-semibold">{labels.payment}</h3>
      {details?.paymentUnavailable ? <p>{labels.unavailable}</p> : details?.payments.length ? <ul className="divide-y">
        {details.payments.map((payment) => <li key={payment.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2">
          <span className="break-words">{payment.provider || labels.unknown} · {payment.event.replaceAll("_", " ")} · {Number(payment.amount_etb).toLocaleString(language)} ETB</span>
          {payment.receipt_path ? <button className={button} onClick={() => void openFile(payment.receipt_path, true)}>{labels.open}</button> : <span>{labels.missing}</span>}
        </li>)}
      </ul> : <p>{details ? labels.missing : labels.loading}</p>}
    </section>
    <section className="min-w-0 border p-3"><h3 className="font-semibold">{labels.history}</h3>
      {details?.assignmentUnavailable ? <p>{labels.unavailable}</p> : details?.assignments.length ? <ul className="divide-y">
        {details.assignments.map((item) => <li key={item.id} className="break-all py-2 text-sm">
          {item.action} · {localDate(item.created_at)}<br />{item.old_driver_id || labels.unknown} → {item.new_driver_id || labels.unknown}<br />{item.old_truck_id || labels.unknown} → {item.new_truck_id || labels.unknown}
        </li>)}
      </ul> : <p>{details ? labels.unknown : labels.loading}</p>}
    </section>
  </section>;
}
