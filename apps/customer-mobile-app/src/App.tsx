import { useEffect, useRef, useState, type ReactNode } from "react";
import { CustomerBiometricGate } from './CustomerBiometricLock';
import type { CustomerIdentity } from "./auth/CustomerAuthBoundary";
import { CustomerBookingJourney } from "./CustomerBookingJourney";
import { CustomerHomePage } from "./CustomerHomePage";
import { CustomerOrdersV4Page as CustomerOrdersPage } from "./CustomerOrdersV4Page";
import { CustomerOrderDetailsPage } from "./CustomerOrderDetailsPage";
import { CustomerProfileV4Page as CustomerProfilePage } from "./CustomerProfileV4Page";
import { CustomerPaymentsPage } from "./CustomerPaymentsPage";
import { CustomerTrackingPage } from "./CustomerTrackingPage";
import { CustomerSavedLocationsPage, CustomerHelpPage, CustomerSettingsPage } from "./CustomerUtilityPages";
import { useCustomerLanguage } from "./customer-language";
import { loadCustomerRoutePreview, type CustomerPlaceOption, type CustomerRoutePreview } from "./customer-quote.service";
import type { CreatedCustomerOrder } from "./customer-order.service-v2";
import { customerTruckByKey } from "./customer-vehicle-catalog";
import { captureAnalyticsEvent, captureAnalyticsVirtualPageview } from "./services/analytics";
import "./customer-v4-parity.css";
import { customerSmartCopy } from "./customer-place-presentation";

type Page = "home" | "orders" | "order" | "track" | "payments" | "profile" | "saved" | "help" | "settings";
type NavPage = "home" | "orders" | "profile";

function NavIcon({ name }: { name: NavPage | "book" }) {
  const icons: Record<NavPage | "book", ReactNode> = {
    home: <><path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10.5V20h13v-9.5"/><path d="M9 20v-6h6v6"/></>,
    orders: <><rect x="5" y="4" width="14" height="16" rx="2"/><path d="M9 4V2h6v2M8 9h8M8 13h8M8 17h5"/></>,
    profile: <><circle cx="12" cy="8" r="4"/><path d="M4.5 21a7.5 7.5 0 0 1 15 0"/></>,
    book: <><circle cx="12" cy="12" r="9"/><path d="M12 7v10M7 12h10"/></>,
  };
  return <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{icons[name]}</svg>;
}

function BottomNav({ page, bookingOpen, setPage, onBook }: { page: Page; bookingOpen: boolean; setPage: (page: NavPage) => void; onBook: () => void }) {
  const { ui, language } = useCustomerLanguage();
  const items: Array<{ page: NavPage | "book"; label: string }> = [
    { page: "home", label: ui.home },
    { page: "book", label: customerSmartCopy[language].book },
    { page: "orders", label: ui.orders },
    { page: "profile", label: ui.profile },
  ];
  return <nav className="customer-final-bottom-nav customer-four-nav" aria-label="Customer navigation">
    {items.map(item => {
      const active = item.page === "book" ? bookingOpen : !bookingOpen && page === item.page;
      return <button type="button" key={item.page} className={active ? "active" : ""} aria-current={active ? "page" : undefined} onClick={() => item.page === "book" ? onBook() : setPage(item.page)}><NavIcon name={item.page}/><small>{item.label}</small></button>;
    })}
  </nav>;
}

