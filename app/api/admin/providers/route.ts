import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { currentAdmin, adminDenied } from "@/lib/http";
import { cleanHours, providerFields } from "@/lib/provider-input";

export const runtime = "nodejs";

const input = z.object(providerFields);

/** Staff: every care center (active or not) with its closures, for the edit list. */
export async function GET() {
  if (!(await currentAdmin())) return adminDenied();
  const rows = await prisma.provider.findMany({ orderBy: { name: "asc" }, take: 300, include: { closures: { orderBy: { startDate: "desc" }, take: 20 } } });
  const data = rows.map((p) => ({
    ...p,
    latitude: p.latitude == null ? null : Number(p.latitude),
    longitude: p.longitude == null ? null : Number(p.longitude),
    closures: p.closures.map((c) => ({ ...c, startDate: c.startDate.toISOString().slice(0, 10), endDate: c.endDate?.toISOString().slice(0, 10) ?? null }))
  }));
  return NextResponse.json({ data });
}

/** Staff: add a verified care center (shown to the public straight away). */
export async function POST(request: Request) {
  const staff = await currentAdmin();
  if (!staff) return adminDenied();
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check the care center details.", issues: parsed.error.flatten() }, { status: 400 });
  const { hours, ...rest } = parsed.data;
  const provider = await prisma.provider.create({
    data: { ...rest, countryCode: "LK", openingHours: cleanHours(hours), verifiedAt: new Date() },
    select: { id: true, name: true }
  });
  await prisma.auditLog.create({ data: { actorId: staff.id, action: "provider.created", resource: "provider", resourceId: provider.id } });
  return NextResponse.json({ data: provider }, { status: 201 });
}
