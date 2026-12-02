import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { currentUser, jsonError } from "@/lib/http";
import { checkoutHash, formatAmount, payhereConfig } from "@/lib/payhere";
import { takeRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

const input = z.object({
  items: z.array(z.object({ productId: z.string().min(1), quantity: z.number().int().min(1).max(20) })).min(1).max(20),
  shipping: z.object({
    firstName: z.string().trim().min(1).max(60),
    lastName: z.string().trim().min(1).max(60),
    phone: z.string().trim().regex(/^\+?[\d\s-]{9,16}$/, "Enter a valid phone number."),
    address: z.string().trim().min(5).max(200),
    city: z.string().trim().min(2).max(80)
  })
});

export async function GET() {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to see your orders.", 401);
  const data = await prisma.order.findMany({
    where: { userId: user.id },
    select: { id: true, status: true, currency: true, totalMinor: true, createdAt: true, items: { select: { productName: true, quantity: true, unitPriceMinor: true } } },
    orderBy: { createdAt: "desc" },
    take: 50
  });
  return NextResponse.json({ data });
}

/** Requirement 2: create an order with server-side prices and return the PayHere checkout form. */
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to check out.", 401);
  const config = payhereConfig();
  if (!config) return jsonError("Online payment is not set up yet.", 503);
  if (!(await takeRateLimit(`orders:user:${user.id}`, 10, 60 * 60))) return jsonError("Too many checkout attempts. Please try again later.", 429);
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Check your bag and delivery details.", issues: parsed.error.flatten() }, { status: 400 });

  // Merge duplicate lines, then load real prices — never trust prices from the browser.
  const quantities = new Map<string, number>();
  for (const i of parsed.data.items) quantities.set(i.productId, Math.min((quantities.get(i.productId) ?? 0) + i.quantity, 20));
  const products = await prisma.product.findMany({ where: { id: { in: [...quantities.keys()] }, isPublished: true }, select: { id: true, name: true, currency: true, priceMinor: true, stockQuantity: true } });
  if (products.length !== quantities.size) return jsonError("Some items in your bag are no longer available.", 409);
  const currency = products[0].currency;
  if (products.some((p) => p.currency !== currency)) return jsonError("Items in different currencies must be ordered separately.", 400);
  const short = products.find((p) => p.stockQuantity < quantities.get(p.id)!);
  if (short) return jsonError(`Only ${short.stockQuantity} of “${short.name}” left.`, 409);

  const subtotalMinor = products.reduce((sum, p) => sum + p.priceMinor * quantities.get(p.id)!, 0);
  const shippingMinor = Number(process.env.SHIPPING_FEE_MINOR ?? 0);
  const totalMinor = subtotalMinor + shippingMinor;
  const order = await prisma.order.create({
    data: {
      userId: user.id, currency, subtotalMinor, shippingMinor, totalMinor, paymentProvider: "payhere", shippingAddress: parsed.data.shipping,
      items: { create: products.map((p) => ({ productId: p.id, productName: p.name, unitPriceMinor: p.priceMinor, quantity: quantities.get(p.id)! })) }
    },
    select: { id: true }
  });
  await prisma.auditLog.create({ data: { actorId: user.id, action: "order.created", resource: "order", resourceId: order.id } });

  const appUrl = process.env.APP_URL ?? "http://localhost:3000";
  const amount = formatAmount(totalMinor);
  const s = parsed.data.shipping;
  return NextResponse.json({
    data: {
      orderId: order.id,
      checkout: {
        action: config.checkoutUrl,
        fields: {
          merchant_id: config.merchantId,
          return_url: `${appUrl}/?order=${order.id}`,
          cancel_url: `${appUrl}/?order=cancelled`,
          notify_url: `${appUrl}/api/payments/payhere/notify`,
          order_id: order.id,
          items: products.map((p) => p.name).join(", ").slice(0, 250),
          currency,
          amount,
          first_name: s.firstName, last_name: s.lastName, email: user.email, phone: s.phone, address: s.address, city: s.city, country: "Sri Lanka",
          hash: checkoutHash(config.merchantId, config.secret, order.id, amount, currency)
        }
      }
    }
  }, { status: 201 });
}
