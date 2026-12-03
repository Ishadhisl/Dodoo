/**
 * Development sample data. Run with `npm run db:seed` after `npm run db:migrate`.
 * Everything here is fictional and labelled as a sample. Refuses to run in production.
 * Safe to run more than once (upserts by fixed ids / slugs).
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { SAMPLE_ARTICLES } from "./sample-articles";

if (process.env.NODE_ENV === "production" && process.env.ALLOW_SAMPLE_SEED !== "true") {
  console.error("Refusing to seed sample data in production. Set ALLOW_SAMPLE_SEED=true to override.");
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const img = (id: string, w = 650) => `/samples/${id}-${w <= 700 ? 650 : 1200}.webp`;
const weekday = { mon: "08:00–20:00", tue: "08:00–20:00", wed: "08:00–20:00", thu: "08:00–20:00", fri: "08:00–20:00", sat: "09:00–17:00", sun: "Closed" };

const providers = [
  { id: "sample-provider-colombo-07", name: "Sample Paws Veterinary Clinic (sample)", type: "VETERINARY", address: "12 Example Mawatha, Colombo 00700", city: "Colombo", phone: "+94 11 000 0001", services: ["Vaccinations", "Check-ups", "Dental care"], openingHours: weekday, latitude: 6.9061, longitude: 79.8653 },
  { id: "sample-provider-colombo-er", name: "Sample 24h Animal Emergency (sample)", type: "EMERGENCY_HOSPITAL", address: "45 Sample Road, Colombo 00500", city: "Colombo", phone: "+94 11 000 0002", services: ["Emergency care", "Surgery", "X-ray"], openingHours: { mon: "Open 24 hours", tue: "Open 24 hours", wed: "Open 24 hours", thu: "Open 24 hours", fri: "Open 24 hours", sat: "Open 24 hours", sun: "Open 24 hours" }, latitude: 6.8868, longitude: 79.8687 },
  { id: "sample-provider-dehiwala-groom", name: "Sample Groom Room (sample)", type: "GROOMING", address: "8 Demo Lane, Dehiwala 10350", city: "Dehiwala-Mount Lavinia", phone: "+94 11 000 0003", services: ["Bathing", "Nail trims"], openingHours: { ...weekday, mon: "Closed" }, latitude: 6.8511, longitude: 79.8659 },
  { id: "sample-provider-kandy", name: "Sample Hill Country Vet (sample)", type: "VETERINARY", address: "3 Placeholder Street, Kandy 20000", city: "Kandy", phone: "+94 81 000 0004", services: ["Check-ups", "Vaccinations"], openingHours: weekday, latitude: 7.2906, longitude: 80.6337 },
  { id: "sample-provider-galle", name: "Sample Fort Pet Care (sample)", type: "VETERINARY", address: "21 Test Road, Galle 80000", city: "Galle", phone: "+94 91 000 0005", services: ["Check-ups", "Boarding"], openingHours: weekday, latitude: 6.0329, longitude: 80.2168 }
] as const;

const products = [
  { slug: "sample-everyday-walk-set", name: "The everyday walk set", description: "Sample product · lead and collar set.", category: "Walking", priceMinor: 720000, imageKeys: [img("photo-1583337130417-3346a1be7dee", 600)], suitableFor: ["DOG"] },
  { slug: "sample-salmon-bites", name: "Good dog, good treats", description: "Sample product · salmon bites.", category: "Food", priceMinor: 375000, imageKeys: [img("photo-1582798358481-d199fb7347bb", 600)], suitableFor: ["DOG", "CAT"] },
  { slug: "sample-cozy-bed", name: "A very cozy bed", description: "Sample product · medium bed.", category: "Home", priceMinor: 1440000, imageKeys: [img("photo-1541599540903-216a46ca1dc0", 600)], suitableFor: ["DOG", "CAT"] },
  { slug: "sample-bird-seed-mix", name: "Garden bird seed mix", description: "Sample product · seed blend for small pet birds.", category: "Food", priceMinor: 125000, imageKeys: ["/samples/photo-1591608971362-f08b2a75731a-650.webp"], suitableFor: ["BIRD"] },
  { slug: "sample-hay-carrot-treats", name: "Meadow hay & carrot treats", description: "Sample product · hay and dried carrot for rabbits and guinea pigs.", category: "Food", priceMinor: 189000, imageKeys: ["/samples/photo-1548767797-d8c844163c4c-650.webp"], suitableFor: ["SMALL_ANIMAL"] },
  { slug: "sample-hamster-hideout", name: "Cozy hamster hideout", description: "Sample product · a snug wooden house for hamsters.", category: "Home", priceMinor: 240000, imageKeys: ["/samples/photo-1425082661705-1834bfd09dca-650.webp"], suitableFor: ["SMALL_ANIMAL"] }
] as const;

const articles = SAMPLE_ARTICLES;

const pets = [
  { id: "sample-pet-milo", name: "Milo", species: "DOG", breed: "Mixed breed", months: 24, city: "Colombo", photo: img("photo-1552053831-71594a27632d"), title: "Milo is looking for love" },
  { id: "sample-pet-coco", name: "Coco", species: "CAT", breed: "Domestic shorthair", months: 12, city: "Kandy", photo: img("photo-1573865526739-10659fec78a5"), title: "Coco, a gentle soul" },
  { id: "sample-pet-biscuit", name: "Biscuit", species: "DOG", breed: "Beagle mix", months: 36, city: "Galle", photo: img("photo-1505628346881-b72b27e84530"), title: "Biscuit is ready to play" },
  { id: "sample-pet-luna", name: "Luna", species: "DOG", breed: "Indie", months: 8, city: "Colombo", photo: img("photo-1543466835-00a7907e9de1"), title: "Luna, little sunshine" },
  { id: "sample-pet-kiwi", name: "Kiwi", species: "BIRD", breed: "Songbird", months: 10, city: "Colombo", photo: img("photo-1480044965905-02098d419e96"), title: "Kiwi is a cheerful little singer" },
  { id: "sample-pet-sunny", name: "Sunny", species: "BIRD", breed: "Songbird", months: 18, city: "Kandy", photo: img("photo-1522926193341-e9ffd686c60f"), title: "Sunny sings every morning" },
  { id: "sample-pet-snowy", name: "Snowy", species: "SMALL_ANIMAL", breed: "Rabbit", months: 14, city: "Galle", photo: img("photo-1585110396000-c9ffd4e4b308"), title: "Snowy the gentle rabbit" },
  { id: "sample-pet-peanut", name: "Peanut", species: "SMALL_ANIMAL", breed: "Syrian hamster", months: 6, city: "Colombo", photo: img("photo-1425082661705-1834bfd09dca"), title: "Peanut the curious hamster" },
  { id: "sample-pet-pip", name: "Pip & Pop", species: "SMALL_ANIMAL", breed: "Guinea pigs (bonded pair)", months: 20, city: "Kandy", photo: img("photo-1548767797-d8c844163c4c"), title: "Pip & Pop need a home together" }
] as const;

async function main() {
  const now = new Date();
  for (const p of providers) {
    const data = { ...p, services: [...p.services], countryCode: "LK", verifiedAt: now, isActive: true, dataUpdatedAt: now };
    await prisma.provider.upsert({ where: { id: p.id }, create: data, update: data });
  }
  for (const p of products) {
    const data = { ...p, imageKeys: [...p.imageKeys], suitableFor: [...p.suitableFor], currency: "LKR", stockQuantity: 20, isPublished: true };
    await prisma.product.upsert({ where: { slug: p.slug }, create: data, update: data });
  }
  for (const [i, a] of articles.entries()) {
    const data = { ...a, authorName: "Dodoo team",status: "PUBLISHED" as const, publishedAt: new Date(now.getTime() - i * 86_400_000) };
    await prisma.article.upsert({ where: { slug: a.slug }, create: data, update: data });
  }
  // A sample shelter account owns the sample adoption listings. It has no password, so nobody can sign in as it.
  const shelter = await prisma.user.upsert({
    where: { email: "sample-shelter@example.test" },
    create: { name: "Dodoo sample shelter", email: "sample-shelter@example.test", emailVerified: true },
    update: {}
  });
  for (const p of pets) {
    const birthDate = new Date(now.getFullYear(), now.getMonth() - p.months, 1);
    const pet = { name: p.name, species: p.species, breed: p.breed, birthDate, photoKeys: [p.photo], ownerId: shelter.id, isArchived: false, profileKind: "REHOME" as const };
    await prisma.pet.upsert({ where: { id: p.id }, create: { id: p.id, ...pet }, update: pet });
    const listing = { petId: p.id, ownerId: shelter.id, status: "PUBLISHED" as const, title: p.title, story: `${p.name} is a sample pet used for development. The real listing text will be written by the caregiver.`, city: p.city, countryCode: "LK", publishedAt: now };
    await prisma.adoptionListing.upsert({ where: { id: `listing-${p.id}` }, create: { id: `listing-${p.id}`, ...listing }, update: listing });
  }
  // Free delivery all over Sri Lanka: every district exists, is active and charges nothing (the migration does the same for existing databases).
  const DISTRICTS = ["Ampara", "Anuradhapura", "Badulla", "Batticaloa", "Colombo", "Galle", "Gampaha", "Hambantota", "Jaffna", "Kalutara", "Kandy", "Kegalle", "Kilinochchi", "Kurunegala", "Mannar", "Matale", "Matara", "Monaragala", "Mullaitivu", "Nuwara Eliya", "Polonnaruwa", "Puttalam", "Ratnapura", "Trincomalee", "Vavuniya"];
  for (const district of DISTRICTS) await prisma.deliveryRate.upsert({ where: { district }, create: { id: `dr_${district.toLowerCase().replace(/ /g, "_")}`, district, feeMinor: 0, active: true }, update: { feeMinor: 0 } });
  console.log(`Seeded ${providers.length} providers, ${products.length} products, ${articles.length} articles, ${pets.length} adoption listings (all samples).`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
