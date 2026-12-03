"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export type AdminProduct = { id: string; name: string; description: string; category: string; priceMinor: number; stockQuantity: number; imageKeys: string[]; imageUrls: string[]; suitableFor: string[]; isPublished: boolean };
const SPECIES = ["DOG", "CAT", "BIRD", "SMALL_ANIMAL", "REPTILE", "OTHER"];
const lkr = (minor: number) => (minor / 100).toFixed(2);

type Errors = Record<string, string>;
// The same rules as lib/product-input.ts (the server checks again).
function validate(v: { name: string; description: string; category: string; price: string; stock: string }): Errors {
  const e: Errors = {};
  if (v.name.trim().length < 3) e.name = "Use at least 3 characters.";
  else if (v.name.trim().length > 160) e.name = "Use 160 characters or fewer.";
  if (v.description.trim().length < 10) e.description = "Write at least 10 characters.";
  else if (v.description.trim().length > 2000) e.description = "Keep it under 2000 characters.";
  if (v.category.trim().length < 2) e.category = "Enter a category, e.g. Food or Toys.";
  const p = Number(v.price);
  if (!v.price.trim() || !Number.isFinite(p) || p <= 0) e.price = "Enter a price above 0.";
  else if (p > 10_000_000) e.price = "That price is too high.";
  const s = Number(v.stock);
  if (v.stock.trim() === "" || !Number.isInteger(s) || s < 0) e.stock = "Enter a whole number, 0 or more.";
  else if (s > 1_000_000) e.stock = "That stock is too high.";
  return e;
}

