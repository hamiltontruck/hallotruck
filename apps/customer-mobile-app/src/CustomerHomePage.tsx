import { useEffect, useState, type ReactNode } from "react";
import { loadCustomerMobileData, formatOrderStatus, type CustomerMobileOrder } from "./customer-data.service";
import { customerTruckByKey } from "./customer-vehicle-catalog";
import { useCustomerLanguage, CustomerLanguageSwitcher } from "./customer-language";
import { getCustomerFinalCopy } from "./customer-final-copy";

import { Truck, ArrowRight, Navigation, ClipboardList, Wallet, MapPin, Headphones, ArrowUpRight } from "lucide-react";
import { customerHomeCopy } from "./customer-home-copy";

function ActionIcon({ children }: { children: ReactNode }) {
  return <span className="customer-final-action-icon" aria-hidden="true">{children}</span>;
}

function RecentOrder({ order, onOpen }: { order: CustomerMobileOrder; onOpen: () => void }) {
  return (
    <button type="button" className="customer-final-recent-order" onClick={onOpen}>
      <span className="customer-final-order-dot" data-status={order.status || "pending"} />
      <span className="customer-final-recent-copy">
        <strong>{order.tracking_id || order.id}</strong>
        <small>{order.pickup_address || "—"} → {order.dropoff_address || "—"}</small>
        <small>{order.created_at ? new Date(order.created_at).toLocaleDateString() : "—"}</small>
      </span>
      <b className="customer-final-status-pill" data-status={order.status || "pending"}>{formatOrderStatus(order.status)}</b>
    </button>
  );
}

export function CustomerHomePage({
  userId,
  fullName,
  onBook,
  onOrders,
  onTrack,
  onPayments,
  onSaved,
  onSupport,
  onOrder,
}: {
  userId: string;
  fullName: string;
  onBook: () => void;
  onOrders: () => void;
  onTrack: (orderId?: string) => void;
  onPayments: () => void;
  onSaved: () => void;
  onSupport: () => void;
  onOrder: (orderId: string) => void;
}) {
  const { language } = useCustomerLanguage();
  const c = getCustomerFinalCopy(language);
  const [orders, setOrders] = useState<CustomerMobileOrder[]>([]);
  const h = customerHomeCopy[language];
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const truckImage = customerTruckByKey("dry-cargo").image;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(false);
    setOrders([]);
    void loadCustomerMobileData(userId)
      .then((data) => { if (active) setOrders(data.orders); })
      .catch(() => { if (active) setError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId, retry]);

  const firstName = fullName.trim().split(/\s+/)[0] || "Customer";

  const currentOrder = ["in_transit", "accepted", "placed"].flatMap(status => orders.filter(order => order.status === status))[0];

  return (
    <main className="customer-final-page customer-final-home">
      <header className="customer-final-home-header">
        <div>
          <span className="customer-home-eyebrow">HALLO <b>SMART LOGISTICS</b></span>
          <h1>{c.greeting}, {firstName} <span aria-hidden="true">👋</span></h1>
          <p>{c.homeQuestion}</p>
        </div>
        <CustomerLanguageSwitcher compact />
      </header>

      <button className="customer-final-book-hero" type="button" onClick={onBook} aria-label={c.bookTruck}>
        <span className="customer-home-hero-copy"><small>{h.brand}</small><strong>{h.hero}</strong><span>{h.description}</span><b>{c.bookTruck}<ArrowRight size={18}/></b></span>
        <span className="customer-home-hero-art" aria-hidden="true">{truckImage ? <img src={truckImage} alt=""/> : <Truck size={92} strokeWidth={1.2}/>}</span>
      </button>

      {!loading && !error && currentOrder && <section className="customer-home-current" aria-labelledby="customer-home-current-title">
        <header><h2 id="customer-home-current-title">{h.current}</h2><span><span aria-hidden="true"/>{h.statuses[currentOrder.status as keyof typeof h.statuses]}</span></header>
        <strong className="customer-home-current-id">{currentOrder.tracking_id || currentOrder.id}</strong>
        <div className="customer-home-route"><MapPin size={18} aria-hidden="true"/><div><span>{currentOrder.pickup_address || "—"}</span><span>{currentOrder.dropoff_address || "—"}</span></div></div>
        <footer><button type="button" onClick={() => onOrder(currentOrder.id)}>{h.details}<ArrowUpRight size={15}/></button><button className="customer-home-track" type="button" onClick={() => onTrack(currentOrder.id)}><Navigation size={16}/>{h.track}</button></footer>
      </section>}

      <section className="customer-home-tools" aria-labelledby="customer-home-tools-title">
        <h2 id="customer-home-tools-title">{h.shortcuts}</h2><p>{h.tools}</p>
        <div className="customer-final-quick-grid">
          <button type="button" onClick={() => onTrack(currentOrder?.id)}><ActionIcon><Navigation size={23}/></ActionIcon><span>{c.trackOrder}</span><ArrowUpRight size={16} aria-hidden="true"/></button>
          <button type="button" onClick={onOrders}><ActionIcon><ClipboardList size={23}/></ActionIcon><span>{c.myOrders}</span><ArrowUpRight size={16} aria-hidden="true"/></button>
          <button type="button" onClick={onPayments}><ActionIcon><Wallet size={23}/></ActionIcon><span>{c.payments}</span><ArrowUpRight size={16} aria-hidden="true"/></button>
          <button type="button" onClick={onSaved}><ActionIcon><MapPin size={23}/></ActionIcon><span>{c.savedLocations}</span><ArrowUpRight size={16} aria-hidden="true"/></button>
        </div>
      </section>

      <section className="customer-final-recent">
        <header><h2>{c.recentOrders}</h2><button type="button" onClick={onOrders}>{c.viewAll}</button></header>
        {loading ? (
          <div className="customer-final-state compact" role="status">{c.loading}</div>
        ) : error ? (<div className="customer-final-state compact customer-home-error" role="alert"><span>{h.error}</span><button type="button" onClick={() => setRetry(value => value + 1)}>{c.retry}</button></div>) : orders.length ? (
          <div className="customer-final-recent-list">{orders.slice(0, 3).map((order) => <RecentOrder key={order.id} order={order} onOpen={() => onOrder(order.id)} />)}</div>
        ) : (
          <div className="customer-final-state compact"><strong>{c.noRecentOrders}</strong><span>{c.startFirstBooking}</span><button type="button" onClick={onBook}>{c.bookTruck}</button></div>
        )}
      </section>
      <button type="button" className="customer-home-support" onClick={onSupport}><Headphones size={24} aria-hidden="true"/><span><strong>{h.support}</strong><small>{h.supportText}</small></span><ArrowUpRight size={20} aria-hidden="true"/></button>
    </main>
  );
}
