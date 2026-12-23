import { useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { LanguageSwitcher, useLanguage } from "../i18n/LanguageProvider";
import { supabase } from "../services/supabase.client";

const labels = {
  en: { fullPayout: "Full payouts by settlement date", title: "Trip finance report", periods: ["Daily", "Monthly", "Yearly", "Custom", "Lifetime"], from: "Date or start date", through: "Through", run: "Run report", history: "Trip and evidence history", registration: "Registered", approval: "Recorded approval", trip: "Trips by lifecycle date", ledger: "Financial posting period", driver: "Recorded driver receipts and entitlement", commission: "Commission and corrections", missing: "Not recorded or not attributable", loading: "Loading…", invalid: "Select a valid date or date range.", error: "The report is unavailable. Try again.", settlement: "Only recorded full payouts are shown here. Their net entitlement and deposit use are already included in the driver totals above; do not add them again. The booked 2% commission is separate from the gross payout. Other legacy payouts may be unrecorded. Driver-level commission payments and balances are not allocated to a truck.", unresolved: "Trips with unresolved or changed financial attribution", metrics: ["Trips", "Completed", "Active", "Cancelled", "Completed freight", "Customer funds recorded", "Held escrow", "Gross released", "Refunds", "Confirmed driver cash", "Recorded driver net entitlement", "Recorded deposit applied", "Driver net released in ledger", "Driver net awaiting release in ledger", "Effective booked commission", "Verified commission paid", "Pending commission payments", "Refund restoration", "Commission reversals", "Lifetime commission outstanding", "Full payout to driver (gross)", "Booked full-payout commission", "Commission covered by deposit at payout"] },
  om: { fullPayout: "Kaffaltii guutuu guyyaa kaffalameen", title: "Gabaasa maallaqa imalaa", periods: ["Guyyaa", "Ji'a", "Waggaa", "Yeroo filatame", "Yeroo hunda"], from: "Guyyaa ykn guyyaa jalqabaa", through: "Hanga", run: "Gabaasa argi", history: "Seenaa imalaa fi ragaa", registration: "Galmaa'e", approval: "Hayyama galmaa'e", trip: "Imala guyyaa adeemsaan", ledger: "Yeroo galmee maallaqaa", driver: "Maallaqa konkolaachisaan fudhate", commission: "Komishinii fi sirreeffama", missing: "Hin galmoofne ykn ramaduu hin danda'amu", loading: "Fe'amaa jira…", invalid: "Guyyaa ykn yeroo sirrii filadhu.", error: "Gabaasni hin argamne. Irra deebi'i.", settlement: "Kaffaltii guutuu galmaa’e qofa agarsiisa. Qoodni net fi kuusaan hojii irra oole totals konkolaachisaa armaan olii keessa jiru; irra deebi’anii hin ida’aman. Komishiniin 2% galmaa’e kaffaltii gross irraa adda. Kaffaltiin duraanii tokko tokko hin galmoofne ta’uu danda’a. Kaffaltiin fi hafteen komishinii driver-level konkolaataaf hin ramadamu.", unresolved: "Imala ramaddiin maallaqaa hin mirkanoofne ykn jijjiirame", metrics: ["Imala", "Xumurame", "Hojii irra", "Haqame", "Gatii fe'umsaa xumurame", "Maallaqa maamilaa galmaa'e", "Maallaqa qabame", "Maallaqa gadhiifame", "Maallaqa deebi'e", "Maallaqa callaa mirkanaa'e", "Qooda konkolaachisaa", "Kuusaa hojii irra oole", "Qooda konkolaachisaa gadhiifame", "Qooda konkolaachisaa gadhiifamuu eeggatu", "Komishinii galmaa'e", "Komishinii kaffalame", "Kaffaltii komishinii eeggatu", "Sirreeffama deebii", "Komishinii haqame", "Haftee komishinii yeroo hunda", "Kaffaltii guutuu konkolaachisaaf (gross)", "Komishinii kaffaltii guutuu irratti galmaa’e", "Komishinii yeroo kaffaltii kuusaan haguugame"] },
  am: { fullPayout: "ሙሉ ክፍያዎች በክፍያ ቀን", title: "የጉዞ ፋይናንስ ሪፖርት", periods: ["ዕለታዊ", "ወርሃዊ", "ዓመታዊ", "የተመረጠ ጊዜ", "ሁልጊዜ"], from: "ቀን ወይም መነሻ ቀን", through: "እስከ", run: "ሪፖርት አሳይ", history: "የጉዞና ማስረጃ ታሪክ", registration: "የተመዘገበበት", approval: "የፈቃድ ቀን", trip: "ጉዞዎች በሁኔታ ቀን", ledger: "የፋይናንስ ምዝገባ ጊዜ", driver: "የአሽከርካሪ ገቢና ድርሻ", commission: "ኮሚሽንና ማስተካከያ", missing: "አልተመዘገበም ወይም አልተመደበም", loading: "በመጫን ላይ…", invalid: "የሚሰራ ቀን ወይም የቀን ክልል ይምረጡ።", error: "ሪፖርቱ አይገኝም። ይድገሙ።", settlement: "የተመዘገቡ ሙሉ ክፍያዎች ብቻ ይታያሉ። የተጣራ ድርሻና ጥቅም ላይ የዋለ ተቀማጭ ከላይ ባለው ድምር ውስጥ ተካትተዋል፤ ድጋሚ አይደመሩም። የተመዘገበው 2% ኮሚሽን ከጠቅላላ ክፍያ የተለየ ነው። የቀድሞ ክፍያዎች ላይመዘገቡ ይችላሉ። የአሽከርካሪ ኮሚሽን ክፍያና ቀሪ ለተሽከርካሪ አይመደቡም።", unresolved: "የፋይናንስ ምደባቸው የተለወጠ ወይም ያልተፈታ ጉዞዎች", metrics: ["ጉዞዎች", "የተጠናቀቁ", "በሂደት ላይ", "የተሰረዙ", "የተጠናቀቀ ጭነት ዋጋ", "የተመዘገበ የደንበኛ ገንዘብ", "የተያዘ ገንዘብ", "የተለቀቀ ገንዘብ", "የተመለሰ ገንዘብ", "የተረጋገጠ ጥሬ ገንዘብ", "የአሽከርካሪ የተመዘገበ ድርሻ", "ጥቅም ላይ የዋለ ተቀማጭ", "የተለቀቀ የአሽከርካሪ ድርሻ", "ለመለቀቅ የሚጠብቅ የአሽከርካሪ ድርሻ", "የተመዘገበ ኮሚሽን", "የተከፈለ ኮሚሽን", "በመጠባበቅ ላይ ያለ ኮሚሽን", "የተመለሰ ክፍያ ማስተካከያ", "የኮሚሽን ተመላሽ", "የሁልጊዜ የኮሚሽን ቀሪ", "ለአሽከርካሪ የተከፈለ ሙሉ ክፍያ", "የሙሉ ክፍያ የተመዘገበ ኮሚሽን", "በክፍያ ጊዜ በተቀማጭ የተሸፈነ ኮሚሽን"] },
};
const periods = ["daily", "monthly", "yearly", "custom", "lifetime"] as const;
type Period = typeof periods[number];
type Amounts = Record<string, number | null>;
interface FinanceReport {
  subject: { name: string | null; registration: string | null; approval: string | null; ownership: string | null };
  trips: Amounts; ledger: Amounts; driver: Amounts; commission: Amounts; full_payout?: Amounts;
  lifetime_commission_outstanding_etb: number | null; unresolved_attribution: number;
}
const blocks = [
  ["trip", "trips", "completed", "active", "cancelled", "completed_freight_etb"],
  ["ledger", "collected_etb", "held_etb", "released_etb", "refund_etb"],
  ["driver", "confirmed_driver_cash_etb", "recorded_driver_net_etb", "recorded_deposit_applied_etb", "recorded_net_released_etb", "recorded_net_awaiting_release_etb"],
  ["commission", "effective_commission_etb", "verified_commission_paid_etb", "pending_commission_etb", "refund_restored_etb", "commission_reversals_etb", "lifetime_commission_outstanding_etb"],
  ["fullPayout", "full_payout_etb", "full_payout_commission_etb", "full_payout_deposit_applied_etb"],
] as const;

function todayInAddis() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Addis_Ababa", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts();
  return ["year", "month", "day"].map((name) => parts.find((part) => part.type === name)?.value).join("-");
}
function rangeFor(period: Period, from: string, through: string) {
  if (period === "lifetime") return { from: null, through: null };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return null;
  if (period === "daily") return { from, through: from };
  if (period === "custom") return /^\d{4}-\d{2}-\d{2}$/.test(through) && through >= from ? { from, through } : null;
  if (period === "yearly") return { from: from.slice(0, 4) + "-01-01", through: from.slice(0, 4) + "-12-31" };
  const [year, month] = from.split("-").map(Number);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from: from.slice(0, 7) + "-01", through: from.slice(0, 7) + "-" + last };
}

