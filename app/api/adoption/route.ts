import { NextResponse } from "next/server";
import { z } from "zod";
import { mediaUrl } from "@/lib/media-url";
import { prisma } from "@/lib/prisma";
import { currentUser, jsonError } from "@/lib/http";

export const runtime = "nodejs";
const SPECIES = ["DOG", "CAT", "BIRD", "SMALL_ANIMAL", "REPTILE", "OTHER"] as const;
type Species = (typeof SPECIES)[number];
const ACTIVE_STATUSES = ["DRAFT", "PENDING_REVIEW", "PUBLISHED", "PAUSED"] as const;
const listingInput = z.object({
  petId: z.string().min(1),
  title: z.string().trim().min(5).max(120),
  story: z.string().trim().min(30).max(6000),
  city: z.string().trim().min(2).max(100),
  countryCode: z.string().trim().length(2).transform((v) => v.toUpperCase()),
  adoptionDetails: z.string().max(3000).optional()
});

export async function GET(request: Request) {
  const url = new URL(request.url);
  const city = url.searchParams.get("city")?.trim();
  const species = url.searchParams.get("species")?.toUpperCase();
  const listings = await prisma.adoptionListing.findMany({
    where: {
      status: "PUBLISHED",
      pet: { isArchived: false, ...(species && SPECIES.includes(species as Species) ? { species: species as Species } : {}) },
      ...(city ? { city: { contains: city, mode: "insensitive" as const } } : {}),
    },
    select: { id: true, title: true, story: true, city: true, countryCode: true, pet: { select: { id: true, name: true, species: true, breed: true, birthDate: true, photoKeys: true } } },
    orderBy: { publishedAt: "desc" },
    take: 30
  });
  return NextResponse.json({ data: listings.map((l) => ({ ...l, pet: { ...l.pet, photoKeys: l.pet.photoKeys.map((k) => mediaUrl(k)).filter((u): u is string => !!u) } })) });
}

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to create an adoption listing.", 401);
  const parsed = listingInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Check the listing details and try again.", issues: parsed.error.flatten() }, { status: 400 });
  const pet = await prisma.pet.findFirst({ where: { id: parsed.data.petId, ownerId: user.id, isArchived: false }, select: { id: true } });
  if (!pet) return jsonError("You can only list a pet profile you own.", 404);
  const active = await prisma.adoptionListing.findFirst({ where: { petId: pet.id, status: { in: [...ACTIVE_STATUSES] } }, select: { id: true } });
  if (active) return jsonError("This pet already has an active adoption listing.", 409);
  const listing = await prisma.adoptionListing.create({
    data: { ...parsed.data, ownerId: user.id, status: "PENDING_REVIEW" },
    select: { id: true, title: true, status: true, createdAt: true }
  });
  await prisma.auditLog.create({ data: { actorId: user.id, action: "adoption.submitted", resource: "adoptionListing", resourceId: listing.id } });
  return NextResponse.json({ data: listing }, { status: 201 });
}
