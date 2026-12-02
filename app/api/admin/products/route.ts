import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { currentStaff, jsonError } from "@/lib/http";

export const runtime = "nodejs";

const SPECIES = ["DOG", "CAT", "BIRD", "SMALL_ANIMAL", "REPTILE", "OTHER"] as const;
const input = z.object({
  name: z.string().trim().min(3).max(160),
  description: z.string().trim().min(10).max(2000),
  category: z.string().trim().min(2).max(80),
  priceLkr: z.number().positive().max(10_000_000),
  stockQuantity: z.number().int().min(0).max(1_000_000),
  imageUrl: z.string().trim().regex(/^https:\/\/images\.unsplash\.com\/\S+$/, "Use an images.unsplash.com image URL.").optional(),
  suitableFor: z.array(z.enum(SPECIES)).max(6).default([]),
  publish: z.boolean().default(true)
});

function slugify(name: string) {
  const base = name.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_-]+/g, "-").slice(0, 70) || "product";
  return `${base}-${Date.now().toString(36)}`;
}

/** Staff: list every product, including ones that are not published yet. */
export async function GET() {
  if (!(await currentStaff())) return jsonError("Staff access only.", 403);
  const data = await prisma.product.findMany({ select: { id: true, slug: true, name: true, category: true, currency: true, priceMinor: true, stockQuantity: true, isPublished: true }, orderBy: { createdAt: "desc" }, take: 200 });
  return NextResponse.json({ data });
}

/** Staff: add a shop product (prices are stored in cents/minor units, in LKR). */
export async function POST(request: Request) {
  const staff = await currentStaff();
  if (!staff) return jsonError("Staff access only.", 403);
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Check the product details.", issues: parsed.error.flatten() }, { status: 400 });
  const { priceLkr, imageUrl, publish, ...rest } = parsed.data;
  const product = await prisma.product.create({
    data: { ...rest, slug: slugify(rest.name), currency: "LKR", priceMinor: Math.round(priceLkr * 100), imageKeys: imageUrl ? [imageUrl] : [], isPublished: publish },
    select: { id: true, slug: true, name: true, isPublished: true }
  });
  await prisma.auditLog.create({ data: { actorId: staff.id, action: "product.created", resource: "product", resourceId: product.id } });
  return NextResponse.json({ data: product }, { status: 201 });
}
