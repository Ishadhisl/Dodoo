import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { releaseReservedStock } from "@/lib/orders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Cancels unpaid orders whose 30-minute stock reservation has expired and gives the stock back. Call every few minutes with Authorization: Bearer $CRON_SECRET. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const given = (request.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  if (!secret || given.length !== secret.length || !timingSafeEqual(Buffer.from(given), Buffer.from(secret))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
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
  return NextResponse.json({ data: { cancelled } });
}
