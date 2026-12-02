import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { defaultFeeMinor } from "@/lib/orders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public: districts we deliver to, with the delivery fee for each (minor units, LKR). */
export async function GET() {
  const rows = await prisma.deliveryRate.findMany({ where: { active: true }, orderBy: { district: "asc" } });
  const fallback = defaultFeeMinor();
  return NextResponse.json({ data: rows.map((r) => ({ district: r.district, feeMinor: r.feeMinor ?? fallback })), currency: "LKR" });
}
