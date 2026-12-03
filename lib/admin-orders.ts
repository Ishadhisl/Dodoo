import type { Prisma } from "@/src/generated/prisma/client";
import { COLOMBO_OFFSET_MS } from "@/lib/admin-stats";
import { normalizeLkMobile } from "@/lib/phone";

/** "Real orders" = the customer paid (or it was paid and later refunded). Unpaid = never paid: still waiting, or cancelled before payment. */
export const REAL_STATUSES = ["PAID", "PROCESSING", "SHIPPED", "DELIVERED", "REFUNDED"] as const;
export const ALL_STATUSES = ["PENDING", "PAID", "PROCESSING", "SHIPPED", "DELIVERED", "CANCELLED", "REFUNDED"] as const;
export type OrderStatusValue = (typeof ALL_STATUSES)[number];

export type OrderFilter = { view?: string; from?: string; to?: string; q?: string };

/** A date typed as 2026-12-03 means that Sri Lanka calendar day. Returns the instant of 00:00 Sri Lanka time, or null when it is not a valid date. */
export function colomboDate(value?: string | null): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const t = Date.parse(`${value}T00:00:00Z`);
  return Number.isNaN(t) ? null : new Date(t - COLOMBO_OFFSET_MS);
}

/**
 * The one place that turns the dashboard filters into a database query (used by the Orders page and the CSV export).
 * view: "real" (default, paid orders), "unpaid", or one status name. Dates filter the day the payment was confirmed (real) or the order was created (unpaid).
 */
export function buildOrderWhere(f: OrderFilter): Prisma.OrderWhereInput {
  const view = (f.view ?? "real").toUpperCase();
  const and: Prisma.OrderWhereInput[] = [];
  let dateField: "paidAt" | "createdAt" = "paidAt";
  if (view === "REAL") and.push({ status: { in: [...REAL_STATUSES] } });
  else if (view === "UNPAID") { dateField = "createdAt"; and.push({ OR: [{ status: "PENDING" }, { status: "CANCELLED", paidAt: null }] }); }
  else if ((ALL_STATUSES as readonly string[]).includes(view)) { and.push({ status: view as OrderStatusValue }); if (view === "PENDING" || view === "CANCELLED") dateField = "createdAt"; }
  else and.push({ status: { in: [...REAL_STATUSES] } });
  const from = colomboDate(f.from), to = colomboDate(f.to);
  if (from || to) and.push({ [dateField]: { ...(from ? { gte: from } : {}), ...(to ? { lt: new Date(to.getTime() + 86_400_000) } : {}) } });
  const q = (f.q ?? "").trim().slice(0, 80);
  if (q) {
    // Words are matched one by one (so "Dash Buyer" finds first name Dash + last name Buyer); an order number or phone is matched as a whole.
    const tokens = q.split(/\s+/).filter(Boolean).slice(0, 4);
    const word = (t: string): Prisma.OrderWhereInput => ({ OR: [
      { user: { name: { contains: t, mode: "insensitive" } } },
      { user: { email: { contains: t, mode: "insensitive" } } },
      { shippingAddress: { path: ["firstName"], string_contains: t } },
      { shippingAddress: { path: ["lastName"], string_contains: t } }
    ] });
    and.push({ OR: [
      { id: { endsWith: q.toLowerCase() } },
      { shippingAddress: { path: ["phone"], string_contains: normalizeLkMobile(q) ?? q.replace(/[\s-]/g, "") } },
      { AND: tokens.map(word) }
    ] });
  }
  return { AND: and };
}

/** Spreadsheet programs run text that starts with = + - @ as a formula: neutralise it, and quote anything with a comma, quote or newline. */
export function csvCell(value: string | number | null | undefined): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const shortOrderId = (id: string) => id.slice(-8).toUpperCase();
