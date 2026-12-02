import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentUser, jsonError } from "@/lib/http";

export const runtime = "nodejs";

/** Owner only: the current status of one of my orders (the browser polls this after coming back from PayHere). */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to see your order.", 401);
  const { id } = await ctx.params;
  const order = await prisma.order.findFirst({ where: { id, userId: user.id }, select: { id: true, status: true, currency: true, totalMinor: true } });
  if (!order) return jsonError("Order not found.", 404);
  return NextResponse.json({ data: order });
}
