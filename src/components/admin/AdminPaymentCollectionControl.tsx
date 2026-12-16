import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { AdminOrder } from "../../services/admin.service";
import { supabase } from "../../services/supabase.client";
import { type PaymentSummary } from "../../utils/paymentSummary";
import { LegacyRefundRestorationForm } from "./LegacyRefundRestorationForm";

type PaymentFilter = "action" | "anomaly" | "all" | "paid" | "partial" | "pending" | "unpaid" | "overpaid";
type PaymentState = "anomaly" | "paid" | "partial" | "pending" | "unpaid" | "overpaid";

type RefundSource = { id: string; provider: string; provider_ref: string | null; amount_etb: number; restored: number };
type OrderFinancialRow = {
  order: AdminOrder;
  state: PaymentState;
  deliveredAction: boolean;
  summary: Pick<PaymentSummary, "invoiceTotal" | "verifiedPaid" | "pendingVerification" | "balanceToPay" | "customerCredit" | "ledgerAnomaly" | "legacyRefundRestored">;
  refunds: RefundSource[] | null;
};
type CollectionPage = {
  rows: OrderFinancialRow[];
  page: number;
  pages: number;
  total: number;
  counts: Record<"all_count" | "anomaly_count" | "delivered_count" | "paid_count" | "partial_count" | "pending_count" | "unpaid_count" | "overpaid_count" | "outstanding" | "anomaly_amount", number>;
};

