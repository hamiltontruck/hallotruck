import { AdminDriverPaymentConfirmation, useDriverPaymentConfirmationLabels } from "./AdminDriverPaymentConfirmation";
import { AdminCompleteDelivery } from "./AdminCompleteDelivery";
import { useCallback, useEffect, useRef, useState } from "react";
import { PaymentCorrectionForm } from "./PaymentCorrectionForm";
import { openDeliveryProof, openPaymentReceipt, type AdminOrder, type DeliveryProof, type Payment } from "../../services/admin.service";
import {
  ADMIN_PAYMENT_EVENTS,
  ADMIN_PAYMENT_PAGE_SIZES,
  getAdminOrderFinancialDetails,
  getAdminPaymentLedgerPage,
  getAdminPaymentOrder,
  type AdminPaymentLedgerItem,
  type AdminPaymentLedgerPage,
} from "../../services/admin-payments.service";
import { supabase } from "../../services/supabase.client";

const EMPTY_PAGE: AdminPaymentLedgerPage = {
  items: [],
  page: 1,
  pageSize: 100,
  total: 0,
  totalPages: 1,
  allCount: 0,
  statusCounts: { all: 0 },
  summary: {
    releasedGross: 0,
    refunded: 0,
    releasedNet: 0,
    heldEscrow: 0,
    initiated: 0,
    paymentCount: 0,
    deliveryProofCount: 0,
  },
};

function compactMoney(value: number) {
  return value >= 1_000_000 ? `${(value / 1_000_000).toFixed(1)}M` : value >= 1_000 ? `${(value / 1_000).toFixed(1)}K` : value.toLocaleString();
}

function SummaryCard({ label, value, money = true }: { label: string; value: number; money?: boolean }) {
  return <div className="border border-asphalt/10 bg-white p-4 sm:p-5"><p className="font-mono text-[10px] uppercase tracking-wide text-steel">{label}</p><p className="mt-3 font-display text-xl font-bold text-asphalt">{money ? `ETB ${compactMoney(value)}` : value.toLocaleString()}</p></div>;
}

function Pagination({ page, totalPages, onPage }: { page: number; totalPages: number; onPage: (page: number) => void }) {
  const start = Math.max(1, Math.min(page - 2, totalPages - 4));
  const pages = Array.from({ length: Math.min(5, totalPages) }, (_, index) => start + index).filter((value) => value <= totalPages);
  return <nav aria-label="Payment ledger pagination" className="mt-4 flex flex-wrap items-center justify-between gap-3 border border-asphalt/10 bg-white p-3"><button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} className="min-h-11 border border-asphalt/15 px-4 text-xs font-semibold disabled:opacity-35">Previous</button><div className="flex flex-wrap justify-center gap-2">{pages.map((value) => <button key={value} type="button" aria-current={value === page ? "page" : undefined} onClick={() => onPage(value)} className={`min-h-11 min-w-11 px-3 text-xs font-semibold ${value === page ? "bg-asphalt text-white" : "border border-asphalt/15 bg-white"}`}>{value}</button>)}</div><button type="button" disabled={page >= totalPages} onClick={() => onPage(page + 1)} className="min-h-11 border border-asphalt/15 px-4 text-xs font-semibold disabled:opacity-35">Next</button></nav>;
}

