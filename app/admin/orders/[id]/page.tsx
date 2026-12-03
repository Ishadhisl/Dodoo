import Link from "next/link";
import { requireAdmin } from "@/lib/admin-guard";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { allowedMoves, type OrderStatusName } from "@/lib/orders";
import { colomboDateTime, money, shortId } from "../../format";
import { OrderActions } from "../order-actions";

export const dynamic = "force-dynamic";

export default async function AdminOrderDetail({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const o = await prisma.order.findUnique({
    where: { id },
    select: {
      id: true, status: true, currency: true, subtotalMinor: true, shippingMinor: true, totalMinor: true, shippingAddress: true, trackingNumber: true, carrier: true, providerReference: true, attentionNote: true, createdAt: true, paidAt: true,
      user: { select: { name: true, email: true } }, items: { select: { productName: true, quantity: true, unitPriceMinor: true } }
    }
  });
  if (!o) notFound();
  const a = (o.shippingAddress ?? {}) as Record<string, string>;
  const moves = allowedMoves(o.status as OrderStatusName, o.providerReference);
  const unpaid = o.status === "PENDING" || (o.status === "CANCELLED" && !o.paidAt);
  return (
    <>
      <p><Link href="/admin/orders">← All orders</Link></p>
      <h1>Order {shortId(o.id)} <span className={`adm-status ${o.status.toLowerCase()}`}>{o.status.toLowerCase()}</span></h1>
      <p className="adm-sub">{o.paidAt ? `Paid ${colomboDateTime(o.paidAt)}` : `Created ${colomboDateTime(o.createdAt)}, not paid`}</p>
      {o.attentionNote && <p className="adm-attn" role="alert">Needs attention: {o.attentionNote}</p>}
      {unpaid && <p className="adm-small">This order was never paid. Nothing can be sent for it.</p>}
      <div className="adm-detail">
        <section className="adm-card" aria-label="Customer and address">
          <h3>Deliver to</h3>
          <p><strong>{[a.firstName, a.lastName].filter(Boolean).join(" ")}</strong><br />{a.address}, {a.city}{a.postalCode ? ` ${a.postalCode}` : ""}<br />{a.district}<br /><a href={`tel:${a.phone ?? ""}`}>{a.phone}</a></p>
          <p className="adm-small">Account: {o.user.name} ({o.user.email})</p>
        </section>
        <section className="adm-card" aria-label="Shipping">
          <h3>Shipping</h3>
          <p>{o.trackingNumber ? <>Courier: <strong>{o.carrier}</strong><br />Tracking number: <strong>{o.trackingNumber}</strong></> : "Not shipped yet."}</p>
        </section>
      </div>
      <div className="adm-tablewrap">
        <table className="adm-table" style={{ minWidth: 0 }}>
          <caption>Items</caption>
          <thead><tr><th scope="col">Product</th><th scope="col" className="num">Price</th><th scope="col" className="num">Qty</th><th scope="col" className="num">Total</th></tr></thead>
          <tbody>
            {o.items.map((i) => <tr key={i.productName}><td>{i.productName}</td><td className="num">{money(i.unitPriceMinor, o.currency)}</td><td className="num">{i.quantity}</td><td className="num">{money(i.unitPriceMinor * i.quantity, o.currency)}</td></tr>)}
            <tr><td colSpan={3}>Delivery</td><td className="num">{o.shippingMinor ? money(o.shippingMinor, o.currency) : "Free"}</td></tr>
            <tr><td colSpan={3}><strong>Total</strong></td><td className="num"><strong>{money(o.totalMinor, o.currency)}</strong></td></tr>
          </tbody>
        </table>
      </div>
      <h2>Next steps</h2>
      <OrderActions id={o.id} moves={moves} />
    </>
  );
}
