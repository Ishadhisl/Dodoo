import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { publicListingSelect, publicListingWhere, toPublicListing } from "@/lib/adoption";
import { SPECIES } from "@/lib/pet-input";

export const runtime = "nodejs";
type Species = (typeof SPECIES)[number];

/**
 * Public adoption listings. Only approved listings about REHOME animals appear (see lib/adoption.ts).
 * New listings are created through POST /api/rehome only; there is intentionally no POST here.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const city = url.searchParams.get("city")?.trim().slice(0, 100);
  const species = url.searchParams.get("species")?.toUpperCase();
  const listings = await prisma.adoptionListing.findMany({
    where: publicListingWhere(city ? { city: { contains: city, mode: "insensitive" as const } } : {}, species && SPECIES.includes(species as Species) ? { species: species as Species } : {}),
    select: publicListingSelect,
    orderBy: { publishedAt: "desc" },
    take: 30
  });
  return NextResponse.json({ data: listings.map(toPublicListing) });
}