function LedgerRow({ item, onManage, onRefresh }: { item: AdminPaymentLedgerItem; onManage: (order: AdminOrder) => void; onRefresh: () => Promise<void> }) {
  const { payment, order, driver } = item;
  const confirmationCopy = useDriverPaymentConfirmationLabels();
  const [confirmationOrder, setConfirmationOrder] = useState<AdminOrder | null>(null);
  const [loadingConfirmation, setLoadingConfirmation] = useState(false);
  const [confirmationError, setConfirmationError] = useState(false);
  const confirmationId = `driver-payment-${payment.id}`;
  const [saving, setSaving] = useState(false);
  const [openingOrder, setOpeningOrder] = useState(false);
  const [error, setError] = useState("");
  const [correcting, setCorrecting] = useState(false);
  const [showEvidence, setShowEvidence] = useState(false);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState("");
  const [orderPayments, setOrderPayments] = useState<Payment[]>([]);
  const [deliveryProof, setDeliveryProof] = useState<DeliveryProof | null>(null);
  const nextEvent = payment.event === "initiated" ? "held_escrow" : payment.event === "held_escrow" ? "released" : null;
  const paymentAmount = Number(payment.amount_etb || 0);
  const deliveryLocked = nextEvent === "released" && order?.status !== "delivered";
  const canCorrect = payment.event === "held_escrow" || payment.event === "released";
  const cashPayment = ["cash", "cash_to_driver", "driver_cash"].includes(payment.provider.trim().toLowerCase().replaceAll(" ", "_"));
  const source = payment.raw_payload?.source;
  const directPayment = cashPayment || source === "driver_collection" || source === "admin_driver_collection";
  const canConfirm = Boolean(order?.driver_id) && order?.status === "delivered" && paymentAmount > 0
    && ((payment.event === "held_escrow" && !directPayment) || (payment.event === "released" && directPayment));
  const confirmationActive = loadingConfirmation || Boolean(confirmationOrder);

  async function openConfirmation() {
    if (!canConfirm || confirmationActive) return;
    setLoadingConfirmation(true);
    setConfirmationError(false);
    try {
      const current = await getAdminPaymentOrder(payment.order_id);
      if (!current?.driver_id || current.status !== "delivered") throw new Error("Assignment unavailable");
      setConfirmationOrder(current);
    } catch {
      setConfirmationError(true);
    } finally {
      setLoadingConfirmation(false);
    }
  }


  async function advance() {
    if (!nextEvent) return;
    setSaving(true);
    setError("");
    const { error: rpcError } = await supabase.rpc("admin_update_payment_event", { p_payment_id: payment.id, p_event: nextEvent });
    if (rpcError) {
      setError(rpcError.message);
      setSaving(false);
      return;
    }
    await onRefresh();
    setSaving(false);
  }

  async function receipt() {
    if (!payment.receipt_path) return;
    setError("");
    try {
      await openPaymentReceipt(payment.receipt_path);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Receipt could not be opened.");
    }
  }

  async function openOrder() {
    if (!order || openingOrder) return;
    setOpeningOrder(true);
    setError("");
    try {
      const fullOrder = await getAdminPaymentOrder(payment.order_id);
      if (!fullOrder) throw new Error("Linked order is not visible.");
      onManage(fullOrder);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Order could not be opened.");
    } finally {
      setOpeningOrder(false);
    }
  }

  async function toggleEvidence() {
    if (showEvidence) {
      setShowEvidence(false);
      return;
    }
    setShowEvidence(true);
    if (orderPayments.length || deliveryProof || detailsLoading) return;
    setDetailsLoading(true);
    setDetailsError("");
    try {
      const details = await getAdminOrderFinancialDetails(payment.order_id);
      setOrderPayments(details.payments);
      setDeliveryProof(details.proof as DeliveryProof | null);
    } catch (err) {
      setDetailsError(err instanceof Error ? err.message : "Could not load order evidence.");
    } finally {
      setDetailsLoading(false);
    }
  }

  return <div className="border-b border-asphalt/10 p-4 last:border-0 sm:px-6">
    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2"><p className="font-semibold text-base">ETB {paymentAmount.toLocaleString()}</p><span className="bg-amber/15 px-2.5 py-1.5 text-[10px] font-semibold capitalize text-amber-dim">{payment.event.replace("_", " ")}</span></div>
        <p className="mt-2 break-words font-mono text-xs text-asphalt">{order?.tracking_id ?? payment.order_id}</p>
        <p className="mt-1 break-words text-xs text-steel">{order ? `${order.pickup_address ?? "Unknown pickup"} → ${order.dropoff_address ?? "Unknown drop-off"}` : "Linked order is not visible."}</p>
        {order && <p className="mt-1 break-words text-xs text-steel">Customer: <span className="font-semibold text-asphalt">{order.customer_name ?? "Customer"}</span>{order.customer_phone ? ` · ${order.customer_phone}` : ""}</p>}
        <p className="mt-1 break-words text-xs text-steel">Driver: {driver?.full_name ?? driver?.phone ?? (order?.driver_id ? "Driver profile unavailable" : "Unassigned")}</p>
        <p className="mt-1 break-words text-xs text-steel">{payment.provider}{payment.provider_ref ? ` · Transaction ID: ${payment.provider_ref}` : " · No transaction ID"}</p>
        <p className={`mt-2 text-xs font-semibold ${payment.receipt_path ? "text-emerald-700" : "text-steel"}`}>{payment.receipt_path ? "Customer receipt attached" : "No customer receipt attached"}</p>
        {payment.event === "initiated" && <p className="mt-2 text-xs font-semibold text-amber-dim">Verification required — confirm this payment before holding it in escrow.</p>}
        {deliveryLocked && <p className="mt-2 text-xs text-route">Release is locked until this order is delivered.</p>}
        {error && <p className="mt-2 text-xs text-route">{error}</p>}
      </div>
      <div className="flex shrink-0 flex-wrap gap-2 sm:flex-col">
        {order && <button type="button" disabled={openingOrder} onClick={() => void openOrder()} className="min-h-11 border border-asphalt/20 px-3 py-2 text-xs font-semibold disabled:opacity-40">{openingOrder ? "Opening…" : "Open order"}</button>}
        <button type="button" onClick={toggleEvidence} className="min-h-11 border border-asphalt/20 px-3 py-2 text-xs font-semibold">{showEvidence ? "Hide evidence" : "Payment / delivery evidence"}</button>
        {payment.receipt_path && <button type="button" onClick={receipt} className="min-h-11 border border-emerald-700 px-3 py-2 text-xs font-semibold text-emerald-800">Open receipt</button>}
        {(nextEvent || canConfirm) && <div className="flex min-w-0 flex-wrap gap-2">
          {nextEvent && <button type="button" disabled={saving || deliveryLocked || confirmationActive} onClick={advance} className="min-h-11 bg-asphalt px-3 py-2 text-xs font-semibold text-white disabled:opacity-35">{saving ? "Saving…" : nextEvent === "held_escrow" ? "Verify payment" : "Release payment"}</button>}
          {canConfirm && <button type="button" disabled={saving || confirmationActive} aria-expanded={Boolean(confirmationOrder)} aria-controls={confirmationId} onClick={() => void openConfirmation()} className="min-h-11 min-w-0 whitespace-normal border border-asphalt px-3 py-2 text-xs font-semibold disabled:opacity-35">{confirmationCopy.title}</button>}
        </div>}
        {canCorrect && <button type="button" disabled={saving || confirmationActive} onClick={() => setCorrecting((value) => !value)} className="min-h-11 bg-route px-3 py-2 text-xs font-semibold text-white disabled:opacity-35">{correcting ? "Cancel correction" : "Correct / refund"}</button>}
      </div>
    </div>
    {loadingConfirmation && <p role="status" className="mt-3 text-sm">{confirmationCopy.loadingAssignment}</p>}
    {confirmationError && <p role="alert" className="mt-3 text-sm text-route">{confirmationCopy.assignmentError}</p>}
    {canConfirm && confirmationOrder?.driver_id && <div id={confirmationId} className="mt-4 min-w-0">
      <AdminDriverPaymentConfirmation
        key={payment.id}
        orderId={confirmationOrder.id}
        trackingId={confirmationOrder.tracking_id}
        driverId={confirmationOrder.driver_id}
        driver={confirmationOrder.driver_name ?? (driver && driver.id === confirmationOrder.driver_id ? driver.full_name ?? driver.phone : null) ?? "—"}
        plate={confirmationOrder.plate_number ?? "—"}
        ledgerPayment={payment}
        onCancel={() => setConfirmationOrder(null)}
        onConfirmed={() => { setConfirmationOrder(null); void onRefresh(); }}
      />
    </div>}
    {order && <AdminCompleteDelivery orderId={order.id} status={order.status ?? ""} disabled={saving} onBusyChange={setSaving} onCompleted={onRefresh} />}
    {showEvidence && <div className="mt-4 border border-asphalt/10 bg-[#f5f3ed] p-4">
      <p className="font-mono text-[10px] uppercase tracking-wide text-steel">Order-specific evidence</p>
      {detailsLoading && <p role="status" className="mt-3 text-xs text-steel">Loading this order's payment history and delivery proof…</p>}
      {detailsError && <p role="alert" className="mt-3 text-xs text-route">{detailsError}</p>}
      {!detailsLoading && !detailsError && <>
        <div className="mt-3 space-y-2">{orderPayments.length ? orderPayments.map((record) => <div key={record.id} className="flex flex-col justify-between gap-2 border-b border-asphalt/10 pb-2 text-xs last:border-0 min-[430px]:flex-row"><span><strong>ETB {Number(record.amount_etb).toLocaleString()}</strong> · {record.event.replace(/_/g, " ")} · {record.provider}</span>{record.receipt_path && <button type="button" onClick={() => openPaymentReceipt(record.receipt_path!)} className="font-semibold text-emerald-800">Open receipt</button>}</div>) : <p className="text-xs text-steel">No payment records for this order.</p>}</div>
        <div className="mt-4 border-t border-asphalt/10 pt-3">{deliveryProof ? <><p className="text-xs font-semibold text-emerald-800">Delivery proof recorded · {new Date(deliveryProof.delivered_at).toLocaleString()}</p><p className="mt-1 text-xs text-steel">Received by {deliveryProof.recipient_name}</p><div className="mt-2 flex flex-wrap gap-3"><button type="button" onClick={() => openDeliveryProof(deliveryProof.photo_path)} className="text-xs font-semibold text-amber-dim">View delivery photo</button><button type="button" onClick={() => openDeliveryProof(deliveryProof.signature_path)} className="text-xs font-semibold text-amber-dim">View signature</button></div></> : <p className="text-xs text-steel">No delivery proof recorded for this order.</p>}</div>
      </>}
    </div>}
    {correcting && <PaymentCorrectionForm paymentId={payment.id} paymentAmountEtb={paymentAmount} onCancel={() => setCorrecting(false)} onSubmitted={onRefresh} />}
  </div>;
}

export function AdminPaymentLedgerPanel({
  searchQuery,
  paymentStatus,
  page,
  pageSize,
  onPage,
  onPageSize,
  onStatus,
  onClearFilters,
  onManage,
  onParentReload,
}: {
  searchQuery: string;
  paymentStatus: string;
  page: number;
  pageSize: number;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
  onStatus: (status: string) => void;
  onClearFilters: () => void;
  onManage: (order: AdminOrder) => void;
  onParentReload: () => Promise<void>;
}) {
  const [data, setData] = useState<AdminPaymentLedgerPage>(EMPTY_PAGE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState(searchQuery);
  const requestSequence = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearchQuery(searchQuery), 300);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const load = useCallback(async () => {
    const requestId = ++requestSequence.current;
    setLoading(true);
    setError("");
    try {
      const result = await getAdminPaymentLedgerPage({ page, pageSize, event: paymentStatus, search: debouncedSearchQuery });
      if (requestId !== requestSequence.current) return;
      setData(result);
    } catch (err) {
      if (requestId !== requestSequence.current) return;
      setError(err instanceof Error ? err.message : "Could not load payment ledger.");
    } finally {
      if (requestId === requestSequence.current) setLoading(false);
    }
  }, [page, pageSize, paymentStatus, debouncedSearchQuery]);

  useEffect(() => { void load(); }, [load]);

  const currentLoad = useRef(load), currentParentReload = useRef(onParentReload);
  currentLoad.current = load; currentParentReload.current = onParentReload;
  const refresh = useCallback(async () => {
    await currentLoad.current();
    await currentParentReload.current();
  }, []);

  return <>
    <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4"><SummaryCard label="Released customer funds" value={data.summary.releasedNet}/><SummaryCard label="Held in escrow" value={data.summary.heldEscrow}/><SummaryCard label="Needs verification" value={data.summary.initiated}/><SummaryCard label="Payment records" value={data.summary.paymentCount} money={false}/></div>

    <fieldset className="mb-4 min-w-0 border border-asphalt/10 bg-white p-3 min-[360px]:p-4"><legend className="px-1 text-[10px] font-semibold uppercase tracking-wide text-steel">Payment status</legend><div className="flex min-w-0 flex-wrap gap-2" aria-label="Payment status">{ADMIN_PAYMENT_EVENTS.map((event) => <button key={event} type="button" aria-pressed={paymentStatus === event} onClick={() => onStatus(event)} className={`min-h-11 min-w-[5rem] flex-1 border px-3 py-2 text-[11px] font-semibold capitalize focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber min-[430px]:flex-none ${paymentStatus === event ? "border-asphalt bg-asphalt text-white" : "border-asphalt/10 bg-white text-steel"}`}>{event === "all" ? `All ${data.statusCounts.all ?? 0}` : `${event.replace(/_/g, " ")} ${data.statusCounts[event] ?? 0}`}</button>)}</div></fieldset>

    {paymentStatus !== "all" && <button type="button" onClick={onClearFilters} className="mb-4 text-xs font-semibold text-route underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-route">Clear Finance filters</button>}

    <div className="mb-4 flex flex-col gap-3 border border-asphalt/10 bg-white p-3 min-[430px]:flex-row min-[430px]:items-center min-[430px]:justify-between"><div className="text-xs text-steel"><span className="font-semibold text-asphalt">{data.total.toLocaleString()}</span> matching payments · Page {data.page} of {data.totalPages}</div><label className="flex items-center gap-2 text-xs font-semibold text-asphalt">Rows<select aria-label="Payments per page" value={data.pageSize} onChange={(event) => onPageSize(Number(event.target.value))} className="min-h-11 border border-asphalt/15 bg-white px-3">{ADMIN_PAYMENT_PAGE_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}</select></label></div>

    {error && <p role="alert" className="mb-4 border border-route/30 bg-route/10 p-3 text-sm text-route">{error}</p>}
    {loading ? <div role="status" className="border border-asphalt/10 bg-white p-10 text-center text-sm text-steel">Loading payment ledger…</div> : <div className="min-w-0 overflow-hidden border border-asphalt/10 bg-white"><div className="flex flex-wrap items-center justify-between gap-2 border-b border-asphalt/10 p-4 min-[360px]:p-5 sm:px-6"><h2 className="min-w-0 break-words font-display text-lg font-semibold">{searchQuery || paymentStatus !== "all" ? "Matching payments" : "Payment ledger"}</h2><span className="shrink-0 font-mono text-xs text-steel">{data.items.length} on page</span></div>{data.items.length ? data.items.map((item) => <LedgerRow key={item.payment.id} item={item} onManage={onManage} onRefresh={refresh}/>) : <p className="p-8 text-center text-sm text-steel">No matching payments.</p>}</div>}

    {data.totalPages > 1 && <Pagination page={data.page} totalPages={data.totalPages} onPage={onPage}/>}
  </>;
}
