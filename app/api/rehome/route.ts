import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentUser, jsonError } from "@/lib/http";
import { takeRateLimit } from "@/lib/rate-limit";
import { ImageError } from "@/lib/image-pipeline";
import { deleteMedia, saveUploadedImage } from "@/lib/storage";
import { MAX_PHOTOS, fieldErrors, fieldsError, rehomeBirthDate, rehomeSchema, triToBool } from "@/lib/pet-input";

export const runtime = "nodejs";

/**
 * "Rehome a pet": the ONLY way to create a public adoption listing.
 * Multipart: field "data" = JSON string, field "photos" = 1 to 5 image files.
 * It creates its own Pet record (profileKind REHOME) plus a listing waiting for staff review, in one transaction;
 * the owner's private "My pets" profiles are never touched or exposed.
 */
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to rehome a pet.", 401);
  if (!(await takeRateLimit(`rehome:user:${user.id}`, 5, 60 * 60))) return jsonError("You have sent several listings in the last hour. Please try again later.", 429);

  const form = await request.formData().catch(() => null);
  if (!form) return jsonError("Send the form as multipart/form-data.", 400);
  let raw: unknown = null;
  try { raw = JSON.parse(String(form.get("data") ?? "")); } catch { /* handled by the schema below */ }
  const parsed = rehomeSchema.safeParse(raw);
  const files = form.getAll("photos").filter((f): f is File => f instanceof File);
  const photoProblem = files.length < 1 ? "Add at least 1 photo." : files.length > MAX_PHOTOS ? `You can add up to ${MAX_PHOTOS} photos.` : null;
  if (!parsed.success) {
    return fieldsError({ ...fieldErrors(parsed.error), ...(photoProblem ? { photos: photoProblem } : {}) });
  }
  if (photoProblem) return fieldsError({ photos: photoProblem });
  const v = parsed.data;

  // Process the pictures first; if any fails nothing is created and nothing stays on disk.
  const keys: string[] = [];
  try {
    for (const file of files) keys.push((await saveUploadedImage(file)).key);
  } catch (error) {
    await Promise.all(keys.map((k) => deleteMedia(k)));
    if (error instanceof ImageError) return NextResponse.json({ error: error.message, fields: { photos: error.message } }, { status: error.status });
    return jsonError("The photos could not be saved. Please try again.", 500);
  }

  try {
    const listing = await prisma.$transaction(async (tx) => {
      const pet = await tx.pet.create({
        data: { ownerId: user.id, profileKind: "REHOME", name: v.name, species: v.species, sex: v.sex, breed: v.breed || null, weightKg: v.weightKg ?? null, birthDate: rehomeBirthDate(v), photoKeys: keys },
        select: { id: true }
      });
      const created = await tx.adoptionListing.create({
        data: {
          petId: pet.id, ownerId: user.id, status: "PENDING_REVIEW",
          title: v.title, story: v.story, city: v.city, countryCode: "LK", adoptionDetails: v.adoptionDetails || null,
          contactPhone: v.contactPhone, neutered: triToBool(v.neutered), vaccinated: triToBool(v.vaccinated)
        },
        select: { id: true, status: true, title: true, petId: true, createdAt: true }
      });
      await tx.auditLog.create({ data: { actorId: user.id, action: "rehome.submitted", resource: "adoptionListing", resourceId: created.id, metadata: { consent: true, petId: created.petId, photos: keys.length } } });
      return created;
    });
    return NextResponse.json({ data: listing }, { status: 201 });
  } catch {
    await Promise.all(keys.map((k) => deleteMedia(k)));
    return jsonError("The listing could not be saved. Please try again.", 500);
  }
}
