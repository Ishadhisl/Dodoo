import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { currentUser, jsonError } from "@/lib/http";
import { escapeHtml, sendEmail } from "@/lib/email";
import { takeRateLimit } from "@/lib/rate-limit";
import { publicListingWhere } from "@/lib/adoption";

export const runtime = "nodejs";
const inquiryInput = z.object({ message: z.string().trim().min(20).max(3000) });
type Context = { params: Promise<{ id: string }> };

/** Listing owner reads the inquiries for one of their listings. */
export async function GET(_request: Request, { params }: Context) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in to read inquiries.", 401);
  const { id } = await params;
  const listing = await prisma.adoptionListing.findFirst({ where: { id, ownerId: user.id }, select: { id: true } });
  if (!listing) return jsonError("Adoption listing not found.", 404);
  const inquiries = await prisma.adoptionInquiry.findMany({
    where: { listingId: id },
    select: { id: true, message: true, status: true, createdAt: true, updatedAt: true, adopter: { select: { name: true, email: true } } },
    orderBy: { updatedAt: "desc" }
  });
  return NextResponse.json({ data: inquiries });
}

export async function POST(request: Request, { params }: Context) {
  const user = await currentUser();
  if (!user) return jsonError("Sign in before contacting a pet's caregiver.", 401);
  if (!(await takeRateLimit(`inquiry:user:${user.id}`, 10, 60 * 60))) return jsonError("You have sent a lot of inquiries. Please try again later.", 429);
  const { id } = await params;
  const parsed = inquiryInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Please write a little more in your inquiry (at least 20 characters).", 400);
  const listing = await prisma.adoptionListing.findFirst({
    where: publicListingWhere({ id }),
    select: { id: true, ownerId: true, title: true, pet: { select: { name: true } }, owner: { select: { email: true, name: true } } }
  });
  if (!listing) return jsonError("This adoption listing is no longer available.", 404);
  if (listing.ownerId === user.id) return jsonError("You cannot inquire about your own listing.", 400);
  const inquiry = await prisma.adoptionInquiry.upsert({
    where: { listingId_adopterId: { listingId: id, adopterId: user.id } },
    create: { listingId: id, adopterId: user.id, message: parsed.data.message },
    update: { message: parsed.data.message, status: "NEW" },
    select: { id: true, status: true, createdAt: true }
  });
  await prisma.$transaction([
    prisma.auditLog.create({ data: { actorId: user.id, action: "adoption.inquiry_submitted", resource: "adoptionInquiry", resourceId: inquiry.id } }),
    prisma.notification.create({
      data: {
        userId: listing.ownerId,
        type: "adoption.inquiry",
        title: `New inquiry about ${listing.pet.name}`.slice(0, 140),
        body: `${user.name} wrote: ${parsed.data.message}`.slice(0, 300)
      }
    })
  ]);

  let ownerEmailed = true;
  try {
    const appUrl = process.env.APP_URL ?? "http://localhost:3000";
    await sendEmail(
      listing.owner.email,
      `Someone would like to adopt ${listing.pet.name}`,
      `<p>Hi ${escapeHtml(listing.owner.name || "there")},</p><p><strong>${escapeHtml(user.name)}</strong> (${escapeHtml(user.email)}) sent an inquiry about your listing “${escapeHtml(listing.title)}”:</p><blockquote style="border-left:3px solid #bedb62;padding-left:12px">${escapeHtml(parsed.data.message).replace(/\n/g, "<br>")}</blockquote><p>You can reply to them directly by email, or see all inquiries in <a href="${appUrl}/#pets">your Dodoo account</a>.</p>`
    );
  } catch {
    // The inquiry and in-app notification are saved; email is best effort.
    ownerEmailed = false;
  }
  return NextResponse.json({ data: { ...inquiry, ownerEmailed } }, { status: 201 });
}
