import type { Prisma } from "@/src/generated/prisma/client";
import { mediaUrl } from "@/lib/media-url";

/**
 * The ONE definition of "a listing the public may see": approved, not archived, and about a REHOME animal.
 * A private "My pets" profile (profileKind OWNED) can never be public, even if a PUBLISHED listing row exists for it.
 * Every public reader (landing page, GET /api/adoption, GET /api/feed, inquiries) must build its filter with this.
 */
export function publicListingWhere(extra: Prisma.AdoptionListingWhereInput = {}, petExtra: Prisma.PetWhereInput = {}): Prisma.AdoptionListingWhereInput {
  return { ...extra, status: "PUBLISHED", pet: { ...petExtra, isArchived: false, profileKind: "REHOME" } };
}

/** Exactly the fields a visitor may see. No owner name/email/phone, no medical notes, no microchip, no user ids. */
export const publicListingSelect = {
  id: true, title: true, story: true, city: true, countryCode: true, adoptionDetails: true, neutered: true, vaccinated: true,
  pet: { select: { name: true, species: true, breed: true, sex: true, birthDate: true, photoKeys: true } }
} satisfies Prisma.AdoptionListingSelect;

type PublicRow = Prisma.AdoptionListingGetPayload<{ select: typeof publicListingSelect }>;

export const photoUrls = (keys: string[]) => keys.map((k) => mediaUrl(k)).filter((u): u is string => !!u);

export function toPublicListing(l: PublicRow) {
  return {
    id: l.id, title: l.title, story: l.story, city: l.city, countryCode: l.countryCode, adoptionDetails: l.adoptionDetails,
    neutered: l.neutered, vaccinated: l.vaccinated,
    pet: { name: l.pet.name, species: l.pet.species, breed: l.pet.breed, sex: l.pet.sex, birthDate: l.pet.birthDate, photos: photoUrls(l.pet.photoKeys) }
  };
}

/** A listing that may be edited by its owner: not adopted, and not withdrawn by the owner (REMOVED without a reason). */
export const isEditableStatus = (status: string, rejectionReason: string | null) =>
  ["PENDING_REVIEW", "PUBLISHED", "PAUSED"].includes(status) || (status === "REMOVED" && !!rejectionReason);
