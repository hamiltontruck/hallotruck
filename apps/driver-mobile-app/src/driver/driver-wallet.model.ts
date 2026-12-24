export type DriverFinancialSummary = {
  completedTrips: number;
  grossReleasedEtb: number;
  commissionChargedEtb: number;
  commissionPaidEtb: number;
  adminDepositEtb: number;
  availableDepositEtb: number;
  commissionDueEtb: number;
};

export type DriverCommissionSummary = {
  balanceEtb: number;
  chargedEtb: number;
  approvedPaidEtb: number;
  pendingEtb: number;
  blocked: boolean;
};

export type DriverWalletTrip = {
  id: string;
  orderId: string;
  trackingId: string;
  pickupAddress: string;
  dropoffAddress: string;
  vehicleType: string | null;
  distanceKm: number | null;
  tripAmountEtb: number | null;
  cargoDescription: string | null;
  selectedPaymentMethod: string | null;
  acceptedAt: string | null;
  deliveredAt: string | null;
  truckId: string | null;
  resultType: "cash_received" | "bank_telebirr" | "payment_not_received";
  paymentMethod: "cash" | "bank_telebirr" | "none";
  amountCollectedEtb: number;
  payoutEtb: number | null;
  directBankCollection: boolean;
  heldInEscrow: boolean;
  grossEtb: number;
  commissionEtb: number;
  netEtb: number;
  depositConsumedEtb: number;
  commissionDueAfterEtb: number;
  completedAt: string;
};

export function driverDepositConsumedEtb(
  summary: Pick<DriverFinancialSummary, "adminDepositEtb" | "availableDepositEtb">,
): number {
  return Math.max(0, summary.adminDepositEtb - summary.availableDepositEtb);
}

type UnknownRecord = Record<string, unknown>;

function recordOf(value: unknown): UnknownRecord | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as UnknownRecord
    : null;
}

function rowOf(value: unknown): UnknownRecord | null {
  if (Array.isArray(value)) return recordOf(value[0]);
  return recordOf(value);
}

function requiredText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text.length > 0 ? text : null;
}

function requiredMoney(value: unknown, field: string): number {
  const amount = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error(`Driver wallet returned an invalid ${field} value.`);
  }
  return amount;
}

