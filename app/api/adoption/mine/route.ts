import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentUser, jsonError } from "@/lib/http";
import { photoUrls } from "@/lib/adoption";

export const runtime = "nodejs";

/**
 * The signed-in user's own listings, each with the inquiries received.
 * Listings the owner withdrew (REMOVED without a reason) are hidden; rejected / unpublished ones stay visible with their reason.
 */
export async function GET() {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to see your adoption listings.", 401);
  const listings = await prisma.adoptionListing.findMany({
    where: { ownerId: user.id, OR: [{ status: { not: "REMOVED" } }, { rejectionReason: { not: null } }] },
    select: {
      id: true, title: true, story: true, status: true, city: true, adoptionDetails: true, contactPhone: true, neutered: true, vaccinated: true, rejectionReason: true, createdAt: true, updatedAt: true,
      pet: { select: { id: true, name: true, species: true, breed: true, sex: true, birthDate: true, weightKg: true, photoKeys: true, profileKind: true } },
      inquiries: {
        select: { id: true, message: true, status: true, updatedAt: true, adopter: { select: { name: true, email: true } } },
        orderBy: { updatedAt: "desc" }
      }
    },
    orderBy: { createdAt: "desc" }
  });
  return NextResponse.json({ data: listings.map(({ pet: { photoKeys, ...pet }, ...l }) => ({ ...l, pet: { ...pet, weightKg: pet.weightKg === null ? null : Number(pet.weightKg), photos: photoUrls(photoKeys) } })) });
}
