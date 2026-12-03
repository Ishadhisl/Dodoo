"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export type AdminArticle = { id: string; slug: string; title: string; status: string; category: string; updated: string };

export function ArticlesManager({ articles }: { articles: AdminArticle[] }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [v, setV] = useState({ title: "", summary: "", body: "", category: "", reviewerName: "", coverImageAlt: "" });
  const [cover, setCover] = useState<{ key: string; url: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { setV((x) => ({ ...x, [k]: e.target.value })); setErrors((x) => ({ ...x, [k]: "" })); };

  async function upload(file: File | undefined) {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) { setStatus("Use a JPG, PNG or WebP photo."); return; }
    if (file.size > 5 * 1024 * 1024) { setStatus("That photo is over 5 MB."); return; }
    const fd = new FormData(); fd.append("file", file);
    const res = await fetch("/api/admin/media", { method: "POST", body: fd });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { setStatus((json as { error?: string }).error ?? "The upload failed."); return; }
    setCover((json as { data: { key: string; url: string } }).data); setStatus("");
  }

  async function submit(publish: boolean) {
    const found: Record<string, string> = {};
    if (v.title.trim().length < 5) found.title = "Use at least 5 characters.";
    if (v.summary.trim().length < 10) found.summary = "Write at least 10 characters.";
    if (v.body.trim().length < 50) found.body = "The article needs at least 50 characters.";
    if (v.category.trim().length < 2) found.category = "Enter a category, e.g. Nutrition.";
    setErrors(found);
    if (Object.keys(found).length) { (document.querySelector(`[name="${Object.keys(found)[0]}"]`) as HTMLElement | null)?.focus(); return; }
    setBusy(true); setStatus("");
    try {
      const res = await fetch("/api/admin/articles", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        title: v.title.trim(), summary: v.summary.trim(), body: v.body.trim(), category: v.category.trim(),
        ...(v.reviewerName.trim() ? { reviewerName: v.reviewerName.trim() } : {}), ...(cover ? { coverImageUrl: cover.key, coverImageAlt: v.coverImageAlt.trim() || v.title.trim() } : {}), publish
      }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setStatus((json as { error?: string }).error ?? "That did not work."); return; }
      setV({ title: "", summary: "", body: "", category: "", reviewerName: "", coverImageAlt: "" }); setCover(null); setAdding(false); router.refresh();
    } finally { setBusy(false); }
  }

  const field = (k: "title" | "summary" | "category" | "reviewerName" | "coverImageAlt", label: string) => (
    <label className="adm-field">{label}
      <input name={k} value={v[k]} onChange={set(k)} aria-invalid={errors[k] ? true : undefined} aria-describedby={`aerr-${k}`} />
      <span className="adm-err" id={`aerr-${k}`} role="alert">{errors[k]}</span>
    </label>
  );
  return (
    <>
      <div className="adm-actions"><button type="button" className="adm-btn dark" onClick={() => setAdding((x) => !x)}>{adding ? "Close" : "Write an article"}</button></div>
      {adding && (
        <form className="adm-form adm-wide" noValidate onSubmit={(e) => { e.preventDefault(); void submit(false); }} aria-label="Write an article">
          {field("title", "Title")}
          {field("summary", "Short summary")}
          {field("category", "Category")}
          {field("reviewerName", "Reviewed by (optional)")}
          <label className="adm-field">Article text
            <textarea name="body" rows={10} value={v.body} onChange={set("body")} aria-invalid={errors.body ? true : undefined} aria-describedby="aerr-body" />
            <span className="adm-err" id="aerr-body" role="alert">{errors.body}</span>
          </label>
          <div className="adm-field">Cover photo (optional)
            {cover && <div className="adm-photos"><img src={cover.url} alt="Cover preview" /><button type="button" className="adm-btn" onClick={() => setCover(null)}>Remove</button></div>}
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} aria-label="Choose a cover photo" />
          </div>
          {cover && field("coverImageAlt", "Describe the photo (for screen readers)")}
          <div className="adm-actions">
            <button type="submit" className="adm-btn" disabled={busy}>Save as draft</button>
            <button type="button" className="adm-btn dark" disabled={busy} onClick={() => void submit(true)}>Publish now</button>
          </div>
          <p role="status" aria-live="polite" className="adm-err">{status}</p>
        </form>
      )}
      <div className="adm-tablewrap">
        <table className="adm-table" style={{ minWidth: 0 }}>
          <caption>{articles.length} article{articles.length === 1 ? "" : "s"}</caption>
          <thead><tr><th scope="col">Title</th><th scope="col">Category</th><th scope="col">Status</th><th scope="col">Updated</th></tr></thead>
          <tbody>{articles.map((a) => (
            <tr key={a.id}><td>{a.status === "PUBLISHED" ? <a href={`/articles/${a.slug}`}>{a.title}</a> : a.title}</td><td>{a.category}</td><td><span className={`adm-status ${a.status === "PUBLISHED" ? "paid" : "pending"}`}>{a.status.toLowerCase()}</span></td><td>{a.updated}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}
