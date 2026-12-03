import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentStaff, jsonError, staffDenied } from "@/lib/http";
import { adminDecisionSchema, validationError } from "@/lib/pet-input";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };

/**
 * Staff decision on a listing:
 *  - approve   (PENDING_REVIEW -> PUBLISHED)
 *  - reject    (PENDING_REVIEW -> REMOVED, reason required)
 *  - unpublish (PUBLISHED or PAUSED -> REMOVED, reason required)
 * The owner always gets a notification that includes the reason. The reason is also kept on the listing so the owner can fix and resubmit.
 */
export async function POST(request: Request, { params }: Context) {
  const staff = await currentStaff();
  if (!staff) return staffDenied();
  const { id } = await params;
  const parsed = adminDecisionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return validationError(parsed.error);
  const { decision, reason } = parsed.data;
  const wanted = decision === "unpublish" ? ["PUBLISHED", "PAUSED"] : ["PENDING_REVIEW"];
  const listing = await prisma.adoptionListing.findFirst({ where: { id, status: { in: wanted as ("PUBLISHED" | "PAUSED" | "PENDING_REVIEW")[] } }, select: { id: true, ownerId: true, title: true, pet: { select: { profileKind: true } } } });
  if (!listing) return jsonError(decision === "unpublish" ? "Listing not found or not live." : "Listing not found or already reviewed.", 404);
  if (decision === "approve" && listing.pet.profileKind !== "REHOME") return jsonError("This listing was made from a private pet profile and can't be published. Ask the owner to use Rehome a pet.", 409);

  const approve = decision === "approve";
  const title = approve ? `Your listing is live: ${listing.title}` : decision === "reject" ? `Your listing was not approved: ${listing.title}` : `Your listing was taken offline: ${listing.title}`;
  const body = approve ? "People can now see it and send you inquiries." : `${reason} You can edit the listing and send it again.`;
  await prisma.$transaction([
    prisma.adoptionListing.update({ where: { id }, data: approve ? { status: "PUBLISHED", publishedAt: new Date(), rejectionReason: null } : { status: "REMOVED", rejectionReason: reason!.slice(0, 500) } }),
    prisma.notification.create({ data: { userId: listing.ownerId, type: `adoption.${approve ? "approved" : decision === "reject" ? "rejected" : "unpublished"}`, title: title.slice(0, 140), body: body.slice(0, 300) } }),
    prisma.auditLog.create({ data: { actorId: staff.id, action: `adoption.${approve ? "approved" : decision === "reject" ? "rejected" : "unpublished"}`, resource: "adoptionListing", resourceId: id, metadata: reason ? { reason } : {} } })
  ]);
  return NextResponse.json({ data: { id, status: approve ? "PUBLISHED" : "REMOVED" } });
}
