import { Estimate } from "./Estimate";
import { Support } from "./Support";
import { Timeline, Monitor, Analytics, Orders, status } from "./Operations";
import { useState, useEffect, type FormEvent } from "react";
import { LogOut, ArrowRight, RefreshCw } from "lucide-react";
import { configured, db, load, verify, type Account, type Order } from "./api";
import { links, type T } from "./ui";
import { Booking, Track } from "./Freight";
type Props = { t: T; page: string; code: string };
export default function Customer(props: Props) {
  const { t, page } = props;
  const [uid, user] = useState<string | null | undefined>(
    configured ? undefined : null,
  );
  useEffect(() => {
    if (!configured) return;
    const { data } = db.auth.onAuthStateChange((_, s) =>
      user(s?.user.id ?? null),
    );
    return () => data.subscription.unsubscribe();
  }, []);
  if (page === "support") return <Support t={t} />;
  if (uid === undefined)
    return (
      <div className="pending" role="status">
        <progress /> {t("Loading…", "Feʼamaa jira…", "በመጫን ላይ…")}
      </div>
    );
  return uid ? <Workspace key={uid} {...props} uid={uid} /> : <Auth t={t} />;
}
function Auth({ t }: { t: T }) {
  const [register, mode] = useState(false),
    [busy, setBusy] = useState(false),
    [msg, message] = useState("");
  const login = t("Sign in", "Seeni", "ይግቡ"),
    signup = t("Create account", "Galmaaʼi", "ይመዝገቡ");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !configured) return;
    setBusy(true);
    message("");
    const f = new FormData(e.currentTarget),
      email = String(f.get("email")).trim(),
      password = String(f.get("password"));
    try {
      const { error } = register
        ? await db.auth.signUp({
            email,
            password,
            options: {
              data: {
                role: "customer",
                full_name: String(f.get("name")).trim(),
                phone: String(f.get("phone")).replace(/^0/, "+251"),
              },
            },
          })
        : await db.auth.signInWithPassword({ email, password });
      if (error) throw error;
      if (register) {
        mode(false);
        message(
          t(
            "Check your email to confirm.",
            "Imeelii kee mirkaneessi.",
            "ኢሜይልዎን ያረጋግጡ።",
          ),
        );
      }
    } catch {
      message(
        t(
          "Check your details and retry.",
          "Odeeffannoo kee ilaaliitii irra deebiʼi.",
          "መረጃዎን ያረጋግጡና እንደገና ይሞክሩ።",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="wrap identity">
      <div className="brandscape">
        <small>HALLO / LOGISTICS</small>
        <h2>
          {t(
            "Your freight, in motion.",
            "Feʼumsa kee sochoosi.",
            "ጭነትዎን ያጓጉዙ።",
          )}
        </h2>
      </div>
      <section className="panel card">
        <small>HALLO / {t("Customer", "Maamila", "ደንበኛ")}</small>
        <h1>{register ? signup : login}</h1>
        <form className="stack" onSubmit={submit}>
          {register && (
            <>
              <label>
                {t("Full name", "Maqaa guutuu", "ሙሉ ስም")}
                <input name="name" minLength={2} required />
              </label>
              <label>
                {t("Phone", "Bilbila", "ስልክ")}
                <input
                  type="tel"
                  name="phone"
                  placeholder="+2519…"
                  pattern="(09|[+]2519)[0-9]{8}"
                  required
                />
              </label>
            </>
          )}
          <label>
            {t("Email", "Imeelii", "ኢሜይል")}
            <input type="email" name="email" required />
          </label>
          <label>
            {t("Password", "Jecha darbii", "የይለፍ ቃል")}
            <input
              type="password"
              name="password"
              minLength={register ? 8 : 1}
              required
            />
          </label>
          {!configured && (
            <aside>
              {t(
                "Sign-in is unavailable. Supabase is not configured.",
                "Supabase hin qindaaʼamne. Seenuun hin dandaʼamu.",
                "Supabase አልተዋቀረም። መግባት አይቻልም።",
              )}
            </aside>
          )}
          <div role="status">{msg}</div>
          <button disabled={busy || !configured}>
            {register ? signup : login}
            <ArrowRight />
          </button>
          <button
            className="muted"
            type="button"
            disabled={busy}
            onClick={() => {
              mode(!register);
              message("");
            }}
          >
            {register ? login : signup}
          </button>
        </form>
      </section>
    </main>
  );
}
function Workspace({ uid, page, code, t }: Props & { uid: string }) {
  const [data, set] = useState<Account>(),
    [fail, error] = useState(false),
    [rev, refresh] = useState(0);
  const reload = () => refresh((n) => n + 1);
  useEffect(() => {
    let current = true;
    error(false);
    set(undefined);
    load(uid)
      .then((d) => {
        if (current) set(d);
      })
      .catch(() => {
        if (current) error(true);
      });
    return () => {
      current = false;
    };
  }, [uid, rev]);
  const nav = links(t);
  const link = ([key, title, Icon]: ReturnType<typeof links>[number]) => (
    <a
      key={key}
      href={"#" + key}
      aria-current={key === page ? "page" : undefined}
    >
      <Icon />
      {title}
    </a>
  );
  return (
    <main className="wrap workspace">
      <div className="sidebar">
        <small>HALLO / {t("Workspace", "Hojii", "የሥራ ቦታ")}</small>
        {nav.map(link)}
        <button onClick={() => db.auth.signOut({ scope: "local" })}>
          <LogOut />
          {t("Sign out", "Baʼi", "ይውጡ")}
        </button>
      </div>
      <section>
        <div className="spread tools">
          <h1>{nav.find((n) => n[0] === page)?.[1] || nav[0][1]}</h1>
          <button aria-label="Refresh" onClick={reload}>
            <RefreshCw />
          </button>
        </div>
        {fail ? (
          <aside>
            {t(
              "Unable to verify or load your customer account.",
              "Herrega maamilaa mirkaneessuun hin dandaʼamne.",
              "የደንበኛ መለያዎን ማረጋገጥ አልተቻለም።",
            )}
          </aside>
        ) : data ? (
          <Content key={page + code} {...{ data, t, page, code, reload }} />
        ) : (
          <div className="pending" role="status">
            <progress /> {t("Loading…", "Feʼamaa jira…", "በመጫን ላይ…")}
          </div>
        )}
      </section>
      <div className="bottom">{[0, 4, 1, 2, 8].map((i) => link(nav[i]))}</div>
    </main>
  );
}
function Inbox({ uid, t }: { uid: string; t: T }) {
  const [unread, filter] = useState(false);
  const [rows, set] = useState<
      {
        id: string;
        title: string;
        body: string;
        created_at: string;
        read_at: string | null;
      }[]
    >(),
    [bad, fail] = useState(false);
  useEffect(() => {
    let active = true;
    const fetchInbox = () =>
      db
        .from("notifications")
        .select("id,user_id,title,body,created_at,read_at")
        .eq("user_id", uid)
        .order("created_at", { ascending: false })
        .then(({ data, error }) => {
          if (active) {
            if (error || data.some((n) => n.user_id !== uid)) fail(true);
            else {
              fail(false);
              set(data);
            }
          }
        });
    void fetchInbox();
    const timer = setInterval(() => void fetchInbox(), 60000);
    return () => {
      clearInterval(timer);
      active = false;
    };
  }, [uid]);
  return (
    <div className="card">
      <div className="choices">
        <button aria-pressed={!unread} onClick={() => filter(false)}>
          {t("All", "Hunda", "ሁሉም")}
        </button>
        <button aria-pressed={unread} onClick={() => filter(true)}>
          {t("Unread", "Kan hin dubbifamne", "ያልተነበበ")}{" "}
          {rows?.filter((n) => !n.read_at).length}
        </button>
      </div>
      {bad
        ? t("Inbox unavailable", "Hin argamne", "አልተገኘም")
        : !rows
          ? "…"
          : !rows.some((n) => !unread || !n.read_at)
            ? t("No notifications", "Beeksisni hin jiru", "ማሳወቂያ የለም")
            : rows
                .filter((n) => !unread || !n.read_at)
                .map((n) => (
                  <article className={n.read_at ? "" : "fresh"} key={n.id}>
                    <small>{n.created_at.slice(0, 10)}</small>
                    <h3>{n.title}</h3>
                    <p>{n.body}</p>
                  </article>
                ))}
    </div>
  );
}
function Content({
  data,
  t,
  page,
  code,
  reload,
}: Props & { data: Account; reload: () => void }) {
  const { orders, payments, profile } = data;
  const [distance, manual] = useState(!import.meta.env.VITE_MAPTILER_KEY);
  const [failed, fail] = useState(false);
  const [receiptOnly, filterReceipt] = useState(false);
  const nav = links(t),
    empty = t("No records", "Galmeen hin jiru", "መረጃ የለም");
  const selected = orders.find((o) =>
    [o.tracking_id, o.id].some((s) => s && encodeURIComponent(s) === code),
  );
  const active = orders.filter((o) =>
    ["assigned", "accepted", "in_transit"].includes(o.status),
  );
  const list = (items: Order[]) =>
    items.length
      ? items.map((o) => (
          <a
            className="entry"
            href={"#orders/" + encodeURIComponent(o.id)}
            key={o.id}
          >
            <span>
              {o.pickup_address} → {o.dropoff_address}
              <br />
              <small>
                {o.tracking_id} · {o.created_at?.slice(0, 10)}
              </small>
            </span>
            <b>{status(o.status, t)}</b>
          </a>
        ))
      : empty;
  const summary = (items: typeof payments) => {
    const totals = new Map<string, number>();
    for (const payment of items) {
      if (
        !payment.event ||
        payment.amount_etb == null ||
        !Number.isFinite(Number(payment.amount_etb))
      )
        continue;
      totals.set(
        payment.event,
        (totals.get(payment.event) ?? 0) + Number(payment.amount_etb),
      );
    }
    return (
      <div className="row">
        {Array.from(totals, ([event, total]) => (
          <strong key={event}>
            {status(event, t)} ·{" "}
            {total.toLocaleString(undefined, { maximumFractionDigits: 2 })} ETB
          </strong>
        ))}
      </div>
    );
  };
  const events = (id?: string) =>
    payments
      .filter(
        (p) => (!id || p.order_id === id) && (!receiptOnly || p.receipt_path),
      )
      .map((p) => (
        <div className="entry" key={p.id}>
          <span>
            {orders.find((o) => o.id === p.order_id)?.tracking_id} ·{" "}
            {p.provider} · {status(p.event, t)}
            <br />
            {p.created_at?.slice(0, 10)} · {p.amount_etb} ETB
          </span>
          {p.receipt_path && (
            <button
              onClick={async () => {
                try {
                  await verify(profile.id);
                  const { data, error } = await db.storage
                    .from("payment-receipts")
                    .createSignedUrl(p.receipt_path, 300);
                  if (error) throw error;
                  location.assign(data.signedUrl);
                } catch {
                  fail(true);
                }
              }}
            >
              {t("Receipt", "Nagahee", "ደረሰኝ")}
            </button>
          )}
        </div>
      ));
  const warning = failed && (
    <aside>
      {t("Request failed", "Gaaffiin hin milkoofne", "ጥያቄው አልተሳካም")}
    </aside>
  );
  if (page === "quote")
    return (
      <>
        <div className="choices">
          <button aria-pressed={!distance} onClick={() => manual(false)}>
            {t("By route", "Karaan", "በመንገድ")}
          </button>
          <button aria-pressed={distance} onClick={() => manual(true)}>
            {t("By distance", "Fageenyaan", "በርቀት")}
          </button>
        </div>
        {distance ? (
          <Estimate uid={profile.id} t={t} />
        ) : (
          <Booking {...{ t, profile, reload, code, book: false }} />
        )}
      </>
    );
  if (page === "book")
    return <Booking {...{ t, profile, reload, code, book: true }} />;
  if (page === "track")
    return code ? (
      selected ? (
        <Track t={t} order={selected} />
      ) : (
        <aside>{empty}</aside>
      )
    ) : (
      <Monitor t={t} orders={active} />
    );
  if (page === "orders" && code)
    return selected ? (
      <div className="card">
        {warning}
        <h2>{selected.tracking_id}</h2>
        {list([selected])}
        <Timeline t={t} value={selected.status} />
        <p>
          {selected.vehicle_type} · {selected.service_date} ·{" "}
          {selected.distance_km} km
        </p>
        <p>{selected.cargo_description}</p>
        <p>
          {selected.price_etb} ETB · {status(selected.payment_status, t)}
        </p>
        <a
          className="primary"
          href={"#track/" + encodeURIComponent(selected.id)}
        >
          {nav[2][1]}
        </a>
        {events(selected.id)}
      </div>
    ) : (
      <aside>{empty}</aside>
    );
  if (page === "orders") return <Orders orders={orders} t={t} />;
  if (page === "payments")
    return (
      <div className="card">
        {warning}
        {summary(payments)}
        <div className="choices">
          <button
            aria-pressed={!receiptOnly}
            onClick={() => filterReceipt(false)}
          >
            {t("All payments", "Kaffaltii hunda", "ሁሉም ክፍያዎች")}
          </button>
          <button
            aria-pressed={receiptOnly}
            onClick={() => filterReceipt(true)}
          >
            {t("Receipts", "Nagahee", "ደረሰኞች")}
          </button>
        </div>
        {events().length ? events() : empty}
      </div>
    );
  if (page === "alerts") return <Inbox uid={profile.id} t={t} />;
  if (page === "profile")
    return (
      <form
        className="card stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          try {
            await verify(profile.id);
            await db
              .rpc("customer_update_profile", {
                p_full_name: f.get("name"),
                p_phone: f.get("phone"),
                p_email: profile.email,
                p_home_address: f.get("address"),
                p_customer_type: profile.customer_type,
                p_company_name: profile.company_name,
              })
              .throwOnError();
            reload();
          } catch {
            fail(true);
          }
        }}
      >
        {warning}
        <div className="welcome">
          <h2>{profile.full_name}</h2>
          {profile.email}
        </div>
        <label>
          {t("Name", "Maqaa", "ስም")}
          <input required name="name" defaultValue={profile.full_name} />
        </label>
        <label>
          {t("Phone", "Bilbila", "ስልክ")}
          <input
            required
            name="phone"
            pattern="(09|[+]2519)[0-9]{8}"
            defaultValue={profile.phone}
          />
        </label>
        <label>
          {t("Address", "Teessoo", "አድራሻ")}
          <input name="address" defaultValue={profile.home_address} />
        </label>
        <button>{t("Save", "Olkaaʼi", "ያስቀምጡ")}</button>
      </form>
    );
  const live = t("Active shipments", "Feʼumsa sochii irra jiru", "በጉዞ ላይ");
  return (
    <div className="stack">
      <div className="welcome">
        <h2>{profile.full_name}</h2>
        <a href="#alerts">{nav[6][1]} →</a>
      </div>
      <div className="grid metrics">
        {[
          [nav[4][1], orders.length],
          [live, active.length],
          [
            t("Delivered", "Gaʼe", "ደርሷል"),
            orders.filter((o) => o.status === "delivered").length,
          ],
        ].map(([label, n]) => (
          <div className="card" key={label}>
            {label}
            <h2>{n}</h2>
          </div>
        ))}
      </div>
      <div className="row actions">
        {nav.slice(1, 4).map(([key, title, I]) => (
          <a key={key} href={"#" + key} className="primary">
            <I />
            {title}
          </a>
        ))}
      </div>
      <div className="tower">
        <Monitor t={t} orders={active} />
        <Analytics t={t} orders={orders} />
      </div>
      <div className="tower">
        <div className="card">
          <h3>{t("Recent orders", "Ajajawwan dhihoo", "የቅርብ ትዕዛዞች")}</h3>
          {list(orders.slice(0, 4))}
        </div>
        <div className="card">
          <h3>{nav[5][1]}</h3>
          {warning}
          {summary(payments)}
          {payments.length ? events().slice(0, 3) : empty}
        </div>
      </div>
    </div>
  );
}
