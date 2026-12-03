import type { Prisma } from "@/src/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { sendEmail, escapeHtml } from "@/lib/email";

export type OrderStatusName = "PENDING" | "PAID" | "PROCESSING" | "SHIPPED" | "DELIVERED" | "CANCELLED" | "REFUNDED";
/**
 * The ONLY allowed order moves. PAID is never a target here: it only ever comes from PayHere's verified server notification.
 * Nothing can be processed, shipped or delivered unless it was PAID first. The admin API and the admin screen both use this table.
 */
export const ORDER_MOVES: Record<OrderStatusName, OrderStatusName[]> = {
  PENDING: ["CANCELLED"],
  PAID: ["PROCESSING", "CANCELLED", "REFUNDED"],
  PROCESSING: ["SHIPPED", "CANCELLED", "REFUNDED"],
  SHIPPED: ["DELIVERED", "REFUNDED"],
  DELIVERED: ["REFUNDED"],
  CANCELLED: ["REFUNDED"],
  REFUNDED: []
};
/** Moves the admin may make right now. A cancelled order can only be refunded if it was actually paid (late payment). */
export const allowedMoves = (status: OrderStatusName, providerReference: string | null) =>
  ORDER_MOVES[status].filter((m) => !(status === "CANCELLED" && m === "REFUNDED" && !providerReference));

/** Reserved stock is held for this long while the customer pays. */
export const RESERVE_MINUTES = 30;

/** Delivery fee for a district: its own fee, or SHIPPING_FEE_MINOR when none is set. Null for unknown/inactive districts. */
export async function deliveryFeeMinor(district: string): Promise<number | null> {
  const rate = await prisma.deliveryRate.findUnique({ where: { district } });
  if (!rate || !rate.active) return null;
  return rate.feeMinor ?? defaultFeeMinor();
}
export const defaultFeeMinor = () => Math.max(0, Math.round(Number(process.env.SHIPPING_FEE_MINOR ?? 0)) || 0);

/** Give reserved stock back and cancel (or just release) an order. Safe to call twice. */
export async function releaseReservedStock(tx: Prisma.TransactionClient, orderId: string) {
  const flipped = await tx.order.updateMany({ where: { id: orderId, stockReserved: true }, data: { stockReserved: false } });
  if (!flipped.count) return false;
  const items = await tx.orderItem.findMany({ where: { orderId }, select: { productId: true, quantity: true } });
  for (const item of items) if (item.productId) await tx.product.update({ where: { id: item.productId }, data: { stockQuantity: { increment: item.quantity } } });
  return true;
}

let lastExpiryRun = 0;
/**
 * Cancels unpaid orders whose reservation has run out and gives their stock back. Safe to call from anywhere, any number of times.
 * Called lazily (at most once a minute per server process) by checkout, the shop, the admin order list and the landing page, so abandoned
 * checkouts release their stock even when no scheduler calls /api/cron/orders. The cron route calls it with force=true.
 */
export async function expireStaleOrders({ force = false }: { force?: boolean } = {}): Promise<number> {
  if (!force && Date.now() - lastExpiryRun < 60_000) return 0;
  lastExpiryRun = Date.now();
  const due = await prisma.order.findMany({ where: { status: "PENDING", expiresAt: { lt: new Date() } }, select: { id: true } });
  let cancelled = 0;
  for (const { id } of due) {
    await prisma.$transaction(async (tx) => {
      const done = await tx.order.updateMany({ where: { id, status: "PENDING" }, data: { status: "CANCELLED" } });
      if (!done.count) return;
      await releaseReservedStock(tx, id);
      cancelled++;
    });
  }
  return cancelled;
}

/** A customer may have this many unpaid, unexpired orders at once (stops one person locking all the stock). */
export const MAX_OPEN_ORDERS = 3;

export async function sendPaidEmail(orderId: string) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: { items: true, user: { select: { email: true, name: true } } } });
  if (!order) return;
  const a = (order.shippingAddress ?? {}) as Record<string, string>;
  const money = (m: number) => `${order.currency} ${(m / 100).toFixed(2)}`;
  const rows = order.items.map((i) => `<li>${escapeHtml(i.productName)} × ${i.quantity} — ${money(i.unitPriceMinor * i.quantity)}</li>`).join("");
  await sendEmail(order.user.email, `Dodoo order ${order.id.slice(-8).toUpperCase()} confirmed`,
    `<p>Hi ${escapeHtml(order.user.name)}, thank you! We received your payment.</p><p><strong>Order ${order.id.slice(-8).toUpperCase()}</strong></p><ul>${rows}</ul><p>Delivery: ${money(order.shippingMinor)}<br><strong>Total: ${money(order.totalMinor)}</strong></p><p>Delivering to:<br>${escapeHtml([a.firstName, a.lastName].filter(Boolean).join(" "))}<br>${escapeHtml(a.address ?? "")}, ${escapeHtml(a.city ?? "")}${a.postalCode ? " " + escapeHtml(a.postalCode) : ""}<br>${escapeHtml(a.district ?? "")} · ${escapeHtml(a.phone ?? "")}</p><p>We will email you again when it ships.</p>`);
}
