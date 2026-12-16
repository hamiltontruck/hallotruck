import { AdminOrderSchedule } from "../components/admin/AdminOrderSchedule";
import { AdminCompleteDelivery } from "../components/admin/AdminCompleteDelivery";
import { AdminLiveTripsWorkspace } from "../components/admin/AdminLiveTripsWorkspace";
import { AdminFleetOwnershipGroups } from "../components/admin/AdminFleetOwnershipGroups";
import { FormEvent, PointerEvent, useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { supabase } from "../services/supabase.client";
import { AdminLiveTripsPanel } from "../components/admin/AdminLiveTripsPanel";
import { AdminCreateOrderModal } from "../components/admin/AdminCreateOrderModal";
import { AdminMobileBottomNav } from "../components/admin/AdminMobileBottomNav";
import { AdminOrdersExecutiveConsole } from "../components/admin/AdminOrdersExecutiveConsole";
import { AdminPaymentLedgerPanel } from "../components/admin/AdminPaymentLedgerPanel";
import { AdminReportsPanel } from "../components/admin/AdminReportsPanel";
import { AdminManageOrderActionButton, AdminManageOrderActionStatus, manageOrderBusyGuidanceId, manageOrderBusyMessage } from "../components/admin/AdminManageOrderAction";
import type { ManageOrderAction } from "../components/admin/AdminManageOrderAction";
import { PaymentCorrectionForm } from "../components/admin/PaymentCorrectionForm";
import { matchesAdminOrderControlQueue, sameLocalDay } from "../domain/admin-control-center";
import { ADMIN_ORDER_PAGE_SIZES, ADMIN_ORDER_STATUSES, getAdminOrdersPage } from "../services/admin-orders.service";
import { getAdminOrderFinancialDetails } from "../services/admin-payments.service";
import { AdminOrder, Customer, DashboardMetrics, DeliveryProof, Driver, Payment, Truck, adminCancelOrder, adminReassignOrder, assignOrder, createCustomer, createOrder, createTruck, getDashboardData, openDeliveryProof, openPaymentReceipt, printInvoice, submitDeliveryProof, subscribeToAdminData, transitionOrder } from "../services/admin.service";

type IconName = "grid" | "box" | "route" | "truck" | "users" | "wallet" | "chart" | "search" | "arrow" | "pin" | "clock" | "menu" | "close";

function Icon({ name, className = "w-5 h-5" }: { name: IconName; className?: string }) {
  const paths: Record<IconName, React.ReactNode> = {
    grid: <><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></>,
    box: <><path d="m21 8-9 5-9-5 9-5 9 5Z"/><path d="m3 8 9 5 9-5v8l-9 5-9-5V8Z"/><path d="M12 13v8"/></>,
    route: <><circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h3a3 3 0 0 0 3-3V8a3 3 0 0 1 3-3h-1"/></>,
    truck: <><path d="M3 6h11v10H3z"/><path d="M14 10h4l3 3v3h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="18" cy="18" r="2"/></>,
    users: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 1 3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></>,
    wallet: <><path d="M4 5h15a2 2 0 0 1 2 2v12H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h13"/><path d="M16 11h5v4h-5a2 2 0 0 1 0-4Z"/></>,
    chart: <><path d="M3 3v18h18"/><path d="m7 16 4-5 3 3 5-7"/></>,
    search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
    arrow: <><path d="M5 12h14M13 6l6 6-6 6"/></>,
    pin: <><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2"/></>,
    clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
    menu: <path d="M4 7h16M4 12h16M4 17h16"/>,
    close: <path d="m6 6 12 12M18 6 6 18"/>,
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>{paths[name]}</svg>;
}

const nav = [
  ["Overview", "grid"], ["Orders", "box"], ["Live trips", "route"], ["Fleet & drivers", "truck"],
  ["Customers", "users"], ["Finance", "wallet"], ["Reports", "chart"],
] as const;

const emptyMetrics: DashboardMetrics = { totalOrders: 0, activeOrders: 0, deliveredOrders: 0, availableTrucks: 0, totalCustomers: 0, revenueEtb: 0 };

export type SmartLogisticsFixture = {
  metrics: DashboardMetrics;
  orders: AdminOrder[];
  customers: Customer[];
  trucks: Truck[];
  payments: Payment[];
  drivers: Driver[];
  deliveryProofs: DeliveryProof[];
};

type OperationsFilterName = "status" | "queue" | "date" | "fleet_status" | "driver_status" | "payment_status" | "page" | "page_size";

export function SmartLogistics({ fixture = null }: { fixture?: SmartLogisticsFixture | null } = {}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedSection = searchParams.get("section");
  const requestedQuery = searchParams.get("q") ?? "";
  const requestedAction = searchParams.get("action");
  const initialSection = nav.some(([label]) => label === requestedSection) ? requestedSection as string : "Overview";
  const [section, setSection] = useState(initialSection);
  const [menuOpen, setMenuOpen] = useState(false);
  const [modal, setModal] = useState<"order" | "customer" | "truck" | null>(null);
  const [metrics, setMetrics] = useState(fixture?.metrics ?? emptyMetrics);
  const [orders, setOrders] = useState<AdminOrder[]>(fixture?.orders ?? []);
  const [customers, setCustomers] = useState<Customer[]>(fixture?.customers ?? []);
  const [trucks, setTrucks] = useState<Truck[]>(fixture?.trucks ?? []);
  const [payments, setPayments] = useState<Payment[]>(fixture?.payments ?? []);
  const [drivers, setDrivers] = useState<Driver[]>(fixture?.drivers ?? []);
  const [deliveryProofs, setDeliveryProofs] = useState<DeliveryProof[]>(fixture?.deliveryProofs ?? []);
  const [managedOrder, setManagedOrder] = useState<AdminOrder | null>(null);
  const [searchQuery, setSearchQuery] = useState(requestedQuery);
  const [loading, setLoading] = useState(!fixture);
  const [error, setError] = useState("");
  const [moduleRefreshKey, setModuleRefreshKey] = useState(0);

  const select = (label: string) => {
    setSection(label);
    setMenuOpen(false);
    const next = new URLSearchParams(searchParams);
    if (label === "Overview") next.delete("section");
    else next.set("section", label);
    for (const key of ["status", "queue", "date", "fleet_status", "driver_status", "payment_status", "page", "page_size"]) next.delete(key);
    setSearchParams(next, { replace: true });
  };

  const updateSearch = (value: string) => {
    setSearchQuery(value);
    const next = new URLSearchParams(searchParams);
    if (value.trim()) next.set("q", value);
    else next.delete("q");
    next.delete("page");
    if (section === "Overview" && value.trim()) {
      setSection("Orders");
      next.set("section", "Orders");
    }
    setSearchParams(next, { replace: true });
  };

  const updateFilter = (name: OperationsFilterName, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (!value || value === "all") next.delete(name);
    else next.set(name, value);
    if (name !== "page") next.delete("page");
    setSearchParams(next, { replace: true });
  };

  const clearModuleFilters = () => {
    const next = new URLSearchParams(searchParams);
    for (const key of ["status", "queue", "date", "fleet_status", "driver_status", "payment_status", "page", "page_size"]) next.delete(key);
    setSearchParams(next, { replace: true });
  };

  const load = useCallback(async () => {
    if (fixture) {
      setMetrics(fixture.metrics); setOrders(fixture.orders); setCustomers(fixture.customers); setTrucks(fixture.trucks); setPayments(fixture.payments); setDrivers(fixture.drivers); setDeliveryProofs(fixture.deliveryProofs); setError(""); setLoading(false);
      return;
    }
    try {
      const data = await getDashboardData();
      setMetrics(data.metrics); setOrders(data.orders); setCustomers(data.customers); setTrucks(data.trucks); setPayments(data.payments); setDrivers(data.drivers); setDeliveryProofs(data.deliveryProofs); setError("");
    } catch (err) { setError(err instanceof Error ? err.message : "Could not load dashboard data."); }
    finally { setLoading(false); }
  }, [fixture]);

  const refreshActiveModule = useCallback(async () => {
    if (section === "Finance") {
      setModuleRefreshKey((value) => value + 1);
      return;
    }
    if (section === "Orders") {
      await load();
      setModuleRefreshKey((value) => value + 1);
      return;
    }
    await load();
  }, [load, section]);
  const deliveryRefreshRef = useRef(refreshActiveModule);
  deliveryRefreshRef.current = refreshActiveModule;
  const refreshAfterDelivery = useCallback(() => deliveryRefreshRef.current(), []);

  useEffect(() => {
    if (fixture) {
      void load();
      return;
    }

    if (section === "Finance" || section === "Reports") {
      setLoading(false);
      setError("");
    } else {
      void load();
    }

    const bumpModule = () => setModuleRefreshKey((value) => value + 1);
    const channel = subscribeToAdminData({
      orders: section === "Orders" || section === "Finance" ? bumpModule : load,
      payments: section === "Finance" ? bumpModule : section === "Overview" ? load : undefined,
      customers: section === "Customers" || section === "Overview" ? load : undefined,
      trucks: ["Overview", "Orders", "Live trips", "Fleet & drivers"].includes(section) ? load : undefined,
      deliveryProofs: section === "Finance" ? bumpModule : undefined,
    });
    return () => { void supabase.removeChannel(channel); };
  }, [fixture, load, section]);

  useEffect(() => {
    setSection(requestedSection && nav.some(([label]) => label === requestedSection) ? requestedSection : "Overview");
  }, [requestedSection]);

  useEffect(() => { setSearchQuery(requestedQuery); }, [requestedQuery]);

  useEffect(() => {
    if (requestedAction !== "create-order") return;
    setModal("order");
    const next = new URLSearchParams(searchParams);
    next.delete("action");
    setSearchParams(next, { replace: true });
  }, [requestedAction, searchParams, setSearchParams]);

  return (
    <div className="min-h-screen bg-[#f5f3ed] text-asphalt font-body lg:flex">
      {menuOpen && <button aria-label="Close menu" className="fixed inset-0 bg-asphalt/40 z-30 lg:hidden" onClick={() => setMenuOpen(false)} />}
      <aside id="admin-operations-menu" className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-[280px] bg-asphalt text-white flex flex-col transition-transform duration-300 ${menuOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}`}>
        <div className="px-7 h-24 flex items-center justify-between border-b border-white/10">
          <button type="button" aria-label="Open operations overview" onClick={() => select("Overview")} className="text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber">
            <div className="font-display font-bold text-xl tracking-tight">HALLO<span className="text-amber">TRUCK</span></div>
            <div className="font-mono text-[9px] tracking-[.28em] text-white/45 mt-1">SMART LOGISTICS</div>
          </button>
          <button type="button" aria-label="Close operations menu" className="lg:hidden text-white/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber" onClick={() => setMenuOpen(false)}><Icon name="close" /></button>
        </div>
        <nav className="px-4 py-7 space-y-1 flex-1" aria-label="Admin operations workspace">
          <p className="font-mono text-[10px] tracking-[.2em] text-white/35 px-3 mb-4">WORKSPACE</p>
          {nav.map(([label, icon]) => (
            <button key={label} type="button" aria-current={section === label ? "page" : undefined} onClick={() => select(label)} className={`w-full flex items-center gap-3 px-3 py-3 text-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber ${section === label ? "bg-amber text-asphalt font-semibold" : "text-white/60 hover:text-white hover:bg-white/5"}`}>
              <Icon name={icon} className="w-[18px] h-[18px]" />{label}
            </button>
          ))}
        </nav>
        <div className="p-4 border-t border-white/10">
          <div className="flex items-center gap-3 px-2 pt-5 pb-1">
            <div className="w-9 h-9 bg-amber text-asphalt font-display font-bold flex items-center justify-center">HT</div>
            <div className="min-w-0"><p className="text-sm font-medium">Hamilton Truck</p><button type="button" onClick={() => supabase.auth.signOut()} className="text-[11px] text-white/40 hover:text-amber focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber">Sign out</button></div>
          </div>
        </div>
      </aside>

      <main className="min-w-0 flex-1 pb-[calc(4.5rem+env(safe-area-inset-bottom))] lg:pb-0">
        <header className="h-20 bg-white border-b border-asphalt/10 px-3 sm:px-8 flex items-center justify-between sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button type="button" aria-label="Open operations menu" aria-expanded={menuOpen} aria-controls="admin-operations-menu" className="lg:hidden border border-asphalt/15 p-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber" onClick={() => setMenuOpen(true)}><Icon name="menu" /></button>
            <div className="hidden sm:block min-w-0"><p className="font-display font-semibold text-lg truncate">{section}</p><p className="hidden md:block text-xs text-steel mt-0.5">Live operations</p></div>
          </div>
          <div className="flex items-center gap-2 sm:gap-4">
            {section !== "Orders" && section !== "Live trips" && <label className="hidden md:flex items-center gap-2 bg-[#f5f3ed] px-3 py-2.5 w-64 text-steel"><Icon name="search" className="w-4 h-4"/><input aria-label="Search operations" value={searchQuery} onChange={(event)=>updateSearch(event.target.value)} className="bg-transparent outline-none text-sm w-full" placeholder="Tracking, customer, truck..." /></label>}
            <button type="button" onClick={() => setModal("order")} className="bg-asphalt text-white font-semibold text-xs sm:text-sm px-3 sm:px-5 py-3 hover:bg-line whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber"><span className="sm:hidden">+ Order</span><span className="hidden sm:inline">+ New order</span></button>
          </div>
        </header>
        <div className="p-3 min-[360px]:p-5 sm:p-8 max-w-[1500px] mx-auto">
          {error && <p role="alert" className="bg-route/10 border border-route/30 text-route text-sm p-3 mb-5 break-words">{error}</p>}
          {loading ? <div role="status" aria-live="polite" className="py-20 text-center text-steel font-mono text-sm">Loading live operations…</div> : section === "Overview" ? <Overview onOpen={select} metrics={metrics} orders={orders} trucks={trucks} /> : <ModulePage section={section} orders={orders} customers={customers} trucks={trucks} payments={payments} drivers={drivers} deliveryProofs={deliveryProofs} searchQuery={searchQuery} initialOrderStatus={searchParams.get("status") ?? "all"} initialOrderQueue={searchParams.get("queue") ?? "all"} initialDateFilter={searchParams.get("date") ?? "all"} initialFleetStatus={searchParams.get("fleet_status") ?? "all"} initialDriverStatus={searchParams.get("driver_status") ?? "all"} initialPaymentStatus={searchParams.get("payment_status") ?? "all"} initialOrderPage={searchParams.get("page") ?? "1"} initialOrderPageSize={searchParams.get("page_size") ?? "100"} fixtureMode={Boolean(fixture)} refreshKey={moduleRefreshKey} onSearch={updateSearch} onFilter={updateFilter} onClearFilters={clearModuleFilters} onManage={setManagedOrder} onAdd={(kind) => setModal(kind)} onReload={refreshActiveModule} />}
        </div>
      </main>
      {modal === "order" ? <AdminCreateOrderModal onClose={() => setModal(null)} onSaved={async () => { setModal(null); await refreshActiveModule(); }} /> : modal && <CreateModal kind={modal} onClose={() => setModal(null)} onSaved={async () => { setModal(null); await refreshActiveModule(); }} />}
      {managedOrder && <LazyManageOrderModal order={managedOrder} trucks={trucks} drivers={drivers} initialDetails={fixture ? { payments: payments.filter((payment) => payment.order_id === managedOrder.id), proof: deliveryProofs.find((proof) => proof.order_id === managedOrder.id) ?? null } : undefined} onClose={() => setManagedOrder(current => current?.id === managedOrder.id ? null : current)} onDeliveryRefresh={refreshAfterDelivery} onSaved={async () => { await refreshActiveModule(); setManagedOrder(null); }} />}
      <AdminMobileBottomNav />
    </div>
  );
}

function Overview({ onOpen, metrics, orders, trucks }: { onOpen: (name: string) => void; metrics: DashboardMetrics; orders: AdminOrder[]; trucks: Truck[] }) {
  const activeOrders = orders.filter((order) => ["accepted", "in_transit"].includes(order.status));
  const leadActive = activeOrders[0];
  return <>
    <section className="bg-asphalt text-white relative overflow-hidden p-4 sm:p-9 mb-7">
      <div className="absolute -right-12 -top-24 w-72 h-72 border-[48px] border-amber/10 rounded-full" />
      <div className="relative max-w-2xl"><span className="font-mono text-[10px] tracking-[.2em] text-amber">OPERATIONS CONTROL</span><h1 className="font-display font-bold text-3xl sm:text-4xl mt-3">Operations overview</h1><p className="text-white/55 mt-3 text-sm sm:text-base leading-relaxed">Your logistics network at a glance — orders, live vehicles, delivery performance and revenue in one place.</p></div>
    </section>
    <section className="grid grid-cols-1 min-[360px]:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-5 mb-7">
      <Kpi label="Total orders" value={String(metrics.totalOrders)} delta={`${metrics.activeOrders} active`} icon="box" to="/admin/operations?section=Orders" />
      <Kpi label="Available trucks" value={String(metrics.availableTrucks)} delta={`${trucks.length} fleet`} icon="truck" to="/admin/operations?section=Fleet%20%26%20drivers&fleet_status=available" />
      <Kpi label="Delivered orders" value={String(metrics.deliveredOrders)} delta="Live" icon="clock" to="/admin/operations?section=Orders&status=delivered" />
      <Kpi label="Released revenue" value={`ETB ${compactMoney(metrics.revenueEtb)}`} delta="Live" icon="wallet" to="/admin/operations?section=Finance&payment_status=released" />
    </section>
    <section className="grid xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] gap-5 mb-7">
      <div className="bg-white border border-asphalt/10">
        <SectionHead title="Active shipments" action="Track all" onClick={() => onOpen("Live trips")} />
        <div className="divide-y divide-asphalt/10">
          {activeOrders.slice(0,3).map((o) => <OrderRow key={o.id} order={o} />)}
          {activeOrders.length === 0 && <Empty label="No active shipments right now." />}
        </div>
      </div>
      <div className="bg-asphalt text-white border border-asphalt">
        <div className="p-5 sm:p-6 flex justify-between"><div><p className="font-display font-semibold text-lg">Live network</p><p className="text-xs text-white/40 mt-1">{activeOrders.length} shipments currently active</p></div><span className={`flex items-center gap-2 text-xs ${leadActive ? "text-amber" : "text-white/40"}`}><i className={`w-2 h-2 rounded-full ${leadActive ? "bg-amber animate-pulse" : "bg-white/20"}`}/>{leadActive ? "LIVE" : "IDLE"}</span></div>
        {leadActive ? <div className="min-h-56 bg-[#252b33] p-6 flex flex-col justify-center"><p className="font-mono text-sm text-amber">{leadActive.tracking_id}</p><p className="font-display text-xl font-semibold mt-3">{leadActive.pickup_address} → {leadActive.dropoff_address}</p><p className="text-xs text-white/50 mt-3">{leadActive.vehicle_type} · <span className="capitalize">{leadActive.status.replace("_", " ")}</span></p><p className="text-xs text-white/40 mt-5">Open Live trips for the latest GPS marker, remaining distance, ETA and trip progress.</p></div> : <div className="min-h-56 bg-[#252b33] p-6 flex flex-col items-center justify-center text-center"><div className="grid h-12 w-12 place-items-center rounded-full bg-emerald-700/20 text-emerald-400">✓</div><p className="font-display text-xl font-semibold mt-4">No active trips</p><p className="text-xs text-white/45 mt-2 max-w-xs">Live GPS tracking will appear after a driver accepts a new load.</p></div>}
        <button onClick={() => onOpen("Live trips")} className="w-full p-4 text-sm text-amber hover:bg-white/5 flex items-center justify-center gap-2">{leadActive ? "Open live tracking" : "View live trips"} <Icon name="arrow" className="w-4 h-4" /></button>
      </div>
    </section>
    <section className="grid xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] gap-5">
      <div className="bg-white border border-asphalt/10"><SectionHead title="Fleet activity" action="Manage fleet" onClick={() => onOpen("Fleet & drivers")} /><div className="divide-y divide-asphalt/10">{trucks.slice(0,4).map((truck)=><div key={truck.id} className="p-4 sm:px-6 flex items-center gap-4"><div className="w-10 h-10 bg-[#f5f3ed] flex items-center justify-center text-amber"><Icon name="truck" /></div><div className="min-w-0 flex-1"><div className="flex flex-wrap justify-between gap-2"><p className="break-all font-mono text-xs font-semibold">{truck.plate_number}</p><span className="text-[11px] text-steel capitalize">{truck.status}</span></div><p className="text-xs text-steel mt-1 truncate">{truck.vehicle_type} · {truck.capacity_tons ?? "—"} tons</p></div></div>)}{trucks.length === 0 && <Empty label="No trucks registered yet." />}</div></div>
      <div className="bg-amber p-6 sm:p-7 flex flex-col justify-between min-h-64"><div><span className="font-mono text-[10px] tracking-[.18em]">LIVE REVENUE</span><p className="font-display font-bold text-4xl mt-5">ETB {compactMoney(metrics.revenueEtb)}</p><p className="text-sm mt-2 opacity-70">Released customer payments</p></div><div><div className="h-2 bg-asphalt/20 mb-4"><div className="h-full bg-asphalt" style={{width: `${Math.min(100, metrics.revenueEtb / 50000)}%`}} /></div><p className="text-xs leading-relaxed opacity-70">Updated automatically when payment events change in Supabase.</p></div></div>
    </section>
  </>;
}

function Kpi({ label, value, delta, icon, to }: { label:string; value:string; delta:string; icon:IconName; to:string }) {
  return <Link to={to} aria-label={`${label}: ${value}. Open filtered records.`} className="group block min-w-0 border border-asphalt/10 bg-white p-4 transition hover:-translate-y-0.5 hover:border-amber hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber sm:p-5"><div className="flex justify-between items-start gap-3"><span className="w-9 h-9 shrink-0 bg-[#f5f3ed] text-steel flex items-center justify-center group-hover:text-amber-dim"><Icon name={icon} className="w-[18px] h-[18px]" /></span><span className="font-mono text-[10px] text-emerald-700 text-right">{delta}</span></div><p className="font-display font-bold text-xl sm:text-2xl mt-5 break-words">{value}</p><p className="text-xs text-steel mt-1 break-words">{label}</p><p className="mt-3 text-[10px] font-semibold text-amber-dim">Open records →</p></Link>;
}

function SectionHead({ title, action, onClick }: { title:string; action:string; onClick:()=>void }) {
  return <div className="p-5 sm:px-6 border-b border-asphalt/10 flex items-center justify-between"><h2 className="font-display font-semibold text-lg">{title}</h2><button type="button" onClick={onClick} className="text-xs font-semibold text-amber-dim flex items-center gap-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber">{action}<Icon name="arrow" className="w-3.5 h-3.5"/></button></div>;
}

function OrderRow({ order:o, onManage }: { order: AdminOrder; onManage?: (order:AdminOrder)=>void }) {
  const color = o.status === "cancelled" ? "bg-red-100 text-red-800" : o.status === "delivered" ? "bg-emerald-100 text-emerald-800" : o.status === "in_transit" ? "bg-amber/20 text-amber-dim" : o.status === "accepted" ? "bg-sky-100 text-sky-800" : "bg-asphalt/5 text-steel";
  return <div className="min-w-0 border-b border-asphalt/10 p-4 last:border-0 sm:grid sm:grid-cols-[110px_minmax(0,1fr)_auto_auto_auto] sm:items-center sm:gap-5 sm:px-6"><div className="flex min-w-0 items-center justify-between gap-3 sm:block"><span className="font-mono text-xs font-semibold">{o.tracking_id}</span><span className={`shrink-0 text-[10px] font-semibold px-2.5 py-1.5 capitalize sm:hidden ${color}`}>{o.status.replace("_", " ")}</span></div><div className="mt-3 min-w-0 sm:mt-0"><p className="min-w-0 break-words text-sm font-medium flex flex-wrap items-center gap-1.5"><Icon name="pin" className="w-3.5 h-3.5 text-amber" />{o.pickup_address} <span className="text-steel">→</span> {o.dropoff_address}</p><p className="text-[11px] text-steel mt-1 break-words">{o.customer_name ?? "Customer"} · {o.cargo_description ?? o.vehicle_type}</p><p className="text-[11px] font-semibold text-asphalt mt-1 break-words">Driver / plate: {o.assignment_label || "Driver and truck not assigned"}</p></div><div className="mt-4 flex min-w-0 items-center justify-between gap-3 border-t border-asphalt/10 pt-3 sm:mt-0 sm:block sm:border-0 sm:pt-0"><span className="font-mono text-xs">ETB {Number(o.price_etb ?? 0).toLocaleString()}</span>{onManage&&<button onClick={()=>onManage(o)} className="min-h-11 px-3 text-xs font-semibold text-amber-dim sm:hidden">Manage</button>}</div><span className={`hidden text-[10px] font-semibold px-2.5 py-1.5 capitalize sm:inline-block ${color}`}>{o.status.replace("_", " ")}</span>{onManage&&<button onClick={()=>onManage(o)} className="hidden min-h-11 px-3 text-xs font-semibold text-amber-dim sm:inline-block">Manage</button>}</div>;
}

function includesQuery(values: Array<string | number | null | undefined>, query: string) {
  if (!query) return true;
  return values.some((value) => String(value ?? "").toLowerCase().includes(query));
}

function ModulePage({ section, orders, customers, trucks, payments, drivers, deliveryProofs, searchQuery, initialOrderStatus, initialOrderQueue, initialDateFilter, initialFleetStatus, initialDriverStatus, initialPaymentStatus, initialOrderPage, initialOrderPageSize, fixtureMode, refreshKey, onSearch, onFilter, onClearFilters, onAdd, onManage, onReload }: { section:string; orders:AdminOrder[]; customers:Customer[]; trucks:Truck[]; payments:Payment[]; drivers:Driver[]; deliveryProofs:DeliveryProof[]; searchQuery:string; initialOrderStatus:string; initialOrderQueue:string; initialDateFilter:string; initialFleetStatus:string; initialDriverStatus:string; initialPaymentStatus:string; initialOrderPage:string; initialOrderPageSize:string; fixtureMode:boolean; refreshKey:number; onSearch:(value:string)=>void; onFilter:(name:OperationsFilterName,value:string)=>void; onClearFilters:()=>void; onAdd:(kind:"order"|"customer"|"truck")=>void; onManage:(order:AdminOrder)=>void; onReload:()=>Promise<void> }) {
  const allowedOrderStatuses = [...ADMIN_ORDER_STATUSES];
  const allowedFleetStatuses = ["all", "available", "assigned", "on_trip", "maintenance", "suspended", "inactive"];
  const allowedDriverStatuses = ["all", "approved", "pending", "rejected", "suspended", "active", "available"];
  const allowedPaymentStatuses = ["all", "initiated", "held_escrow", "released", "refunded", "failed"];
  const orderStatus = allowedOrderStatuses.includes(initialOrderStatus as (typeof ADMIN_ORDER_STATUSES)[number]) ? initialOrderStatus : "all";
  const fleetStatus = allowedFleetStatuses.includes(initialFleetStatus) ? initialFleetStatus : "all";
  const driverStatus = allowedDriverStatuses.includes(initialDriverStatus) ? initialDriverStatus : "all";
  const paymentStatus = allowedPaymentStatuses.includes(initialPaymentStatus) ? initialPaymentStatus : "all";
  const descriptions:Record<string,string> = {Orders:"Create, assign and monitor every customer order.","Live trips":"Track active vehicles and delivery progress in real time.","Fleet & drivers":"Manage trucks, drivers, availability and documents.",Customers:"View accounts, order history and customer value.",Finance:"Verify customer payments, link each payment to its order and driver, then release eligible payouts.",Reports:"Measure delivery performance and business growth."};
  const addKind = section === "Customers" ? "customer" : section === "Fleet & drivers" ? "truck" : "order";
  const query=searchQuery.trim().toLowerCase();
  const proofOrderIds = new Set(deliveryProofs.map((proof) => proof.order_id));
  const legacyCompletedOrderIds = new Set(payments.filter((payment) => payment.event === "released" && payment.raw_payload?.legacy_completed === true).map((payment) => payment.order_id));
  const matchesDate = (value: string) => initialDateFilter !== "today" || sameLocalDay(value);
  const filteredOrders=orders.filter((order)=>(orderStatus==="all"||order.status===orderStatus)&&matchesAdminOrderControlQueue(order, initialOrderQueue, proofOrderIds, legacyCompletedOrderIds)&&matchesDate(order.status === "delivered" && order.delivered_at ? order.delivered_at : order.created_at)&&includesQuery([order.tracking_id,order.customer_name,order.customer_phone,order.pickup_address,order.dropoff_address,order.vehicle_type,order.cargo_description,order.status],query));
  const filteredCustomers=customers.filter((customer)=>matchesDate(customer.created_at)&&includesQuery([customer.full_name,customer.phone,customer.email,customer.company_name,customer.is_credit_customer?"credit":"standard"],query));
  const filteredTrucks=trucks.filter((truck)=>(fleetStatus==="all"||truck.status===fleetStatus)&&includesQuery([truck.plate_number,truck.vehicle_type,truck.capacity_tons,truck.status,truck.partner_name,truck.partner_id ? "partner" : "hallo"],query));
  const filteredDrivers=drivers.filter((driver)=>(driverStatus==="all"||driver.driver_status===driverStatus)&&includesQuery([driver.full_name,driver.phone,driver.driver_status],query));
  const filteredPayments=payments.filter((payment)=>{const order=orders.find((item)=>item.id===payment.order_id);const driver=drivers.find((item)=>item.id===order?.driver_id);return (paymentStatus==="all"||payment.event===paymentStatus)&&includesQuery([payment.provider,payment.provider_ref,payment.event,payment.amount_etb,order?.tracking_id,order?.customer_name,order?.customer_phone,driver?.full_name,driver?.phone],query);});
  const releasedGross=payments.filter((payment)=>payment.event==="released").reduce((sum,payment)=>sum+Number(payment.amount_etb||0),0);
  const refunded=payments.filter((payment)=>payment.event==="refunded").reduce((sum,payment)=>sum+Number(payment.amount_etb||0),0);
  const releasedNet=Math.max(0,releasedGross-refunded);
  const heldTotal=payments.filter((payment)=>payment.event==="held_escrow").reduce((sum,payment)=>sum+Number(payment.amount_etb||0),0);
  const initiatedTotal=payments.filter((payment)=>payment.event==="initiated").reduce((sum,payment)=>sum+Number(payment.amount_etb||0),0);
  const deliveredCount=orders.filter((order)=>order.status==="delivered").length;
  const activeCount=orders.filter((order)=>["accepted","in_transit"].includes(order.status)).length;
  const completionRate=orders.length?Math.round(deliveredCount/orders.length*100):0;
  const busyFleet=trucks.filter((truck)=>truck.status==="assigned").length;
  const fleetUtilization=trucks.length?Math.round(busyFleet/trucks.length*100):0;
  const approvedDrivers=drivers.filter((driver)=>driver.driver_status==="approved").length;
  const requestedPage = Math.max(1, Number.parseInt(initialOrderPage, 10) || 1);
  const requestedPageSize = Number(initialOrderPageSize) === 50 ? 50 : 100;
  const serverOrdersEnabled = section === "Orders" && !fixtureMode && initialOrderQueue === "all";
  const [pagedOrders,setPagedOrders]=useState<AdminOrder[]>([]);
  const [pagedTotal,setPagedTotal]=useState(0);
  const [pagedTotalPages,setPagedTotalPages]=useState(1);
  const [pagedStatusCounts,setPagedStatusCounts]=useState<Record<string,number>>({});
  const [pagedLoading,setPagedLoading]=useState(false);
  const [pagedError,setPagedError]=useState("");

  useEffect(()=>{
    if(!serverOrdersEnabled) return;
    let cancelled=false;
    setPagedLoading(true); setPagedError("");
    void getAdminOrdersPage({page:requestedPage,pageSize:requestedPageSize,status:orderStatus,search:searchQuery,today:initialDateFilter==="today"})
      .then((result)=>{if(cancelled)return;setPagedOrders(result.orders);setPagedTotal(result.total);setPagedTotalPages(result.totalPages);setPagedStatusCounts(result.statusCounts);if(result.page!==requestedPage)onFilter("page",String(result.page));})
      .catch((err)=>{if(cancelled)return;setPagedError(err instanceof Error?err.message:"Could not load orders.");})
      .finally(()=>{if(!cancelled)setPagedLoading(false);});
    return()=>{cancelled=true;};
  },[serverOrdersEnabled,requestedPage,requestedPageSize,orderStatus,searchQuery,initialDateFilter,onFilter,refreshKey]);

  if (section === "Orders" && !fixtureMode && initialOrderQueue !== "all") {
    const queueParams = new URLSearchParams({ queue: initialOrderQueue });
    if (orderStatus !== "all") queueParams.set("status", orderStatus);
    if (searchQuery.trim()) queueParams.set("q", searchQuery.trim());
    if (initialDateFilter === "today") queueParams.set("date", "today");
    if (requestedPage > 1) queueParams.set("page", String(requestedPage));
    if (requestedPageSize !== 100) queueParams.set("page_size", String(requestedPageSize));
    return <Navigate to={`/admin/order-queue?${queueParams.toString()}`} replace />;
  }

  const displayedOrders=serverOrdersEnabled?pagedOrders:filteredOrders;
  const orderCount=(status:string)=>serverOrdersEnabled?(pagedStatusCounts[status]??0):(status==="all"?orders.length:orders.filter((order)=>order.status===status).length);
  const orderStatusCounts=serverOrdersEnabled?pagedStatusCounts:Object.fromEntries(allowedOrderStatuses.map((status)=>[status,orderCount(status)]));
  const reportFallback = {
    totalOrders: orders.length,
    deliveredOrders: deliveredCount,
    activeShipments: activeCount,
    waitingAssignment: orders.filter((order)=>order.status==="placed").length,
    totalTrucks: trucks.length,
    availableTrucks: trucks.filter((truck)=>truck.status==="available").length,
    assignedTrucks: busyFleet,
    totalDrivers: drivers.length,
    approvedDrivers,
    totalCustomers: customers.length,
    releasedGrossEtb: releasedGross,
    refundedEtb: refunded,
    heldEscrowEtb: heldTotal,
    initiatedEtb: initiatedTotal,
    paymentsNeedingVerification: payments.filter((payment)=>payment.event==="initiated").length,
  };

  return <div>
    {section !== "Orders" && <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-5"><div><span className="font-mono text-[10px] tracking-[.2em] text-amber-dim">HALLO SMART LOGISTICS</span><h1 className="font-display font-bold text-3xl mt-2">{section}</h1><p className="text-sm text-steel mt-2">{descriptions[section]}</p></div>{["Customers","Fleet & drivers"].includes(section) && <button onClick={() => onAdd(addKind)} className="bg-asphalt text-white px-5 py-3 text-sm font-semibold self-start">+ Add new</button>}</div>}

    {!["Orders","Live trips","Reports"].includes(section)&&<label className="md:hidden mb-5 flex items-center gap-2 border border-asphalt/10 bg-white px-4 py-3 text-steel"><Icon name="search" className="w-4 h-4"/><input aria-label={`Search ${section}`} value={searchQuery} onChange={(event)=>onSearch(event.target.value)} className="min-w-0 flex-1 bg-transparent text-sm outline-none" placeholder={`Search ${section.toLowerCase()}...`}/>{searchQuery&&<button type="button" aria-label={`Clear ${section} search`} onClick={()=>onSearch("")} className="text-xs font-semibold text-route focus-visible:outline focus-visible:outline-2 focus-visible:outline-route">Clear</button>}</label>}

    {section === "Orders" && <AdminOrdersExecutiveConsole orders={displayedOrders} total={serverOrdersEnabled?pagedTotal:displayedOrders.length} totalPages={serverOrdersEnabled?pagedTotalPages:1} page={serverOrdersEnabled?requestedPage:1} pageSize={requestedPageSize} statusCounts={orderStatusCounts} searchQuery={searchQuery} status={orderStatus} today={initialDateFilter==="today"} loading={serverOrdersEnabled&&pagedLoading} error={serverOrdersEnabled?pagedError:""} onSearch={onSearch} onStatus={(status)=>onFilter("status",status)} onToday={(today)=>onFilter("date",today?"today":"all")} onPageSize={(size)=>onFilter("page_size",String(size))} onPage={(page)=>onFilter("page",String(page))} onManage={onManage} onRetry={()=>{void onReload();}} />}
    {section === "Customers" && <DataPanel title={searchQuery?"Matching customers":"Customers"} empty="No matching customers.">{filteredCustomers.map(c=><SimpleRow key={c.id} title={c.full_name} subtitle={`${c.phone}${c.company_name ? ` · ${c.company_name}` : ""}`} badge={c.is_credit_customer ? "Credit" : "Standard"} />)}</DataPanel>}
    {section === "Fleet & drivers" && <>
      <Link to="/admin/driver-compliance" className="mb-5 flex flex-col gap-3 border border-amber/30 bg-asphalt p-5 text-white transition hover:border-amber focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber sm:flex-row sm:items-center sm:justify-between"><div><p className="font-mono text-[10px] tracking-[.16em] text-amber">DRIVER CONTROL & COMPLIANCE</p><p className="mt-2 font-display text-xl font-semibold">Documents, trip history and driver lifecycle</p><p className="mt-1 text-xs text-white/50">{drivers.length} drivers · {approvedDrivers} approved · private verification records stay in the existing Admin control.</p></div><span className="shrink-0 text-sm font-semibold text-amber">Open driver control →</span></Link>
      <div className="mb-5 grid gap-3 xl:grid-cols-2"><FilterButtons label="Fleet status" values={allowedFleetStatuses} selected={fleetStatus} count={(status)=>status==="all"?trucks.length:trucks.filter((truck)=>truck.status===status).length} onChange={(status)=>onFilter("fleet_status",status)} /><FilterButtons label="Driver status" values={allowedDriverStatuses} selected={driverStatus} count={(status)=>status==="all"?drivers.length:drivers.filter((driver)=>driver.driver_status===status).length} onChange={(status)=>onFilter("driver_status",status)} /></div>
      {(fleetStatus!=="all"||driverStatus!=="all")&&<button type="button" onClick={onClearFilters} className="mb-4 text-xs font-semibold text-route underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-route">Clear Fleet & Driver filters</button>}
      <div className="grid min-w-0 gap-5 xl:grid-cols-2"><DataPanel title={searchQuery||fleetStatus!=="all"?"Matching fleet":"Registered fleet"} empty="No matching trucks." recordCount={filteredTrucks.length}>{filteredTrucks.length ? <AdminFleetOwnershipGroups trucks={filteredTrucks} /> : null}</DataPanel><DataPanel title={searchQuery||driverStatus!=="all"?"Matching drivers":"Registered drivers"} empty="No matching drivers.">{filteredDrivers.map(d=><SimpleRow key={d.id} title={d.full_name||"Driver"} subtitle={d.phone||"No phone recorded"} badge={d.driver_status||"pending"} />)}</DataPanel></div>
    </>}
    {section === "Finance" && (fixtureMode ? <>
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4"><FinanceSummaryCard label="Released customer funds" value={releasedNet}/><FinanceSummaryCard label="Held in escrow" value={heldTotal}/><FinanceSummaryCard label="Needs verification" value={initiatedTotal}/><FinanceSummaryCard label="Payment records" value={payments.length} money={false}/></div>
      <FilterButtons label="Payment status" values={allowedPaymentStatuses} selected={paymentStatus} count={(status)=>status==="all"?payments.length:payments.filter((payment)=>payment.event===status).length} onChange={(status)=>onFilter("payment_status",status)} />
      {paymentStatus!=="all"&&<button type="button" onClick={onClearFilters} className="mb-4 text-xs font-semibold text-route underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-route">Clear Finance filters</button>}
      <DataPanel title={searchQuery||paymentStatus!=="all"?"Matching payments":"Payment ledger"} empty="No matching payments.">{filteredPayments.map(p=><FinancePaymentRow key={p.id} payment={p} order={orders.find(o=>o.id===p.order_id)} driver={drivers.find(d=>d.id===orders.find(o=>o.id===p.order_id)?.driver_id)} allPayments={payments} onManage={onManage} onReload={onReload} />)}</DataPanel>
    </> : <AdminPaymentLedgerPanel key={`finance-${refreshKey}`} searchQuery={searchQuery} paymentStatus={paymentStatus} page={requestedPage} pageSize={requestedPageSize} onPage={(page)=>onFilter("page",String(page))} onPageSize={(size)=>onFilter("page_size",String(size))} onStatus={(status)=>onFilter("payment_status",status)} onClearFilters={onClearFilters} onManage={onManage} onParentReload={async()=>{}} />)}
    {section === "Live trips" && (fixtureMode ? <AdminLiveTripsPanel orders={orders} trucks={trucks} drivers={drivers} onManage={onManage} /> : <AdminLiveTripsWorkspace trucks={trucks} drivers={drivers} onManage={onManage} />)}
    {section === "Reports" && <AdminReportsPanel fixtureMode={fixtureMode} fallback={reportFallback} />}
  </div>;
}

function Pagination({page,totalPages,onPage}:{page:number;totalPages:number;onPage:(page:number)=>void}){const start=Math.max(1,Math.min(page-2,totalPages-4));const pages=Array.from({length:Math.min(5,totalPages)},(_,index)=>start+index).filter(value=>value<=totalPages);return <nav aria-label="Orders pagination" className="mt-4 flex flex-wrap items-center justify-between gap-3 border border-asphalt/10 bg-white p-3"><button type="button" disabled={page<=1} onClick={()=>onPage(page-1)} className="min-h-11 border border-asphalt/15 px-4 text-xs font-semibold disabled:opacity-35">Previous</button><div className="flex flex-wrap justify-center gap-2">{pages.map(value=><button key={value} type="button" aria-current={value===page?"page":undefined} onClick={()=>onPage(value)} className={`min-h-11 min-w-11 px-3 text-xs font-semibold ${value===page?"bg-asphalt text-white":"border border-asphalt/15 bg-white"}`}>{value}</button>)}</div><button type="button" disabled={page>=totalPages} onClick={()=>onPage(page+1)} className="min-h-11 border border-asphalt/15 px-4 text-xs font-semibold disabled:opacity-35">Next</button></nav>}
function FilterButtons({label,values,selected,count,onChange}:{label:string;values:readonly string[];selected:string;count:(value:string)=>number;onChange:(value:string)=>void}){return <fieldset className="mb-4 min-w-0 border border-asphalt/10 bg-white p-3 min-[360px]:p-4"><legend className="px-1 text-[10px] font-semibold uppercase tracking-wide text-steel">{label}</legend><div className="flex min-w-0 flex-wrap gap-2" aria-label={label}>{values.map((value)=><button key={value} type="button" aria-pressed={selected===value} onClick={()=>onChange(value)} className={`min-h-11 min-w-[5rem] flex-1 border px-3 py-2 text-[11px] font-semibold capitalize focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber min-[430px]:flex-none ${selected===value?"border-asphalt bg-asphalt text-white":"border-asphalt/10 bg-white text-steel"}`}>{value==="all"?`All ${count(value)}`:`${value.replace(/_/g," ")} ${count(value)}`}</button>)}</div></fieldset>}
function DataPanel({ title, empty, children, recordCount }: { title:string; empty:string; children:React.ReactNode; recordCount?:number }) { const count = recordCount ?? (Array.isArray(children) ? children.length : 0); return <div className="min-w-0 overflow-hidden bg-white border border-asphalt/10"><div className="p-4 min-[360px]:p-5 sm:px-6 border-b border-asphalt/10 flex flex-wrap items-center justify-between gap-2"><h2 className="min-w-0 break-words font-display font-semibold text-lg">{title}</h2><span className="shrink-0 font-mono text-xs text-steel">{count} {count===1?"record":"records"}</span></div>{count ? children : <Empty label={empty}/>}</div>; }
function SimpleRow({ title, subtitle, badge }: { title:string; subtitle:string; badge:string }) { return <div className="min-w-0 p-4 sm:px-6 border-b border-asphalt/10 last:border-0 flex flex-col items-start justify-between gap-3 min-[430px]:flex-row min-[430px]:items-center"><div className="min-w-0"><p className="break-words font-semibold text-sm">{title}</p><p className="mt-1 break-words text-xs leading-5 text-steel">{subtitle}</p></div><span className="shrink-0 text-[10px] font-semibold capitalize bg-amber/15 text-amber-dim px-2.5 py-1.5">{badge.replace(/_/g," ")}</span></div>; }
function FinanceSummaryCard({label,value,money=true}:{label:string;value:number;money?:boolean}){return <div className="border border-asphalt/10 bg-white p-4 sm:p-5"><p className="font-mono text-[10px] uppercase tracking-wide text-steel">{label}</p><p className="mt-3 font-display text-xl font-bold text-asphalt">{money?`ETB ${compactMoney(value)}`:value.toLocaleString()}</p></div>}

function FinancePaymentRow({ payment, order, driver, allPayments, onManage, onReload }: { payment:Payment; order?:AdminOrder; driver?:Driver; allPayments:Payment[]; onManage:(order:AdminOrder)=>void; onReload:()=>Promise<void> }) {
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [correcting,setCorrecting]=useState(false);
  const nextEvent = payment.event === "initiated" ? "held_escrow" : payment.event === "held_escrow" ? "released" : null;
  const invoiceTotal = Number(order?.price_etb ?? 0);
  const orderReleased = order ? allPayments.filter(p=>p.order_id===order.id&&p.event==="released").reduce((sum,p)=>sum+Number(p.amount_etb||0),0) : 0;
  const orderRefunded = order ? allPayments.filter(p=>p.order_id===order.id&&p.event==="refunded").reduce((sum,p)=>sum+Number(p.amount_etb||0),0) : 0;
  const netReleased = Math.max(0, orderReleased-orderRefunded);
  const paymentAmount = Number(payment.amount_etb || 0);
  const releaseExcess = order && payment.event === "held_escrow" ? Math.max(0, netReleased + paymentAmount - invoiceTotal) : 0;
  const canRelease = nextEvent !== "released" || (order?.status === "delivered" && releaseExcess <= 0);
  const canCorrect = payment.event === "held_escrow" || payment.event === "released";
  const deliveryLocked = nextEvent === "released" && order?.status !== "delivered";
  const needsVerification = payment.event === "initiated";
  async function advance(){
    if(!nextEvent) return;
    setSaving(true); setError("");
    const { error:rpcError } = await supabase.rpc("admin_update_payment_event", { p_payment_id:payment.id, p_event:nextEvent });
    if(rpcError){ setError(rpcError.message); setSaving(false); return; }
    await onReload(); setSaving(false);
  }
  async function receipt(){
    if(!payment.receipt_path) return;
    setError("");
    try { await openPaymentReceipt(payment.receipt_path); }
    catch(err){ setError(err instanceof Error ? err.message : "Receipt could not be opened."); }
  }
  return <div className="p-4 sm:px-6 border-b border-asphalt/10 last:border-0">
    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2"><p className="font-semibold text-base">ETB {paymentAmount.toLocaleString()}</p><span className="text-[10px] font-semibold capitalize bg-amber/15 text-amber-dim px-2.5 py-1.5">{payment.event.replace("_"," ")}</span></div>
        <p className="font-mono text-xs text-asphalt mt-2">{order?.tracking_id ?? "Order not found"}</p>
        <p className="text-xs text-steel mt-1">{order ? `${order.pickup_address} → ${order.dropoff_address}` : "This payment is not linked to a visible order."}</p>
        {order && <p className="text-xs text-steel mt-1">Customer: <span className="font-semibold text-asphalt">{order.customer_name ?? "Customer"}</span>{order.customer_phone ? ` · ${order.customer_phone}` : ""}</p>}
        {order && <p className="text-xs text-steel mt-1">Invoice total: ETB {invoiceTotal.toLocaleString()}</p>}
        <p className="text-xs text-steel mt-1">Driver: {driver?.full_name ?? driver?.phone ?? (order?.driver_id ? "Driver profile unavailable" : "Unassigned")}</p>
        <p className="text-xs text-steel mt-1">{payment.provider}{payment.provider_ref ? ` · Transaction ID: ${payment.provider_ref}` : " · No transaction ID"}</p>
        <p className={`text-xs mt-2 font-semibold ${payment.receipt_path ? "text-emerald-700" : "text-steel"}`}>{payment.receipt_path ? "Customer receipt attached" : "No customer receipt attached"}</p>
        {needsVerification && <p className="text-xs text-amber-dim font-semibold mt-2">Verification required — confirm this payment before holding it in escrow.</p>}
        {releaseExcess > 0 && <p className="text-xs text-route font-semibold mt-2">Release exceeds invoice balance by ETB {releaseExcess.toLocaleString()}.</p>}
        {deliveryLocked && <p className="text-xs text-route mt-2">Release is locked until this order is delivered.</p>}
        {error && !deliveryLocked && <p className="text-xs text-route mt-2">{error}</p>}
      </div>
      <div className="flex sm:flex-col gap-2 shrink-0 flex-wrap">
        {order && <button onClick={()=>onManage(order)} className="border border-asphalt/20 px-3 py-2 text-xs font-semibold">Open order</button>}
        {payment.receipt_path && <button onClick={receipt} className="border border-emerald-700 text-emerald-800 px-3 py-2 text-xs font-semibold">Open receipt</button>}
        {nextEvent && <button disabled={saving||!canRelease} onClick={advance} className="bg-asphalt text-white px-3 py-2 text-xs font-semibold disabled:opacity-35">{saving?"Saving…":nextEvent==="held_escrow"?"Verify payment":"Release payment"}</button>}
        {canCorrect && <button disabled={saving} onClick={()=>setCorrecting(value=>!value)} className="bg-route px-3 py-2 text-xs font-semibold text-white disabled:opacity-35">{correcting?"Cancel correction":"Correct / refund"}</button>}
      </div>
    </div>
    {correcting&&<PaymentCorrectionForm paymentId={payment.id} paymentAmountEtb={paymentAmount} onCancel={()=>setCorrecting(false)} onSubmitted={onReload}/>}
  </div>;
}

function Empty({ label }: { label:string }) { return <p className="p-8 text-center text-sm text-steel">{label}</p>; }
function compactMoney(value:number) { return value >= 1_000_000 ? `${(value/1_000_000).toFixed(1)}M` : value >= 1_000 ? `${(value/1_000).toFixed(1)}K` : value.toLocaleString(); }

type ManagedOrderDetails = { payments: Payment[]; proof: DeliveryProof | null };

function LazyManageOrderModal({ order, trucks, drivers, initialDetails, onClose, onSaved, onDeliveryRefresh }: { order:AdminOrder; trucks:Truck[]; drivers:Driver[]; initialDetails?:ManagedOrderDetails; onClose:()=>void; onSaved:()=>void; onDeliveryRefresh:()=>void|Promise<void> }) {
  const [details,setDetails]=useState<ManagedOrderDetails|null>(initialDetails ?? null);
  const [loading,setLoading]=useState(!initialDetails);
  const [error,setError]=useState("");
  const [attempt,setAttempt]=useState(0);

  useEffect(()=>{
    if(initialDetails){setDetails(initialDetails);setLoading(false);setError("");return;}
    let cancelled=false;
    setLoading(true);setError("");
    void getAdminOrderFinancialDetails(order.id)
      .then((result)=>{if(!cancelled)setDetails({payments:result.payments,proof:result.proof as DeliveryProof|null});})
      .catch((err)=>{if(!cancelled)setError(err instanceof Error?err.message:"Could not load order payment and delivery details.");})
      .finally(()=>{if(!cancelled)setLoading(false);});
    return()=>{cancelled=true;};
  },[order.id,initialDetails,attempt]);

  if(loading)return <div className="fixed inset-0 z-50 grid place-items-center bg-asphalt/70 p-3"><div role="status" className="w-full max-w-2xl bg-white p-8 text-center text-sm text-steel">Loading this order's payment and delivery details…</div></div>;
  if(error||!details)return <div className="fixed inset-0 z-50 grid place-items-center bg-asphalt/70 p-3"><div className="w-full max-w-2xl bg-white p-6 sm:p-8"><div className="flex items-start justify-between gap-4"><div><p className="font-mono text-xs text-amber-dim">{order.tracking_id}</p><h2 className="mt-1 font-display text-2xl font-bold">Manage order</h2></div><button type="button" aria-label="Close manage order" onClick={onClose}><Icon name="close"/></button></div><p role="alert" className="mt-5 bg-route/10 p-3 text-sm text-route">{error||"Order details are unavailable."}</p><button type="button" onClick={()=>setAttempt((value)=>value+1)} className="mt-4 min-h-11 bg-asphalt px-4 py-3 text-sm font-semibold text-white">Retry details</button></div></div>;
  return <ManageOrderModal order={order} trucks={trucks} drivers={drivers} payments={details.payments} proof={details.proof ?? undefined} onClose={onClose} onSaved={onSaved} onDeliveryRefresh={onDeliveryRefresh}/>;
}

function ManageOrderModal({ order, trucks, drivers, payments, proof, onClose, onSaved, onDeliveryRefresh }: { order:AdminOrder; trucks:Truck[]; drivers:Driver[]; payments:Payment[]; proof?:DeliveryProof; onClose:()=>void; onSaved:()=>void; onDeliveryRefresh:()=>void|Promise<void> }) {
  const [activeAction,setActiveAction]=useState<ManageOrderAction|null>(null); const [error,setError]=useState("");
  const [cancelReason,setCancelReason]=useState("");
  const [dispatchReady,setDispatchReady]=useState(false);
  const [confirmDelete,setConfirmDelete]=useState(false);
  const saving=activeAction!==null;
  const availableTrucks=trucks.filter(t=>t.status==="available"||t.id===order.truck_id);
  const orderPayments=payments.filter(p=>p.order_id===order.id);
  const canDeleteOrder=order.status==="cancelled"&&!order.driver_id&&!order.truck_id;
  const busyGuidanceId=manageOrderBusyGuidanceId(order.id);
  const busyReason=manageOrderBusyMessage(activeAction);
  const assignmentGuidanceId=`manage-order-assignment-guidance-${order.id}`;
  const assignmentDisabledReason=!dispatchReady
    ? "Assignment is locked until dispatch eligibility is confirmed. Review the service date and dispatch details above."
    : !availableTrucks.length
    ? "Assignment is locked because no available truck is eligible for this order."
    : !drivers.length
      ? "Assignment is locked because no driver profiles are available."
      : "";
  async function run(actionName:ManageOrderAction,action:()=>Promise<void>){setActiveAction(actionName);setError("");try{await action();await onSaved();}catch(err){setError(err instanceof Error?err.message:"Update failed.");setActiveAction(null);}}
  async function assign(event:FormEvent<HTMLFormElement>){event.preventDefault();const form=new FormData(event.currentTarget);const truckId=String(form.get("truckId")),driverId=String(form.get("driverId"));if(order.driver_id||order.truck_id){const reason=String(form.get("reassignReason")??"").trim();if(reason.length<5){setError("Reassignment reason must be at least 5 characters.");return;}await run("assign",()=>adminReassignOrder(order.id,truckId,driverId,reason));return;}await run("assign",()=>assignOrder(order.id,truckId,driverId));}
  async function cancelOrder(){if(cancelReason.trim().length<5){setError("Cancellation reason must be at least 5 characters.");return;}await run("cancel",()=>adminCancelOrder(order.id,cancelReason));}
  async function deleteOrder(){await run("delete",async()=>{const {error:deleteError}=await supabase.rpc("admin_delete_cancelled_order",{p_order_id:order.id});if(deleteError)throw new Error(deleteError.message);});}
  const truck=trucks.find(t=>t.id===order.truck_id); const driver=drivers.find(d=>d.id===order.driver_id);
  const assignedDriverName=driver?.full_name?.trim()||driver?.phone?.trim()||order.driver_name||"Not assigned";
  const assignedPlate=truck?.plate_number?.trim()||order.plate_number||"Not assigned";
  return <div className="fixed inset-0 z-50 bg-asphalt/70 p-3 grid place-items-center"><div aria-busy={saving} className="bg-white w-full max-w-2xl max-h-[94vh] overflow-y-auto p-5 sm:p-8"><div className="flex justify-between gap-3"><div><p className="font-mono text-xs text-amber-dim">{order.tracking_id}</p><h2 className="font-display font-bold text-2xl mt-1">Manage order</h2></div><button type="button" aria-label="Close manage order" onClick={onClose}><Icon name="close"/></button></div>{error&&<p role="alert" className="mt-4 text-route text-sm bg-route/10 p-3">{error}</p>}<AdminManageOrderActionStatus orderId={order.id} action={activeAction}/>
    <div className="mt-5 grid gap-3 border border-asphalt/10 bg-[#f5f3ed] p-4 sm:grid-cols-2">
    <div><p className="font-mono text-[10px] uppercase tracking-[.14em] text-steel">Route</p><p className="mt-2 text-sm font-semibold">{order.pickup_address} <span className="text-steel">→</span> {order.dropoff_address}</p></div>
    <div><p className="font-mono text-[10px] uppercase tracking-[.14em] text-steel">Assigned vehicle</p><p className="mt-2 text-sm font-semibold">{assignedDriverName}</p><p className="mt-1 text-xs text-steel">Plate {assignedPlate} · {truck?.vehicle_type ?? order.vehicle_type}</p></div>
  </div>
    <AdminOrderSchedule orderId={order.id} status={order.status} disabled={saving} onBusyChange={(busy)=>setActiveAction(busy?"schedule":null)} onDispatchReady={setDispatchReady} onUpdated={onDeliveryRefresh}/>
    <AdminCompleteDelivery orderId={order.id} status={order.status} disabled={saving} onBusyChange={(busy)=>setActiveAction(busy?"delivery":null)} onCompleted={onDeliveryRefresh} onCloseAfterCompletion={onClose}/>
    <div className="mt-6 border border-asphalt/10 p-4"><p className="text-xs text-steel">Current workflow</p><div className="flex flex-wrap gap-2 mt-3">{["placed","accepted","in_transit","delivered","cancelled"].map(s=><span key={s} className={`px-3 py-2 text-xs capitalize ${order.status===s?(s==="cancelled"?"bg-red-100 text-red-800 font-semibold":"bg-amber text-asphalt font-semibold"):"bg-[#f5f3ed] text-steel"}`}>{s.replace("_"," ")}</span>)}</div>{order.status==="accepted"&&<AdminManageOrderActionButton orderId={order.id} action="transit" activeAction={activeAction} idleLabel="Start transit" busyLabel="Starting transit…" type="button" onClick={()=>run("transit",()=>transitionOrder(order.id,"in_transit"))} title="Start this accepted order in transit" className="bg-asphalt text-white px-4 py-3 text-sm font-semibold mt-4"/>}{!["cancelled","delivered"].includes(order.status)&&<div className="mt-4 border border-red-200 bg-red-50 p-4"><label className="text-xs font-semibold text-red-950">Admin cancellation reason<textarea value={cancelReason} disabled={saving} onChange={(event)=>setCancelReason(event.target.value)} maxLength={500} rows={3} placeholder="Required. Example: Customer request, wrong assignment, duplicate order." className="mt-2 block w-full border border-red-200 bg-white px-3 py-3 text-sm text-asphalt outline-none focus:border-route disabled:opacity-50"/></label><div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"><p className="text-xs text-red-900">Cancel removes this order from active dispatch and releases the assigned truck when safe. Payments stay in Finance for refund/correction review.</p><AdminManageOrderActionButton orderId={order.id} action="cancel" activeAction={activeAction} idleLabel="Cancel order" busyLabel="Cancelling…" type="button" onClick={cancelOrder} disabledReason={cancelReason.trim().length>=5?"":"Cancellation reason must be at least 5 characters."} title="Cancel this order and release dispatch resources when safe" className="shrink-0 bg-route px-4 py-3 text-sm font-semibold text-white"/></div></div>}{order.status==="cancelled"&&<div className="mt-4 border border-red-200 bg-red-50 p-4 text-sm text-red-900"><p className="font-semibold">Cancelled by {order.cancellation_source ?? "customer"}</p><p className="mt-2 whitespace-pre-wrap">{order.cancellation_reason ?? "No cancellation reason recorded."}</p>{order.cancelled_at&&<p className="mt-2 text-xs text-red-700">{new Date(order.cancelled_at).toLocaleString()}</p>}<p className="mt-3 text-xs text-steel">Payments are not refunded automatically. Review them in Finance.</p>{canDeleteOrder&&<div className="mt-4 border-t border-red-200 pt-4"><p className="text-xs leading-5 text-red-900">Permanent deletion is available only for cancelled, unassigned orders. The database will reject this action if any payment, receipt, delivery, commission, settlement, rating or audit history exists.</p>{!confirmDelete?<AdminManageOrderActionButton orderId={order.id} action="delete" activeAction={activeAction} idleLabel="Delete order" type="button" onClick={()=>setConfirmDelete(true)} title="Review permanent deletion for this cancelled order" className="mt-3 w-full border border-route bg-white px-4 py-3 text-sm font-semibold text-route sm:w-auto"/>:<div className="mt-3 border border-route bg-white p-3"><p className="font-semibold text-route">Permanently delete {order.tracking_id}?</p><p className="mt-1 text-xs text-red-900">This cannot be undone.</p><div className="mt-3 flex flex-col gap-2 sm:flex-row"><button type="button" disabled={saving} aria-describedby={saving?busyGuidanceId:undefined} title={saving?busyReason:"Keep this cancelled order"} onClick={()=>setConfirmDelete(false)} className="border border-asphalt/20 px-4 py-3 text-sm font-semibold text-asphalt disabled:cursor-not-allowed disabled:opacity-40">Keep order</button><AdminManageOrderActionButton orderId={order.id} action="delete" activeAction={activeAction} idleLabel="Permanently delete order" busyLabel="Deleting…" type="button" onClick={deleteOrder} title="Permanently delete this cancelled unassigned order" className="bg-route px-4 py-3 text-sm font-semibold text-white"/></div></div>}</div>}</div>}</div>
    {order.status==="in_transit"&&<ProofOfDeliveryForm orderId={order.id} activeAction={activeAction} onSubmit={(input)=>run("delivery",()=>submitDeliveryProof(input))}/>}
    {proof&&<div className="mt-5 border border-emerald-700/30 bg-emerald-50 p-4"><h3 className="font-semibold text-emerald-800">Proof of delivery recorded</h3><p className="text-sm mt-2">Received by {proof.recipient_name} · {new Date(proof.delivered_at).toLocaleString()}</p>{proof.delivery_note&&<p className="text-xs text-steel mt-2">{proof.delivery_note}</p>}<div className="flex gap-4 mt-3"><button onClick={()=>openDeliveryProof(proof.photo_path)} className="text-xs font-semibold text-amber-dim">View photo</button><button onClick={()=>openDeliveryProof(proof.signature_path)} className="text-xs font-semibold text-amber-dim">View signature</button></div></div>}
    {order.status!=="cancelled"&&order.status!=="delivered"&&<form onSubmit={assign} aria-busy={activeAction==="assign"} className="mt-5 border border-asphalt/10 p-4"><h3 className="font-semibold">Assign truck & driver</h3><div className="grid sm:grid-cols-2 gap-3 mt-4"><Select name="truckId" label="Truck" defaultValue={order.truck_id??""} options={availableTrucks.map(t=>[t.id,`${t.plate_number} · ${t.status}`])} disabled={saving}/><Select name="driverId" label="Driver" defaultValue={order.driver_id??""} options={drivers.map(d=>[d.id,d.full_name||d.phone||"Driver"])} disabled={saving}/></div>{(order.driver_id||order.truck_id)&&<label className="mt-3 block text-xs font-semibold">Reassignment reason<textarea name="reassignReason" required minLength={5} maxLength={500} rows={2} className="mt-2 block w-full border border-asphalt/20 px-3 py-3 text-sm"/></label>}{assignmentDisabledReason&&<p id={assignmentGuidanceId} className="text-xs text-route mt-3">{assignmentDisabledReason}</p>}<AdminManageOrderActionButton orderId={order.id} action="assign" activeAction={activeAction} idleLabel="Assign & accept" busyLabel="Assigning…" disabledReason={assignmentDisabledReason} guidanceId={assignmentGuidanceId} title="Assign truck and driver to this order" className="bg-asphalt text-white px-4 py-3 text-sm font-semibold mt-4"/></form>}
    <div className="mt-5 border border-asphalt/10"><div className="p-4 border-b border-asphalt/10"><h3 className="font-semibold">Payment evidence</h3><p className="text-xs text-steel mt-1">Invoice total: ETB {Number(order.price_etb ?? 0).toLocaleString()}</p></div>{orderPayments.length?orderPayments.map(payment=><div key={payment.id} className="p-4 border-b border-asphalt/10 last:border-0 flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between"><div><p className="text-sm font-semibold">ETB {Number(payment.amount_etb).toLocaleString()} · <span className="capitalize">{payment.event.replace("_"," ")}</span></p><p className="text-xs text-steel mt-1">{payment.provider}{payment.provider_ref?` · ${payment.provider_ref}`:""}</p><p className={`text-xs mt-1 ${payment.receipt_path?"text-emerald-700":"text-steel"}`}>{payment.receipt_path?"Customer receipt attached":"No customer receipt attached"}</p></div>{payment.receipt_path&&<button type="button" onClick={()=>openPaymentReceipt(payment.receipt_path!)} className="border border-emerald-700 text-emerald-800 px-3 py-2 text-xs font-semibold">Open receipt</button>}</div>):<p className="p-4 text-xs text-steel">No payment records yet.</p>}</div>
    <div className="mt-5 flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-steel">{orderPayments.length} {orderPayments.length===1?"payment record":"payment records"} · {order.payment_status.replace("_"," ")}</p><button onClick={()=>printInvoice(order,truck,driver,orderPayments)} className="border border-asphalt px-4 py-3 text-sm font-semibold">Invoice / receipt PDF</button></div>
  </div></div>;
}

function Select({name,label,options,defaultValue,disabled=false}:{name:string;label:string;options:string[][];defaultValue:string;disabled?:boolean}){return <label className="text-xs font-semibold">{label}<select name={name} required defaultValue={defaultValue} disabled={disabled} className="block w-full border border-asphalt/20 px-3 py-3 mt-2 bg-white text-sm disabled:opacity-50"><option value="" disabled>Select {label.toLowerCase()}</option>{options.map(([value,text])=><option key={value} value={value}>{text}</option>)}</select></label>}

function ProofOfDeliveryForm({orderId,activeAction,onSubmit}:{orderId:string;activeAction:ManageOrderAction|null;onSubmit:(input:{orderId:string;recipientName:string;deliveryNote:string;photo:File;signature:Blob})=>void}){
  const canvas=useRef<HTMLCanvasElement>(null); const drawing=useRef(false); const [signed,setSigned]=useState(false); const [error,setError]=useState("");
  const saving=activeAction!==null;
  function point(event:PointerEvent<HTMLCanvasElement>){const target=canvas.current!;const rect=target.getBoundingClientRect();return {x:(event.clientX-rect.left)*(target.width/rect.width),y:(event.clientY-rect.top)*(target.height/rect.height)}}
  function start(event:PointerEvent<HTMLCanvasElement>){event.currentTarget.setPointerCapture(event.pointerId);drawing.current=true;const context=canvas.current?.getContext("2d");const p=point(event);context?.beginPath();context?.moveTo(p.x,p.y);setSigned(true)}
  function move(event:PointerEvent<HTMLCanvasElement>){if(!drawing.current)return;const context=canvas.current?.getContext("2d");const p=point(event);if(context){context.lineWidth=3;context.lineCap="round";context.strokeStyle="#1d222a";context.lineTo(p.x,p.y);context.stroke()}}
  function stop(){drawing.current=false}
  function clear(){const target=canvas.current;target?.getContext("2d")?.clearRect(0,0,target.width,target.height);setSigned(false)}
  async function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();setError("");const form=new FormData(event.currentTarget);const photo=form.get("photo");if(!(photo instanceof File)||!photo.size){setError("Delivery photo is required.");return}if(!signed||!canvas.current){setError("Recipient signature is required.");return}canvas.current.toBlob(blob=>{if(!blob){setError("Could not save signature.");return}onSubmit({orderId,recipientName:String(form.get("recipientName")),deliveryNote:String(form.get("deliveryNote")||""),photo,signature:blob})},"image/png")}
  return <form onSubmit={submit} aria-busy={activeAction==="delivery"} className="mt-5 border-2 border-emerald-700/30 p-4"><h3 className="font-semibold text-emerald-800">Proof of delivery</h3><p className="text-xs text-steel mt-1">Photo and signature are required before delivery is completed.</p>{error&&<p role="alert" className="text-xs text-route bg-route/10 p-2 mt-3">{error}</p>}<div className="grid sm:grid-cols-2 gap-3 mt-4"><Field name="recipientName" label="Received by"/><label className="text-xs font-semibold">Delivery photo<input name="photo" type="file" accept="image/*" capture="environment" required disabled={saving} className="block w-full border border-asphalt/20 px-3 py-3 mt-2 text-sm disabled:opacity-50"/></label></div><label className="block text-xs font-semibold mt-3">Delivery note<textarea name="deliveryNote" rows={3} disabled={saving} className="block w-full border border-asphalt/20 px-3 py-3 mt-2 text-sm disabled:opacity-50" placeholder="Package condition, recipient comment…"/></label><div className="mt-3"><div className="flex justify-between"><span className="text-xs font-semibold">Recipient signature</span><button type="button" disabled={saving} aria-describedby={saving?manageOrderBusyGuidanceId(orderId):undefined} title={saving?manageOrderBusyMessage(activeAction):"Clear recipient signature"} onClick={clear} className="text-xs text-route disabled:cursor-not-allowed disabled:opacity-40">Clear</button></div><canvas ref={canvas} width={600} height={180} onPointerDown={start} onPointerMove={move} onPointerUp={stop} onPointerCancel={stop} className="w-full h-36 border border-asphalt/20 bg-white mt-2 touch-none"/></div><AdminManageOrderActionButton orderId={orderId} action="delivery" activeAction={activeAction} idleLabel="Submit proof & mark delivered" busyLabel="Uploading proof…" title="Submit delivery proof and mark this order delivered" className="w-full bg-emerald-700 text-white py-4 mt-4 font-semibold"/></form>
}

function CreateModal({ kind, onClose, onSaved }: { kind:"order"|"customer"|"truck"; onClose:()=>void; onSaved:()=>void }) {
  const [saving,setSaving]=useState(false); const [error,setError]=useState("");
  async function submit(event:FormEvent<HTMLFormElement>) { event.preventDefault(); setSaving(true); setError(""); const form=new FormData(event.currentTarget); try {
    if(kind==="order") await createOrder({customerName:String(form.get("customerName")),customerPhone:String(form.get("customerPhone")),pickupAddress:String(form.get("pickupAddress")),dropoffAddress:String(form.get("dropoffAddress")),cargoDescription:String(form.get("cargoDescription")||""),vehicleType:String(form.get("vehicleType")),priceEtb:Number(form.get("priceEtb"))});
    if(kind==="customer") await createCustomer({fullName:String(form.get("fullName")),phone:String(form.get("phone")),email:String(form.get("email")||""),companyName:String(form.get("companyName")||"")});
    if(kind==="truck") await createTruck({plateNumber:String(form.get("plateNumber")),vehicleType:String(form.get("vehicleType")),capacityTons:Number(form.get("capacityTons")||0)});
    onSaved();
  } catch(err){setError(err instanceof Error?err.message:"Save failed."); setSaving(false);} }
  return <div className="fixed inset-0 z-50 bg-asphalt/70 p-4 grid place-items-center"><form onSubmit={submit} className="bg-white w-full max-w-xl max-h-[90vh] overflow-y-auto p-6 sm:p-8"><div className="flex justify-between items-center"><h2 className="font-display font-bold text-2xl capitalize">New {kind}</h2><button type="button" onClick={onClose}><Icon name="close"/></button></div>{error&&<p className="mt-4 text-route text-sm bg-route/10 p-3">{error}</p>}<div className="grid sm:grid-cols-2 gap-4 mt-6">
    {kind==="order"&&<><Field name="customerName" label="Customer name"/><Field name="customerPhone" label="Phone"/><Field name="pickupAddress" label="Pickup address"/><Field name="dropoffAddress" label="Delivery address"/><Field name="cargoDescription" label="Cargo description"/><Field name="vehicleType" label="Vehicle type"/><Field name="priceEtb" label="Price ETB" type="number"/></>}
    {kind==="customer"&&<><Field name="fullName" label="Full name"/><Field name="phone" label="Phone"/><Field name="email" label="Email" type="email" required={false}/><Field name="companyName" label="Company" required={false}/></>}
    {kind==="truck"&&<><Field name="plateNumber" label="Plate number"/><Field name="vehicleType" label="Vehicle type"/><Field name="capacityTons" label="Capacity (tons)" type="number" required={false}/></>}
  </div><button disabled={saving} className="w-full bg-asphalt text-white py-4 mt-6 font-semibold disabled:opacity-50">{saving?"Saving…":"Save to Supabase"}</button></form></div>;
}
function Field({name,label,type="text",required=true,defaultValue,min,step}:{name:string;label:string;type?:string;required?:boolean;defaultValue?:string;min?:number;step?:string}) { return <label className="text-xs font-semibold">{label}<input name={name} type={type} required={required} defaultValue={defaultValue} min={type==="number"?(min??0):undefined} step={step} className="block w-full border border-asphalt/20 px-3 py-3 mt-2 outline-none focus:border-amber font-normal text-sm"/></label>; }