export function AdminPaymentCollectionControl({ onOpenControl, revision }: {
  onOpenControl: (order: AdminOrder) => void;
  revision: number;
}) {
  const [filter, setFilter] = useState<PaymentFilter>("action");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<CollectionPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestSequence = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => { setQuery(search.trim()); setPage(1); }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadLedger = useCallback(async () => {
    const request = ++requestSequence.current;
    setLoading(true);
    setError("");
    const { data: result, error: failure } = await supabase.rpc("admin_payment_collection_page", {
      p_page: page, p_filter: filter, p_search: query || null,
    });
    if (request !== requestSequence.current) return;
    if (failure) setError(failure.message);
    else setData(result as CollectionPage);
    setLoading(false);
  }, [page, filter, query, revision]);

  useEffect(() => {
    void loadLedger();
    const channel = supabase.channel("admin-payment-collection-control")
      .on("postgres_changes", { event: "*", schema: "public", table: "payments" }, loadLedger)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "financial_corrections" }, loadLedger)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, loadLedger)
      .subscribe();
    return () => { requestSequence.current++; void supabase.removeChannel(channel); };
  }, [loadLedger]);

  function selectFilter(next: PaymentFilter) {
    setFilter(next);
    setPage(1);
  }
  const counts = data?.counts;
  const anomalyEtb = counts?.anomaly_amount ?? 0;
  const outstandingEtb = counts?.outstanding ?? 0;
  const anomalyCount = counts?.anomaly_count ?? 0;
  const deliveredCount = counts?.delivered_count ?? 0;
  const visibleRows = error ? [] : data?.rows ?? [];

  return (
    <section className="mb-5 overflow-hidden rounded-2xl border border-asphalt/10 bg-white shadow-sm">
      <header className="border-b border-asphalt/10 bg-asphalt p-5 text-white sm:px-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="font-mono text-[10px] tracking-[.2em] text-amber">PAYMENT COLLECTION CONTROL</p>
            <h2 className="mt-2 font-display text-xl font-bold sm:text-2xl">Paid and unpaid orders</h2>
            <p className="mt-2 max-w-2xl text-xs leading-5 text-white/55">
              Delivery status and payment status are tracked separately. Ledger anomalies are isolated from ordinary collection work and original payment history stays immutable.
            </p>
          </div>
          <button type="button" onClick={() => void loadLedger()} disabled={loading} className="min-h-11 shrink-0 rounded-xl border border-white/20 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50">
            {loading ? "Refreshing…" : "↻ Refresh ledger"}
          </button>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4 sm:p-6 xl:grid-cols-7">
        <SummaryCard label="Ledger anomaly" value={anomalyCount} tone="danger" detail={`ETB ${anomalyEtb.toLocaleString()} excess refund`} />
        <SummaryCard label="Delivered · payment due" value={deliveredCount} tone="danger" detail={`ETB ${outstandingEtb.toLocaleString()} outstanding`} />
        <SummaryCard label="Paid" value={(counts?.paid_count ?? 0)} tone="success" detail="Verified balance cleared" />
        <SummaryCard label="Partially paid" value={(counts?.partial_count ?? 0)} tone="warning" detail="Balance remains" />
        <SummaryCard label="Verify receipt" value={(counts?.pending_count ?? 0)} tone="pending" detail="Customer submission pending" />
        <SummaryCard label="Unpaid" value={(counts?.unpaid_count ?? 0)} tone="neutral" detail="No verified payment" />
        <SummaryCard label="Overpaid" value={(counts?.overpaid_count ?? 0)} tone="credit" detail="Refund or credit due" />
      </div>

      {anomalyCount > 0 && (
        <div className="mx-4 mb-4 rounded-2xl border border-route bg-route/5 p-4 sm:mx-6 sm:mb-5">
          <p className="font-semibold text-route">Ledger anomaly requires Finance reconciliation — ETB {anomalyEtb.toLocaleString()}.</p>
          <p className="mt-1 text-xs leading-5 text-steel">Refunds exceed verified funds. Do not collect another payment or rewrite historical rows to hide this state. Restore only a proven invalid legacy refund using external evidence.</p>
        </div>
      )}

      {deliveredCount > 0 && (
        <div className="mx-4 mb-4 rounded-2xl border border-route/35 bg-route/5 p-4 sm:mx-6 sm:mb-5">
          <p className="font-semibold text-route">{deliveredCount} delivered order{deliveredCount === 1 ? "" : "s"} still need ordinary financial action.</p>
          <p className="mt-1 text-xs leading-5 text-steel">Verify a submitted receipt, record a missing payment, or collect the remaining balance. Anomalous ledgers are excluded from this ordinary collection count.</p>
        </div>
      )}

      {error && <p className="mx-4 mb-4 border border-route/30 bg-route/5 p-3 text-xs text-route sm:mx-6">{error}</p>}

      <label className="block px-4 pb-4 text-sm font-semibold sm:px-6">
        Search orders
        <input
          type="search"
          value={search}
          onChange={(event) => {
            const value = event.target.value;
            if (!search.trim() && value.trim()) selectFilter("all");
            setSearch(value);
          }}
          placeholder="Tracking number, customer, phone or reference"
          className="mt-2 block min-h-11 w-full min-w-0 rounded-xl border border-asphalt/20 bg-white px-3 text-base font-normal focus:border-asphalt"
        />
      </label>

      <div className="flex gap-2 overflow-x-auto border-y border-asphalt/10 bg-[#f8f7f2] px-4 py-3 sm:px-6">
        <FilterButton active={filter === "action"} onClick={() => selectFilter("action")} label={`Needs action ${anomalyCount + deliveredCount}`} danger={anomalyCount + deliveredCount > 0} />
        <FilterButton active={filter === "anomaly"} onClick={() => selectFilter("anomaly")} label={`Anomaly ${anomalyCount}`} danger={anomalyCount > 0} />
        <FilterButton active={filter === "all"} onClick={() => selectFilter("all")} label={`All ${(counts?.all_count ?? 0)}`} />
        <FilterButton active={filter === "paid"} onClick={() => selectFilter("paid")} label={`Paid ${(counts?.paid_count ?? 0)}`} />
        <FilterButton active={filter === "partial"} onClick={() => selectFilter("partial")} label={`Partial ${(counts?.partial_count ?? 0)}`} />
        <FilterButton active={filter === "pending"} onClick={() => selectFilter("pending")} label={`Verify ${(counts?.pending_count ?? 0)}`} />
        <FilterButton active={filter === "unpaid"} onClick={() => selectFilter("unpaid")} label={`Unpaid ${(counts?.unpaid_count ?? 0)}`} />
        <FilterButton active={filter === "overpaid"} onClick={() => selectFilter("overpaid")} label={`Overpaid ${(counts?.overpaid_count ?? 0)}`} />
      </div>

      {loading ? (
        <p className="p-10 text-center font-mono text-xs text-steel">Loading payment ledger…</p>
      ) : visibleRows.length ? (
        <div className="divide-y divide-asphalt/10">
          {visibleRows.map((row) => (
            <PaymentOrderRow
              key={row.order.id}
              row={row}
              onOpen={() => onOpenControl(row.order)}
              onRefresh={loadLedger}
            />
          ))}
        </div>
      ) : error ? null : (
        <div className="p-8 text-center">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-emerald-50 text-emerald-700">✓</div>
          <p className="mt-4 font-display text-lg font-semibold">{query ? "No matching orders" : "No orders in this payment group"}</p>
          <p className="mt-1 text-xs text-steel">{query ? "Try another tracking number, customer name, or filter." : "Choose another filter to review the complete ledger."}</p>
        </div>
      )}
      {data && !error && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-asphalt/10 p-4 text-xs">
        <span>{data.total} matching · Page {data.page} of {data.pages}</span>
        <div className="flex gap-2">
          <button type="button" disabled={loading || data.page <= 1} onClick={() => setPage(data.page - 1)} className="min-h-11 rounded-xl border px-4 disabled:opacity-40">Previous</button>
          <button type="button" disabled={loading || data.page >= data.pages} onClick={() => setPage(data.page + 1)} className="min-h-11 rounded-xl border px-4 disabled:opacity-40">Next</button>
        </div>
      </div>}
    </section>
  );
}

