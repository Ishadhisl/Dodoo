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

/**
 * An order that is still unpaid after this long is tidied up (cancelled). Since stock now leaves the shelf only AFTER payment,
 * nothing is held during this time and cancelling an unpaid order never touches stock.
 */
export const RESERVE_MINUTES = 30;

/**
 * Delivery is free all over Sri Lanka. Returns 0 for a district we deliver to and null for an unknown or switched-off one.
 * DeliveryRate.feeMinor and SHIPPING_FEE_MINOR are ignored on purpose.
 */
export async function deliveryFeeMinor(district: string): Promise<number | null> {
  const rate = await prisma.deliveryRate.findUnique({ where: { district } });
  if (!rate || !rate.active) return null;
  return 0;
}

/**
 * LEGACY ONLY. Orders made before stock moved to "after payment" have stockReserved = true: their stock was already taken at checkout,
 * so cancelling or expiring such an order gives it back exactly once. New orders are created with stockReserved = false (nothing to give back).
 */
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

export async function sendPaidEmail(orderId: string) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: { items: true, user: { select: { email: true, name: true } } } });
  if (!order) return;
  const a = (order.shippingAddress ?? {}) as Record<string, string>;
  const money = (m: number) => `${order.currency} ${(m / 100).toFixed(2)}`;
  const rows = order.items.map((i) => `<li>${escapeHtml(i.productName)} × ${i.quantity} — ${money(i.unitPriceMinor * i.quantity)}</li>`).join("");
  await sendEmail(order.user.email, `Dodoo order ${order.id.slice(-8).toUpperCase()} confirmed`,
    `<p>Hi ${escapeHtml(order.user.name)}, thank you! We received your payment.</p><p><strong>Order ${order.id.slice(-8).toUpperCase()}</strong></p><ul>${rows}</ul><p>Delivery: ${order.shippingMinor ? money(order.shippingMinor) : "Free"}<br><strong>Total: ${money(order.totalMinor)}</strong></p><p>Delivering to:<br>${escapeHtml([a.firstName, a.lastName].filter(Boolean).join(" "))}<br>${escapeHtml(a.address ?? "")}, ${escapeHtml(a.city ?? "")}${a.postalCode ? " " + escapeHtml(a.postalCode) : ""}<br>${escapeHtml(a.district ?? "")} · ${escapeHtml(a.phone ?? "")}</p><p>We will email you again when it ships.</p>`);
}

const shortId = (id: string) => id.slice(-8).toUpperCase();

/** Customer email when an order has been delivered. Best effort: the caller catches failures. */
export async function sendDeliveredEmail(orderId: string) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { id: true, user: { select: { email: true, name: true } } } });
  if (!order) return;
  await sendEmail(order.user.email, `Your Dodoo order ${shortId(order.id)} was delivered`,
    `<p>Hi ${escapeHtml(order.user.name)}, your order <strong>${shortId(order.id)}</strong> was delivered. We hope your pet loves it!</p><p>If anything is wrong, just reply to this email or write to us through the Contact form on the website and quote the order number.</p>`);
}

/** Customer email when we received the payment but an item had just sold out. */
export async function sendStockShortEmail(orderId: string, names: string[]) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { id: true, user: { select: { email: true, name: true } } } });
  if (!order) return;
  await sendEmail(order.user.email, `About your Dodoo order ${shortId(order.id)}`,
    `<p>Hi ${escapeHtml(order.user.name)}, we received your payment for order <strong>${shortId(order.id)}</strong>, but <strong>${escapeHtml(names.join(", "))}</strong> just ran out. We will contact you within one working day to refund you or offer a replacement. Sorry for the trouble.</p>`);
}
