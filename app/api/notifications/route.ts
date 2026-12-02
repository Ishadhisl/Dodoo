import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentUser, jsonError } from "@/lib/http";

export const runtime = "nodejs";

export async function GET() {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to see notifications.", 401);
  const notifications = await prisma.notification.findMany({
    where: { userId: user.id },
    select: { id: true, type: true, title: true, body: true, readAt: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 30
  });
  return NextResponse.json({ data: notifications, unread: notifications.filter((n) => !n.readAt).length });
}

/** Mark all as read. */
export async function POST() {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to update notifications.", 401);
  await prisma.notification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: new Date() } });
  return NextResponse.json({ data: { ok: true } });
}
