import { NextResponse } from "next/server";
import { mediaUrl } from "@/lib/media-url";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SPECIES = ["DOG", "CAT", "BIRD", "SMALL_ANIMAL", "REPTILE", "OTHER"] as const;
type Species = (typeof SPECIES)[number];
const INTERESTS = ["adopt", "care", "health", "shop"] as const;

/**
 * Requirement 9: personalised home feed.
 * GET /api/feed?species=DOG,CAT&city=Colombo&interests=adopt,health
 * First-time visitors pass the answers from the onboarding question; signed-in users without
 * answers get a feed based on the species of the pets in their account.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  let species = (url.searchParams.get("species") ?? "").toUpperCase().split(",").filter((s): s is Species => SPECIES.includes(s as Species));
  const city = url.searchParams.get("city")?.trim().slice(0, 100) || null;
  let interests = (url.searchParams.get("interests") ?? "").split(",").filter((i) => INTERESTS.includes(i as (typeof INTERESTS)[number]));
  let basedOn = species.length || city || interests.length ? "your answers" : "popular picks";

  if (!species.length) {
    const user = await currentUser().catch(() => null);
    if (user) {
      const own = await prisma.pet.findMany({ where: { ownerId: user.id, isArchived: false }, select: { species: true }, distinct: ["species"] });
      if (own.length) { species = own.map((p) => p.species); basedOn = "your pets"; if (!interests.length) interests = ["health", "care", "shop"]; }
    }
  }
  if (!interests.length) interests = [...INTERESTS];
  const speciesFilter = species.length ? { in: species } : undefined;

  const [listings, products, articles, providers] = await Promise.all([
    interests.includes("adopt")
      ? prisma.adoptionListing.findMany({
          where: { status: "PUBLISHED", pet: { isArchived: false, ...(speciesFilter ? { species: speciesFilter } : {}) }, ...(city ? { city: { contains: city, mode: "insensitive" as const } } : {}) },
          select: { id: true, title: true, city: true, pet: { select: { name: true, species: true, breed: true, birthDate: true, photoKeys: true } } },
          orderBy: { publishedAt: "desc" }, take: 4
        })
      : [],
    interests.includes("shop")
      ? prisma.product.findMany({ where: { isPublished: true, ...(species.length ? { suitableFor: { hasSome: species } } : {}) }, select: { id: true, name: true, currency: true, priceMinor: true, imageKeys: true }, take: 3 })
      : [],
    interests.includes("health") || interests.includes("adopt")
      ? prisma.article.findMany({ where: { status: "PUBLISHED", publishedAt: { lte: new Date() } }, select: { slug: true, title: true, category: true, coverImageUrl: true, coverImageAlt: true }, orderBy: { publishedAt: "desc" }, take: 12 })
      : [],
    interests.includes("care") && city
      ? prisma.provider.findMany({ where: { isActive: true, verifiedAt: { not: null }, OR: [{ city: { contains: city, mode: "insensitive" } }, { address: { contains: city, mode: "insensitive" } }] }, select: { id: true, name: true, type: true, city: true, phone: true }, take: 3 })
      : []
  ]);

  // An article about dogs is not shown to someone who only chose birds: keep articles that mention a chosen
  // species, or that mention no particular species at all.
  const SPECIES_WORDS: Record<string, RegExp> = { DOG: /\b(dogs?|pupp(y|ies)|canine)\b/i, CAT: /\b(cats?|kittens?|feline)\b/i, BIRD: /\b(birds?|parrots?|budgies?)\b/i, SMALL_ANIMAL: /\b(rabbits?|hamsters?|guinea pigs?|small animals?)\b/i };
  if (species.length) {
    const fits = (text: string) => {
      const mentioned = Object.keys(SPECIES_WORDS).filter((k) => SPECIES_WORDS[k].test(text));
      return mentioned.length === 0 || mentioned.some((k) => (species as string[]).includes(k));
    };
    for (let i = articles.length - 1; i >= 0; i--) if (!fits(`${articles[i].title} ${articles[i].category}`)) articles.splice(i, 1);
  }
  articles.splice(3);

  // Rank articles that mention the chosen species first (e.g. "cat" for CAT).
  const words = species.map((s) => s.toLowerCase().replace("_", " "));
  articles.sort((a, b) => Number(words.some((w) => `${b.title} ${b.category}`.toLowerCase().includes(w))) - Number(words.some((w) => `${a.title} ${a.category}`.toLowerCase().includes(w))));

  return NextResponse.json({ data: {
    basedOn, species, city, interests,
    listings: listings.map((l) => ({ ...l, pet: { ...l.pet, photoKeys: l.pet.photoKeys.map((k) => mediaUrl(k)).filter((u): u is string => !!u) } })),
    products: products.map((p) => ({ ...p, imageKeys: p.imageKeys.map((k) => mediaUrl(k)).filter((u): u is string => !!u) })),
    articles: articles.map((a) => ({ ...a, coverImageUrl: mediaUrl(a.coverImageUrl) })),
    providers
  } });
}
