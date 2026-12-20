import { useEffect, useState } from "react";
import { getAdminPaymentAssignment } from "../../services/admin-payment-assignment.service";
import type { AdminOrder } from "../../services/admin.service";
import { AdminOperationsControl } from "./AdminOperationsControl";
import { AdminPaymentCollectionControl } from "./AdminPaymentCollectionControl";

export function AdminFinancePaymentCollection({ onConfirmed }: { onConfirmed?: () => void }) {
  const [open, setOpen] = useState(false);

  return <section className="mt-5">
    <button
      type="button"
      aria-expanded={open}
      onClick={() => setOpen(!open)}
      className="min-h-11 border border-asphalt bg-white px-4 text-sm font-semibold"
    >
      {open ? "Hide payment collection" : "Open payment collection"}
    </button>
    {open && <PaymentCollection onConfirmed={onConfirmed} />}
  </section>;
}

function PaymentCollection({ onConfirmed }: { onConfirmed?: () => void }) {
  const [selected, setSelected] = useState<AdminOrder | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [assignment, setAssignment] = useState<({ orderId: string } & Awaited<ReturnType<typeof getAdminPaymentAssignment>>) | null>(null);

  const assignmentOrderId = selected?.id, assignmentDriverId = selected?.driver_id, assignmentTruckId = selected?.truck_id;
  useEffect(() => {
    let cancelled = false;
    setAssignment(null);
    setError("");
    if (assignmentOrderId) void getAdminPaymentAssignment({ driver_id: assignmentDriverId ?? null, truck_id: assignmentTruckId ?? null }).then((result) => {
      if (!cancelled) setAssignment({ orderId: assignmentOrderId, ...result });
    }).catch((cause: unknown) => {
      if (!cancelled) setError(cause instanceof Error ? cause.message : "Assignment could not be loaded.");
    });
    return () => { cancelled = true; };
  }, [assignmentOrderId, assignmentDriverId, assignmentTruckId]);

  return <div className="mt-3">
    <AdminPaymentCollectionControl onOpenControl={setSelected} revision={attempt} />
    {error && <p role="alert" className="mt-3 text-sm text-route">{error}</p>}
    {selected && !error && assignment?.orderId !== selected.id && <p role="status">Loading assigned driver and truck…</p>}
    {selected && assignment?.orderId === selected.id && <AdminOperationsControl
      view="payments"
      order={selected}
      allOrders={[selected]}
      trucks={assignment.truck ? [assignment.truck] : []}
      drivers={assignment.driver ? [assignment.driver] : []}
      onClose={() => setSelected(null)}
      onDriverPaymentConfirmed={() => { setAttempt(value => value + 1); onConfirmed?.(); }}
      onDelivered={() => { setAttempt(value => value + 1); }}
    />}
  </div>;
}