function ProductForm({ product, onDone }: { product?: AdminProduct; onDone: () => void }) {
  const router = useRouter();
  const [v, setV] = useState({ name: product?.name ?? "", description: product?.description ?? "", category: product?.category ?? "", price: product ? lkr(product.priceMinor) : "", stock: product ? String(product.stockQuantity) : "0" });
  const [species, setSpecies] = useState<string[]>(product?.suitableFor ?? []);
  const [publish, setPublish] = useState(product?.isPublished ?? true);
  const [photos, setPhotos] = useState<{ key: string; url: string }[]>(product ? product.imageKeys.map((k, i) => ({ key: k, url: product.imageUrls[i] ?? "" })) : []);
  const [errors, setErrors] = useState<Errors>({});
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { setV((x) => ({ ...x, [k]: e.target.value })); setErrors((x) => ({ ...x, [k]: "" })); };

  async function upload(files: FileList | null) {
    if (!files) return;
    for (const file of Array.from(files)) {
      if (photos.length >= 5) { setStatus("A product can have up to 5 photos."); break; }
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) { setStatus(`${file.name}: use a JPG, PNG or WebP photo.`); continue; }
      if (file.size > 5 * 1024 * 1024) { setStatus(`${file.name} is over 5 MB.`); continue; }
      const fd = new FormData(); fd.append("file", file);
      const res = await fetch("/api/admin/media", { method: "POST", body: fd });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setStatus(json.error ?? "The upload failed."); continue; }
      setPhotos((x) => [...x, json.data]); setStatus("");
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const found = validate(v);
    setErrors(found);
    if (Object.keys(found).length) { (document.querySelector(`[name="${Object.keys(found)[0]}"]`) as HTMLElement | null)?.focus(); return; }
    setBusy(true); setStatus("");
    try {
      const body = { name: v.name.trim(), description: v.description.trim(), category: v.category.trim(), priceLkr: Number(v.price), stockQuantity: Number(v.stock), images: photos.map((p) => p.key), suitableFor: species, publish };
      const res = await fetch(product ? `/api/admin/products/${product.id}` : "/api/admin/products", { method: product ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setStatus(json.error ?? "That did not work."); return; }
      onDone(); router.refresh();
    } finally { setBusy(false); }
  }

  const field = (k: "name" | "category" | "price" | "stock", label: string, type = "text") => (
    <label className="adm-field">{label}
      <input name={k} type={type} inputMode={k === "price" || k === "stock" ? "decimal" : undefined} value={v[k]} onChange={set(k)} aria-invalid={errors[k] ? true : undefined} aria-describedby={`perr-${k}`} />
      <span className="adm-err" id={`perr-${k}`} role="alert">{errors[k]}</span>
    </label>
  );
  return (
    <form className="adm-form" noValidate onSubmit={submit} aria-label={product ? `Edit ${product.name}` : "Add a product"}>
      {field("name", "Name")}
      <label className="adm-field">Description
        <textarea name="description" rows={3} value={v.description} onChange={set("description")} aria-invalid={errors.description ? true : undefined} aria-describedby="perr-description" />
        <span className="adm-err" id="perr-description" role="alert">{errors.description}</span>
      </label>
      {field("category", "Category")}
      {field("price", "Price (LKR)")}
      {field("stock", "Stock (units on the shelf)")}
      <fieldset className="adm-field"><legend>Suitable for</legend>
        {SPECIES.map((s) => <label key={s} style={{ display: "inline-flex", gap: 6, alignItems: "center", marginRight: 12, minHeight: 44 }}><input type="checkbox" checked={species.includes(s)} onChange={(e) => setSpecies((x) => e.target.checked ? [...x, s] : x.filter((y) => y !== s))} />{s.replace("_", " ").toLowerCase()}</label>)}
      </fieldset>
      <div className="adm-field">Photos (up to 5)
        <div className="adm-photos">{photos.map((p, i) => (<span key={p.key} style={{ position: "relative" }}><img src={p.url} alt={`Photo ${i + 1}`} /><button type="button" className="adm-btn" style={{ position: "absolute", top: 0, right: 0, minHeight: 44, minWidth: 44, padding: 0 }} aria-label={`Remove photo ${i + 1}`} onClick={() => setPhotos((x) => x.filter((_, j) => j !== i))}>×</button></span>))}</div>
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} aria-label="Add product photos" />
      </div>
      <label style={{ display: "flex", gap: 8, alignItems: "center", minHeight: 44 }}><input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} /> Published (visible in the shop)</label>
      <div className="adm-actions"><button type="submit" className="adm-btn dark" disabled={busy}>{product ? "Save product" : "Add product"}</button><button type="button" className="adm-btn" onClick={onDone}>Cancel</button></div>
      <p role="status" aria-live="polite" className="adm-err" style={{ minHeight: 18 }}>{status}</p>
    </form>
  );
}

