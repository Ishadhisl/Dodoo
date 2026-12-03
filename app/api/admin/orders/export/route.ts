import { currentAdmin, jsonError, adminDenied } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { takeRateLimit } from "@/lib/rate-limit";
import { COLOMBO_OFFSET_MS, colomboDateKey } from "@/lib/admin-stats";
import { buildOrderWhere, csvCell, shortOrderId } from "@/lib/admin-orders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const colomboStamp = (d: Date) => new Date(d.getTime() + COLOMBO_OFFSET_MS).toISOString().replace("T", " ").slice(0, 16);

/**
 * Staff only: the filtered order list as CSV. Same filters as the Orders page (view, from, to, q).
 * The default view is "real" orders, so unpaid orders are NOT in the default export.
 */
export async function GET(request: Request) {
  const staff = await currentAdmin();
  if (!staff) return adminDenied();
  if (!(await takeRateLimit(`admin-export:user:${staff.id}`, 20, 60 * 60))) return jsonError("Too many exports. Please try again later.", 429);
  const p = new URL(request.url).searchParams;
  const filter = { view: p.get("view") ?? undefined, from: p.get("from") ?? undefined, to: p.get("to") ?? undefined, q: p.get("q") ?? undefined };
  const rows = await prisma.order.findMany({
    where: buildOrderWhere(filter),
    select: { id: true, status: true, currency: true, totalMinor: true, shippingAddress: true, createdAt: true, paidAt: true, items: { select: { quantity: true } } },
    orderBy: [{ paidAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    take: 5000
  });
  const header = ["Order number", "Date (Sri Lanka time)", "Status", "Total", "Currency", "Items", "District"];
  const lines = [header.join(",")];
  for (const o of rows) {
    const district = (o.shippingAddress as { district?: string } | null)?.district ?? "";
    lines.push([shortOrderId(o.id), colomboStamp(o.paidAt ?? o.createdAt), o.status, (o.totalMinor / 100).toFixed(2), o.currency, o.items.reduce((n, i) => n + i.quantity, 0), district].map(csvCell).join(","));
  }
  await prisma.auditLog.create({ data: { actorId: staff.id, action: "orders.exported", resource: "order", metadata: { rows: rows.length, view: filter.view ?? "real" } } });
  return new Response("﻿" + lines.join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="dodoo-orders-${colomboDateKey(new Date())}.csv"`, "Cache-Control": "no-store" }
  });
}
