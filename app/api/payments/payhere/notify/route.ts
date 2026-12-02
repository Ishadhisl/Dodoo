import { prisma } from "@/lib/prisma";
import { formatAmount, payhereConfig, verifyNotifySignature } from "@/lib/payhere";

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

  const order = await prisma.order.findUnique({ where: { id: fields.order_id }, select: { id: true, status: true, totalMinor: true, currency: true, userId: true, items: { select: { productId: true, quantity: true } } } });
  if (!order) return new Response("Unknown order", { status: 404 });
  if (formatAmount(order.totalMinor) !== fields.payhere_amount || order.currency !== fields.payhere_currency) return new Response("Amount mismatch", { status: 400 });

  const next = STATUS[fields.status_code] ?? null;
  if (!next) return new Response("OK");
  if (next === "PAID" && order.status === "PENDING") {
    await prisma.$transaction(async (tx) => {
      // Conditional update makes repeated notifications harmless.
      const updated = await tx.order.updateMany({ where: { id: order.id, status: "PENDING" }, data: { status: "PAID", providerReference: get("payment_id") || null } });
      if (!updated.count) return;
      for (const item of order.items) await tx.product.update({ where: { id: item.productId }, data: { stockQuantity: { decrement: item.quantity } } });
      await tx.notification.create({ data: { userId: order.userId, type: "order.paid", title: "Payment received — thank you!", body: `Your order ${order.id.slice(-8).toUpperCase()} is confirmed. We'll let you know when it ships.` } });
      await tx.auditLog.create({ data: { action: "order.paid", resource: "order", resourceId: order.id, metadata: { paymentId: get("payment_id") } } });
    });
  } else if (next !== "PAID" && order.status === "PENDING") {
    await prisma.order.update({ where: { id: order.id }, data: { status: next } });
  } else if (next === "REFUNDED" && order.status === "PAID") {
    await prisma.order.update({ where: { id: order.id }, data: { status: "REFUNDED" } });
  }
  return new Response("OK");
}
