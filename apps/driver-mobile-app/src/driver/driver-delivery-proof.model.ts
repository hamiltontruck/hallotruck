import { validDirectBankDetails } from "./driver-direct-bank.model.js";
export type DriverSelectedPaymentMethod = "cash" | "bank_telebirr";
export type DriverTripPaymentResult = "cash_received" | "bank_telebirr" | "bank_received_by_driver" | "payment_not_received";

export type DriverDeliveryProofDraft = {
  recipientName: string;
  deliveryNote: string;
  photo: File | null;
  signature: Blob | null;
  paymentResult: DriverTripPaymentResult | "";
  amountCollected: string;
  paymentNote: string;
  bankProvider?: string;
  bankReference?: string;
};

export type DriverDeliveryValidationContext = {
  orderStatus: "accepted" | "in_transit";
  selectedPaymentMethod: DriverSelectedPaymentMethod;
  tripAmountEtb: number | null;
};

export type DriverDeliveryValidationResult =
  | {
      ok: true;
      recipientName: string;
      deliveryNote: string;
      paymentResult: DriverTripPaymentResult;
      amountCollected: number | null;
      paymentNote: string;
      bankProvider?: string;
      bankReference?: string;
    }
  | { ok: false; error: string };

export const MAX_DELIVERY_PHOTO_BYTES = 8 * 1024 * 1024;
export const MAX_DELIVERY_NOTE_LENGTH = 1000;
export const MAX_PAYMENT_NOTE_LENGTH = 500;

export type DriverDeliveryProofReadiness = {
  receiverReady: boolean;
  photoReady: boolean;
  signatureReady: boolean;
  paymentReady: boolean;
};

export function canSubmitDriverDeliveryProof(
  readiness: DriverDeliveryProofReadiness,
): boolean {
  return readiness.receiverReady
    && readiness.photoReady
    && readiness.signatureReady
    && readiness.paymentReady;
}

function normalizedNote(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

export function allowedDriverPaymentResults(
  method: DriverSelectedPaymentMethod,
): DriverTripPaymentResult[] {
  return method === "cash" ? ["cash_received"] : ["bank_telebirr", "bank_received_by_driver", "payment_not_received"];
}

export function isExactDriverCollection(amount: string, tripAmountEtb: number | null): boolean {
  const collected = Number(amount);
  return tripAmountEtb !== null
    && Number.isFinite(tripAmountEtb)
    && tripAmountEtb > 0
    && Number.isFinite(collected)
    && Math.abs(collected - tripAmountEtb) <= 0.005;
}

export function validateDriverDeliveryProofDraft(
  draft: DriverDeliveryProofDraft,
  context: DriverDeliveryValidationContext,
): DriverDeliveryValidationResult {
  if (context.orderStatus !== "in_transit") {
    return { ok: false, error: "Trip must be In Transit before delivery can be completed." };
  }

  const recipientName = draft.recipientName.trim();
  if (recipientName.length < 2 || recipientName.length > 120) {
    return { ok: false, error: "Receiver name must be between 2 and 120 characters." };
  }

  if (!draft.photo || draft.photo.size <= 0 || !draft.photo.type.startsWith("image/")) {
    return { ok: false, error: "A delivery photo is required." };
  }
  if (draft.photo.size > MAX_DELIVERY_PHOTO_BYTES) {
    return { ok: false, error: "Delivery photo must be smaller than 8 MB." };
  }

  if (!draft.signature || draft.signature.size <= 0) {
    return { ok: false, error: "Receiver signature is required." };
  }

  if (!draft.paymentResult) {
    return { ok: false, error: "Choose the payment result before finishing the trip." };
  }
  if (!allowedDriverPaymentResults(context.selectedPaymentMethod).includes(draft.paymentResult)) {
    return context.selectedPaymentMethod === "cash"
      ? { ok: false, error: "The customer selected Cash for this order." }
      : { ok: false, error: "The customer selected Bank / Telebirr for this order." };
  }

  let amountCollected: number | null = null;
  if (draft.paymentResult === "cash_received" || draft.paymentResult === "bank_telebirr" || draft.paymentResult === "bank_received_by_driver") {
    if (context.tripAmountEtb === null || !Number.isFinite(context.tripAmountEtb) || context.tripAmountEtb <= 0) {
      return { ok: false, error: "The required trip amount is unavailable. Refresh the trip before finishing." };
    }
    const amount = Number(draft.amountCollected);
    if (!isExactDriverCollection(draft.amountCollected, context.tripAmountEtb)) {
      return {
        ok: false,
        error: `Enter the exact collected amount: ETB ${context.tripAmountEtb.toLocaleString()}.`,
      };
    }
    amountCollected = amount;
  }

  if (draft.paymentResult === "bank_received_by_driver"
      && !validDirectBankDetails(draft.bankProvider ?? "", draft.bankReference ?? "")) {
    return { ok: false, error: "Choose your bank and enter the actual transaction reference." };
  }
  return {
    ok: true,
    recipientName,
    deliveryNote: normalizedNote(draft.deliveryNote, MAX_DELIVERY_NOTE_LENGTH),
    paymentResult: draft.paymentResult,
    amountCollected,
    paymentNote: normalizedNote(draft.paymentNote, MAX_PAYMENT_NOTE_LENGTH),
    bankProvider: draft.bankProvider,
    bankReference: draft.bankReference?.trim(),
  };
}

export function deliveryPhotoExtension(file: File): string {
  const mime = file.type.toLowerCase();
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  if (mime === "image/heic") return "heic";
  if (mime === "image/heif") return "heif";
  return "jpg";
}


export function isBankPaymentCompletionError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.message.includes("No HALLO Bank / Telebirr platform payment exists for this order")
    || error.message.includes("Bank / Telebirr payment must equal the trip amount");
}
