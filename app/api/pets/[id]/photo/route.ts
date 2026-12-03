import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentUser, jsonError } from "@/lib/http";
import { takeRateLimit } from "@/lib/rate-limit";
import { ImageError } from "@/lib/image-pipeline";
import { deleteMedia, saveUploadedImage } from "@/lib/storage";
import { photoUrls } from "@/lib/adoption";
import { MAX_PHOTOS, photoRemoveSchema, validationError } from "@/lib/pet-input";
import { mediaUrl } from "@/lib/media-url";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
const ownedWhere = (id: string, ownerId: string) => ({ id, ownerId, isArchived: false, profileKind: "OWNED" as const });

/** Owner: add a photo to one of their own private pets (multipart field "file"). */
export async function POST(request: Request, ctx: Context) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to add a photo.", 401);
  const { id } = await ctx.params;
  const pet = await prisma.pet.findFirst({ where: ownedWhere(id, user.id), select: { photoKeys: true } });
  if (!pet) return jsonError("Pet profile not found.", 404);
  if (pet.photoKeys.length >= MAX_PHOTOS) return jsonError(`A pet can have up to ${MAX_PHOTOS} photos.`, 409);
  if (!(await takeRateLimit(`upload:user:${user.id}`, 40, 60 * 60))) return jsonError("Too many uploads. Please try again later.", 429);
  const form = await request.formData().catch(() => null);
  let key: string | null = null;
  try {
    key = (await saveUploadedImage(form?.get("file"))).key;
    // Re-check the limit atomically so two parallel uploads cannot push a pet past MAX_PHOTOS.
    const updated = await prisma.$transaction(async (tx) => {
      const fresh = await tx.pet.findFirst({ where: ownedWhere(id, user.id), select: { photoKeys: true } });
      if (!fresh || fresh.photoKeys.length >= MAX_PHOTOS) return null;
      return tx.pet.update({ where: { id }, data: { photoKeys: { push: key! } }, select: { photoKeys: true } });
    });
    if (!updated) { await deleteMedia(key); return jsonError(`A pet can have up to ${MAX_PHOTOS} photos.`, 409); }
    await prisma.auditLog.create({ data: { actorId: user.id, action: "pet.photo_added", resource: "pet", resourceId: id } });
    return NextResponse.json({ data: { photos: photoUrls(updated.photoKeys) } }, { status: 201 });
  } catch (error) {
    if (key) await deleteMedia(key);
    if (error instanceof ImageError) return NextResponse.json({ error: error.message, fields: { file: error.message } }, { status: error.status });
    return jsonError("The photo could not be saved. Please try again.", 500);
  }
}

/** Owner: remove one photo. Body { key } or { url } must match a photo of this pet. */
export async function DELETE(request: Request, ctx: Context) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to remove a photo.", 401);
  const { id } = await ctx.params;
  const parsed = photoRemoveSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return validationError(parsed.error);
  const pet = await prisma.pet.findFirst({ where: ownedWhere(id, user.id), select: { photoKeys: true } });
  if (!pet) return jsonError("Pet profile not found.", 404);
  const wanted = parsed.data.key ?? parsed.data.url!;
  const key = pet.photoKeys.find((k) => k === wanted || mediaUrl(k) === wanted);
  if (!key) return jsonError("That photo is not on this pet.", 404);
  const updated = await prisma.pet.update({ where: { id }, data: { photoKeys: pet.photoKeys.filter((k) => k !== key) }, select: { photoKeys: true } });
  await deleteMedia(key);
  await prisma.auditLog.create({ data: { actorId: user.id, action: "pet.photo_removed", resource: "pet", resourceId: id } });
  return NextResponse.json({ data: { photos: photoUrls(updated.photoKeys) } });
}
