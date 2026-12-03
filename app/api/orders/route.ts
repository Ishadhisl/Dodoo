import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { currentUser, jsonError } from "@/lib/http";
import { checkoutHash, formatAmount, payhereConfig, payhereMissing } from "@/lib/payhere";
import { takeRateLimit } from "@/lib/rate-limit";
import { MAX_OPEN_ORDERS, RESERVE_MINUTES, deliveryFeeMinor, expireStaleOrders } from "@/lib/orders";
import { normalizeLkMobile } from "@/lib/phone";

export const runtime = "nodejs";

const input = z.object({
  items: z.array(z.object({ productId: z.string().min(1), quantity: z.number().int().min(1).max(20) })).min(1).max(20),
  shipping: z.object({
    firstName: z.string().trim().min(1, "Enter your first name.").max(60),
    lastName: z.string().trim().min(1, "Enter your last name.").max(60),
    phone: z.string().trim().max(20).transform((v, ctx) => {
      const phone = normalizeLkMobile(v);
      if (!phone) ctx.addIssue({ code: "custom", message: "Enter a Sri Lankan mobile number such as 077 123 4567." });
      return phone ?? "";
    }),
    address: z.string().trim().min(5, "Enter your full delivery address.").max(200),
    district: z.string().trim().min(2, "Choose your district.").max(40),
    city: z.string().trim().min(2, "Enter your city or town.").max(80),
    postalCode: z.string().trim().regex(/^\d{0,10}$/, "Postal code can only have digits.").optional()
  })
});

class StockError extends Error {}

export async function GET() {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to see your orders.", 401);
  const data = await prisma.order.findMany({
    where: { userId: user.id },
    select: { id: true, status: true, currency: true, subtotalMinor: true, shippingMinor: true, totalMinor: true, shippingAddress: true, trackingNumber: true, carrier: true, expiresAt: true, createdAt: true, items: { select: { productName: true, quantity: true, unitPriceMinor: true } } },
    orderBy: { createdAt: "desc" },
    take: 50
  });
  return NextResponse.json({ data });
}

/** Create an order with server-side prices, reserve stock for 30 minutes, and return the PayHere checkout form. */
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to check out.", 401);
  const config = payhereConfig();
  if (!config) {
    // Names only, never values.
    console.warn(`[payments] PayHere is not configured. Missing in .env: ${payhereMissing().join(", ")}. Checkout is disabled until they are set.`);
    return jsonError("Payments are in test setup. The shop owner has not connected PayHere yet, so orders cannot be paid for right now.", 503);
  }
  if (!(await takeRateLimit(`orders:user:${user.id}`, 10, 60 * 60))) return jsonError("Too many checkout attempts. Please try again later.", 429);
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check your bag and delivery details." }, { status: 400 });
  const s = parsed.data.shipping;

  // Abandoned checkouts must not keep stock locked, and one person must not be able to lock all of it.
  await expireStaleOrders().catch(() => undefined);
  const open = await prisma.order.count({ where: { userId: user.id, status: "PENDING", expiresAt: { gt: new Date() } } });
  if (open >= MAX_OPEN_ORDERS) return jsonError("You have unpaid orders waiting. Finish paying or wait 30 minutes.", 409);

  const fee = await deliveryFeeMinor(s.district);
  if (fee === null) return jsonError("Sorry, we don't deliver to that district yet.", 400);

  // Merge duplicate lines, then load real prices — never trust prices from the browser.
  const quantities = new Map<string, number>();
  for (const i of parsed.data.items) quantities.set(i.productId, Math.min((quantities.get(i.productId) ?? 0) + i.quantity, 20));
  const products = await prisma.product.findMany({ where: { id: { in: [...quantities.keys()] }, isPublished: true }, select: { id: true, name: true, currency: true, priceMinor: true } });
  if (products.length !== quantities.size) return jsonError("Some items in your bag are no longer available.", 409);
  const currency = products[0].currency;
  if (products.some((p) => p.currency !== currency)) return jsonError("Items in different currencies must be ordered separately.", 400);

  const subtotalMinor = products.reduce((sum, p) => sum + p.priceMinor * quantities.get(p.id)!, 0);
  const shippingMinor = fee;
  const totalMinor = subtotalMinor + shippingMinor;

  let orderId: string;
  try {
    orderId = await prisma.$transaction(async (tx) => {
      // Reserve the stock: the conditional update only succeeds while enough units are left, so two buyers can't both get the last one.
      for (const p of products) {
        const taken = await tx.product.updateMany({ where: { id: p.id, stockQuantity: { gte: quantities.get(p.id)! } }, data: { stockQuantity: { decrement: quantities.get(p.id)! } } });
        if (!taken.count) throw new StockError(`“${p.name}” has just run out or has fewer left than you asked for.`);
      }
      const order = await tx.order.create({
        data: {
          userId: user.id, currency, subtotalMinor, shippingMinor, totalMinor, paymentProvider: "payhere", shippingAddress: s,
          stockReserved: true, expiresAt: new Date(Date.now() + RESERVE_MINUTES * 60_000),
          items: { create: products.map((p) => ({ productId: p.id, productName: p.name, unitPriceMinor: p.priceMinor, quantity: quantities.get(p.id)! })) }
        },
        select: { id: true }
      });
      await tx.auditLog.create({ data: { actorId: user.id, action: "order.created", resource: "order", resourceId: order.id } });
      return order.id;
    });
  } catch (error) {
    if (error instanceof StockError) return jsonError(error.message, 409);
    throw error;
  }

  const appUrl = process.env.APP_URL ?? "http://localhost:3000";
  const amount = formatAmount(totalMinor);
  return NextResponse.json({
    data: {
      orderId, subtotalMinor, shippingMinor, totalMinor, currency,
      checkout: {
        action: config.checkoutUrl,
        fields: {
          merchant_id: config.merchantId,
          return_url: `${appUrl}/?order=${orderId}`,
          cancel_url: `${appUrl}/?order=cancelled`,
          notify_url: `${appUrl}/api/payments/payhere/notify`,
          order_id: orderId,
          items: products.map((p) => p.name).join(", ").slice(0, 250),
          currency,
          amount,
          first_name: s.firstName, last_name: s.lastName, email: user.email, phone: s.phone, address: s.address, city: s.city, country: "Sri Lanka",
          hash: checkoutHash(config.merchantId, config.secret, orderId, amount, currency)
        }
      }
    }
  }, { status: 201 });
}
