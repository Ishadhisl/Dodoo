"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { DAYS, DAY_NAME, emptyDay, parseDayText, serializeDay, type Day, type DayState } from "./hours";

export type AdminClosure = { id: string; startDate: string; endDate: string | null; reason: string; customHours: string | null };
export type AdminCenter = {
  id: string; name: string; type: string; address: string; city: string; phone: string; website: string; services: string[];
  latitude: number | null; longitude: number | null; hours: Record<string, string>; closedOnPoya: boolean; closedOnPublicHolidays: boolean; isActive: boolean; closures: AdminClosure[];
};

const TYPES: Record<string, string> = { VETERINARY: "Veterinary", EMERGENCY_HOSPITAL: "Emergency hospital", GROOMING: "Grooming", BOARDING: "Boarding", TRAINING: "Training", OTHER: "Other" };
const post = async (url: string, method: string, body?: unknown) => {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, error: (json as { error?: string }).error ?? "That did not work." };
};

function CenterForm({ center, onDone }: { center?: AdminCenter; onDone: () => void }) {
  const router = useRouter();
  const [v, setV] = useState({
    name: center?.name ?? "", type: center?.type ?? "VETERINARY", address: center?.address ?? "", city: center?.city ?? "", phone: center?.phone ?? "", website: center?.website ?? "",
    services: (center?.services ?? []).join(", "), latitude: center?.latitude == null ? "" : String(center.latitude), longitude: center?.longitude == null ? "" : String(center.longitude)
  });
  const [days, setDays] = useState<Record<Day, DayState>>(() => Object.fromEntries(DAYS.map((d) => [d, parseDayText(center?.hours?.[d])])) as Record<Day, DayState>);
  const [poya, setPoya] = useState(center?.closedOnPoya ?? false);
  const [pub, setPub] = useState(center?.closedOnPublicHolidays ?? false);
  const [active, setActive] = useState(center?.isActive ?? true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => { setV((x) => ({ ...x, [k]: e.target.value })); setErrors((x) => ({ ...x, [k]: "" })); };
  const setDay = (d: Day, patch: Partial<DayState>) => setDays((x) => ({ ...x, [d]: { ...x[d], ...patch } }));
  const copyMonday = (to: readonly Day[]) => setDays((x) => ({ ...x, ...Object.fromEntries(to.map((d) => [d, { ...x.mon }])) }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const found: Record<string, string> = {};
    if (v.name.trim().length < 2) found.name = "Enter the name (at least 2 characters).";
    if (v.address.trim().length < 5) found.address = "Enter the full address (at least 5 characters).";
    if (v.city.trim().length < 2) found.city = "Enter the city or town.";
    const lat = Number(v.latitude), lng = Number(v.longitude);
    if (!v.latitude.trim() || !Number.isFinite(lat) || lat < -90 || lat > 90) found.latitude = "Latitude is a number between -90 and 90, e.g. 7.4863.";
    if (!v.longitude.trim() || !Number.isFinite(lng) || lng < -180 || lng > 180) found.longitude = "Longitude is a number between -180 and 180, e.g. 80.3647.";
    if (v.website.trim() && !/^https?:\/\/\S+$/i.test(v.website.trim())) found.website = "Start the website with https://";
    const hours: Record<string, string> = {};
    for (const d of DAYS) {
      try { hours[d] = serializeDay(d, days[d]); } catch (err) { found.hours = (err as Error).message; break; }
    }
    setErrors(found);
    if (Object.keys(found).length) { (document.querySelector(`[name="${Object.keys(found)[0]}"], #hours-err`) as HTMLElement | null)?.focus(); return; }
    setBusy(true); setStatus("");
    try {
      const body = {
        name: v.name.trim(), type: v.type, address: v.address.trim(), city: v.city.trim(), ...(v.phone.trim() ? { phone: v.phone.trim() } : {}), ...(v.website.trim() ? { website: v.website.trim() } : {}),
        services: v.services.split(",").map((s) => s.trim()).filter(Boolean), latitude: lat, longitude: lng, hours, closedOnPoya: poya, closedOnPublicHolidays: pub, ...(center ? { isActive: active } : {})
      };
      const r = await post(center ? `/api/admin/providers/${center.id}` : "/api/admin/providers", center ? "PATCH" : "POST", body);
      if (!r.ok) { setStatus(r.error); return; }
      onDone(); router.refresh();
    } finally { setBusy(false); }
  }

  const text = (k: "name" | "address" | "city" | "phone" | "website" | "services" | "latitude" | "longitude", label: string, extra: { placeholder?: string; type?: string } = {}) => (
    <label className="adm-field">{label}
      <input name={k} type={extra.type ?? "text"} placeholder={extra.placeholder} value={v[k]} onChange={set(k)} aria-invalid={errors[k] ? true : undefined} aria-describedby={`cerr-${k}`} />
      <span className="adm-err" id={`cerr-${k}`} role="alert">{errors[k]}</span>
    </label>
  );
  return (
    <form className="adm-form adm-wide" noValidate onSubmit={submit} aria-label={center ? `Edit ${center.name}` : "Add a care center"}>
      {!center && <p className="adm-small">Tip: in Google Maps right-click the place and click the numbers at the top to copy latitude, longitude. Only add clinics you have checked yourself.</p>}
      {text("name", "Name")}
      <label className="adm-field">Type<select name="type" value={v.type} onChange={set("type")}>{Object.entries(TYPES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
      {text("address", "Address")}
      {text("city", "City", { placeholder: "e.g. Kurunegala" })}
      {text("phone", "Phone", { type: "tel" })}
      {text("website", "Website (optional)", { placeholder: "https://" })}
      {text("services", "Services (comma separated)", { placeholder: "Check-ups, Vaccinations" })}
      {text("latitude", "Latitude", { placeholder: "7.4863" })}
      {text("longitude", "Longitude", { placeholder: "80.3647" })}
      <fieldset className="adm-hours">
        <legend>Opening hours (Sri Lanka time)</legend>
        <p className="adm-small">For each day choose Closed, Open 24 hours, or set the times. Use the second pair for a split shift (for example a lunch break).</p>
        {DAYS.map((d) => {
          const s = days[d], off = s.closed || s.h24;
          return (
            <div className="adm-day" key={d}>
              <strong>{DAY_NAME[d]}</strong>
              <label className="adm-check"><input type="checkbox" checked={s.closed} onChange={(e) => setDay(d, { closed: e.target.checked, h24: e.target.checked ? false : s.h24 })} /> Closed</label>
              <label className="adm-check"><input type="checkbox" checked={s.h24} onChange={(e) => setDay(d, { h24: e.target.checked, closed: e.target.checked ? false : s.closed })} /> Open 24 hours</label>
              <span className="adm-times">
                <input type="time" disabled={off} value={s.from1} onChange={(e) => setDay(d, { from1: e.target.value })} aria-label={`${DAY_NAME[d]} opens`} /> to <input type="time" disabled={off} value={s.to1} onChange={(e) => setDay(d, { to1: e.target.value })} aria-label={`${DAY_NAME[d]} closes`} />
                {" "}and <input type="time" disabled={off} value={s.from2} onChange={(e) => setDay(d, { from2: e.target.value })} aria-label={`${DAY_NAME[d]} opens (second shift)`} /> to <input type="time" disabled={off} value={s.to2} onChange={(e) => setDay(d, { to2: e.target.value })} aria-label={`${DAY_NAME[d]} closes (second shift)`} />
              </span>
              <label className="adm-check"><input type="checkbox" disabled={off} checked={s.overnight} onChange={(e) => setDay(d, { overnight: e.target.checked })} /> Closes after midnight</label>
            </div>
          );
        })}
        <div className="adm-actions">
          <button type="button" className="adm-btn" onClick={() => copyMonday(["tue", "wed", "thu", "fri"])}>Copy Monday to Tue–Fri</button>
          <button type="button" className="adm-btn" onClick={() => copyMonday(["tue", "wed", "thu", "fri", "sat", "sun"])}>Copy Monday to all days</button>
        </div>
        <span className="adm-err" id="hours-err" role="alert" tabIndex={-1}>{errors.hours}</span>
      </fieldset>
      <label className="adm-check"><input type="checkbox" checked={poya} onChange={(e) => setPoya(e.target.checked)} /> Closed on Poya days</label>
      <label className="adm-check"><input type="checkbox" checked={pub} onChange={(e) => setPub(e.target.checked)} /> Closed on public holidays</label>
      {center && <label className="adm-check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Shown to the public</label>}
      <div className="adm-actions"><button type="submit" className="adm-btn dark" disabled={busy}>{center ? "Save changes" : "Add care center"}</button><button type="button" className="adm-btn" onClick={onDone}>Cancel</button></div>
      <p role="status" aria-live="polite" className="adm-err">{status}</p>
    </form>
  );
}

function Closures({ center }: { center: AdminCenter }) {
  const router = useRouter();
  const [f, setF] = useState({ startDate: "", endDate: "", indefinite: false, reason: "", from: "", to: "" });
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!f.startDate) { setMsg("Choose the first day."); return; }
    if (!f.indefinite && f.endDate && f.endDate < f.startDate) { setMsg("The last day can't be before the first day."); return; }
    if (f.reason.trim().length < 2) { setMsg("Write a short reason, e.g. Staff holiday."); return; }
    if ((f.from && !f.to) || (!f.from && f.to)) { setMsg("Fill in both special opening times, or leave both empty."); return; }
    if (f.from && f.to && f.to <= f.from) { setMsg("Special closing time must be after opening time."); return; }
    setBusy(true); setMsg("");
    const r = await post("/api/admin/closures", "POST", { providerId: center.id, startDate: f.startDate, endDate: f.indefinite ? null : f.endDate || f.startDate, reason: f.reason.trim(), ...(f.from ? { customHours: `${f.from}-${f.to}` } : {}) });
    setBusy(false);
    if (!r.ok) { setMsg(r.error); return; }
    setF({ startDate: "", endDate: "", indefinite: false, reason: "", from: "", to: "" }); setMsg("Closure added."); router.refresh();
  }
  async function del(id: string) {
    setBusy(true);
    const r = await post(`/api/admin/closures/${id}`, "DELETE");
    setBusy(false);
    if (!r.ok) setMsg(r.error); else { setMsg("Closure deleted."); router.refresh(); }
  }
  return (
    <details className="adm-closures">
      <summary>Closures and special days ({center.closures.length})</summary>
      <ul>{center.closures.map((c) => (
        <li key={c.id}>{c.startDate}{c.endDate === null ? " until further notice" : c.endDate !== c.startDate ? ` to ${c.endDate}` : ""} — {c.reason}{c.customHours ? ` (open ${c.customHours})` : " (closed)"}{" "}
          <button type="button" className="adm-btn danger" disabled={busy} onClick={() => del(c.id)} aria-label={`Delete closure ${c.reason}`}>Delete</button></li>
      ))}{center.closures.length === 0 && <li className="adm-small">No closures.</li>}</ul>
      <form className="adm-form" noValidate onSubmit={add} aria-label={`Add a closure for ${center.name}`}>
        <label className="adm-field">First day<input type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></label>
        <label className="adm-field">Last day (empty = one day)<input type="date" disabled={f.indefinite} value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} /></label>
        <label className="adm-check"><input type="checkbox" checked={f.indefinite} onChange={(e) => setF({ ...f, indefinite: e.target.checked })} /> Until further notice</label>
        <label className="adm-field">Reason (shown to visitors)<input value={f.reason} maxLength={160} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="e.g. Staff holiday" /></label>
        <label className="adm-field">Special opening time (optional, if open short hours)<span className="adm-times"><input type="time" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} aria-label="Special opening time" /> to <input type="time" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} aria-label="Special closing time" /></span></label>
        <div className="adm-actions"><button type="submit" className="adm-btn dark" disabled={busy} aria-label={`Add closure for ${center.name}`}>Add closure</button></div>
        <p role="status" aria-live="polite" className="adm-err">{msg}</p>
      </form>
    </details>
  );
}

