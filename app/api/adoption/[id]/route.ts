import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentUser, jsonError } from "@/lib/http";
import { takeRateLimit } from "@/lib/rate-limit";
import { isEditableStatus } from "@/lib/adoption";
import { listingActionSchema, listingEditSchema, rehomeBirthDate, triToBool, validationError } from "@/lib/pet-input";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };

const ownListing = (id: string, ownerId: string) =>
  prisma.adoptionListing.findFirst({ where: { id, ownerId }, select: { id: true, status: true, rejectionReason: true, petId: true, pet: { select: { profileKind: true } } } });

/**
 * Owner: pause / resume a live listing, or edit it.
 *  - body { action: "pause" | "resume" }
 *  - body = the rehome form fields (without consent): saves the text and pet details and puts the listing back in review.
 */
export async function PATCH(request: Request, { params }: Context) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to change your listing.", 401);
  if (!(await takeRateLimit(`listing-edit:user:${user.id}`, 30, 60 * 60))) return jsonError("Too many changes. Please try again later.", 429);
  const { id } = await params;
  const listing = await ownListing(id, user.id);
  if (!listing) return jsonError("Listing not found.", 404);
  const body: unknown = await request.json().catch(() => null);

  if (body && typeof body === "object" && "action" in body) {
    const parsed = listingActionSchema.safeParse(body);
    if (!parsed.success) return validationError(parsed.error);
    const pausing = parsed.data.action === "pause";
    if (listing.status !== (pausing ? "PUBLISHED" : "PAUSED")) return jsonError(pausing ? "Only a live listing can be paused." : "Only a paused listing can be resumed.", 409);
    await prisma.$transaction([
      prisma.adoptionListing.update({ where: { id }, data: { status: pausing ? "PAUSED" : "PUBLISHED" } }),
      prisma.auditLog.create({ data: { actorId: user.id, action: pausing ? "adoption.paused" : "adoption.resumed", resource: "adoptionListing", resourceId: id } })
    ]);
    return NextResponse.json({ data: { id, status: pausing ? "PAUSED" : "PUBLISHED" } });
  }

  const parsed = listingEditSchema.safeParse(body);
  if (!parsed.success) return validationError(parsed.error);
  if (!isEditableStatus(listing.status, listing.rejectionReason)) return jsonError("This listing can't be edited any more. Submit a new one with Rehome a pet.", 409);
  if (listing.pet.profileKind !== "REHOME") return jsonError("This old listing was made from a private profile. Please submit it again with Rehome a pet.", 409);
  const v = parsed.data;
  await prisma.$transaction([
    prisma.pet.update({ where: { id: listing.petId }, data: { name: v.name, species: v.species, sex: v.sex, breed: v.breed || null, weightKg: v.weightKg ?? null, birthDate: rehomeBirthDate(v) } }),
    prisma.adoptionListing.update({
      where: { id },
      data: { title: v.title, story: v.story, city: v.city, adoptionDetails: v.adoptionDetails || null, contactPhone: v.contactPhone, neutered: triToBool(v.neutered), vaccinated: triToBool(v.vaccinated), status: "PENDING_REVIEW", rejectionReason: null }
    }),
    prisma.auditLog.create({ data: { actorId: user.id, action: "adoption.edited", resource: "adoptionListing", resourceId: id, metadata: { previousStatus: listing.status } } })
  ]);
  return NextResponse.json({ data: { id, status: "PENDING_REVIEW" } });
}

/** Owner withdraws a listing. It disappears from the public site and from the owner's list (the record is kept). */
export async function DELETE(_request: Request, { params }: Context) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to withdraw your listing.", 401);
  const { id } = await params;
  const listing = await ownListing(id, user.id);
  if (!listing || listing.status === "ADOPTED" || (listing.status === "REMOVED" && !listing.rejectionReason)) return jsonError("Listing not found.", 404);
  await prisma.$transaction([
    prisma.adoptionListing.update({ where: { id }, data: { status: "REMOVED", rejectionReason: null } }),
    prisma.auditLog.create({ data: { actorId: user.id, action: "adoption.withdrawn", resource: "adoptionListing", resourceId: id } })
  ]);
  return NextResponse.json({ data: { id, status: "REMOVED" } });
}