export function AdminSubjectTripFinance() {
  const { language } = useLanguage();
  const copy = labels[language] ?? labels.en;
  const [params] = useSearchParams();
  const driver = params.get("driver");
  const truck = params.get("truck");
  const [period, setPeriod] = useState<Period>("lifetime");
  const [range, setRange] = useState<{ from: string | null; through: string | null }>({ from: null, through: null });
  const [report, setReport] = useState<FinanceReport>();
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    let current = true;
    setStatus("loading");
    supabase.rpc("admin_subject_trip_finance", { p_driver_id: driver, p_truck_id: truck, p_from: range.from, p_through: range.through })
      .then(({ data, error }) => {
        if (!current) return;
        if (error) setStatus("error");
        else { setReport(data as FinanceReport); setStatus("ready"); }
      }, () => { if (current) setStatus("error"); });
    return () => { current = false; };
  }, [driver, truck, range]);

  function load(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next = rangeFor(period, String(form.get("from")), String(form.get("through")));
    setInvalid(!next);
    if (next) setRange(next);
  }
  const date = (value: string | null) => value
    ? new Intl.DateTimeFormat(language, { timeZone: "Africa/Addis_Ababa", dateStyle: "medium" }).format(new Date(value))
    : copy.missing;
  const values: Amounts = report ? { ...report.trips, ...report.ledger, ...report.driver, ...report.commission, ...report.full_payout,
    lifetime_commission_outstanding_etb: report.lifetime_commission_outstanding_etb } : {};
  const metricLabels = Object.fromEntries(blocks.flatMap(([, ...keys]) => keys).map((key, index) => [key, copy.metrics[index]]));
  const control = "mt-1 block min-h-11 w-full min-w-0 border bg-white px-2";

  return <main className="mx-auto max-w-6xl min-w-0 space-y-4 p-4 sm:p-7">
    <header className="flex flex-wrap justify-between gap-3"><div><h1 className="font-display text-3xl font-bold">{copy.title}</h1>
      <p>Africa/Addis_Ababa</p></div><LanguageSwitcher /></header>
    <form onSubmit={load} className="grid gap-3 border bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
      <select aria-label={copy.title} className={control} value={period} onChange={(event) => setPeriod(event.target.value as Period)}>
        {periods.map((value, index) => <option key={value} value={value}>{copy.periods[index]}</option>)}
      </select>
      {period !== "lifetime" && <label>{copy.from}<input required className={control} type="date" name="from" defaultValue={todayInAddis()} /></label>}
      {period === "custom" && <label>{copy.through}<input required className={control} type="date" name="through" defaultValue={todayInAddis()} /></label>}
      <button className="min-h-11 self-end bg-asphalt px-3 font-semibold text-white">{copy.run}</button>
    </form>
    {invalid && <p role="alert">{copy.invalid}</p>}
    {status === "loading" && <p role="status">{copy.loading}</p>}
    {status === "error" && <p role="alert">{copy.error}</p>}
    {status === "ready" && report && <>
      <section className="space-y-2 break-words border bg-white p-4">
        <h2 className="text-xl font-semibold">{report.subject.name || copy.missing}</h2>
        {report.subject.ownership && <p>{report.subject.ownership}</p>}
        <p>{copy.registration}: {date(report.subject.registration)}</p>
        {driver && <p>{copy.approval}: {date(report.subject.approval)}</p>}
        <Link className="inline-flex min-h-11 items-center font-semibold underline" to={"/admin/dispatch-history?" + params.toString()}>{copy.history}</Link>
      </section>
      <p>{range.from ? range.from + " – " + range.through : copy.periods[4]}</p>
      <div className="grid gap-3 md:grid-cols-2">
        {blocks.map(([label, ...keys]) => <section className="min-w-0 border bg-white p-4" key={label} data-finance-block={label}>
          <h2 className="font-semibold">{copy[label]}</h2>
          <dl className="divide-y">{keys.map((key) => <div key={key} className="flex flex-wrap justify-between gap-2 py-2">
            <dt>{metricLabels[key]}</dt><dd className="font-semibold">{values[key] == null ? copy.missing : Number(values[key]).toLocaleString(language) + (key.endsWith("_etb") ? " ETB" : "")}</dd>
          </div>)}</dl>
        </section>)}
      </div>
      <p>{copy.unresolved}: {report.unresolved_attribution}</p>
      <p>{copy.settlement}</p>
    </>}
  </main>;
}
