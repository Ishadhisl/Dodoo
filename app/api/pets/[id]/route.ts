import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { currentUser, jsonError } from "@/lib/http";

export const runtime = "nodejs";
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");
const vaccination = z.object({ name: z.string().trim().min(1).max(100), date: isoDate, nextDue: isoDate.nullable().optional() }).strict();
const updateInput = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  breed: z.string().trim().max(100).nullable().optional(),
  description: z.string().max(4000).nullable().optional(),
  medicalNotes: z.string().max(8000).nullable().optional(),
  weightKg: z.number().positive().max(500).nullable().optional(),
  species: z.enum(["DOG", "CAT", "BIRD", "SMALL_ANIMAL", "REPTILE", "OTHER"]).optional(),
  sex: z.enum(["MALE", "FEMALE", "UNKNOWN"]).optional(),
  birthDate: z.string().datetime().nullable().optional()
    .refine((value) => !value || new Date(value).getTime() <= Date.now(), "Birth date cannot be in the future."),
  allergies: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
  medications: z.array(z.string().trim().min(1).max(150)).max(30).optional(),
  vaccinations: z.array(vaccination).max(60).optional()
}).strict();

const petSelect = { id: true, name: true, species: true, breed: true, birthDate: true, sex: true, weightKg: true, description: true, allergies: true, medications: true, vaccinations: true, createdAt: true, updatedAt: true } as const;

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to view this pet.", 401);
  const { id } = await params;
  const pet = await prisma.pet.findFirst({
    where: { id, ownerId: user.id, isArchived: false },
    select: { ...petSelect, medicalNotes: true, reminders: { select: { id: true, title: true, details: true, dueAt: true, completedAt: true }, orderBy: { dueAt: "asc" } } }
  });
  if (!pet) return jsonError("Pet profile not found.", 404);
  return NextResponse.json({ data: pet });
}

export async function PATCH(request: Request, { params }: Context) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to edit this pet.", 401);
  const { id } = await params;
  const parsed = updateInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success || Object.keys(parsed.data ?? {}).length === 0) return jsonError("Provide valid pet details to update.", 400);
  const existing = await prisma.pet.findFirst({ where: { id, ownerId: user.id, isArchived: false }, select: { id: true } });
  if (!existing) return jsonError("Pet profile not found.", 404);
  const { birthDate, ...rest } = parsed.data;
  const pet = await prisma.pet.update({
    where: { id },
    data: { ...rest, ...(birthDate !== undefined ? { birthDate: birthDate ? new Date(birthDate) : null } : {}) },
    select: petSelect
  });
  // A vaccination with a "next due" date gets a reminder automatically (once per vaccine + date).
  for (const v of parsed.data.vaccinations ?? []) {
    if (!v.nextDue) continue;
    const dueAt = new Date(`${v.nextDue}T09:00:00+05:30`);
    if (dueAt.getTime() < Date.now()) continue;
    const title = `Vaccine due: ${v.name}`.slice(0, 120);
    const exists = await prisma.reminder.findFirst({ where: { petId: id, title, dueAt }, select: { id: true } });
    if (!exists) await prisma.reminder.create({ data: { petId: id, title, dueAt } });
  }
  await prisma.auditLog.create({ data: { actorId: user.id, action: "pet.updated", resource: "pet", resourceId: id } });
  return NextResponse.json({ data: pet });
}

export async function DELETE(_request: Request, { params }: Context) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to archive this pet.", 401);
  const { id } = await params;
  const existing = await prisma.pet.findFirst({ where: { id, ownerId: user.id, isArchived: false }, select: { id: true } });
  if (!existing) return jsonError("Pet profile not found.", 404);
  // Archiving a pet also takes down any adoption listing for it.
  await prisma.$transaction([
    prisma.pet.update({ where: { id }, data: { isArchived: true } }),
    prisma.adoptionListing.updateMany({ where: { petId: id, status: { notIn: ["ADOPTED", "REMOVED"] } }, data: { status: "REMOVED" } })
  ]);
  await prisma.auditLog.create({ data: { actorId: user.id, action: "pet.archived", resource: "pet", resourceId: id } });
  return NextResponse.json({ data: { id, archived: true } });
}
