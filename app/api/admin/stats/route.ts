import { NextResponse } from "next/server";
import { currentAdmin, adminDenied } from "@/lib/http";
import { takeRateLimit } from "@/lib/rate-limit";
import { getAdminStats } from "@/lib/admin-stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Staff only: the same numbers as the dashboard Overview (income by day/week/month/all time, counts, low stock, top products, 30-day chart). */
export async function GET() {
  const staff = await currentAdmin();
  if (!staff) return adminDenied();
  if (!(await takeRateLimit(`admin-stats:user:${staff.id}`, 120, 60 * 60))) return NextResponse.json({ error: "Too many requests. Please try again later." }, { status: 429 });
  return NextResponse.json({ data: await getAdminStats() });
}
