"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export function ResolveButton({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function resolve() {
    setBusy(true); setError("");
    const res = await fetch("/api/admin/messages", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
    setBusy(false);
    if (res.ok) router.refresh(); else setError("Could not mark it as done.");
  }
  return <><button type="button" className="adm-btn" disabled={busy} onClick={resolve} data-resolve={id}>Mark as done</button><span className="adm-err" role="alert">{error}</span></>;
}
