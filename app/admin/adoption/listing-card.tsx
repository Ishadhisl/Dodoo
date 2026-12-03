"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export type AdminListing = {
  id: string; title: string; story: string; city: string; adoptionDetails: string | null; contactPhone: string | null; neutered: boolean | null; vaccinated: boolean | null; createdAt: string;
  owner: { name: string; email: string };
  pet: { name: string; species: string; breed: string | null; sex: string; birthDate: string | null; photos: string[] };
};
const yesNo = (b: boolean | null) => (b === true ? "Yes" : b === false ? "No" : "Not sure");

/** One adoption listing. Approve, Reject (reason required) or, for a live listing, Unpublish (reason required). */
export function ListingCard({ l, live }: { l: AdminListing; live: boolean }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  async function decide(decision: "approve" | "reject" | "unpublish") {
    if (decision !== "approve" && reason.trim().length < 5) { setError("Write a reason of at least 5 characters."); document.getElementById(`reason-${l.id}`)?.focus(); return; }
    setBusy(true); setError(""); setStatus("");
    try {
      const res = await fetch(`/api/admin/listings/${encodeURIComponent(l.id)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision, ...(reason.trim() ? { reason: reason.trim() } : {}) }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { if (json.fields?.reason) setError(json.fields.reason); else setStatus(json.error ?? "That did not work."); return; }
      router.refresh();
    } finally { setBusy(false); }
  }
  return (
    <article className="adm-listing" data-listing={l.id} aria-label={`${l.pet.name}, ${l.title}`}>
      <h3 style={{ margin: "0 0 4px" }}>{l.pet.name} · {l.title}</h3>
      <p className="adm-small">{[l.pet.species.replace("_", " ").toLowerCase(), l.pet.breed, l.pet.sex.toLowerCase(), l.city].filter(Boolean).join(" · ")}</p>
      {l.pet.photos.length ? <div className="adm-photos">{l.pet.photos.map((u, i) => <img key={u} src={u} alt={`Photo ${i + 1} of ${l.pet.name}`} width={96} height={96} />)}</div> : <p className="adm-attn">No photos.</p>}
      <p style={{ whiteSpace: "pre-wrap" }}>{l.story}</p>
      {l.adoptionDetails && <p><em>{l.adoptionDetails}</em></p>}
      <p className="adm-small">Owner: {l.owner.name} ({l.owner.email}) · Phone: {l.contactPhone ? <a href={`tel:${l.contactPhone}`}>{l.contactPhone}</a> : "—"} · Neutered: {yesNo(l.neutered)} · Vaccinated: {yesNo(l.vaccinated)}</p>
      <label className="adm-field">{live ? "Reason for taking it offline (required)" : "Reason (required to reject)"}
        <input id={`reason-${l.id}`} value={reason} onChange={(e) => { setReason(e.target.value); setError(""); }} aria-invalid={error ? true : undefined} aria-describedby={`rerr-${l.id}`} autoComplete="off" />
        <span className="adm-err" id={`rerr-${l.id}`} role="alert">{error}</span>
      </label>
      <div className="adm-actions">
        {live
          ? <button type="button" className="adm-btn danger" disabled={busy} data-decision="unpublish" onClick={() => decide("unpublish")}>Unpublish</button>
          : <><button type="button" className="adm-btn dark" disabled={busy} data-decision="approve" onClick={() => decide("approve")}>Approve</button><button type="button" className="adm-btn danger" disabled={busy} data-decision="reject" onClick={() => decide("reject")}>Reject</button></>}
      </div>
      <p role="status" aria-live="polite" className="adm-err">{status}</p>
    </article>
  );
}
