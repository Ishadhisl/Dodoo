import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { expireStaleOrders } from "@/lib/orders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Cancels unpaid orders whose 30-minute stock reservation has expired and gives the stock back. Call every few minutes with Authorization: Bearer $CRON_SECRET. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const given = (request.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  if (!secret || given.length !== secret.length || !timingSafeEqual(Buffer.from(given), Buffer.from(secret))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const cancelled = await expireStaleOrders({ force: true });
  return NextResponse.json({ data: { cancelled } });
}