function PaymentOrderRow({
  row,
  onOpen,
  onRefresh,
}: {
  row: OrderFinancialRow;
  onOpen: () => void;
  onRefresh: () => void | Promise<void>;
}) {
  const { order, summary, state, deliveredAction } = row;
  const canVerifyPayment = state !== "anomaly" && deliveredAction && summary.pendingVerification > 0;
  const actionLabel = state === "anomaly"
    ? "Review ledger anomaly"
    : deliveredAction
      ? summary.pendingVerification > 0
        ? "Verify payment"
        : summary.verifiedPaid > 0
          ? "Collect balance"
          : "Record payment"
      : "Open control";

  const legacyRefundSources = row.refunds ?? [];

  return (
    <article className={`p-4 sm:px-6 sm:py-5 ${state === "anomaly" ? "bg-route/[.04]" : deliveredAction ? "bg-route/[.025]" : "bg-white"}`}>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(330px,.85fr)_auto] lg:items-center">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-mono text-xs font-semibold text-asphalt">{order.tracking_id}</p>
            <DeliveryPill status={order.status} />
            <PaymentPill state={state} deliveredAction={deliveredAction} pending={summary.pendingVerification > 0} />
          </div>
          <p className="mt-3 text-sm font-semibold text-asphalt">{order.customer_name ?? "Customer"}</p>
          <p className="mt-1 text-xs text-steel">{order.customer_phone ?? "No phone"} · {order.pickup_address} → {order.dropoff_address}</p>
          {state === "anomaly" ? (
            <p className="mt-2 text-xs font-semibold text-route">Ledger anomaly: refunds exceed verified funds by ETB {summary.ledgerAnomaly.toLocaleString()}. Ordinary collection actions are paused for this row.</p>
          ) : deliveredAction ? (
            <p className={`mt-2 text-xs font-semibold ${summary.pendingVerification > 0 ? "text-amber-dim" : "text-route"}`}>
              {summary.pendingVerification > 0 ? "Delivery is complete, but the customer payment still needs verification." : "Delivery is complete, but the verified invoice balance is not cleared."}
            </p>
          ) : null}
          {summary.legacyRefundRestored > 0 && <p className="mt-2 text-xs text-emerald-800">Append-only legacy refund restoration recorded: ETB {summary.legacyRefundRestored.toLocaleString()}.</p>}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
          <MoneyCell label="Invoice" value={summary.invoiceTotal} />
          <MoneyCell label="Verified" value={summary.verifiedPaid} positive={summary.verifiedPaid > 0} />
          <MoneyCell label="Pending" value={summary.pendingVerification} pending={summary.pendingVerification > 0} />
          <MoneyCell label={state === "anomaly" ? "Anomaly" : summary.customerCredit > 0 ? "Credit" : "Balance"} value={state === "anomaly" ? summary.ledgerAnomaly : summary.customerCredit > 0 ? summary.customerCredit : summary.balanceToPay} danger={state === "anomaly" || (summary.balanceToPay > 0 && order.status === "delivered")} />
        </div>

        {canVerifyPayment ? (
          <Link to={`/admin/operations?section=Finance&payment_status=initiated&q=${encodeURIComponent(order.tracking_id)}`} className="flex min-h-12 items-center rounded-xl bg-route px-5 py-3 text-xs font-semibold text-white">
            {actionLabel} →
          </Link>
        ) : (
          <button type="button" onClick={onOpen} className={`min-h-12 rounded-xl px-5 py-3 text-xs font-semibold ${state === "anomaly" || deliveredAction ? "bg-route text-white" : "border border-asphalt bg-white text-asphalt"}`}>
            {actionLabel} →
          </button>
        )}
      </div>

      {state === "anomaly" && legacyRefundSources.length > 0 && <div className="mt-4 border-t border-route/20 pt-4">
        <p className="text-xs font-semibold text-route">Eligible historical refund sources</p>
        <p className="mt-1 text-[11px] leading-5 text-steel">Choose only the refund row supported by external reconciliation evidence. The database caps restoration by both source amount and current anomaly.</p>
        <div className="mt-3 grid gap-3">
          {legacyRefundSources.map((payment) => {
            const sourceRemaining = Math.max(0, Number(payment.amount_etb) - Number(payment.restored));
            const maxRestoration = Math.min(summary.ledgerAnomaly, sourceRemaining);
            if (maxRestoration <= 0) return null;
            return <div key={payment.id} className="rounded-xl border border-route/20 bg-route/[.02] p-3">
              <p className="break-all font-mono text-[10px] text-steel">{payment.provider} · {payment.provider_ref ?? "no reference"} · refund ETB {Number(payment.amount_etb || 0).toLocaleString()}</p>
              <LegacyRefundRestorationForm refundPaymentId={payment.id} refundAmountEtb={sourceRemaining} maxRestorationEtb={maxRestoration} onSaved={onRefresh} />
            </div>;
          })}
        </div>
      </div>}
    </article>
  );
}