function Row({ p, focused }: { p: AdminProduct; focused: boolean }) {
  const router = useRouter();
  const [price, setPrice] = useState(lkr(p.priceMinor));
  const [stock, setStock] = useState(String(p.stockQuantity));
  const [errors, setErrors] = useState<Errors>({});
  const [editing, setEditing] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const low = p.stockQuantity >= 1 && p.stockQuantity <= 5, out = p.stockQuantity === 0;

  async function patch(body: Record<string, unknown>, done?: string) {
    setBusy(true); setMsg("");
    try {
      const res = await fetch(`/api/admin/products/${p.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setMsg(json.error ?? "That did not work."); return; }
      setMsg(done ?? "Saved."); router.refresh();
    } finally { setBusy(false); }
  }
  function saveInline() {
    const e: Errors = {};
    const pr = Number(price), st = Number(stock);
    if (!price.trim() || !Number.isFinite(pr) || pr <= 0 || pr > 10_000_000) e.price = "Enter a price above 0.";
    if (stock.trim() === "" || !Number.isInteger(st) || st < 0 || st > 1_000_000) e.stock = "Whole number, 0 or more.";
    setErrors(e);
    if (Object.keys(e).length) return;
    void patch({ priceLkr: pr, stockQuantity: st });
  }
  async function remove() {
    if (!confirmDel) { setConfirmDel(true); setMsg("Press Delete again to confirm. If customers already ordered it, it is only unpublished so order history keeps working."); return; }
    setConfirmDel(false);
    setBusy(true);
    const res = await fetch(`/api/admin/products/${p.id}`, { method: "DELETE" });
    setBusy(false);
    if (res.ok) router.refresh(); else setMsg("Could not delete it.");
  }
  return (
    <>
      <tr className={out ? "out" : low ? "low" : ""} id={`product-${p.id}`} style={focused ? { outline: "3px solid var(--green-dark)" } : undefined} data-product={p.id}>
        <td>{p.imageUrls[0] ? <img src={p.imageUrls[0]} alt="" width={44} height={44} /> : <span className="adm-small">no photo</span>}</td>
        <td><strong>{p.name}</strong><br /><span className="adm-small">{p.category}{out ? " · out of stock" : low ? ` · only ${p.stockQuantity} left` : ""}</span></td>
        <td><label className="adm-field"><span className="adm-small">Price LKR</span><input aria-label={`Price of ${p.name}`} style={{ width: 110 }} value={price} inputMode="decimal" onChange={(e) => { setPrice(e.target.value); setErrors((x) => ({ ...x, price: "" })); }} aria-invalid={errors.price ? true : undefined} /><span className="adm-err" role="alert">{errors.price}</span></label></td>
        <td><label className="adm-field"><span className="adm-small">Stock</span><input aria-label={`Stock of ${p.name}`} style={{ width: 80 }} value={stock} inputMode="numeric" onChange={(e) => { setStock(e.target.value); setErrors((x) => ({ ...x, stock: "" })); }} aria-invalid={errors.stock ? true : undefined} /><span className="adm-err" role="alert">{errors.stock}</span></label></td>
        <td><span className={`adm-status ${p.isPublished ? "paid" : "cancelled"}`}>{p.isPublished ? "published" : "hidden"}</span></td>
        <td>
          <div className="adm-actions" style={{ margin: 0 }}>
            <button type="button" className="adm-btn dark" disabled={busy} onClick={saveInline} data-save={p.id}>Save</button>
            <button type="button" className="adm-btn" onClick={() => setEditing((x) => !x)}>Edit</button>
            <button type="button" className="adm-btn" disabled={busy} onClick={() => patch({ publish: !p.isPublished }, p.isPublished ? "Hidden from the shop." : "Published.")}>{p.isPublished ? "Unpublish" : "Publish"}</button>
            <button type="button" className={`adm-btn ${confirmDel ? "confirm" : "danger"}`} disabled={busy} onClick={remove}>{confirmDel ? "Confirm delete" : "Delete"}</button>
          </div>
          <span className="adm-small" role="status" aria-live="polite">{msg}</span>
        </td>
      </tr>
      {editing && <tr><td colSpan={6}><ProductForm product={p} onDone={() => setEditing(false)} /></td></tr>}
    </>
  );
}

export function ProductsManager({ products, focusId }: { products: AdminProduct[]; focusId?: string }) {
  const [adding, setAdding] = useState(false);
  return (
    <>
      <div className="adm-actions"><button type="button" className="adm-btn dark" onClick={() => setAdding((x) => !x)}>{adding ? "Close" : "Add a product"}</button></div>
      {adding && <ProductForm onDone={() => setAdding(false)} />}
      <div className="adm-tablewrap">
        <table className="adm-table">
          <caption>{products.length} product{products.length === 1 ? "" : "s"} (yellow = low stock, red = out of stock)</caption>
          <thead><tr><th scope="col">Photo</th><th scope="col">Product</th><th scope="col">Price</th><th scope="col">Stock</th><th scope="col">Shop</th><th scope="col">Actions</th></tr></thead>
          <tbody>{products.map((p) => <Row key={p.id} p={p} focused={p.id === focusId} />)}</tbody>
        </table>
      </div>
    </>
  );
}
