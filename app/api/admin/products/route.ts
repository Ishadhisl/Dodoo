import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { currentAdmin, adminDenied } from "@/lib/http";
import { imageRef, productFields, slugify } from "@/lib/product-input";
import { mediaUrl } from "@/lib/media-url";

export const runtime = "nodejs";

const input = z.object({
  ...productFields,
  images: productFields.images.default([]),
  imageUrl: imageRef.optional(), // older single-image field, still accepted
  suitableFor: productFields.suitableFor.default([]),
  publish: productFields.publish.default(true)
});

/** Staff: list every product, including ones that are not published yet. */
export async function GET() {
  if (!(await currentAdmin())) return adminDenied();
  const rows = await prisma.product.findMany({ select: { id: true, slug: true, name: true, description: true, category: true, currency: true, priceMinor: true, stockQuantity: true, imageKeys: true, suitableFor: true, isPublished: true }, orderBy: { createdAt: "desc" }, take: 200 });
  return NextResponse.json({ data: rows.map((p) => ({ ...p, imageUrls: p.imageKeys.map((k) => mediaUrl(k)).filter(Boolean) })) });
}

/** Staff: add a shop product (prices are stored in cents/minor units, in LKR). */
export async function POST(request: Request) {
  const staff = await currentAdmin();
  if (!staff) return adminDenied();
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check the product details.", issues: parsed.error.flatten() }, { status: 400 });
  const { priceLkr, images, imageUrl, publish, ...rest } = parsed.data;
  const product = await prisma.product.create({
    data: { ...rest, slug: slugify(rest.name), currency: "LKR", priceMinor: Math.round(priceLkr * 100), imageKeys: imageUrl ? [imageUrl, ...images] : images, isPublished: publish },
    select: { id: true, slug: true, name: true, isPublished: true }
  });
  await prisma.auditLog.create({ data: { actorId: staff.id, action: "product.created", resource: "product", resourceId: product.id } });
  return NextResponse.json({ data: product }, { status: 201 });
}
