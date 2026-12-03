import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentStaff, staffDenied } from "@/lib/http";
import { photoUrls } from "@/lib/adoption";

export const runtime = "nodejs";

/** Listings for staff: ?status=PENDING_REVIEW (default, waiting for review) or PUBLISHED (live, can be unpublished). */
export async function GET(request: Request) {
  if (!(await currentStaff())) return staffDenied();
  const status = new URL(request.url).searchParams.get("status") === "PUBLISHED" ? "PUBLISHED" : "PENDING_REVIEW";
  const listings = await prisma.adoptionListing.findMany({
    where: { status, pet: { isArchived: false, profileKind: "REHOME" } },
    select: {
      id: true, title: true, story: true, city: true, adoptionDetails: true, contactPhone: true, neutered: true, vaccinated: true, status: true, createdAt: true, publishedAt: true,
      owner: { select: { name: true, email: true } },
      pet: { select: { name: true, species: true, breed: true, sex: true, birthDate: true, weightKg: true, photoKeys: true } }
    },
    orderBy: status === "PUBLISHED" ? { publishedAt: "desc" } : { createdAt: "asc" },
    take: 100
  });
  return NextResponse.json({ data: listings.map(({ pet: { photoKeys, weightKg, ...pet }, ...l }) => ({ ...l, pet: { ...pet, weightKg: weightKg === null ? null : Number(weightKg), photos: photoUrls(photoKeys) } })) });
}