function optionalMoney(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const amount = typeof value === "number" ? value : Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

function requiredCount(value: unknown, field: string): number {
  const count = requiredMoney(value, field);
  if (!Number.isInteger(count)) throw new Error(`Driver wallet returned an invalid ${field} count.`);
  return count;
}

export function normalizeDriverFinancialSummary(value: unknown): DriverFinancialSummary {
  const row = rowOf(value);
  if (!row) throw new Error("Driver financial summary is unavailable.");
  return {
    completedTrips: requiredCount(row.completed_trips, "completed_trips"),
    grossReleasedEtb: requiredMoney(row.gross_released_etb, "gross_released_etb"),
    commissionChargedEtb: requiredMoney(row.commission_charged_etb, "commission_charged_etb"),
    commissionPaidEtb: requiredMoney(row.commission_paid_etb, "commission_paid_etb"),
    adminDepositEtb: requiredMoney(row.admin_deposit_etb, "admin_deposit_etb"),
    availableDepositEtb: requiredMoney(row.available_deposit_etb, "available_deposit_etb"),
    commissionDueEtb: requiredMoney(row.commission_due_etb, "commission_due_etb"),
  };
}

export function normalizeDriverCommissionSummary(value: unknown): DriverCommissionSummary {
  const row = rowOf(value);
  if (!row) throw new Error("Driver commission summary is unavailable.");
  if (typeof row.blocked !== "boolean") throw new Error("Driver commission summary returned an invalid blocked value.");
  return {
    balanceEtb: requiredMoney(row.balance_etb, "balance_etb"),
    chargedEtb: requiredMoney(row.charged_etb, "charged_etb"),
    approvedPaidEtb: requiredMoney(row.approved_paid_etb, "approved_paid_etb"),
    pendingEtb: requiredMoney(row.pending_etb, "pending_etb"),
    blocked: row.blocked,
  };
}

export function normalizeDriverWalletTrip(value: unknown): DriverWalletTrip | null {
  const row = recordOf(value);
  if (!row) return null;
  const orderValue = Array.isArray(row.orders) ? row.orders[0] : row.orders;
  const order = recordOf(orderValue);
  const id = requiredText(row.id);
  const orderId = requiredText(row.order_id);
  const trackingId = requiredText(order?.tracking_id);
  const pickupAddress = requiredText(order?.pickup_address);
  const dropoffAddress = requiredText(order?.dropoff_address);
  const completedAt = requiredText(row.completed_at);
  const paymentPayload = recordOf(recordOf(Array.isArray(row.payments) ? row.payments[0] : row.payments)?.raw_payload);
  const resultType = row.result_type === "cash_received"
    || row.result_type === "bank_telebirr"
    || row.result_type === "payment_not_received"
    ? row.result_type
    : null;
  const paymentMethod = row.payment_method === "cash"
    || row.payment_method === "bank_telebirr"
    || row.payment_method === "none"
    ? row.payment_method
    : null;
  if (!id || !orderId || !trackingId || !pickupAddress || !dropoffAddress || !completedAt || !resultType || !paymentMethod) return null;

  try {
    return {
      id,
      orderId,
      trackingId,
      pickupAddress,
      dropoffAddress,
      vehicleType: requiredText(order?.vehicle_type),
      distanceKm: optionalMoney(order?.distance_km),
      tripAmountEtb: optionalMoney(order?.price_etb),
      cargoDescription: requiredText(order?.cargo_description),
      selectedPaymentMethod: requiredText(order?.selected_payment_method),
      acceptedAt: requiredText(order?.accepted_at),
      deliveredAt: requiredText(order?.delivered_at),
      truckId: requiredText(order?.truck_id),
      resultType,
      paymentMethod,
      amountCollectedEtb: requiredMoney(row.amount_collected, "amount_collected"),
      payoutEtb: optionalMoney(row.payout_etb),
      heldInEscrow: order?.payment_status === "held_escrow",
      directBankCollection: row.result_type === "bank_telebirr" && paymentPayload?.source === "driver_collection"
        && paymentPayload?.collection_custody === "driver" && paymentPayload?.driver_declared_received === true,
      grossEtb: requiredMoney(row.driver_gross_etb, "driver_gross_etb"),
      commissionEtb: requiredMoney(row.commission_etb, "commission_etb"),
      netEtb: requiredMoney(row.driver_net_etb, "driver_net_etb"),
      depositConsumedEtb: requiredMoney(row.deposit_consumed_etb, "deposit_consumed_etb"),
      commissionDueAfterEtb: requiredMoney(row.commission_due_after_etb, "commission_due_after_etb"),
      completedAt,
    };
  } catch {
    return null;
  }
}

export function normalizeDriverWalletTrips(value: unknown): DriverWalletTrip[] {
  if (!Array.isArray(value)) throw new Error("Driver trip history returned an invalid response.");
  return value
    .map(normalizeDriverWalletTrip)
    .filter((trip): trip is DriverWalletTrip => trip !== null)
    .slice(0, 20);
}

export function formatWalletEtb(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return `ETB ${Math.round(value).toLocaleString()}`;
}

export function walletResultLabel(result: DriverWalletTrip["resultType"]): string {
  if (result === "cash_received") return "Cash received";
  if (result === "bank_telebirr") return "Bank / Telebirr";
  return "Payment outstanding";
}

// An Admin settlement projects a new financial event without rewriting the
// immutable delivery/outstanding result. Display one card for that order.
export function mergeDriverWalletSettlements(trips: unknown, settlements: unknown): DriverWalletTrip[] {
  if (!Array.isArray(settlements)) throw new Error("Driver payout history returned an invalid response.");
  const settled = settlements.map(value => {
    const row = recordOf(value);
    const order = recordOf(Array.isArray(row?.orders) ? row.orders[0] : row?.orders);
    const result = normalizeDriverWalletTrip({ ...row, id: row?.payment_id,
      result_type: "bank_telebirr", payment_method: "bank_telebirr", amount_collected: 0,
      driver_gross_etb: row?.gross_etb,
      completed_at: row?.completed_at ?? order?.delivered_at ?? row?.settled_at });
    if (!result || result.payoutEtb !== result.grossEtb
      || Math.abs(result.commissionEtb - Math.round(result.grossEtb * 2) / 100) > 0.005
      || Math.abs(result.netEtb + result.commissionEtb - result.grossEtb) > 0.005) {
      throw new Error("Driver full payout returned inconsistent amounts.");
    }
    return result;
  });
  if (!Array.isArray(trips)) throw new Error("Driver trip history returned an invalid response.");
  const normalized = trips.map(normalizeDriverWalletTrip).filter((row): row is DriverWalletTrip => row !== null);
  const newestFirst = (a: DriverWalletTrip, b: DriverWalletTrip) => Date.parse(b.completedAt) - Date.parse(a.completedAt);
  normalized.sort(newestFirst);

  // Keep the recorded payout first, then prefer a payment result over the
  // delivery-time outstanding record for the same order.
  const byOrder = new Map<string, DriverWalletTrip>();
  for (const row of [
    ...settled,
    ...normalized.filter(row => row.resultType !== "payment_not_received"),
    ...normalized.filter(row => row.resultType === "payment_not_received"),
  ]) {
    if (!byOrder.has(row.orderId)) byOrder.set(row.orderId, row);
  }
  return [...byOrder.values()].sort(newestFirst).slice(0, 20);
}
