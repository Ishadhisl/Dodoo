import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { currentUser, jsonError } from "@/lib/http";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
const input = z.object({
  title: z.string().trim().min(2).max(120),
  details: z.string().trim().max(2000).optional(),
  dueAt: z.string().datetime()
});

async function ownPet(userId: string, id: string) {
  return prisma.pet.findFirst({ where: { id, ownerId: userId, isArchived: false, profileKind: "OWNED" }, select: { id: true } });
}

export async function GET(_request: Request, { params }: Context) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to view reminders.", 401);
  const { id } = await params;
  if (!(await ownPet(user.id, id))) return jsonError("Pet profile not found.", 404);
  const data = await prisma.reminder.findMany({ where: { petId: id }, select: { id: true, title: true, details: true, dueAt: true, completedAt: true }, orderBy: { dueAt: "asc" } });
  return NextResponse.json({ data });
}

/** Checkup, vaccine or any other dated reminder for one pet. */
export async function POST(request: Request, { params }: Context) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to add a reminder.", 401);
  const { id } = await params;
  if (!(await ownPet(user.id, id))) return jsonError("Pet profile not found.", 404);
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Give the reminder a title and a date.", 400);
  if ((await prisma.reminder.count({ where: { petId: id, completedAt: null } })) >= 100) return jsonError("This pet already has 100 open reminders.", 409);
  const reminder = await prisma.reminder.create({
    data: { petId: id, title: parsed.data.title, details: parsed.data.details || null, dueAt: new Date(parsed.data.dueAt) },
    select: { id: true, title: true, details: true, dueAt: true, completedAt: true }
  });
  return NextResponse.json({ data: reminder }, { status: 201 });
}
