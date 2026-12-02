import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentUser, jsonError } from "@/lib/http";
import { takeRateLimit } from "@/lib/rate-limit";
import { ImageError } from "@/lib/image-pipeline";
import { saveUploadedImage } from "@/lib/storage";
import { mediaUrl } from "@/lib/media-url";

export const runtime = "nodejs";
const MAX_PHOTOS = 5;

/** Owner: add a photo to one of their own pets (multipart field "file"). */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to add a photo.", 401);
  const { id } = await ctx.params;
  const pet = await prisma.pet.findFirst({ where: { id, ownerId: user.id, isArchived: false }, select: { photoKeys: true } });
  if (!pet) return jsonError("Pet profile not found.", 404);
  if (pet.photoKeys.length >= MAX_PHOTOS) return jsonError(`A pet can have up to ${MAX_PHOTOS} photos.`, 409);
  if (!(await takeRateLimit(`upload:user:${user.id}`, 20, 60 * 60))) return jsonError("Too many uploads. Please try again later.", 429);
  const form = await request.formData().catch(() => null);
  try {
    const saved = await saveUploadedImage(form?.get("file"));
    const updated = await prisma.pet.update({ where: { id }, data: { photoKeys: { push: saved.key } }, select: { photoKeys: true } });
    return NextResponse.json({ data: { photos: updated.photoKeys.map((k) => mediaUrl(k)).filter(Boolean) } }, { status: 201 });
  } catch (error) {
    if (error instanceof ImageError) return jsonError(error.message, error.status);
    return jsonError("The photo could not be saved. Please try again.", 500);
  }
}
