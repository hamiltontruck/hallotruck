import { useState } from "react";
import { Phone, Mail, Headphones } from "lucide-react";
import { links, type T } from "./ui";
export function Support({ t }: { t: T }) {
  const [q, set] = useState("");
  const nav = links(t);
  const topics = [
    [
      nav[1],
      t(
        "Choose pickup and destination from search, select a truck and review the price before confirming. Same-day service uses Addis Ababa time.",
        "Kaʼumsaa fi gaʼumsa barbaadi, konkolaataa filadhu, gatii mirkaneessi. Saʼaatiin Finfinnee hojii irra oola.",
        "መነሻና መድረሻ ይምረጡ፣ መኪና ይምረጡና ዋጋ ያረጋግጡ። የዛሬ አገልግሎት በአዲስ አበባ ሰዓት ነው።",
      ),
    ],
    [
      nav[2],
      t(
        "Sign in with the booking account. Check the GPS timestamp before relying on a position.",
        "Herrega ajajaatiin seeni. Yeroo GPS ilaali.",
        "በትዕዛዙ መለያ ይግቡ። የGPS ሰዓት ያረጋግጡ።",
      ),
    ],
    [
      nav[5],
      t(
        "Open a payment to find its receipt. If a receipt is missing, contact HALLO with the tracking ID.",
        "Nagahee argachuuf kaffaltii bani. Yoo hin jirre lakkoofsa hordoffiitiin HALLO qunnami.",
        "ደረሰኝ ለማግኘት ክፍያ ይክፈቱ። ከጠፋ በመከታተያ መለያ HALLOን ያነጋግሩ።",
      ),
    ],
    [
      nav[8],
      t(
        "Use your profile to update your name, phone number and address. Never share passwords or verification codes.",
        "Maqaa, bilbilaa fi teessoo kee haaromsi. Jecha darbii hin qoodin.",
        "ስም፣ ስልክና አድራሻ በመገለጫዎ ይቀይሩ። የይለፍ ቃል አያጋሩ።",
      ),
    ],
  ] as const;
  const matches = topics.filter(([[, title], body]) =>
    (title + body).toLowerCase().includes(q.trim().toLowerCase()),
  );
  return (
    <main className="wrap help">
      <section className="banner">
        <Headphones />
        <h1>{nav[7][1]}</h1>
        <input
          type="search"
          value={q}
          onChange={(e) => set(e.target.value)}
          placeholder={t(
            "Search help topics",
            "Gargaarsa barbaadi",
            "እገዛ ይፈልጉ",
          )}
        />
      </section>
      <div className="tower">
        <section className="card">
          {matches.length
            ? matches.map(([[key, title, I], text]) => (
                <details key={key}>
                  <summary>
                    <I /> {title}
                  </summary>
                  <p>{text}</p>
                  <a href={"#" + key}>{title} →</a>
                </details>
              ))
            : t("No topics found", "Hin argamne", "አልተገኘም")}
        </section>
        <section className="card stack">
          <h3>{t("Contact HALLO", "HALLO qunnami", "HALLOን ያነጋግሩ")}</h3>
          {["+251911250413", "+251911250415", "adilabdu52@gmail.com"].map(
            (s) => (
              <a key={s} href={(s.includes("@") ? "mailto:" : "tel:") + s}>
                {s.includes("@") ? <Mail /> : <Phone />}
                {s}
              </a>
            ),
          )}
        </section>
      </div>
    </main>
  );
}
