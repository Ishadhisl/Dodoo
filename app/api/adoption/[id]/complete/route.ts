import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { currentUser, jsonError } from "@/lib/http";

export const runtime = "nodejs";
const input = z.object({ inquiryId: z.string().min(1) });
type Context = { params: Promise<{ id: string }> };

/**
 * Requirement 6: the listing owner confirms who adopted the pet.
 * The pet profile (with its health history and reminders) moves to the adopter's account.
 */
export async function POST(request: Request, { params }: Context) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to complete an adoption.", 401);
  const { id } = await params;
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Choose the inquiry of the person who adopted the pet.", 400);
  const listing = await prisma.adoptionListing.findFirst({ where: { id, ownerId: user.id, status: { in: ["PUBLISHED", "PAUSED"] } }, select: { id: true, petId: true, pet: { select: { name: true } } } });
  if (!listing) return jsonError("Listing not found or not open.", 404);
  const inquiry = await prisma.adoptionInquiry.findFirst({ where: { id: parsed.data.inquiryId, listingId: id }, select: { id: true, adopterId: true } });
  if (!inquiry) return jsonError("Inquiry not found for this listing.", 404);

  await prisma.$transaction([
    // The adopter receives a normal private profile (OWNED), not another rehome record.
    prisma.pet.update({ where: { id: listing.petId }, data: { ownerId: inquiry.adopterId, profileKind: "OWNED" } }),
    prisma.adoptionListing.update({ where: { id }, data: { status: "ADOPTED" } }),
    prisma.adoptionInquiry.update({ where: { id: inquiry.id }, data: { status: "ACCEPTED" } }),
    prisma.adoptionInquiry.updateMany({ where: { listingId: id, id: { not: inquiry.id }, status: { in: ["NEW", "REVIEWING"] } }, data: { status: "DECLINED" } }),
    prisma.adoptionListing.updateMany({ where: { petId: listing.petId, id: { not: id }, status: { notIn: ["ADOPTED", "REMOVED"] } }, data: { status: "REMOVED" } }),
    prisma.notification.create({ data: { userId: inquiry.adopterId, type: "adoption.completed", title: `${listing.pet.name} is now in your Dodoo family`.slice(0, 140), body: `The profile, health records and reminders for ${listing.pet.name} are now in your account.`.slice(0, 300) } }),
    prisma.auditLog.create({ data: { actorId: user.id, action: "pet.transferred", resource: "pet", resourceId: listing.petId, metadata: { listingId: id, fromUserId: user.id, toUserId: inquiry.adopterId } } })
  ]);
  return NextResponse.json({ data: { petId: listing.petId, newOwnerId: inquiry.adopterId, status: "ADOPTED" } });
}
