import { prisma } from "@/lib/prisma";
import { formatAmount, payhereConfig, verifyNotifySignature } from "@/lib/payhere";
import { releaseReservedStock, sendPaidEmail, sendStockShortEmail } from "@/lib/orders";

export const runtime = "nodejs";

const STATUS: Record<string, "PAID" | "CANCELLED" | "REFUNDED" | null> = { "2": "PAID", "0": null, "-1": "CANCELLED", "-2": "CANCELLED", "-3": "REFUNDED" };

/** Server-to-server payment notification from PayHere (form-encoded POST). The only place an order becomes PAID. */
export async function POST(request: Request) {
  const config = payhereConfig();
  if (!config) return new Response("Not configured", { status: 503 });
  const form = await request.formData().catch(() => null);
  const get = (k: string) => String(form?.get(k) ?? "");
  const fields = { merchant_id: get("merchant_id"), order_id: get("order_id"), payhere_amount: get("payhere_amount"), payhere_currency: get("payhere_currency"), status_code: get("status_code"), md5sig: get("md5sig") };
  if (fields.merchant_id !== config.merchantId || !fields.md5sig || !verifyNotifySignature(fields, config.secret)) return new Response("Invalid signature", { status: 400 });

  const order = await prisma.order.findUnique({ where: { id: fields.order_id }, select: { id: true, status: true, totalMinor: true, currency: true, userId: true, stockReserved: true, items: { select: { productId: true, productName: true, quantity: true } } } });
  if (!order) return new Response("Unknown order", { status: 404 });
  if (formatAmount(order.totalMinor) !== fields.payhere_amount || order.currency !== fields.payhere_currency) return new Response("Amount mismatch", { status: 400 });

  const next = STATUS[fields.status_code] ?? null;
  if (!next) return new Response("OK");

  // A payment that arrives after the unpaid order was tidied up (CANCELLED by the expiry job) still counts: the customer paid.
  if (next === "PAID" && (order.status === "PENDING" || order.status === "CANCELLED")) {
    const became = await prisma.$transaction(async (tx): Promise<{ short: string[] } | null> => {
      // Conditional update makes repeated notifications harmless.
      const updated = await tx.order.updateMany({ where: { id: order.id, status: { in: ["PENDING", "CANCELLED"] } }, data: { status: "PAID", paidAt: new Date(), providerReference: get("payment_id") || null, expiresAt: null } });
      if (!updated.count) return null;
      // The stock leaves the shelf NOW, once, in this same transaction (new orders have stockReserved = false). Only a legacy order whose stock was
      // already taken at checkout (stockReserved = true) skips this. If an item is no longer available the order is STILL paid (the customer paid),
      // but the customer and staff are told so it can be sorted out (refund or replacement).
      const short: { productId: string; name: string }[] = [];
      if (!order.stockReserved) {
        for (const item of order.items) {
          const taken = await tx.product.updateMany({ where: { id: item.productId, stockQuantity: { gte: item.quantity } }, data: { stockQuantity: { decrement: item.quantity } } });
          if (!taken.count) short.push({ productId: item.productId, name: item.productName });
        }
      }
      const attentionNote = short.length ? `Paid but out of stock: ${short.map((s) => s.name).join(", ")}. Contact the customer or refund.`.slice(0, 300) : null;
      await tx.order.update({ where: { id: order.id }, data: { stockReserved: false, ...(attentionNote ? { attentionNote } : {}) } });
      if (short.length) await tx.auditLog.create({ data: { action: "order.paid_stock_short", resource: "order", resourceId: order.id, metadata: { productIds: short.map((s) => s.productId), names: short.map((s) => s.name) } } });
      await tx.notification.create({ data: short.length
        ? { userId: order.userId, type: "order.paid_stock_short", title: "Payment received, but an item ran out", body: `${short.map((s) => s.name).join(", ")} just ran out. We will contact you within one working day to refund you or offer a replacement.`.slice(0, 300) }
        : { userId: order.userId, type: "order.paid", title: "Payment received — thank you!", body: `Your order ${order.id.slice(-8).toUpperCase()} is confirmed. We'll let you know when it ships.` } });
      await tx.auditLog.create({ data: { action: "order.paid", resource: "order", resourceId: order.id, metadata: { paymentId: get("payment_id"), late: order.status === "CANCELLED" } } });
      return { short: short.map((s) => s.name) };
    });
    if (became) {
      if (became.short.length) await sendStockShortEmail(order.id, became.short).catch(() => undefined);
      await sendPaidEmail(order.id).catch(() => undefined);
    }
  } else if (next === "CANCELLED" && order.status === "PENDING") {
    await prisma.$transaction(async (tx) => {
      const done = await tx.order.updateMany({ where: { id: order.id, status: "PENDING" }, data: { status: "CANCELLED" } });
      if (done.count) await releaseReservedStock(tx, order.id);
    });
  } else if (next === "REFUNDED" && order.status === "PAID") {
    await prisma.order.update({ where: { id: order.id }, data: { status: "REFUNDED" } });
  }
  return new Response("OK");
}
