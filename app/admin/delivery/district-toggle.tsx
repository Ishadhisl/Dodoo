"use client";
import { useState } from "react";

export function DistrictToggle({ district, initial }: { district: string; initial: boolean }) {
  const [active, setActive] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function toggle() {
    setBusy(true); setError("");
    const res = await fetch("/api/admin/delivery", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ district, active: !active }) });
    setBusy(false);
    if (res.ok) setActive(!active); else setError("Could not change it.");
  }
  return (
    <>
      <button type="button" className={`adm-btn${active ? " dark" : ""}`} disabled={busy} onClick={toggle} aria-pressed={active} data-district={district}>{active ? "We deliver here" : "Not delivering"}</button>
      <span className="adm-err" role="alert">{error}</span>
    </>
  );
}
