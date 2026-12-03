import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentAdmin, jsonError, adminDenied } from "@/lib/http";

export const runtime = "nodejs";

export async function DELETE(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const staff = await currentAdmin();
  if (!staff) return adminDenied();
  const { id } = await ctx.params;
  const done = await prisma.holiday.deleteMany({ where: { id } });
  if (!done.count) return jsonError("Holiday not found.", 404);
  await prisma.auditLog.create({ data: { actorId: staff.id, action: "holiday.deleted", resource: "holiday", resourceId: id } });
  return NextResponse.json({ data: { id } });
}
