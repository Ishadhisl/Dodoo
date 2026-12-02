import { prisma } from "@/lib/prisma";

export type PetCard = { listingId: string | null; name: string; meta: string; img: string; tag: string };
export type ProductCard = { id: string | null; name: string; kind: string; priceMinor: number; currency: string; img: string; tag: string };
export type ArticleCard = { slug: string | null; title: string; category: string; date: string | null; img: string; alt?: string };

const u = (id: string, w: number) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&q=82`;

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
const isUrl = (v?: string) => !!v && /^https:\/\//.test(v);

function age(birthDate: Date | null) {
  if (!birthDate) return null;
  const months = Math.max(0, Math.floor((Date.now() - birthDate.getTime()) / (30.44 * 86_400_000)));
  if (months < 12) return `${months} month${months === 1 ? "" : "s"}`;
  const years = Math.floor(months / 12);
  return `${years} year${years === 1 ? "" : "s"}`;
}

/** Live data from the database, falling back to clearly-labelled samples if empty or unavailable. */
export async function loadLandingData() {
  const [listings, products, articles] = await Promise.all([
    prisma.adoptionListing.findMany({
      where: { status: "PUBLISHED", pet: { isArchived: false } },
      select: { id: true, title: true, city: true, pet: { select: { name: true, species: true, breed: true, birthDate: true, photoKeys: true } } },
      orderBy: { publishedAt: "desc" },
      take: 8
    }).catch(() => []),
    prisma.product.findMany({ where: { isPublished: true }, select: { id: true, name: true, description: true, category: true, currency: true, priceMinor: true, imageKeys: true }, orderBy: { name: "asc" }, take: 6 }).catch(() => []),
    prisma.article.findMany({ where: { status: "PUBLISHED", publishedAt: { lte: new Date() } }, select: { slug: true, title: true, category: true, publishedAt: true, coverImageUrl: true, coverImageAlt: true }, orderBy: { publishedAt: "desc" }, take: 3 }).catch(() => [])
  ]);

  const pets: PetCard[] = listings.map((l, i) => ({
    listingId: l.id,
    name: l.pet.name,
    meta: [age(l.pet.birthDate), l.pet.breed || SPECIES_LABEL[l.pet.species], l.city].filter(Boolean).join(" · "),
    img: isUrl(l.pet.photoKeys[0]) ? l.pet.photoKeys[0] : SAMPLE_PETS[i % SAMPLE_PETS.length].img,
    tag: "Looking for a home"
  }));
  const productCards: ProductCard[] = products.map((p, i) => ({
    id: p.id, name: p.name, kind: p.description.slice(0, 60), priceMinor: p.priceMinor, currency: p.currency,
    img: isUrl(p.imageKeys[0]) ? p.imageKeys[0] : SAMPLE_PRODUCTS[i % SAMPLE_PRODUCTS.length].img, tag: p.category.toUpperCase()
  }));
  const articleCards: ArticleCard[] = articles.map((a, i) => ({ slug: a.slug, title: a.title, category: a.category.toUpperCase(), date: a.publishedAt?.toISOString() ?? null, img: a.coverImageUrl && /^https:\/\/images\.unsplash\.com\//.test(a.coverImageUrl) ? a.coverImageUrl.replace(/w=\d+/, "w=700") : ARTICLE_IMAGES[i % ARTICLE_IMAGES.length], alt: a.coverImageAlt ?? "" }));

  return {
    pets: pets.length ? pets : SAMPLE_PETS, petsAreSamples: pets.length === 0,
    products: productCards.length ? productCards : SAMPLE_PRODUCTS, productsAreSamples: productCards.length === 0,
    articles: articleCards.length ? articleCards : SAMPLE_ARTICLES, articlesAreSamples: articleCards.length === 0
  };
}
