import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { currentStaff, jsonError } from "@/lib/http";

export const runtime = "nodejs";
const input = z.object({ decision: z.enum(["approve", "reject"]), reason: z.string().trim().max(500).optional() });
type Context = { params: Promise<{ id: string }> };

/** Approve (publish) or reject a pending listing. */
export async function POST(request: Request, { params }: Context) {
  const staff = await currentStaff();
  if (!staff) return jsonError("Staff access only.", 403);
  const { id } = await params;
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Choose approve or reject.", 400);
  const listing = await prisma.adoptionListing.findFirst({ where: { id, status: "PENDING_REVIEW" }, select: { id: true, ownerId: true, title: true } });
  if (!listing) return jsonError("Listing not found or already reviewed.", 404);
  const approve = parsed.data.decision === "approve";
  await prisma.$transaction([
    prisma.adoptionListing.update({ where: { id }, data: approve ? { status: "PUBLISHED", publishedAt: new Date() } : { status: "REMOVED" } }),
    prisma.notification.create({
      data: {
        userId: listing.ownerId,
        type: approve ? "adoption.approved" : "adoption.rejected",
        title: (approve ? `Your listing is live: ${listing.title}` : `Your listing was not approved: ${listing.title}`).slice(0, 140),
        body: (approve ? "People can now see it and send you inquiries." : parsed.data.reason || "Please check the listing details and try again.").slice(0, 300)
      }
    }),
    prisma.auditLog.create({ data: { actorId: staff.id, action: approve ? "adoption.approved" : "adoption.rejected", resource: "adoptionListing", resourceId: id, metadata: parsed.data.reason ? { reason: parsed.data.reason } : {} } })
  ]);
  return NextResponse.json({ data: { id, status: approve ? "PUBLISHED" : "REMOVED" } });
}
