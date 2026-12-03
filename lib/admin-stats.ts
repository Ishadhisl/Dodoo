import { prisma } from "@/lib/prisma";
import { photoUrls } from "@/lib/adoption";

/**
 * Numbers for the admin dashboard. Everything is computed on the server, in Asia/Colombo time.
 * Sri Lanka has been on UTC+5:30 all year since 2006 (no daylight saving), so a fixed offset is exact.
 */
export const COLOMBO_OFFSET_MS = 330 * 60_000;
const DAY = 86_400_000;

/** Income = orders that are Paid, Packing, Shipped or Delivered (a refunded order is NOT income). */
export const INCOME_STATUSES = ["PAID", "PROCESSING", "SHIPPED", "DELIVERED"] as const;
export const INCOME_DEFINITION = "Income = total of orders that are Paid, Packing, Shipped or Delivered, counted on the day the payment was confirmed (Sri Lanka time). Refunded orders are not counted. This is before PayHere's fees.";

/** Midnight (00:00 Sri Lanka time) of the day that contains `d`, as a real instant. */
export const colomboDayStart = (d: Date) => new Date(Math.floor((d.getTime() + COLOMBO_OFFSET_MS) / DAY) * DAY - COLOMBO_OFFSET_MS);
/** Monday 00:00 of the week (Monday to Sunday) that contains `d`. */
export function colomboWeekStart(d: Date) {
  const days = Math.floor((d.getTime() + COLOMBO_OFFSET_MS) / DAY);     // day 0 = Thursday 1 Jan 1970
  const sinceMonday = (days + 3) % 7;                                    // Monday = 0
  return new Date((days - sinceMonday) * DAY - COLOMBO_OFFSET_MS);
}
/** The 1st of the month, 00:00 Sri Lanka time. */
export function colomboMonthStart(d: Date) {
  const local = new Date(d.getTime() + COLOMBO_OFFSET_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - COLOMBO_OFFSET_MS);
}
/** "2026-12-03" for the Sri Lanka calendar day of `d`. */
export const colomboDateKey = (d: Date) => new Date(d.getTime() + COLOMBO_OFFSET_MS).toISOString().slice(0, 10);

export type DayIncome = { date: string; totalMinor: number; orders: number };
export type ProductRank = { name: string; units: number; incomeMinor: number };

