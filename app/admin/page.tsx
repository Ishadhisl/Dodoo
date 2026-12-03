import Link from "next/link";
import { requireAdmin } from "@/lib/admin-guard";
import { getAdminStats, type DayIncome } from "@/lib/admin-stats";
import { money, shortId } from "./format";

export const dynamic = "force-dynamic";

function IncomeChart({ days }: { days: DayIncome[] }) {
  const W = 720, H = 220, top = 24, bottom = 30, bw = 18, gap = 6;
  const max = Math.max(...days.map((d) => d.totalMinor), 1);
  const plot = H - top - bottom;
  const label = (d: DayIncome) => `${d.date}: ${money(d.totalMinor)} from ${d.orders} order${d.orders === 1 ? "" : "s"}`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby="chart-title chart-desc">
      <title id="chart-title">Income per day, last 30 days</title>
      <desc id="chart-desc">Bar chart. The same numbers are in the table below the chart.</desc>
      <text className="adm-axis" x={0} y={12}>{money(max)}</text>
      <line x1={0} x2={W} y1={H - bottom} y2={H - bottom} stroke="#cfd4c2" />
      {days.map((d, i) => {
        const h = Math.max(d.totalMinor === 0 ? 2 : 4, Math.round((d.totalMinor / max) * plot));
        const x = i * (bw + gap);
        return (
          <g key={d.date}>
            <rect className={`adm-bar${d.totalMinor === 0 ? " zero" : ""}`} x={x} y={H - bottom - h} width={bw} height={h} rx={3} aria-label={label(d)}><title>{label(d)}</title></rect>
          </g>
        );
      })}
      {[0, 14, 29].map((i) => <text key={i} className="adm-axis" x={i * (bw + gap)} y={H - 8} textAnchor={i === 29 ? "end" : "start"} dx={i === 29 ? bw : 0}>{days[i].date.slice(5)}</text>)}
    </svg>
  );
}

