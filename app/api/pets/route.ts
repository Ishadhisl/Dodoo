import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentUser, jsonError } from "@/lib/http";
import { takeRateLimit } from "@/lib/rate-limit";
import { petCreateSchema, validationError } from "@/lib/pet-input";
import { photoUrls } from "@/lib/adoption";

export const runtime = "nodejs";
const MAX_PETS_PER_USER = 50;

/** The signed-in user's own private pets. Animals being rehomed (profileKind REHOME) are never listed here. */
export async function GET() {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to view your pets.", 401);
  const pets = await prisma.pet.findMany({
    where: { ownerId: user.id, isArchived: false, profileKind: "OWNED" },
    select: { id: true, name: true, species: true, breed: true, birthDate: true, sex: true, weightKg: true, description: true, allergies: true, medications: true, vaccinations: true, photoKeys: true, createdAt: true, updatedAt: true },
    orderBy: { createdAt: "asc" }
  });
  return NextResponse.json({ data: pets.map(({ photoKeys, ...p }) => ({ ...p, photos: photoUrls(photoKeys) })) });
}

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to create a pet profile.", 401);
  if (!(await takeRateLimit(`pet-create:user:${user.id}`, 20, 60 * 60))) return jsonError("You have added a lot of pets in a short time. Please try again later.", 429);
  const parsed = petCreateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return validationError(parsed.error);
  const data = parsed.data;
  const count = await prisma.pet.count({ where: { ownerId: user.id, isArchived: false, profileKind: "OWNED" } });
  if (count >= MAX_PETS_PER_USER) return jsonError(`You can keep up to ${MAX_PETS_PER_USER} pet profiles. Archive one to add another.`, 409);
  const pet = await prisma.pet.create({
    data: {
      ownerId: user.id,
      profileKind: "OWNED",
      name: data.name,
      species: data.species,
      breed: data.breed || null,
      birthDate: data.birthDate ? new Date(data.birthDate) : null,
      sex: data.sex ?? "UNKNOWN",
      weightKg: data.weightKg ?? null,
      description: data.description || null,
      medicalNotes: data.medicalNotes || null
    },
    select: { id: true, name: true, species: true, breed: true, birthDate: true, sex: true }
  });
  await prisma.auditLog.create({ data: { actorId: user.id, action: "pet.created", resource: "pet", resourceId: pet.id } });
  return NextResponse.json({ data: pet }, { status: 201 });
}
