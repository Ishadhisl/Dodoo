import Link from "next/link";
import { requireAdmin } from "@/lib/admin-guard";
import { prisma } from "@/lib/prisma";
import { ALL_STATUSES, buildOrderWhere } from "@/lib/admin-orders";
import { colomboDateTime, money, shortId } from "../format";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 25;
type SP = { [key: string]: string | string[] | undefined };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function AdminOrders({ searchParams }: { searchParams: Promise<SP> }) {
  await requireAdmin();
  const sp = await searchParams;
  const filter = { view: one(sp.view) || "real", from: one(sp.from), to: one(sp.to), q: one(sp.q) };
  const page = Math.max(1, Number.parseInt(one(sp.page), 10) || 1);
  const where = buildOrderWhere(filter);
  const [total, rows] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({
      where, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
      orderBy: [{ paidAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      select: { id: true, status: true, currency: true, totalMinor: true, attentionNote: true, createdAt: true, paidAt: true, shippingAddress: true, user: { select: { name: true } }, items: { select: { productName: true, quantity: true } } }
    })
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const qs = (extra: Record<string, string>) => new URLSearchParams(Object.entries({ ...filter, ...extra }).filter(([, v]) => v) as [string, string][]).toString();
  const exportHref = `/api/admin/orders/export?${qs({})}`;
  return (
    <>
      <h1>Orders</h1>
      <p className="adm-sub">The default list shows real orders (paid, packing, shipped, delivered, refunded). Orders nobody paid for are under “Unpaid”.</p>
      <form className="adm-filters" method="get" aria-label="Filter orders">
        <label>Show
          <select name="view" defaultValue={filter.view}>
            <option value="real">Real orders</option>
            <option value="unpaid">Unpaid</option>
            {ALL_STATUSES.map((s) => <option key={s} value={s}>{s.charAt(0) + s.slice(1).toLowerCase()} only</option>)}
          </select>
        </label>
        <label>From<input type="date" name="from" defaultValue={filter.from} /></label>
        <label>To<input type="date" name="to" defaultValue={filter.to} /></label>
        <label>Search<input type="search" name="q" defaultValue={filter.q} placeholder="Order no, name, phone, email" /></label>
        <button className="adm-btn dark" type="submit">Apply</button>
        <Link className="adm-btn" href="/admin/orders">Reset</Link>
        <a className="adm-btn" href={exportHref} download>Export CSV</a>
      </form>
      <div className="adm-tablewrap">
        <table className="adm-table">
          <caption>{total} order{total === 1 ? "" : "s"}, page {page} of {pages}</caption>
          <thead><tr><th scope="col">Order</th><th scope="col">Date</th><th scope="col">Customer</th><th scope="col">Items</th><th scope="col" className="num">Total</th><th scope="col">Status</th><th scope="col">Flag</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={7}>No orders match.</td></tr>}
            {rows.map((o) => {
              const a = (o.shippingAddress ?? {}) as { firstName?: string; lastName?: string };
              const unpaid = o.status === "PENDING" || (o.status === "CANCELLED" && !o.paidAt);
              return (
                <tr key={o.id} data-order={o.id}>
                  <td><Link href={`/admin/orders/${o.id}`}><strong>{shortId(o.id)}</strong></Link></td>
                  <td>{colomboDateTime(o.paidAt ?? o.createdAt)}</td>
                  <td>{o.user.name}<br /><span className="adm-small">{[a.firstName, a.lastName].filter(Boolean).join(" ")}</span></td>
                  <td>{o.items.reduce((n, i) => n + i.quantity, 0)} <span className="adm-small">{o.items.map((i) => i.productName).join(", ").slice(0, 60)}</span></td>
                  <td className="num">{money(o.totalMinor, o.currency)}</td>
                  <td><span className={`adm-status ${o.status.toLowerCase()}`}>{unpaid && o.status === "CANCELLED" ? "cancelled (unpaid)" : o.status.toLowerCase()}</span></td>
                  <td>{o.attentionNote ? <span title={o.attentionNote} aria-label={`Needs attention: ${o.attentionNote}`}>⚠ Needs attention</span> : ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <nav className="adm-pager" aria-label="Pages">
        {page > 1 && <Link className="adm-btn" href={`/admin/orders?${qs({ page: String(page - 1) })}`}>Previous</Link>}
        <span className="adm-small">Page {page} of {pages}</span>
        {page < pages && <Link className="adm-btn" href={`/admin/orders?${qs({ page: String(page + 1) })}`}>Next</Link>}
      </nav>
    </>
  );
}