export function CareManager({ centers }: { centers: AdminCenter[] }) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <>
      <div className="adm-actions"><button type="button" className="adm-btn dark" onClick={() => setAdding((x) => !x)}>{adding ? "Close" : "Add a care center"}</button></div>
      {adding && <CenterForm onDone={() => setAdding(false)} />}
      {centers.map((c) => (
        <section className="adm-listing" key={c.id} data-center={c.id}>
          <strong>{c.name}</strong> <span className={`adm-status ${c.isActive ? "paid" : "cancelled"}`}>{c.isActive ? "shown" : "hidden"}</span>
          <p className="adm-small">{TYPES[c.type] ?? c.type} · {c.address}, {c.city}{c.phone ? ` · ${c.phone}` : ""}{c.closedOnPoya ? " · closed on Poya days" : ""}{c.closedOnPublicHolidays ? " · closed on public holidays" : ""}</p>
          <p className="adm-small">{DAYS.map((d) => `${DAY_NAME[d].slice(0, 3)}: ${c.hours[d] || "not set"}`).join(" · ")}</p>
          <div className="adm-actions"><button type="button" className="adm-btn" onClick={() => setEditing(editing === c.id ? null : c.id)}>{editing === c.id ? "Close editor" : "Edit"}</button></div>
          {editing === c.id && <CenterForm center={c} onDone={() => setEditing(null)} />}
          <Closures center={c} />
        </section>
      ))}
      {centers.length === 0 && <p className="adm-sub">No care centers yet.</p>}
    </>
  );
}
