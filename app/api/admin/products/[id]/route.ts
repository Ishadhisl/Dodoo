import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { currentStaff, jsonError, staffDenied } from "@/lib/http";
import { productFields } from "@/lib/product-input";

export const runtime = "nodejs";

const patch = z.object(productFields).partial();
type Ctx = { params: Promise<{ id: string }> };

/** Staff: edit a product (any of name, description, category, price, stock, photos, species, publish / unpublish). */
export async function PATCH(request: Request, { params }: Ctx) {
  const staff = await currentStaff();
  if (!staff) return staffDenied();
  const { id } = await params;
  const parsed = patch.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check the product details." }, { status: 400 });
  const { priceLkr, images, publish, ...rest } = parsed.data;
  try {
    await prisma.product.update({
      where: { id },
      data: { ...rest, ...(priceLkr !== undefined ? { priceMinor: Math.round(priceLkr * 100) } : {}), ...(images ? { imageKeys: images } : {}), ...(publish !== undefined ? { isPublished: publish } : {}) }
    });
  } catch {
    return jsonError("Product not found.", 404);
  }
  await prisma.auditLog.create({ data: { actorId: staff.id, action: "product.updated", resource: "product", resourceId: id } });
  return NextResponse.json({ data: { id } });
}

/** Staff: delete a product. If customers already ordered it, it is only unpublished (order history must keep working). */
export async function DELETE(_request: Request, { params }: Ctx) {
  const staff = await currentStaff();
  if (!staff) return staffDenied();
  const { id } = await params;
  const product = await prisma.product.findUnique({ where: { id }, select: { id: true } });
  if (!product) return jsonError("Product not found.", 404);
  const used = await prisma.orderItem.count({ where: { productId: id } });
  if (used > 0) {
    await prisma.product.update({ where: { id }, data: { isPublished: false } });
    await prisma.auditLog.create({ data: { actorId: staff.id, action: "product.unpublished", resource: "product", resourceId: id } });
    return NextResponse.json({ data: { id, deleted: false, unpublished: true } });
  }
  await prisma.product.delete({ where: { id } });
  await prisma.auditLog.create({ data: { actorId: staff.id, action: "product.deleted", resource: "product", resourceId: id } });
  return NextResponse.json({ data: { id, deleted: true, unpublished: false } });
}
