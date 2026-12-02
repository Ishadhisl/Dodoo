import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { currentUser, jsonError } from "@/lib/http";

export const runtime = "nodejs";
const MAX_PETS_PER_USER = 50;
const petInput = z.object({
  name: z.string().trim().min(1).max(80),
  species: z.enum(["DOG", "CAT", "BIRD", "SMALL_ANIMAL", "REPTILE", "OTHER"]),
  breed: z.string().trim().max(100).optional().nullable(),
  birthDate: z.string().datetime().optional().nullable()
    .refine((value) => !value || new Date(value).getTime() <= Date.now(), "Birth date cannot be in the future."),
  sex: z.enum(["MALE", "FEMALE", "UNKNOWN"]).optional(),
  weightKg: z.number().positive().max(500).optional().nullable(),
  description: z.string().max(4000).optional().nullable(),
  medicalNotes: z.string().max(8000).optional().nullable()
});

export async function GET() {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to view your pets.", 401);
  const pets = await prisma.pet.findMany({
    where: { ownerId: user.id, isArchived: false },
    select: { id: true, name: true, species: true, breed: true, birthDate: true, sex: true, weightKg: true, description: true, allergies: true, medications: true, vaccinations: true, createdAt: true, updatedAt: true },
    orderBy: { createdAt: "asc" }
  });
  return NextResponse.json({ data: pets });
}

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to create a pet profile.", 401);
  const parsed = petInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Check the pet details and try again.", issues: parsed.error.flatten() }, { status: 400 });
  const data = parsed.data;
  const count = await prisma.pet.count({ where: { ownerId: user.id, isArchived: false } });
  if (count >= MAX_PETS_PER_USER) return jsonError(`You can keep up to ${MAX_PETS_PER_USER} pet profiles. Archive one to add another.`, 409);
  const pet = await prisma.pet.create({
    data: {
      ownerId: user.id,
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
