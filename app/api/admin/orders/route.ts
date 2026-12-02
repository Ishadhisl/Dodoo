import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentStaff, staffDenied } from "@/lib/http";

export const runtime = "nodejs";
const STATUSES = ["PENDING", "PAID", "PROCESSING", "SHIPPED", "DELIVERED", "CANCELLED", "REFUNDED"] as const;

/** Staff: orders, newest first (?status=PAID to filter), with items, delivery address and customer. */
export async function GET(request: Request) {
  if (!(await currentStaff())) return staffDenied();
  const status = new URL(request.url).searchParams.get("status")?.toUpperCase();
  const rows = await prisma.order.findMany({
    where: status && (STATUSES as readonly string[]).includes(status) ? { status: status as (typeof STATUSES)[number] } : {},
    select: {
      id: true, status: true, currency: true, subtotalMinor: true, shippingMinor: true, totalMinor: true, shippingAddress: true, trackingNumber: true, carrier: true, providerReference: true, createdAt: true,
      user: { select: { name: true, email: true } }, items: { select: { productName: true, quantity: true, unitPriceMinor: true } }
    },
    orderBy: { createdAt: "desc" },
    take: 100
  });
  return NextResponse.json({ data: rows });
}