function SummaryCard({ label, value, detail, tone }: { label: string; value: number; detail: string; tone: "danger" | "success" | "warning" | "pending" | "neutral" | "credit" }) {
  const tones = {
    danger: "border-route/35 bg-route/5 text-route",
    success: "border-emerald-200 bg-emerald-50 text-emerald-800",
    warning: "border-amber/35 bg-amber/10 text-amber-dim",
    pending: "border-sky-200 bg-sky-50 text-sky-800",
    neutral: "border-asphalt/10 bg-[#f5f3ed] text-asphalt",
    credit: "border-violet-200 bg-violet-50 text-violet-800",
  } as const;
  return <div className={`min-w-0 rounded-xl border p-3 sm:p-4 ${tones[tone]}`}><p className="font-mono text-[8px] uppercase tracking-wider opacity-75 sm:text-[9px]">{label}</p><p className="mt-2 font-display text-2xl font-bold">{value}</p><p className="mt-1 truncate text-[9px] opacity-70">{detail}</p></div>;
}

function FilterButton({ label, active, danger = false, onClick }: { label: string; active: boolean; danger?: boolean; onClick: () => void }) {
  return <button type="button" onClick={onClick} className={`shrink-0 rounded-full border px-3 py-2 text-[10px] font-semibold ${active ? danger ? "border-route bg-route text-white" : "border-asphalt bg-asphalt text-white" : danger ? "border-route/30 bg-white text-route" : "border-asphalt/10 bg-white text-steel"}`}>{label}</button>;
}

function DeliveryPill({ status }: { status: string }) {
  const delivered = status === "delivered";
  return <span className={`rounded-full px-2.5 py-1 text-[9px] font-semibold capitalize ${delivered ? "bg-emerald-50 text-emerald-800" : "bg-asphalt/5 text-steel"}`}>{status.replace(/_/g, " ")}</span>;
}

function PaymentPill({ state, deliveredAction, pending }: { state: PaymentState; deliveredAction: boolean; pending: boolean }) {
  let label = state.replace(/_/g, " ");
  let className = "bg-asphalt/5 text-steel";
  if (state === "anomaly") className = "bg-route text-white";
  if (state === "paid") className = "bg-emerald-50 text-emerald-800";
  if (state === "partial") className = "bg-amber/10 text-amber-dim";
  if (state === "pending") className = "bg-sky-50 text-sky-800";
  if (state === "overpaid") className = "bg-violet-50 text-violet-800";
  if (state === "unpaid") className = "bg-route/10 text-route";
  if (deliveredAction && state !== "anomaly") {
    label = pending ? "delivered · verify payment" : state === "partial" ? "delivered · partial" : "delivered · unpaid";
    className = pending ? "bg-amber/15 text-amber-dim" : "bg-route text-white";
  }
  return <span className={`rounded-full px-2.5 py-1 text-[9px] font-semibold capitalize ${className}`}>{label}</span>;
}

function MoneyCell({ label, value, positive = false, pending = false, danger = false }: { label: string; value: number; positive?: boolean; pending?: boolean; danger?: boolean }) {
  const className = danger ? "border-route/25 bg-route/5 text-route" : pending ? "border-sky-200 bg-sky-50 text-sky-800" : positive ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-asphalt/10 bg-[#f8f7f2] text-asphalt";
  return <div className={`min-w-0 rounded-xl border p-2.5 ${className}`}><p className="font-mono text-[8px] uppercase tracking-wider opacity-65">{label}</p><p className="mt-1 truncate text-xs font-bold">ETB {value.toLocaleString()}</p></div>;
}
