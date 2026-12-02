import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentUser, jsonError } from "@/lib/http";

export const runtime = "nodejs";

/** The signed-in user's own listings, each with the inquiries received. */
export async function GET() {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to see your adoption listings.", 401);
  const listings = await prisma.adoptionListing.findMany({
    where: { ownerId: user.id, status: { not: "REMOVED" } },
    select: {
      id: true, title: true, status: true, city: true, createdAt: true,
      pet: { select: { id: true, name: true, species: true } },
      inquiries: {
        select: { id: true, message: true, status: true, updatedAt: true, adopter: { select: { name: true, email: true } } },
        orderBy: { updatedAt: "desc" }
      }
    },
    orderBy: { createdAt: "desc" }
  });
  return NextResponse.json({ data: listings });
}
