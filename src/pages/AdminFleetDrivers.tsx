import { useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useLanguage } from "../i18n/LanguageProvider";
import { supabase } from "../services/supabase.client";

const text = {
  en: { title: "Fleet drivers", vehicles: "Vehicle history", hallo: "HALLO drivers", partner: "Partner drivers", find: "Search", query: "Name, ID, phone, Partner or plate", filter: "Operational status", all: "All", active: "Active", inactive: "Inactive", registered: "Registered", approval: "Account approval", history: "Trip history", finance: "Trip finance", change: "Change operational status", reason: "Reason", confirm: "Confirm", cancel: "Cancel", previous: "Previous", next: "Next", loading: "Loading…", empty: "No matching drivers.", error: "The roster is unavailable. Try again.", saving: "Saving…", unknown: "Not recorded" },
  om: { title: "Konkolaachiftoota", vehicles: "Seenaa konkolaataa", hallo: "Konkolaachiftoota HALLO", partner: "Konkolaachiftoota michuu", find: "Barbaadi", query: "Maqaa, ID, bilbila, michuu ykn gabatee", filter: "Haala hojii", all: "Hunda", active: "Hojii irra", inactive: "Hojii irra hin jiru", registered: "Galmaa'e", approval: "Hayyama herregaa", history: "Seenaa imalaa", finance: "Maallaqa imalaa", change: "Haala hojii jijjiiri", reason: "Sababa", confirm: "Mirkaneessi", cancel: "Dhiisi", previous: "Duraa", next: "Itti aanu", loading: "Fe'amaa jira…", empty: "Konkolaachisaan walsimu hin jiru.", error: "Tarreen hin argamne. Irra deebi'i.", saving: "Olkaa'amaa jira…", unknown: "Hin galmoofne" },
  am: { title: "የተሽከርካሪ አሽከርካሪዎች", vehicles: "የተሽከርካሪ ታሪክ", hallo: "የHALLO አሽከርካሪዎች", partner: "የአጋር አሽከርካሪዎች", find: "ፈልግ", query: "ስም፣ መለያ፣ ስልክ፣ አጋር ወይም ታርጋ", filter: "የሥራ ሁኔታ", all: "ሁሉም", active: "ንቁ", inactive: "ንቁ አይደለም", registered: "የተመዘገበበት", approval: "የመለያ ፈቃድ", history: "የጉዞ ታሪክ", finance: "የጉዞ ፋይናንስ", change: "የሥራ ሁኔታ ቀይር", reason: "ምክንያት", confirm: "አረጋግጥ", cancel: "ሰርዝ", previous: "ቀዳሚ", next: "ቀጣይ", loading: "በመጫን ላይ…", empty: "የሚዛመድ አሽከርካሪ የለም።", error: "ዝርዝሩ አይገኝም። ይድገሙ።", saving: "በማስቀመጥ ላይ…", unknown: "አልተመዘገበም" },
};

interface RosterDriver {
  id: string; full_name: string | null; phone: string | null; partner_name: string | null;
  plate_number: string | null; truck_id: string | null; driver_status: string | null;
  registered_at: string | null; active: boolean;
}
interface RosterPage { rows: RosterDriver[]; page: number; total: number }
const input = "mt-1 block min-h-11 w-full min-w-0 border px-2";
const action = "inline-flex min-h-11 items-center border px-3 font-semibold disabled:opacity-40";

