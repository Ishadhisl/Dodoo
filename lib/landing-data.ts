import { prisma } from "@/lib/prisma";
import { firstMediaUrl, mediaUrl } from "@/lib/media-url";
import { photoUrls, publicListingSelect, publicListingWhere } from "@/lib/adoption";
import { expireStaleOrders } from "@/lib/orders";

/** Everything the adoption cards and the detail dialog need. Only public fields (see lib/adoption.ts). Samples leave the optional ones empty. */
export type PetCard = { listingId: string | null; name: string; meta: string; img: string; tag: string; story?: string; photos?: string[]; sex?: string | null; neutered?: boolean | null; vaccinated?: boolean | null; city?: string };
/** stock: units on the shelf (null/undefined for samples). Shown as "Only N left" at 1 to 5, and the add button is off at 0. */
export type ProductCard = { id: string | null; name: string; kind: string; priceMinor: number; currency: string; img: string; tag: string; stock?: number | null };
export type ArticleCard = { slug: string | null; title: string; category: string; date: string | null; img: string; alt?: string };

// Sample photos are saved in public/samples (see scripts/fetch-samples.mjs), so the site does not depend on Unsplash.
const u = (id: string, w: number) => `/samples/${id}-${w <= 700 ? 650 : 1200}.webp`;

export const SAMPLE_PETS: PetCard[] = [
  { listingId: null, name: "Milo", meta: "2 years · Mixed breed · Colombo", img: u("photo-1552053831-71594a27632d", 650), tag: "Looking for love" },
  { listingId: null, name: "Coco", meta: "1 year · Domestic shorthair · Kandy", img: u("photo-1573865526739-10659fec78a5", 650), tag: "A gentle soul" },
  { listingId: null, name: "Biscuit", meta: "3 years · Beagle mix · Galle", img: u("photo-1505628346881-b72b27e84530", 650), tag: "Ready to play" },
  { listingId: null, name: "Luna", meta: "8 months · Indie · Colombo", img: u("photo-1543466835-00a7907e9de1", 650), tag: "Little sunshine" }
];
export const SAMPLE_PRODUCTS: ProductCard[] = [
  { id: null, name: "The everyday walk set", kind: "Paw & Pine · For good adventures", priceMinor: 720000, currency: "LKR", img: u("photo-1583337130417-3346a1be7dee", 600), tag: "BESTSELLER" },
  { id: null, name: "Good dog, good treats", kind: "Little Nibbles · Salmon bites", priceMinor: 375000, currency: "LKR", img: u("photo-1582798358481-d199fb7347bb", 600), tag: "ALL NATURAL" },
  { id: null, name: "A very cozy bed", kind: "Sunday Nap · Sand / Medium", priceMinor: 1440000, currency: "LKR", img: u("photo-1541599540903-216a46ca1dc0", 600), tag: "MADE FOR NAPS" }
];
const ARTICLE_IMAGES = [u("photo-1552053831-71594a27632d", 700), u("photo-1573865526739-10659fec78a5", 700), u("photo-1596492784531-6e6eb5ea9993", 700)];
export const SAMPLE_ARTICLES: ArticleCard[] = [
  { slug: null, title: "Little signs your dog is feeling their best", category: "WELLBEING", date: null, img: ARTICLE_IMAGES[0] },
  { slug: null, title: "Making your home a cat's favorite place", category: "CAT CARE", date: null, img: ARTICLE_IMAGES[1] },
  { slug: null, title: "Why a sniffy walk is a very good walk", category: "EVERYDAY JOY", date: null, img: ARTICLE_IMAGES[2] }
];

const SPECIES_LABEL: Record<string, string> = { DOG: "Dog", CAT: "Cat", BIRD: "Bird", SMALL_ANIMAL: "Small animal", REPTILE: "Reptile", OTHER: "Pet" };

function age(birthDate: Date | null) {
  if (!birthDate) return null;
  const months = Math.max(0, Math.floor((Date.now() - birthDate.getTime()) / (30.44 * 86_400_000)));
  if (months < 12) return `${months} month${months === 1 ? "" : "s"}`;
  const years = Math.floor(months / 12);
  return `${years} year${years === 1 ? "" : "s"}`;
}

/** Live data from the database, falling back to clearly-labelled samples if empty or unavailable. */
export async function loadLandingData() {
  await expireStaleOrders().catch(() => undefined); // product stock on the page must not include abandoned checkouts
  const [listings, products, articles] = await Promise.all([
    prisma.adoptionListing.findMany({
      where: publicListingWhere(),
      select: publicListingSelect,
      orderBy: { publishedAt: "desc" },
      take: 8
    }).catch(() => []),
    prisma.product.findMany({ where: { isPublished: true }, select: { id: true, name: true, description: true, category: true, currency: true, priceMinor: true, stockQuantity: true, imageKeys: true }, orderBy: { name: "asc" }, take: 6 }).catch(() => []),
    prisma.article.findMany({ where: { status: "PUBLISHED", publishedAt: { lte: new Date() } }, select: { slug: true, title: true, category: true, publishedAt: true, coverImageUrl: true, coverImageAlt: true }, orderBy: { publishedAt: "desc" }, take: 3 }).catch(() => [])
  ]);

  const pets: PetCard[] = listings.map((l) => ({
    listingId: l.id,
    name: l.pet.name,
    meta: [age(l.pet.birthDate), l.pet.breed || SPECIES_LABEL[l.pet.species], l.city].filter(Boolean).join(" · "),
    // A real pet without a photo gets the paw placeholder (empty img), never another animal's sample photo.
    img: firstMediaUrl(l.pet.photoKeys) ?? "",
    tag: "Looking for a home",
    story: l.story, photos: photoUrls(l.pet.photoKeys), sex: l.pet.sex, neutered: l.neutered, vaccinated: l.vaccinated, city: l.city
  }));
  const productCards: ProductCard[] = products.map((p) => ({
    id: p.id, name: p.name, kind: p.description.slice(0, 60), priceMinor: p.priceMinor, currency: p.currency,
    img: firstMediaUrl(p.imageKeys) ?? "", tag: p.category.toUpperCase(), stock: p.stockQuantity
  }));
  const articleCards: ArticleCard[] = articles.map((a) => ({ slug: a.slug, title: a.title, category: a.category.toUpperCase(), date: a.publishedAt?.toISOString() ?? null, img: (mediaUrl(a.coverImageUrl) ?? "").replace(/w=\d+/, "w=700"), alt: a.coverImageAlt ?? "" }));

  return {
    pets: pets.length ? pets : SAMPLE_PETS, petsAreSamples: pets.length === 0,
    products: productCards.length ? productCards : SAMPLE_PRODUCTS, productsAreSamples: productCards.length === 0,
    articles: articleCards.length ? articleCards : SAMPLE_ARTICLES, articlesAreSamples: articleCards.length === 0
  };
}
