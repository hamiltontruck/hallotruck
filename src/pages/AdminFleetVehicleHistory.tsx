import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useLanguage } from "../i18n/LanguageProvider";
import { supabase } from "../services/supabase.client";

const labels = {
  en: { title: "Vehicle history", drivers: "Fleet drivers", search: "Plate or vehicle ID", go: "Search", registration: "Registered", trips: "Trip history", finance: "Trip finance", previous: "Previous", next: "Next", loading: "Loading…", error: "Vehicle history is unavailable.", empty: "No matching vehicles.", unknown: "Not recorded" },
  om: { title: "Seenaa konkolaataa", drivers: "Konkolaachiftoota", search: "Gabatee ykn ID konkolaataa", go: "Barbaadi", registration: "Galmaa'e", trips: "Seenaa imalaa", finance: "Maallaqa imalaa", previous: "Duraa", next: "Itti aanu", loading: "Fe'amaa jira…", error: "Seenaan konkolaataa hin argamne.", empty: "Konkolaataan walsimu hin jiru.", unknown: "Hin galmoofne" },
  am: { title: "የተሽከርካሪ ታሪክ", drivers: "አሽከርካሪዎች", search: "ታርጋ ወይም የተሽከርካሪ መለያ", go: "ፈልግ", registration: "የተመዘገበበት", trips: "የጉዞ ታሪክ", finance: "የጉዞ ፋይናንስ", previous: "ቀዳሚ", next: "ቀጣይ", loading: "በመጫን ላይ…", error: "የተሽከርካሪ ታሪክ አይገኝም።", empty: "የሚዛመድ ተሽከርካሪ የለም።", unknown: "አልተመዘገበም" },
};
interface Vehicle { id: string; plate_number: string; status: string; driver_name: string | null; partner_name: string | null; registered_at: string | null }
interface Result { rows: Vehicle[]; page: number; total: number }
const action = "inline-flex min-h-11 items-center border px-3 font-semibold disabled:opacity-40";

export function AdminFleetVehicleHistory() {
  const { language } = useLanguage();
  const copy = labels[language] ?? labels.en;
  const [filter, setFilter] = useState({ plate: "", page: 1 });
  const [result, setResult] = useState<Result>();
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => {
    let current = true;
    setStatus("loading");
    supabase.rpc("admin_vehicle_history_page", { p_plate: filter.plate, p_page: filter.page })
      .then(({ data, error }) => {
        if (!current) return;
        if (error) setStatus("error");
        else { setResult(data as Result); setStatus("ready"); }
      }, () => { if (current) setStatus("error"); });
    return () => { current = false; };
  }, [filter]);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFilter({ plate: String(new FormData(event.currentTarget).get("plate")).trim(), page: 1 });
  }

  return <main className="mx-auto max-w-6xl min-w-0 space-y-4 p-4 sm:p-7">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h1 className="font-display text-3xl font-bold">{copy.title}</h1>
      <Link className={action} to="/admin/fleet-drivers">{copy.drivers}</Link>
    </header>
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3 border bg-white p-4">
      <label className="min-w-0 grow">{copy.search}<input name="plate" className="mt-1 block min-h-11 w-full min-w-0 border px-2" maxLength={120} /></label>
      <button className={action + " bg-asphalt text-white"}>{copy.go}</button>
    </form>
    {status === "loading" && <p role="status">{copy.loading}</p>}
    {status === "error" && <p role="alert">{copy.error}</p>}
    {status === "ready" && result && <>
      {!result.rows.length && <p>{copy.empty}</p>}
      <ul className="grid gap-3 md:grid-cols-2">{result.rows.map((vehicle) => <li className="min-w-0 space-y-2 break-words border bg-white p-4" key={vehicle.id}>
        <h2 className="font-semibold">{vehicle.plate_number}</h2>
        <p>{[vehicle.status, vehicle.driver_name, vehicle.partner_name].filter(Boolean).join(" · ")}</p>
        <p>{copy.registration}: {vehicle.registered_at ? new Intl.DateTimeFormat(language, { timeZone: "Africa/Addis_Ababa", dateStyle: "medium" }).format(new Date(vehicle.registered_at)) : copy.unknown}</p>
        <div className="flex flex-wrap gap-2">
          <Link className={action} to={"/admin/dispatch-history?truck=" + encodeURIComponent(vehicle.id)}>{copy.trips}</Link>
          <Link className={action} to={"/admin/trip-finance?truck=" + encodeURIComponent(vehicle.id)}>{copy.finance}</Link>
        </div>
      </li>)}</ul>
      <nav className="flex flex-wrap items-center gap-2" aria-label={copy.title}>
        <button className={action} disabled={result.page <= 1} onClick={() => setFilter({ ...filter, page: result.page - 1 })}>{copy.previous}</button>
        <span>{result.page} / {Math.max(1, Math.ceil(result.total / 50))} ({result.total})</span>
        <button className={action} disabled={result.page * 50 >= result.total} onClick={() => setFilter({ ...filter, page: result.page + 1 })}>{copy.next}</button>
      </nav>
    </>}
  </main>;
}
