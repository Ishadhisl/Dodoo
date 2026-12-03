import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { currentStaff, jsonError, staffDenied } from "@/lib/http";
import { takeRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

/** Staff: the 25 districts and whether Dodoo delivers there. Delivery is free everywhere; only the Active switch can be changed. */
export async function GET() {
  if (!(await currentStaff())) return staffDenied();
  const rows = await prisma.deliveryRate.findMany({ orderBy: { district: "asc" } });
  return NextResponse.json({ data: rows.map((r) => ({ district: r.district, active: r.active })), freeDelivery: true });
}

const input = z.strictObject({ district: z.string().min(2).max(40), active: z.boolean() });

export async function PATCH(request: Request) {
  const staff = await currentStaff();
  if (!staff) return staffDenied();
  if (!(await takeRateLimit(`admin-delivery:user:${staff.id}`, 60, 60 * 60))) return jsonError("Too many changes. Please try again later.", 429);
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Choose a district and switch it on or off.", fields: { district: "Choose a district." } }, { status: 400 });
  const { district, active } = parsed.data;
  const done = await prisma.deliveryRate.updateMany({ where: { district }, data: { active } });
  if (!done.count) return jsonError("Unknown district.", 404);
  await prisma.auditLog.create({ data: { actorId: staff.id, action: "delivery.updated", resource: "deliveryRate", resourceId: district, metadata: { active } } });
  return NextResponse.json({ data: { district, active } });
}