export default async function AdminOverview() {
  await requireAdmin();
  const s = await getAdminStats();
  const byStatus = Object.entries(s.ordersByStatus).sort((a, b) => b[1] - a[1]);
  return (
    <>
      <h1>Overview</h1>
      <p className="adm-sub">{s.definition}</p>

      <h2>Income</h2>
      <section className="adm-cards" aria-label="Income">
        <div className="adm-card"><h3>Today</h3><div className="adm-num" data-stat="income-today">{money(s.income.todayMinor)}</div></div>
        <div className="adm-card"><h3>This week (Mon to Sun)</h3><div className="adm-num" data-stat="income-week">{money(s.income.weekMinor)}</div></div>
        <div className="adm-card"><h3>This month</h3><div className="adm-num" data-stat="income-month">{money(s.income.monthMinor)}</div><p className="adm-small">{s.month.paidOrders} paid order{s.month.paidOrders === 1 ? "" : "s"}, average {money(s.month.averageOrderMinor)}</p></div>
        <div className="adm-card"><h3>All time</h3><div className="adm-num" data-stat="income-all">{money(s.income.allTimeMinor)}</div></div>
        <div className="adm-card"><h3>Refunded (not in income)</h3><div className="adm-num" data-stat="refunded">{money(s.refunded.totalMinor)}</div><p className="adm-small">{s.refunded.orders} order{s.refunded.orders === 1 ? "" : "s"}</p></div>
      </section>

      <h2>Last 30 days</h2>
      <div className="adm-chart"><IncomeChart days={s.last30Days} /></div>
      <details style={{ margin: "10px 0" }}>
        <summary style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>Show the numbers</summary>
        <div className="adm-tablewrap"><table className="adm-table">
          <caption>Income per day (Sri Lanka time)</caption>
          <thead><tr><th scope="col">Day</th><th scope="col" className="num">Orders</th><th scope="col" className="num">Income</th></tr></thead>
          <tbody>{s.last30Days.map((d) => <tr key={d.date}><td>{d.date}</td><td className="num">{d.orders}</td><td className="num">{money(d.totalMinor)}</td></tr>)}</tbody>
        </table></div>
      </details>

      <h2>What needs doing</h2>
      <section className="adm-cards" aria-label="To do">
        <div className="adm-card"><h3>To pack</h3><div className="adm-num" data-stat="to-pack">{s.toPack}</div><Link href="/admin/orders?view=PAID">Paid orders</Link></div>
        <div className="adm-card"><h3>To deliver</h3><div className="adm-num" data-stat="to-deliver">{s.toDeliver}</div><Link href="/admin/orders?view=SHIPPED">Shipped orders</Link></div>
        <div className="adm-card"><h3>Orders needing attention</h3><div className={`adm-num${s.needsAttention.length ? " warn" : ""}`} data-stat="attention">{s.needsAttention.length}</div>
          {s.needsAttention.length > 0 && <ul>{s.needsAttention.map((o) => <li key={o.id}><Link href={`/admin/orders/${o.id}`}>{shortId(o.id)}</Link></li>)}</ul>}</div>
        <div className="adm-card"><h3>Adoption listings to review</h3><div className="adm-num" data-stat="pending-listings">{s.pendingListings}</div><Link href="/admin/adoption">Review</Link></div>
        <div className="adm-card"><h3>Unresolved messages</h3><div className="adm-num" data-stat="open-messages">{s.openMessages}</div><Link href="/admin/messages">Open inbox</Link></div>
        <div className="adm-card"><h3>New customers (7 days)</h3><div className="adm-num" data-stat="new-customers">{s.newCustomers7d}</div></div>
      </section>

      <h2>Stock</h2>
      <section className="adm-cards" aria-label="Stock">
        <div className="adm-card"><h3>Low stock (1 to 5)</h3><div className="adm-num" data-stat="low-stock">{s.lowStock.length}</div>
          {s.lowStock.length > 0 && <ul>{s.lowStock.map((p) => <li key={p.id}><Link href={`/admin/products?focus=${p.id}`}>{p.name}</Link> ({p.stockQuantity} left)</li>)}</ul>}</div>
        <div className="adm-card"><h3>Out of stock</h3><div className={`adm-num${s.outOfStock.length ? " warn" : ""}`} data-stat="out-of-stock">{s.outOfStock.length}</div>
          {s.outOfStock.length > 0 && <ul>{s.outOfStock.map((p) => <li key={p.id}><Link href={`/admin/products?focus=${p.id}`}>{p.name}</Link></li>)}</ul>}</div>
      </section>

      <h2>Top products, last 30 days</h2>
      <div className="adm-detail">
        <div className="adm-tablewrap"><table className="adm-table" style={{ minWidth: 0 }}>
          <caption>By units sold</caption>
          <thead><tr><th scope="col">Product</th><th scope="col" className="num">Units</th></tr></thead>
          <tbody>{s.topByUnits.length ? s.topByUnits.map((p) => <tr key={p.name}><td>{p.name}</td><td className="num">{p.units}</td></tr>) : <tr><td colSpan={2}>No paid orders yet.</td></tr>}</tbody>
        </table></div>
        <div className="adm-tablewrap"><table className="adm-table" style={{ minWidth: 0 }}>
          <caption>By income</caption>
          <thead><tr><th scope="col">Product</th><th scope="col" className="num">Income</th></tr></thead>
          <tbody>{s.topByIncome.length ? s.topByIncome.map((p) => <tr key={p.name}><td>{p.name}</td><td className="num">{money(p.incomeMinor)}</td></tr>) : <tr><td colSpan={2}>No paid orders yet.</td></tr>}</tbody>
        </table></div>
      </div>

      <h2>Orders by status</h2>
      <div className="adm-tablewrap"><table className="adm-table" style={{ minWidth: 0 }}>
        <caption>All orders</caption>
        <thead><tr><th scope="col">Status</th><th scope="col" className="num">Orders</th></tr></thead>
        <tbody>{byStatus.length ? byStatus.map(([st, n]) => <tr key={st}><td><span className={`adm-status ${st.toLowerCase()}`}>{st.toLowerCase()}</span></td><td className="num">{n}</td></tr>) : <tr><td colSpan={2}>No orders yet.</td></tr>}</tbody>
      </table></div>
    </>
  );
}
