import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentStaff, jsonError } from "@/lib/http";

export const runtime = "nodejs";

/** Listings waiting for review (staff only). */
export async function GET() {
  if (!(await currentStaff())) return jsonError("Staff access only.", 403);
  const listings = await prisma.adoptionListing.findMany({
    where: { status: "PENDING_REVIEW", pet: { isArchived: false } },
    select: { id: true, title: true, story: true, city: true, adoptionDetails: true, createdAt: true, owner: { select: { name: true, email: true } }, pet: { select: { name: true, species: true, breed: true } } },
    orderBy: { createdAt: "asc" },
    take: 100
  });
  return NextResponse.json({ data: listings });
}
