import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public: the districts we deliver to. Delivery is free everywhere, so every fee is 0 (kept in the answer for older clients). */
export async function GET() {
  const rows = await prisma.deliveryRate.findMany({ where: { active: true }, orderBy: { district: "asc" } });
  return NextResponse.json({ data: rows.map((r) => ({ district: r.district, feeMinor: 0 })), currency: "LKR", freeDelivery: true });
}
