import type { Prisma } from "@/src/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { sendEmail, escapeHtml } from "@/lib/email";

/** Reserved stock is held for this long while the customer pays. */
export const RESERVE_MINUTES = 30;

/** Sri Lankan mobile numbers only: 07XXXXXXXX or +947XXXXXXXX (spaces and hyphens allowed). Returns +947XXXXXXXX or null. */
export function normalizeLkMobile(input: string): string | null {
  const cleaned = input.replace(/[\s-]/g, "");
  if (!/^(?:\+94|0)7\d{8}$/.test(cleaned)) return null;
  return `+94${cleaned.slice(cleaned.startsWith("+94") ? 3 : 1)}`;
}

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

export async function sendPaidEmail(orderId: string) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: { items: true, user: { select: { email: true, name: true } } } });
  if (!order) return;
  const a = (order.shippingAddress ?? {}) as Record<string, string>;
  const money = (m: number) => `${order.currency} ${(m / 100).toFixed(2)}`;
  const rows = order.items.map((i) => `<li>${escapeHtml(i.productName)} × ${i.quantity} — ${money(i.unitPriceMinor * i.quantity)}</li>`).join("");
  await sendEmail(order.user.email, `Dodoo order ${order.id.slice(-8).toUpperCase()} confirmed`,
    `<p>Hi ${escapeHtml(order.user.name)}, thank you! We received your payment.</p><p><strong>Order ${order.id.slice(-8).toUpperCase()}</strong></p><ul>${rows}</ul><p>Delivery: ${money(order.shippingMinor)}<br><strong>Total: ${money(order.totalMinor)}</strong></p><p>Delivering to:<br>${escapeHtml([a.firstName, a.lastName].filter(Boolean).join(" "))}<br>${escapeHtml(a.address ?? "")}, ${escapeHtml(a.city ?? "")}${a.postalCode ? " " + escapeHtml(a.postalCode) : ""}<br>${escapeHtml(a.district ?? "")} · ${escapeHtml(a.phone ?? "")}</p><p>We will email you again when it ships.</p>`);
}
