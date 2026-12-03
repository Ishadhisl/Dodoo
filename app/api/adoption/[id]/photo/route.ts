import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentUser, jsonError } from "@/lib/http";
import { takeRateLimit } from "@/lib/rate-limit";
import { ImageError } from "@/lib/image-pipeline";
import { deleteMedia, saveUploadedImage } from "@/lib/storage";
import { isEditableStatus, photoUrls } from "@/lib/adoption";
import { MAX_PHOTOS, photoRemoveSchema, validationError } from "@/lib/pet-input";
import { mediaUrl } from "@/lib/media-url";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };

/** The owner's editable listing and its REHOME animal. Photos live in that animal's photoKeys. */
async function editableListing(id: string, ownerId: string) {
  const l = await prisma.adoptionListing.findFirst({ where: { id, ownerId, pet: { profileKind: "REHOME", isArchived: false } }, select: { id: true, status: true, rejectionReason: true, petId: true, pet: { select: { photoKeys: true } } } });
  return l && isEditableStatus(l.status, l.rejectionReason) ? l : null;
}
// A change to a live listing puts it back in review (a rejected one stays rejected until it is resubmitted).
const reviewAgain = (status: string) => (status === "PUBLISHED" || status === "PAUSED" ? { status: "PENDING_REVIEW" as const } : {});

/** Owner: add a photo to a listing (multipart field "file"). */
export async function POST(request: Request, { params }: Context) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to add a photo.", 401);
  const { id } = await params;
  const listing = await editableListing(id, user.id);
  if (!listing) return jsonError("Listing not found.", 404);
  if (listing.pet.photoKeys.length >= MAX_PHOTOS) return jsonError(`A listing can have up to ${MAX_PHOTOS} photos.`, 409);
  if (!(await takeRateLimit(`upload:user:${user.id}`, 40, 60 * 60))) return jsonError("Too many uploads. Please try again later.", 429);
  const form = await request.formData().catch(() => null);
  let key: string | null = null;
  try {
    key = (await saveUploadedImage(form?.get("file"))).key;
    const updated = await prisma.$transaction(async (tx) => {
      const fresh = await tx.pet.findUnique({ where: { id: listing.petId }, select: { photoKeys: true } });
      if (!fresh || fresh.photoKeys.length >= MAX_PHOTOS) return null;
      await tx.adoptionListing.update({ where: { id }, data: reviewAgain(listing.status) });
      return tx.pet.update({ where: { id: listing.petId }, data: { photoKeys: { push: key! } }, select: { photoKeys: true } });
    });
    if (!updated) { await deleteMedia(key); return jsonError(`A listing can have up to ${MAX_PHOTOS} photos.`, 409); }
    await prisma.auditLog.create({ data: { actorId: user.id, action: "adoption.photo_added", resource: "adoptionListing", resourceId: id } });
    return NextResponse.json({ data: { photos: photoUrls(updated.photoKeys) } }, { status: 201 });
  } catch (error) {
    if (key) await deleteMedia(key);
    if (error instanceof ImageError) return NextResponse.json({ error: error.message, fields: { file: error.message } }, { status: error.status });
    return jsonError("The photo could not be saved. Please try again.", 500);
  }
}

/** Owner: remove one photo. A listing must keep at least 1. Body { key } or { url }. */
export async function DELETE(request: Request, { params }: Context) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to remove a photo.", 401);
  const { id } = await params;
  const parsed = photoRemoveSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return validationError(parsed.error);
  const listing = await editableListing(id, user.id);
  if (!listing) return jsonError("Listing not found.", 404);
  const wanted = parsed.data.key ?? parsed.data.url!;
  const key = listing.pet.photoKeys.find((k) => k === wanted || mediaUrl(k) === wanted);
  if (!key) return jsonError("That photo is not on this listing.", 404);
  if (listing.pet.photoKeys.length <= 1) return jsonError("A listing needs at least 1 photo. Add another one first.", 409);
  const [, updated] = await prisma.$transaction([
    prisma.adoptionListing.update({ where: { id }, data: reviewAgain(listing.status) }),
    prisma.pet.update({ where: { id: listing.petId }, data: { photoKeys: listing.pet.photoKeys.filter((k) => k !== key) }, select: { photoKeys: true } })
  ]);
  await deleteMedia(key);
  await prisma.auditLog.create({ data: { actorId: user.id, action: "adoption.photo_removed", resource: "adoptionListing", resourceId: id } });
  return NextResponse.json({ data: { photos: photoUrls(updated.photoKeys) } });
}