export default function App({ identity }: { identity: CustomerIdentity }) {
  const [page, setPage] = useState<Page>("home");
  const [previousPage, setPreviousPage] = useState<Page>("home");
  const [trackingOrderId, setTrackingOrderId] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [bookingStarted, setBookingStarted] = useState(false);
  const [bookingCompleted, setBookingCompleted] = useState(false);
  const [bookingVersion, setBookingVersion] = useState(0);
  const [pickup, setPickup] = useState("");
  const [dropoff, setDropoff] = useState("");
  const [pickupPlace, setPickupPlace] = useState<CustomerPlaceOption | null>(null);
  const [dropoffPlace, setDropoffPlace] = useState<CustomerPlaceOption | null>(null);
  const [selectedTruck, setSelectedTruck] = useState("dry-cargo");
  const [routePreview, setRoutePreview] = useState<CustomerRoutePreview | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState("");
  const previousAnalyticsView = useRef("home");

  const truck = customerTruckByKey(selectedTruck);
  useEffect(() => {
    const back = (event: Event) => {
      if (page !== 'home') { event.preventDefault(); setBookingOpen(false); setPage('home'); }
    };
    window.addEventListener('hallo-native-back', back);
    return () => window.removeEventListener('hallo-native-back', back);
  }, [page]);


  useEffect(() => {
    const view = bookingOpen ? "book" : page;
    if (previousAnalyticsView.current === view) return;
    previousAnalyticsView.current = view;
    captureAnalyticsVirtualPageview("/" + view);
  }, [bookingOpen, page]);

  useEffect(() => {
    if (!pickupPlace || !dropoffPlace) {
      setRoutePreview(null);
      setRouteLoading(false);
      setRouteError("");
      return;
    }
    const controller = new AbortController();
    setRoutePreview(null);
    setRouteLoading(true);
    setRouteError("");
    void loadCustomerRoutePreview(identity.userId, {
      pickup: pickupPlace,
      dropoff: dropoffPlace,
      vehicleType: truck.label,
      signal: controller.signal,
    }).then((route) => {
      if (!controller.signal.aborted) setRoutePreview(route);
    }).catch((error: unknown) => {
      if (controller.signal.aborted || (error as Error).name === "AbortError") return;
      setRouteError(error instanceof Error ? error.message : "Truck route could not be calculated.");
      captureAnalyticsEvent("route_not_found", { outcome: "failed", workflow: "customer_booking", reason_code: "route_preview_unavailable" });
    }).finally(() => {
      if (!controller.signal.aborted) setRouteLoading(false);
    });
    return () => controller.abort();
  }, [dropoffPlace, identity.userId, pickupPlace, truck.label]);

  function changePickup(value: string) {
    setPickup(value);
    if (pickupPlace?.label !== value) setPickupPlace(null);
  }
  function changeDropoff(value: string) {
    setDropoff(value);
    if (dropoffPlace?.label !== value) setDropoffPlace(null);
  }
  function selectPickup(place: CustomerPlaceOption) { setPickup(place.label); setPickupPlace(place); }
  function selectDropoff(place: CustomerPlaceOption) { setDropoff(place.label); setDropoffPlace(place); }
  function swapPlaces() {
    if (!pickupPlace || !dropoffPlace) return;
    setPickup(dropoffPlace.label); setPickupPlace(dropoffPlace);
    setDropoff(pickupPlace.label); setDropoffPlace(pickupPlace);
  }
  function resetRoute() {
    setPickup(""); setDropoff(""); setPickupPlace(null); setDropoffPlace(null); setRoutePreview(null); setRouteError("");
  }
  function navigate(next: Page) {
    setBookingOpen(false);
    setPreviousPage(page);
    if (next !== "track") setTrackingOrderId(null);
    setPage(next);
  }
  function openOrder(orderId: string) {
    setSelectedOrderId(orderId);
    setPreviousPage(page);
    setPage("order");
  }
  function openTracking(orderId?: string | null) {
    if (orderId) setTrackingOrderId(orderId);
    setPreviousPage(page);
    setPage("track");
  }
  function openBooking() {
    if (bookingCompleted) {
      setBookingVersion(version => version + 1);
      setBookingCompleted(false);
      resetRoute();
      setSelectedTruck("dry-cargo");
    }
    setBookingStarted(true);
    setBookingOpen(true);
  }
  function handleOrderCreated(_order: CreatedCustomerOrder) {
    setBookingCompleted(true);
  }

  let content: ReactNode;
  if (page === "home") {
    content = <CustomerHomePage userId={identity.userId} fullName={identity.fullName} onBook={openBooking} onOrders={() => navigate("orders")} onTrack={(orderId) => openTracking(orderId)} onPayments={() => navigate("payments")} onSaved={() => navigate("saved")} onSupport={() => navigate("help")} onOrder={openOrder}/>;
  } else if (page === "orders") {
    content = <CustomerOrdersPage userId={identity.userId} onHome={() => navigate("home")} onNewOrder={openBooking} onTrackOrder={(orderId) => openTracking(orderId)} onOpenOrder={openOrder}/>;
  } else if (page === "order" && selectedOrderId) {
    content = <CustomerOrderDetailsPage userId={identity.userId} orderId={selectedOrderId} onBack={() => setPage(previousPage === "order" ? "orders" : previousPage)} onTrack={() => openTracking(selectedOrderId)}/>;
  } else if (page === "track") {
    content = <CustomerTrackingPage userId={identity.userId} initialOrderId={trackingOrderId} onHome={() => navigate("home")} onOrders={() => navigate("orders")}/>;
  } else if (page === "payments") {
    content = <CustomerPaymentsPage userId={identity.userId} onHome={() => navigate("home")}/>;
  } else if (page === "saved") {
    content = <CustomerSavedLocationsPage userId={identity.userId} onBack={() => setPage(previousPage)} onProfile={() => navigate("profile")}/>;
  } else if (page === "help") {
    content = <CustomerHelpPage onBack={() => setPage(previousPage)} onOrders={() => navigate("orders")}/>;
  } else if (page === "settings") {
    content = <CustomerSettingsPage onBack={() => setPage(previousPage)}/>;
  } else {
    content = <CustomerProfilePage userId={identity.userId} onSavedLocations={() => navigate("saved")} onHelp={() => navigate("help")} onSettings={() => navigate("settings")}/>;
  }

  return <CustomerBiometricGate userId={identity.userId}><div className="customer-app-shell customer-final-shell"><div className="phone-stage customer-final-stage">
    {!bookingOpen && content}
    <BottomNav page={page} bookingOpen={bookingOpen} setPage={navigate} onBook={openBooking}/>
    {bookingStarted && <div className="customer-booking-layer" hidden={!bookingOpen} inert={!bookingOpen} aria-hidden={!bookingOpen}><CustomerBookingJourney
      key={bookingVersion}
      userId={identity.userId}
      pickup={pickup}
      dropoff={dropoff}
      pickupPlace={pickupPlace}
      dropoffPlace={dropoffPlace}
      selectedTruck={selectedTruck}
      routePreview={routePreview}
      routeLoading={routeLoading}
      routeError={routeError}
      onPickupChange={changePickup}
      onDropoffChange={changeDropoff}
      onPickupSelect={selectPickup}
      onDropoffSelect={selectDropoff}
      onSwap={swapPlaces}
      onReset={resetRoute}
      onTruckChange={setSelectedTruck}
      onClose={() => setBookingOpen(false)}
      onCreated={handleOrderCreated}
      onViewOrder={(orderId) => { setBookingOpen(false); openOrder(orderId); }}
    /></div>}
  </div></div></CustomerBiometricGate>;
}
