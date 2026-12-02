import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { currentStaff, jsonError, staffDenied } from "@/lib/http";
import { defaultFeeMinor } from "@/lib/orders";

export const runtime = "nodejs";

/** Staff: the 25 districts with their delivery fee (empty fee = the default SHIPPING_FEE_MINOR) and whether Dodoo delivers there. */
export async function GET() {
  if (!(await currentStaff())) return staffDenied();
  const rows = await prisma.deliveryRate.findMany({ orderBy: { district: "asc" } });
  return NextResponse.json({ data: rows.map((r) => ({ district: r.district, feeMinor: r.feeMinor, active: r.active })), defaultFeeMinor: defaultFeeMinor() });
}

const input = z.object({
  district: z.string().min(2).max(40),
  feeLkr: z.number().min(0).max(100_000).nullable().optional(), // null = use the default fee
  active: z.boolean().optional()
});

export async function PATCH(request: Request) {
  const staff = await currentStaff();
  if (!staff) return staffDenied();
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Enter a fee in rupees (0 or more).", 400);
  const { district, feeLkr, active } = parsed.data;
  const done = await prisma.deliveryRate.updateMany({ where: { district }, data: { ...(feeLkr !== undefined ? { feeMinor: feeLkr === null ? null : Math.round(feeLkr * 100) } : {}), ...(active !== undefined ? { active } : {}) } });
  if (!done.count) return jsonError("Unknown district.", 404);
  await prisma.auditLog.create({ data: { actorId: staff.id, action: "delivery.updated", resource: "deliveryRate", resourceId: district } });
  return NextResponse.json({ data: { district } });
}
