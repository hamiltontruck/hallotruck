import { lazy, Suspense, useEffect, useState } from "react";
import {
  ArrowUpRight,
  Menu,
  X,
  ArrowRight,
  Search,
  ChevronsRight,
  Route,
  ShieldCheck,
  LogIn,
  LayoutDashboard,
} from "lucide-react";
import { links, type T } from "./ui";
import { Fleet, NetworkView } from "./Fleet";
const Customer = lazy(() => import("./Customer"));
const languages = ["EN", "OR", "AM"];
export function Site() {
  const [lang, setLang] = useState(() =>
    Math.max(0, languages.indexOf(localStorage.getItem("hallo-lang") || "")),
  );
  const t: T = (...s) => s[lang];
  const [hash, setHash] = useState(location.hash);
  const [open, toggle] = useState(false);
  useEffect(() => {
    document.documentElement.lang = languages[lang].toLowerCase();
    localStorage.setItem("hallo-lang", languages[lang]);
  }, [lang]);
  useEffect(() => {
    function change() {
      setHash(location.hash);
      toggle(false);
      window.scrollTo(0, 0);
    }
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  const [page, id] = hash.slice(1).split("/");
  const nav = links(t);
  const services = t("Services", "Tajaajiloota", "አገልግሎቶች"),
    about = t("Company", "Waaʼee keenya", "ስለ እኛ"),
    login = t("Sign in", "Seeni", "ይግቡ");
  const home = !page || ["services", "company", "fleet"].includes(page);
  useEffect(() => {
    if (home && page) document.getElementById(page)?.scrollIntoView();
  }, [page, home]);
  const brand = (
    <a className="brand" href="#">
      <ChevronsRight aria-hidden="true" />
      HALLO
    </a>
  );
  return (
    <div className="site">
      <header>
        <div className="wrap bar">
          {brand}
          <nav
            id="site-navigation"
            aria-label={t("Primary navigation", "Qajeelcha ijoo", "ዋና አሰሳ")}
            className={open ? "expanded" : ""}
            onClick={() => toggle(false)}
          >
            <a href="#services">{services}</a>
            <a href="#fleet">{t("Fleet", "Konkolaataa", "መኪናዎች")}</a>
            <a href="#company">{about}</a>
            <a href="#track">{nav[2][1]}</a>
            <a href="#support">{nav[7][1]}</a>
          </nav>
          <select
            aria-label="Language"
            value={languages[lang]}
            onChange={(e) => setLang(e.target.selectedIndex)}
          >
            {languages.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
          <a className="sign" href="#dashboard">
            {home ? (
              <LogIn aria-hidden="true" />
            ) : (
              <LayoutDashboard aria-hidden="true" />
            )}
            {home ? login : nav[0][1]}
          </a>
          <button
            className="hallo-menu"
            aria-label="Menu"
            aria-expanded={open}
            aria-controls="site-navigation"
            onClick={() => toggle(!open)}
          >
            {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          </button>
        </div>
      </header>
      {home ? (
        <main>
          <section className="hero">
            <div className="wrap split">
              <div>
                <small>
                  HALLO /{" "}
                  {t("Freight logistics", "Geejjiba feʼumsaa", "የጭነት መጓጓዣ")}
                </small>
                <h1>
                  {t("Your freight,", "Feʼumsa kee", "ጭነትዎን")}{" "}
                  <em>{t("in motion.", "sochoosi.", "ያጓጉዙ።")}</em>
                </h1>
                <p>
                  {t(
                    "Choose a truck, check your price and follow your shipment across Ethiopia.",
                    "Konkolaataa filadhu, gatii mirkaneessi, feʼumsa kee Itoophiyaa keessatti hordofi.",
                    "መኪና ይምረጡ፣ ዋጋ ያረጋግጡ እና በኢትዮጵያ ውስጥ ጭነትዎን ይከታተሉ።",
                  )}
                </p>
                <div className="row">
                  <a className="primary" href="#book">
                    {nav[1][1]} <ArrowRight aria-hidden="true" />
                  </a>
                  <a href="#quote">
                    {nav[3][1]} <ArrowUpRight aria-hidden="true" />
                  </a>
                </div>
              </div>
            </div>
          </section>
          <div className="wrap">
            <form
              className="tracker card"
              onSubmit={(e) => {
                e.preventDefault();
                location.hash =
                  "track/" +
                  encodeURIComponent(
                    String(new FormData(e.currentTarget).get("code")).trim(),
                  );
              }}
            >
              <strong>
                <Search aria-hidden="true" />
                {nav[2][1]}
              </strong>
              <input
                name="code"
                aria-label={t(
                  "Tracking ID",
                  "Lakkoofsa hordoffii",
                  "የመከታተያ ቁጥር",
                )}
                required
                pattern=".*\S.*"
                placeholder={t(
                  "Tracking ID",
                  "Lakkoofsa hordoffii",
                  "የመከታተያ ቁጥር",
                )}
              />
              <button>
                {t("Track", "Hordofi", "ይከታተሉ")}{" "}
                <ArrowRight aria-hidden="true" />
              </button>
            </form>
            <section id="services">
              <small>
                {t("Shipper tools", "Meeshaalee ergitootaa", "የላኪ መሣሪያዎች")}
              </small>
              <h2>{services}</h2>
              <div className="grid">
                {nav.slice(1, 4).map(([key, title, Icon], i) => (
                  <a className="card service" key={key} href={"#" + key}>
                    <Icon aria-hidden="true" />
                    <h3>
                      {title} <ArrowUpRight aria-hidden="true" />
                    </h3>
                    {
                      [
                        t(
                          "Select a truck for today.",
                          "Harʼaaf konkolaataa filadhu.",
                          "ለዛሬ መኪና ይምረጡ።",
                        ),
                        t(
                          "See the route and last GPS update.",
                          "Karaa fi GPS isa dhumaa ilaali.",
                          "መንገድና የመጨረሻ GPS ይመልከቱ።",
                        ),
                        t(
                          "Get a quote by route and load.",
                          "Gatii karaa fi feʼumsaan argadhu.",
                          "በመንገድና በጭነት ዋጋ ያግኙ።",
                        ),
                      ][i]
                    }
                  </a>
                ))}
              </div>
            </section>
            <NetworkView t={t} />
            <Fleet t={t} />
            <section id="company" className="card split">
              <div>
                <small>HALLO / {about}</small>
                <h2>HALLO Logistics</h2>
                <div className="company-icons" aria-hidden="true">
                  <Route />
                  <ShieldCheck />
                </div>
              </div>
              <p>
                {t(
                  "We connect shippers with truck drivers in Ethiopia. Manage bookings, shipment updates and receipts from one customer account.",
                  "Itoophiyaa keessatti ergitoota fi konkolaachistoota wal qunnamsiisna. Ajaja, odeeffannoo feʼumsaa fi nagahee bakka tokkotti bulchi.",
                  "በኢትዮጵያ ውስጥ ጭነት ላኪዎችን ከአሽከርካሪዎች ጋር እናገናኛለን። ትዕዛዞችን፣ የጭነት መረጃና ደረሰኞችን በአንድ መለያ ያስተዳድሩ።",
                )}
              </p>
            </section>
          </div>
          <footer>
            <div className="wrap row footnav">
              {nav.slice(1, 5).map(([k, name, I]) => (
                <a key={k} href={"#" + k}>
                  <I aria-hidden="true" />
                  {name}
                </a>
              ))}
            </div>
            <div className="wrap row hallo-portal-links">
              {brand}
              <a href="#dashboard">{nav[0][1]}</a>
              <a href="#support">{nav[7][1]}</a>
              <a href="https://hamiltontruck.github.io/hallotruck/driver-mobile/">
                {t("Drivers", "Konkolaachistoota", "አሽከርካሪዎች")}
              </a>
              <a href="https://hamiltontruck.github.io/hallotruck/#/partner/login">
                {t("Partners", "Michoota", "አጋሮች")}
              </a>
            </div>
          </footer>
        </main>
      ) : (
        <Suspense fallback="…">
          <Customer t={t} page={page} code={id || ""} />
        </Suspense>
      )}
    </div>
  );
}
