import { z } from "zod";
import { MEDIA_KEY } from "@/lib/media-url";

export const SPECIES = ["DOG", "CAT", "BIRD", "SMALL_ANIMAL", "REPTILE", "OTHER"] as const;

/** An uploaded photo (media/<uuid>.webp) or an https image address. */
export const imageRef = z.string().trim().refine((v) => MEDIA_KEY.test(v) || /^https:\/\/\S{3,480}$/.test(v), "Upload a photo, or use an https image address.");

export const productFields = {
  name: z.string().trim().min(3).max(160),
  description: z.string().trim().min(10).max(2000),
  category: z.string().trim().min(2).max(80),
  priceLkr: z.number().positive().max(10_000_000),
  stockQuantity: z.number().int().min(0).max(1_000_000),
  images: z.array(imageRef).max(5),
  suitableFor: z.array(z.enum(SPECIES)).max(6),
  publish: z.boolean()
};

export function slugify(name: string) {
  const base = name.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_-]+/g, "-").slice(0, 70) || "product";
  return `${base}-${Date.now().toString(36)}`;
}
