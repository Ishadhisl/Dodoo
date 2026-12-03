"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export type AdminHoliday = { id: string; date: string; name: string; kind: string };
const KINDS: Record<string, string> = { POYA: "Poya day", PUBLIC: "Public holiday", OTHER: "Other" };

export function HolidaysManager({ holidays, warnings }: { holidays: AdminHoliday[]; warnings: string[] }) {
  const router = useRouter();
  const [f, setF] = useState({ date: "", name: "", kind: "POYA" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const found: Record<string, string> = {};
    if (!f.date) found.date = "Choose the date.";
    if (f.name.trim().length < 2) found.name = "Write the name, e.g. Poson Poya.";
    setErrors(found);
    if (Object.keys(found).length) { (document.querySelector(`[name="${Object.keys(found)[0]}"]`) as HTMLElement | null)?.focus(); return; }
    setBusy(true); setMsg("");
    const res = await fetch("/api/admin/holidays", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date: f.date, name: f.name.trim(), kind: f.kind }) });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setMsg((json as { error?: string }).error ?? "That did not work."); return; }
    setF({ date: "", name: "", kind: f.kind }); setMsg("Saved."); router.refresh();
  }
  async function del(id: string) {
    setBusy(true); setMsg("");
    const res = await fetch(`/api/admin/holidays/${id}`, { method: "DELETE" });
    setBusy(false);
    if (res.ok) { setMsg("Deleted."); router.refresh(); } else setMsg("Could not delete it.");
  }
  return (
    <>
      {warnings.map((w) => <p className="adm-attn" role="alert" key={w}>{w}</p>)}
      <form className="adm-form" noValidate onSubmit={add} aria-label="Add a holiday">
        <label className="adm-field">Date<input name="date" type="date" value={f.date} onChange={(e) => { setF({ ...f, date: e.target.value }); setErrors({ ...errors, date: "" }); }} aria-invalid={errors.date ? true : undefined} /><span className="adm-err" role="alert">{errors.date}</span></label>
        <label className="adm-field">Name<input name="name" value={f.name} maxLength={120} placeholder="e.g. Poson Poya" onChange={(e) => { setF({ ...f, name: e.target.value }); setErrors({ ...errors, name: "" }); }} aria-invalid={errors.name ? true : undefined} /><span className="adm-err" role="alert">{errors.name}</span></label>
        <label className="adm-field">Kind<select name="kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(KINDS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
        <div className="adm-actions"><button type="submit" className="adm-btn dark" disabled={busy}>Add holiday</button></div>
        <p role="status" aria-live="polite" className="adm-err">{msg}</p>
      </form>
      <div className="adm-tablewrap">
        <table className="adm-table" style={{ minWidth: 0 }}>
          <caption>{holidays.length} holiday{holidays.length === 1 ? "" : "s"} from this year onwards</caption>
          <thead><tr><th scope="col">Date</th><th scope="col">Name</th><th scope="col">Kind</th><th scope="col"><span className="adm-small">Action</span></th></tr></thead>
          <tbody>{holidays.map((h) => (
            <tr key={h.id}><td>{h.date}</td><td>{h.name}</td><td>{KINDS[h.kind] ?? h.kind}</td><td><button type="button" className="adm-btn danger" disabled={busy} onClick={() => del(h.id)} aria-label={`Delete ${h.name} on ${h.date}`}>Delete</button></td></tr>
          ))}{holidays.length === 0 && <tr><td colSpan={4} className="adm-small">No holidays entered yet.</td></tr>}</tbody>
        </table>
      </div>
    </>
  );
}
