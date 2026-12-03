import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { currentUser, jsonError } from "@/lib/http";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
const input = z.object({ completed: z.boolean() }).strict();

async function ownReminder(userId: string, id: string) {
  return prisma.reminder.findFirst({ where: { id, pet: { ownerId: userId, isArchived: false, profileKind: "OWNED" } }, select: { id: true } });
}

/** Mark done / not done. */
export async function PATCH(request: Request, { params }: Context) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to update reminders.", 401);
  const { id } = await params;
  if (!(await ownReminder(user.id, id))) return jsonError("Reminder not found.", 404);
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Send { completed: true | false }.", 400);
  const data = await prisma.reminder.update({ where: { id }, data: { completedAt: parsed.data.completed ? new Date() : null }, select: { id: true, title: true, dueAt: true, completedAt: true } });
  return NextResponse.json({ data });
}

export async function DELETE(_request: Request, { params }: Context) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to delete reminders.", 401);
  const { id } = await params;
  if (!(await ownReminder(user.id, id))) return jsonError("Reminder not found.", 404);
  await prisma.reminder.delete({ where: { id } });
  return NextResponse.json({ data: { id, deleted: true } });
}