export function AdminFleetDrivers() {
  const { language } = useLanguage();
  const labels = text[language] ?? text.en;
  const [params, setParams] = useSearchParams();
  const scope = params.get("scope") === "partner" ? "partner" : "hallo";
  const [filter, setFilter] = useState({ search: "", active: null as boolean | null, page: 1 });
  const [report, setReport] = useState<RosterPage>();
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [editing, setEditing] = useState<RosterDriver>();
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    let current = true;
    setLoadState("loading");
    supabase.rpc("admin_fleet_driver_roster_page", {
      p_scope: scope, p_search: filter.search, p_active: filter.active, p_page: filter.page,
    }).then(({ data, error }) => {
      if (!current) return;
      if (error) setLoadState("error");
      else { setReport(data as RosterPage); setLoadState("ready"); }
    }, () => { if (current) setLoadState("error"); });
    return () => { current = false; };
  }, [filter, scope, attempt]);

  function switchScope(next: string) {
    setFilter({ search: "", active: null, page: 1 });
    setEditing(undefined);
    setSaveError("");
    setParams({ scope: next });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || busy) return;
    setBusy(true);
    setSaveError("");
    const values = new FormData(event.currentTarget);
    try {
      const { error } = await supabase.rpc("admin_set_driver_operational_status", {
        p_driver_id: editing.id, p_active: !editing.active, p_expected_active: editing.active,
        p_reason: String(values.get("reason")).trim(),
      });
      if (error) { setSaveError(error.message); return; }
      setEditing(undefined);
      setAttempt((count) => count + 1);
    } catch { setSaveError(labels.error); } finally { setBusy(false); }
  }

  return <main className="mx-auto max-w-6xl min-w-0 space-y-4 p-4 sm:p-7">
    <header className="flex flex-wrap items-center justify-between gap-2"><h1 className="font-display text-3xl font-bold">{labels.title}</h1><Link className={action} to="/admin/fleet-vehicle-history">{labels.vehicles}</Link></header>
    <nav className="flex flex-wrap gap-2" aria-label={labels.title}>
      <button className={action} disabled={busy} aria-pressed={scope === "hallo"} onClick={() => switchScope("hallo")}>{labels.hallo}</button>
      <button className={action} disabled={busy} aria-pressed={scope === "partner"} onClick={() => switchScope("partner")}>{labels.partner}</button>
    </nav>
    <form key={scope} className="grid gap-3 border bg-white p-4 sm:grid-cols-3" onSubmit={(event) => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      const active = String(values.get("operational"));
      setFilter({ search: String(values.get("search")).trim(), active: active === "all" ? null : active === "active", page: 1 });
    }}>
      <label>{labels.query}<input name="search" maxLength={120} className={input} /></label>
      <label>{labels.filter}<select name="operational" className={input}><option value="all">{labels.all}</option><option value="active">{labels.active}</option><option value="inactive">{labels.inactive}</option></select></label>
      <button className={action + " self-end bg-asphalt text-white"}>{labels.find}</button>
    </form>
    {loadState === "loading" && <p role="status">{labels.loading}</p>}
    {loadState === "error" && <p role="alert">{labels.error}</p>}
    {loadState === "ready" && report && <>
      {!report.rows.length && <p>{labels.empty}</p>}
      <ul className="grid gap-3 md:grid-cols-2">{report.rows.map((driver) => <li key={driver.id} className="min-w-0 space-y-2 break-words border bg-white p-4">
        <h2 className="font-semibold">{driver.full_name || labels.unknown}</h2>
        <p>{[driver.phone, driver.plate_number, driver.partner_name].filter(Boolean).join(" · ")}</p>
        <p>{labels.filter}: <strong>{driver.active ? labels.active : labels.inactive}</strong></p>
        <p>{labels.approval}: {driver.driver_status || labels.unknown}</p>
        <p>{labels.registered}: {driver.registered_at ? new Intl.DateTimeFormat(language, { dateStyle: "medium", timeZone: "Africa/Addis_Ababa" }).format(new Date(driver.registered_at)) : labels.unknown}</p>
        <div className="flex flex-wrap gap-2">
          <Link className={action} to={"/admin/dispatch-history?driver=" + encodeURIComponent(driver.id)}>{labels.history}</Link>
          <Link className={action} to={"/admin/trip-finance?driver=" + encodeURIComponent(driver.id)}>{labels.finance}</Link>
          {driver.truck_id && <Link className={action} to={"/admin/trip-finance?truck=" + encodeURIComponent(driver.truck_id)}>{driver.plate_number || labels.finance}</Link>}
          <button className={action} disabled={busy} onClick={() => { setEditing(driver); setSaveError(""); }}>{labels.change}</button>
        </div>
        {editing?.id === driver.id && <form className="space-y-3 border p-3" onSubmit={(event) => void save(event)}>
          <strong>{driver.active ? labels.active + " → " + labels.inactive : labels.inactive + " → " + labels.active}</strong>
          <label className="block">{labels.reason}<input name="reason" className={input} required minLength={5} maxLength={500} disabled={busy} /></label>
          {saveError && <p role="alert">{saveError}</p>}
          <button className={action + " mr-2"} disabled={busy}>{busy ? labels.saving : labels.confirm}</button>
          <button type="button" className={action} disabled={busy} onClick={() => setEditing(undefined)}>{labels.cancel}</button>
        </form>}
      </li>)}</ul>
      <nav className="flex flex-wrap items-center gap-2" aria-label={labels.title}>
        <button className={action} disabled={report.page <= 1 || busy} onClick={() => { setEditing(undefined); setFilter({ ...filter, page: report.page - 1 }); }}>{labels.previous}</button>
        <span>{report.page} / {Math.max(1, Math.ceil(report.total / 50))} ({report.total})</span>
        <button className={action} disabled={report.page * 50 >= report.total || busy} onClick={() => { setEditing(undefined); setFilter({ ...filter, page: report.page + 1 }); }}>{labels.next}</button>
      </nav>
    </>}
  </main>;
}
