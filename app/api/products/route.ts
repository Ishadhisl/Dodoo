import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { mediaUrl } from "@/lib/media-url";
import { expireStaleOrders } from "@/lib/orders";

export async function GET() {
  await expireStaleOrders().catch(() => undefined);
  const products = await prisma.product.findMany({
    where: { isPublished: true },
    select: { id: true, slug: true, name: true, description: true, category: true, currency: true, priceMinor: true, stockQuantity: true, imageKeys: true, suitableFor: true },
    orderBy: { name: "asc" },
    take: 100
  });
  return NextResponse.json({ data: products.map((p) => ({ ...p, imageKeys: p.imageKeys.map((k) => mediaUrl(k)).filter((u): u is string => !!u) })) });
}
