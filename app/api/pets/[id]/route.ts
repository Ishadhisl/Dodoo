import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentUser, jsonError } from "@/lib/http";
import { petUpdateSchema, validationError } from "@/lib/pet-input";
import { photoUrls } from "@/lib/adoption";

export const runtime = "nodejs";

const petSelect = { id: true, name: true, species: true, breed: true, birthDate: true, sex: true, weightKg: true, description: true, allergies: true, medications: true, vaccinations: true, photoKeys: true, createdAt: true, updatedAt: true } as const;
const withPhotos = <T extends { photoKeys: string[] }>({ photoKeys, ...rest }: T) => ({ ...rest, photos: photoUrls(photoKeys) });

type Context = { params: Promise<{ id: string }> };
/** A pet the signed-in user keeps privately. REHOME animals are invisible to these routes (404). */
const ownedWhere = (id: string, ownerId: string) => ({ id, ownerId, isArchived: false, profileKind: "OWNED" as const });

export async function GET(_request: Request, { params }: Context) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to view this pet.", 401);
  const { id } = await params;
  const pet = await prisma.pet.findFirst({
    where: ownedWhere(id, user.id),
    select: { ...petSelect, medicalNotes: true, reminders: { select: { id: true, title: true, details: true, dueAt: true, completedAt: true }, orderBy: { dueAt: "asc" } } }
  });
  if (!pet) return jsonError("Pet profile not found.", 404);
  return NextResponse.json({ data: withPhotos(pet) });
}

export async function PATCH(request: Request, { params }: Context) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to edit this pet.", 401);
  const { id } = await params;
  const parsed = petUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return validationError(parsed.error);
  if (Object.keys(parsed.data).length === 0) return jsonError("Provide the pet details you want to change.", 400);
  const existing = await prisma.pet.findFirst({ where: ownedWhere(id, user.id), select: { id: true } });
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
  return NextResponse.json({ data: withPhotos(pet) });
}

/** Archive = soft delete. The profile stays in the database for the owner's records but disappears everywhere. */
export async function DELETE(_request: Request, { params }: Context) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to archive this pet.", 401);
  const { id } = await params;
  const existing = await prisma.pet.findFirst({ where: ownedWhere(id, user.id), select: { id: true } });
  if (!existing) return jsonError("Pet profile not found.", 404);
  // Old versions linked a private pet to an adoption ad; a leftover ad is taken down together with the profile.
  await prisma.$transaction([
    prisma.pet.update({ where: { id }, data: { isArchived: true } }),
    prisma.adoptionListing.updateMany({ where: { petId: id, status: { notIn: ["ADOPTED", "REMOVED"] } }, data: { status: "REMOVED" } })
  ]);
  await prisma.auditLog.create({ data: { actorId: user.id, action: "pet.archived", resource: "pet", resourceId: id } });
  return NextResponse.json({ data: { id, archived: true } });
}
