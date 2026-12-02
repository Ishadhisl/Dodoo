import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { currentStaff, jsonError, staffDenied } from "@/lib/http";
import { escapeHtml, sendEmail } from "@/lib/email";
import { releaseReservedStock } from "@/lib/orders";

export const runtime = "nodejs";

type Status = "PENDING" | "PAID" | "PROCESSING" | "SHIPPED" | "DELIVERED" | "CANCELLED" | "REFUNDED";
/** Allowed moves only. PAID only ever comes from the PayHere notification, never from this endpoint. */
const MOVES: Record<Status, Status[]> = {
  PENDING: ["CANCELLED"],
  PAID: ["PROCESSING", "CANCELLED", "REFUNDED"],
  PROCESSING: ["SHIPPED", "CANCELLED", "REFUNDED"],
  SHIPPED: ["DELIVERED", "REFUNDED"],
  DELIVERED: ["REFUNDED"],
  CANCELLED: ["REFUNDED"],
  REFUNDED: []
};
const input = z.object({
  status: z.enum(["PROCESSING", "SHIPPED", "DELIVERED", "CANCELLED", "REFUNDED"]),
  carrier: z.string().trim().min(2).max(60).optional(),
  trackingNumber: z.string().trim().min(3).max(60).optional()
});

/** Staff: move an order along (PAID > PROCESSING > SHIPPED > DELIVERED), cancel it before shipping, or mark it REFUNDED after refunding in the PayHere dashboard. */
export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const staff = await currentStaff();
  if (!staff) return staffDenied();
  const { id } = await ctx.params;
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Choose a valid status.", 400);
  const { status: next, carrier, trackingNumber } = parsed.data;
  if (next === "SHIPPED" && (!carrier || !trackingNumber)) return jsonError("Enter the courier name and the tracking number to mark an order as shipped.", 400);

  const order = await prisma.order.findUnique({ where: { id }, select: { id: true, status: true, userId: true, providerReference: true, stockReserved: true, user: { select: { email: true, name: true } }, items: { select: { productId: true, quantity: true } } } });
  if (!order) return jsonError("Order not found.", 404);
  if (!MOVES[order.status as Status].includes(next)) return jsonError(`An order that is ${order.status.toLowerCase()} can't be changed to ${next.toLowerCase()}.`, 409);
  if (next === "REFUNDED" && order.status === "CANCELLED" && !order.providerReference) return jsonError("This order was never paid, so there is nothing to refund.", 409);

  const changed = await prisma.$transaction(async (tx) => {
    // Optimistic check: only change the order if nobody else changed it in the meantime.
    const done = await tx.order.updateMany({ where: { id, status: order.status }, data: { status: next, ...(next === "SHIPPED" ? { carrier, trackingNumber } : {}) } });
    if (!done.count) return false;
    if (next === "CANCELLED") {
      // Not shipped yet, so the goods go back on the shelf.
      if (!(await releaseReservedStock(tx, id)) && (order.status === "PAID" || order.status === "PROCESSING")) {
        for (const item of order.items) await tx.product.update({ where: { id: item.productId }, data: { stockQuantity: { increment: item.quantity } } });
      }
    }
    await tx.notification.create({ data: { userId: order.userId, type: `order.${next.toLowerCase()}`, title: `Order ${id.slice(-8).toUpperCase()} is ${next.toLowerCase()}`, body: next === "SHIPPED" ? `Shipped with ${carrier}. Tracking number: ${trackingNumber}.` : `Your order status is now ${next.toLowerCase()}.` } });
    await tx.auditLog.create({ data: { actorId: staff.id, action: `order.${next.toLowerCase()}`, resource: "order", resourceId: id, metadata: { from: order.status, ...(next === "SHIPPED" ? { carrier, trackingNumber } : {}) } } });
    return true;
  });
  if (!changed) return jsonError("Someone else just changed this order. Reload and try again.", 409);
  if (next === "SHIPPED") {
    await sendEmail(order.user.email, `Your Dodoo order ${id.slice(-8).toUpperCase()} is on its way`, `<p>Hi ${escapeHtml(order.user.name)}, your order has shipped.</p><p>Courier: <strong>${escapeHtml(carrier!)}</strong><br>Tracking number: <strong>${escapeHtml(trackingNumber!)}</strong></p>`).catch(() => undefined);
  }
  return NextResponse.json({ data: { id, status: next } });
}