export async function getAdminStats(now = new Date()) {
  const today = colomboDayStart(now), week = colomboWeekStart(now), month = colomboMonthStart(now);
  const tomorrow = new Date(today.getTime() + DAY);
  const since30 = new Date(today.getTime() - 29 * DAY);
  const incomeWhere = { status: { in: [...INCOME_STATUSES] } };
  const sum = async (from?: Date) => {
    const r = await prisma.order.aggregate({ _sum: { totalMinor: true }, _count: { _all: true }, where: { ...incomeWhere, ...(from ? { paidAt: { gte: from, lt: tomorrow } } : {}) } });
    return { totalMinor: r._sum.totalMinor ?? 0, orders: r._count._all };
  };

  const [todayIncome, weekIncome, monthIncome, allIncome, refunded, byStatus, toPack, toDeliver, attention, lowStock, outOfStock, pendingListings, openMessages, newCustomers, last30Orders, last30Items] = await Promise.all([
    sum(today), sum(week), sum(month), sum(),
    prisma.order.aggregate({ _sum: { totalMinor: true }, _count: { _all: true }, where: { status: "REFUNDED" } }),
    prisma.order.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.order.count({ where: { status: { in: ["PAID", "PROCESSING"] } } }),
    prisma.order.count({ where: { status: "SHIPPED" } }),
    prisma.order.findMany({ where: { attentionNote: { not: null } }, select: { id: true, attentionNote: true }, orderBy: { updatedAt: "desc" }, take: 20 }),
    prisma.product.findMany({ where: { stockQuantity: { gte: 1, lte: 5 } }, select: { id: true, name: true, stockQuantity: true, isPublished: true }, orderBy: { stockQuantity: "asc" }, take: 50 }),
    prisma.product.findMany({ where: { stockQuantity: 0 }, select: { id: true, name: true, isPublished: true }, orderBy: { name: "asc" }, take: 50 }),
    prisma.adoptionListing.count({ where: { status: "PENDING_REVIEW", pet: { isArchived: false, profileKind: "REHOME" } } }),
    prisma.contactMessage.count({ where: { resolvedAt: null } }),
    prisma.user.count({ where: { createdAt: { gte: new Date(now.getTime() - 7 * DAY) } } }),
    prisma.order.findMany({ where: { ...incomeWhere, paidAt: { gte: since30, lt: tomorrow } }, select: { paidAt: true, totalMinor: true } }),
    prisma.orderItem.findMany({ where: { order: { ...incomeWhere, paidAt: { gte: since30, lt: tomorrow } } }, select: { productId: true, productName: true, quantity: true, unitPriceMinor: true } })
  ]);

  // 30 daily bars, days without income shown as zero
  const days: DayIncome[] = Array.from({ length: 30 }, (_, i) => ({ date: colomboDateKey(new Date(since30.getTime() + i * DAY)), totalMinor: 0, orders: 0 }));
  const index = new Map(days.map((d, i) => [d.date, i]));
  for (const o of last30Orders) {
    const i = index.get(colomboDateKey(o.paidAt!));
    if (i !== undefined) { days[i].totalMinor += o.totalMinor; days[i].orders += 1; }
  }

  const rank = new Map<string, ProductRank>();
  for (const it of last30Items) {
    const key = it.productId ?? it.productName;
    const r = rank.get(key) ?? { name: it.productName, units: 0, incomeMinor: 0 };
    r.units += it.quantity; r.incomeMinor += it.quantity * it.unitPriceMinor; rank.set(key, r);
  }
  const ranks = [...rank.values()];
  const monthAverage = monthIncome.orders ? Math.round(monthIncome.totalMinor / monthIncome.orders) : 0;

  return {
    generatedAt: now.toISOString(),
    timeZone: "Asia/Colombo",
    definition: INCOME_DEFINITION,
    boundaries: { todayStart: today.toISOString(), weekStart: week.toISOString(), monthStart: month.toISOString() },
    income: { todayMinor: todayIncome.totalMinor, weekMinor: weekIncome.totalMinor, monthMinor: monthIncome.totalMinor, allTimeMinor: allIncome.totalMinor },
    month: { paidOrders: monthIncome.orders, averageOrderMinor: monthAverage },
    refunded: { totalMinor: refunded._sum.totalMinor ?? 0, orders: refunded._count._all },
    ordersByStatus: Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])) as Record<string, number>,
    toPack, toDeliver,
    needsAttention: attention.map((o) => ({ id: o.id, note: o.attentionNote })),
    lowStock, outOfStock,
    pendingListings, openMessages, newCustomers7d: newCustomers,
    last30Days: days,
    topByUnits: [...ranks].sort((a, b) => b.units - a.units || b.incomeMinor - a.incomeMinor).slice(0, 5),
    topByIncome: [...ranks].sort((a, b) => b.incomeMinor - a.incomeMinor || b.units - a.units).slice(0, 5)
  };
}
export type AdminStats = Awaited<ReturnType<typeof getAdminStats>>;

/** Adoption listings for the dashboard pages (same fields as the admin API). */
export async function adminListings(status: "PENDING_REVIEW" | "PUBLISHED") {
  const rows = await prisma.adoptionListing.findMany({
    where: { status, pet: { isArchived: false, profileKind: "REHOME" } },
    select: {
      id: true, title: true, story: true, city: true, adoptionDetails: true, contactPhone: true, neutered: true, vaccinated: true, createdAt: true,
      owner: { select: { name: true, email: true } },
      pet: { select: { name: true, species: true, breed: true, sex: true, birthDate: true, photoKeys: true } }
    },
    orderBy: status === "PUBLISHED" ? { publishedAt: "desc" } : { createdAt: "asc" },
    take: 100
  });
  return rows.map(({ pet: { photoKeys, ...pet }, ...l }) => ({ ...l, createdAt: l.createdAt.toISOString(), pet: { ...pet, birthDate: pet.birthDate ? pet.birthDate.toISOString() : null, photos: photoUrls(photoKeys) } }));
}
