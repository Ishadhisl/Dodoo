"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

const LABEL: Record<string, string> = { PROCESSING: "Start packing", SHIPPED: "Mark as shipped", DELIVERED: "Mark as delivered", CANCELLED: "Cancel order", REFUNDED: "Mark as refunded" };
const WARNING: Record<string, string> = {
  CANCELLED: "The items go back into stock. If the customer already paid, refund them in the PayHere dashboard too. Press the button again to confirm.",
  REFUNDED: "Only mark an order as refunded after you refunded the money in the PayHere dashboard. Press the button again to confirm."
};

/** The next steps for one order. The list of buttons comes from the server (the same MOVES table the API enforces), so an unpaid order never offers Ship. */
export function OrderActions({ id, moves }: { id: string; moves: string[] }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [shipOpen, setShipOpen] = useState(false);
  const [carrier, setCarrier] = useState("");
  const [tracking, setTracking] = useState("");
  const [errors, setErrors] = useState<{ carrier?: string; tracking?: string }>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(status: string, extra: Record<string, string> = {}) {
    setBusy(true); setMessage("");
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status, ...extra }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setMessage(json.error ?? "That did not work. Please try again."); return; }
      setConfirming(null); setShipOpen(false);
      router.refresh();
    } finally { setBusy(false); }
  }
  function click(status: string) {
    if (status === "SHIPPED") { setShipOpen(true); setMessage(""); return; }
    if (WARNING[status] && confirming !== status) { setConfirming(status); setMessage(WARNING[status]); return; }
    void send(status);
  }
  function submitShip(e: React.FormEvent) {
    e.preventDefault();
    const next: { carrier?: string; tracking?: string } = {};
    if (carrier.trim().length < 2) next.carrier = "Enter the courier name.";
    if (tracking.trim().length < 3) next.tracking = "Enter the tracking number.";
    setErrors(next);
    if (next.carrier || next.tracking) return;
    void send("SHIPPED", { carrier: carrier.trim(), trackingNumber: tracking.trim() });
  }

  if (!moves.length) return <p className="adm-small">No further steps for this order.</p>;
  return (
    <div>
      <div className="adm-actions">
        {moves.map((m) => (
          <button key={m} type="button" disabled={busy} data-move={m} className={`adm-btn${m === "CANCELLED" || m === "REFUNDED" ? (confirming === m ? " confirm" : " danger") : " dark"}`} onClick={() => click(m)}>
            {confirming === m ? `Confirm: ${LABEL[m]}` : LABEL[m]}
          </button>
        ))}
      </div>
      {shipOpen && (
        <form className="adm-form" noValidate onSubmit={submitShip} aria-label="Ship this order">
          <label className="adm-field">Courier
            <input name="carrier" value={carrier} onChange={(e) => { setCarrier(e.target.value); setErrors((x) => ({ ...x, carrier: undefined })); }} aria-invalid={errors.carrier ? true : undefined} aria-describedby="err-carrier" placeholder="e.g. Pronto, Domex" />
            <span className="adm-err" id="err-carrier" role="alert">{errors.carrier}</span>
          </label>
          <label className="adm-field">Tracking number
            <input name="trackingNumber" value={tracking} onChange={(e) => { setTracking(e.target.value); setErrors((x) => ({ ...x, tracking: undefined })); }} aria-invalid={errors.tracking ? true : undefined} aria-describedby="err-tracking" />
            <span className="adm-err" id="err-tracking" role="alert">{errors.tracking}</span>
          </label>
          <div className="adm-actions"><button type="submit" className="adm-btn dark" disabled={busy}>Confirm shipped</button><button type="button" className="adm-btn" onClick={() => setShipOpen(false)}>Not yet</button></div>
          <p className="adm-small">The customer gets an email with the courier and tracking number.</p>
        </form>
      )}
      <p role="status" aria-live="polite" className="adm-small" style={{ minHeight: 20 }}>{message}</p>
    </div>
  );
}
