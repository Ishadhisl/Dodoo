import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/admin-guard";
import { mediaUrl } from "@/lib/media-url";
import { ProductsManager, type AdminProduct } from "./products-manager";

export const dynamic = "force-dynamic";

export default async function AdminProducts({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  await requireStaff();
  const sp = await searchParams;
  const focus = Array.isArray(sp.focus) ? sp.focus[0] : sp.focus;
  const rows = await prisma.product.findMany({
    select: { id: true, name: true, description: true, category: true, priceMinor: true, stockQuantity: true, imageKeys: true, suitableFor: true, isPublished: true },
    orderBy: [{ stockQuantity: "asc" }, { name: "asc" }]
  });
  const products: AdminProduct[] = rows.map((p) => ({ ...p, suitableFor: p.suitableFor as string[], imageUrls: p.imageKeys.map((k) => mediaUrl(k) ?? "") }));
  return (
    <>
      <h1>Products</h1>
      <p className="adm-sub">Change the price or the stock right in the table and press Save. Stock goes down by itself when a payment is confirmed.</p>
      <ProductsManager products={products} focusId={focus} />
    </>
  );
}
