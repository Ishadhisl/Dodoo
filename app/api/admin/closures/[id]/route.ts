import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentStaff, jsonError, staffDenied } from "@/lib/http";

export const runtime = "nodejs";

export async function DELETE(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const staff = await currentStaff();
  if (!staff) return staffDenied();
  const { id } = await ctx.params;
  const done = await prisma.providerClosure.deleteMany({ where: { id } });
  if (!done.count) return jsonError("Closure not found.", 404);
  await prisma.auditLog.create({ data: { actorId: staff.id, action: "closure.deleted", resource: "providerClosure", resourceId: id } });
  return NextResponse.json({ data: { id } });
}
